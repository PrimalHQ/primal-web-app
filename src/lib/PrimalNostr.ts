import { getPublicKey, nip04, nip44, nip19, finalizeEvent, verifyEvent } from '../lib/nTools';
import { NostrExtension, NostrRelayEvent, NostrRelays, NostrRelaySignedEvent } from '../types/primal';
import { readSecFromStorage, storeSec } from './localStore';
import { base64 } from '@scure/base';
import { pinEncodeIVSeparator, pinEncodePrefix } from '../constants';
import { logError } from './logger';

// Stored key formats (localStorage.primalSec):
// - `nsec1…`                                   plain, when the user chose no PIN (allowed, with a warning)
// - `prpec<ct>?iv=<iv>`                         legacy: AES-CBC, key = SHA-256(PIN), no salt, no MAC
// - `prpec2:<salt>?iv=<iv>?ct=<ct>`             current: PBKDF2-SHA256 (600k, random salt) -> AES-GCM
// Both PIN formats start with pinEncodePrefix, so existing `startsWith(pinEncodePrefix)` checks
// still route them to the PIN flow. New encryptions always use the current format.
// The ':' can't occur in base64, so a legacy value (`prpec` + base64, which may start with '2') is
// never mistaken for the current format.
const PIN_V2_PREFIX = `${pinEncodePrefix}2:`;
const PIN_V2_CT_SEPARATOR = '?ct=';
const PBKDF2_ITERATIONS = 600_000;

// Minimum length for a new PIN/password. Existing (shorter) PINs still unlock.
export const MIN_NEW_PIN_LENGTH = 8;

// The key that unlocked the stored nsec, for this session only. Non-extractable: the PIN itself
// and the plain nsec are not kept in memory.
let unlocked: { cipher: string, key: CryptoKey } | undefined;

export const lockKey = () => {
  unlocked = undefined;
};

export const isKeyUnlocked = () => {
  const stored = readSecFromStorage();
  return !!stored && !!unlocked && unlocked.cipher === stored;
};

const subtle = () => {
  const c = window.crypto;
  if (!c || !c.subtle) throw('not-secure-env');
  return c.subtle;
};

const deriveV2Key = async (pin: string, salt: Uint8Array) => {
  const material = await subtle().importKey('raw', new TextEncoder().encode(pin), 'PBKDF2', false, ['deriveKey']);

  return subtle().deriveKey(
    { name: 'PBKDF2', hash: 'SHA-256', salt, iterations: PBKDF2_ITERATIONS },
    material,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  );
};

const parseV2 = (cipher: string) => {
  const data = cipher.slice(PIN_V2_PREFIX.length);
  const [saltb64, rest] = data.split(pinEncodeIVSeparator);
  const [ivb64, ctb64] = (rest || '').split(PIN_V2_CT_SEPARATOR);

  if (!saltb64 || !ivb64 || !ctb64) throw('bad-cipher');

  return { salt: base64.decode(saltb64), iv: base64.decode(ivb64), ct: base64.decode(ctb64) };
};

const decryptV2 = async (key: CryptoKey, cipher: string) => {
  const { iv, ct } = parseV2(cipher);
  const plaintext = await subtle().decrypt({ name: 'AES-GCM', iv }, key, ct);

  return new TextDecoder('utf-8').decode(plaintext);
};

const decryptLegacy = async (pin: string, cipher: string) => {
  const data = cipher.slice(pinEncodePrefix.length);
  const keyBytes = await subtle().digest('SHA-256', new TextEncoder().encode(pin));
  const [ctb64, ivb64] = data.split(pinEncodeIVSeparator);

  const cryptoKey = await subtle().importKey('raw', keyBytes, { name: 'AES-CBC' }, false, ['decrypt']);
  const plaintext = await subtle().decrypt({ name: 'AES-CBC', iv: base64.decode(ivb64) }, cryptoKey, base64.decode(ctb64));

  return new TextDecoder('utf-8').decode(plaintext);
};

const isNsec = (value: string) => {
  try {
    const decoded = nip19.decode(value);
    return decoded.type === 'nsec' && !!decoded.data;
  } catch {
    return false;
  }
};

// Encrypts `text` (the nsec) with the PIN in the current format, and keeps the derived key as the
// session's unlock key. Returns '' on failure; callers must not store that.
export const encryptWithPin = async (pin: string, text: string) => {
  try {
    const salt = window.crypto.getRandomValues(new Uint8Array(16));
    const iv = window.crypto.getRandomValues(new Uint8Array(12));
    const key = await deriveV2Key(pin, salt);
    const ct = await subtle().encrypt({ name: 'AES-GCM', iv }, key, new TextEncoder().encode(text));

    const cipher = `${PIN_V2_PREFIX}${base64.encode(salt)}${pinEncodeIVSeparator}${base64.encode(iv)}${PIN_V2_CT_SEPARATOR}${base64.encode(new Uint8Array(ct))}`;

    unlocked = { cipher, key };

    return cipher;
  } catch(e) {
    logError('Failed to encrypt with PIN: ', e);
    return '';
  }
};

// Decrypts a stored key with the PIN (either format). Returns '' on a wrong PIN or bad data.
export const decryptWithPin = async (pin: string, cipher: string) => {
  try {
    if (cipher.startsWith(PIN_V2_PREFIX)) {
      const { salt } = parseV2(cipher);
      return await decryptV2(await deriveV2Key(pin, salt), cipher);
    }

    if (cipher.startsWith(pinEncodePrefix)) {
      return await decryptLegacy(pin, cipher);
    }

    throw('bad-cipher');
  } catch(e) {
    logError('Failed to decrypt with PIN: ', e);
    return '';
  }
};

// Unlocks the stored key with the PIN for this session. A key in the legacy format is re-encrypted
// in the current one (same PIN) and stored. Returns the nsec, or '' if the PIN is wrong.
export const unlockWithPin = async (pin: string, cipher: string) => {
  try {
    if (cipher.startsWith(PIN_V2_PREFIX)) {
      const key = await deriveV2Key(pin, parseV2(cipher).salt);
      const nsec = await decryptV2(key, cipher);

      if (!isNsec(nsec)) return '';

      unlocked = { cipher, key };
      return nsec;
    }

    const nsec = await decryptLegacy(pin, cipher);

    if (!isNsec(nsec)) return '';

    // Upgrade: same PIN, salted and slow key derivation, authenticated encryption.
    const upgraded = await encryptWithPin(pin, nsec);

    if (upgraded) {
      storeSec(upgraded);
    }

    return nsec;
  } catch(e) {
    logError('Failed to unlock key with PIN: ', e);
    return '';
  }
};

export const PrimalNostr: (pk?: string) => NostrExtension = (pk?: string) => {
  const getSec = async () => {
    // Never fall back to a freshly generated key: signing with a throwaway key would publish events
    // (profile, follows, relays) under an account the user doesn't control.
    let sec = pk || readSecFromStorage();

    if (!sec) throw('no-key');

    if (sec.startsWith(pinEncodePrefix)) {
      // Decrypted only for this operation, with the key from this session's unlock.
      if (!unlocked || unlocked.cipher !== sec || !sec.startsWith(PIN_V2_PREFIX)) throw('key-locked');

      sec = await decryptV2(unlocked.key, sec);
    }

    const decoded = nip19.decode(sec);

    if (decoded.type !== 'nsec' || !decoded.data) {
      throw('invalid-nsec');
    }

    const sk = decoded.data;

    return sk.length > 0 ? sk : undefined;
  }

  const gPk: () => Promise<string> = async () => {
    const sec = await getSec();
    if (!sec) throw('pubkey-no-nsec');

    return await getPublicKey(sec);
  };

  const gRl: () => Promise<NostrRelays> = () => new Promise<NostrRelays>((resolve) => {resolve({})});

  const encrypt: (pubkey: string, message: string) => Promise<string> =
    async (pubkey, message) => {
      const sec = await getSec();
      if (!sec) throw('encrypt-no-nsec');

      return await nip04.encrypt(sec, pubkey, message);
    };

  const decrypt: (pubkey: string, message: string) => Promise<string> =
    async (pubkey, message) => {
      const sec = await getSec();
      if (!sec) throw('decrypt-no-nsec');

      return await nip04.decrypt(sec, pubkey, message);
    };

  const encrypt44: (pubkey: string, message: string) => Promise<string> =
    async (pubkey, message) => {
      const sec = await getSec();
      if (!sec) throw('encrypt-no-nsec');

      const key = nip44.getConversationKey(sec, pubkey);

      return nip44.v2.encrypt(message, key);
    };

  const decrypt44: (pubkey: string, message: string) => Promise<string> =
    async (pubkey, message) => {
      const sec = await getSec();
      if (!sec) throw('decrypt-no-nsec');

      const key = nip44.getConversationKey(sec, pubkey);

      return nip44.v2.decrypt(message, key);
    };

  const signEvent = async (event: NostrRelayEvent) => {
    const sec = await getSec();
    if (!sec) throw('sign-no-nsec');

    // const pubkey: string = await gPk();

    let evt = finalizeEvent({ ...event }, sec);

    const isVerified = verifyEvent(evt);

    // let evt = { ...event, pubkey };

    // // @ts-ignore
    // evt.id = getEventHash(evt);
    // // @ts-ignore
    // evt.sig = getSignature(evt, sec);

    // const isValid = validateEvent(evt);
    // const isVerified = verifySignature(evt);

    // if (!isValid) throw('event-not-valid');
    if (!isVerified) throw('event-sig-not-verified');

    return evt as NostrRelaySignedEvent;
  };

  return {
    getPublicKey: gPk,
    getRelays: gRl,
    nip04: {
      encrypt,
      decrypt,
    },
    nip44: {
      encrypt: encrypt44,
      decrypt: decrypt44,
    },
    signEvent,
  };
};
