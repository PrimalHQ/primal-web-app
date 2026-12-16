import { bech32 } from "@scure/base";
// @ts-ignore no type definitions
import { decode as decodeBolt11 } from "light-bolt11-decoder";
import { nip04, nip47, nip57, utils } from "../lib/nTools";
import { Kind } from "../constants";
import { NostrRelaySignedEvent, NostrUserContent, NostrUserZaps, PrimalArticle, PrimalDVM, PrimalNote, PrimalUser, PrimalUserPoll, PrimalZap, } from "../types/primal";
import { logError } from "./logger";
import { decrypt, enableWebLn, sendPayment, signEvent } from "./nostrAPI";
import { decodeNWCUri } from "./wallet";
import { hexToBytes, parseBolt11 } from "../utils";
import { StreamingData } from "./streaming";
import { relayWorker } from "../App";
import { NostrEvent, NostrEventTemplate } from "./nTools";
import { accountStore } from "../stores/accountStore";
import { unwrap } from "solid-js/store";
import { fetchSignedMetadata, isSignedMetadataOf } from "./profile";

// The last reason a zap failed, shown to the user by the zap UI.
export let lastZapError: string = "";

// How long to wait for the wallet's answer to a pay_invoice request.
const NWC_RESPONSE_TIMEOUT = 30_000;

// NIP-57 requires the invoice to commit to the zap request through description_hash. Kept as a
// switch so it can be relaxed quickly if a widely used LNURL server turns out to hash differently.
const REQUIRE_DESCRIPTION_HASH = true;

const zapFailed = (reason: string) => {
  lastZapError = reason;
  logError('Zap failed: ', reason);
  return undefined;
};

/* ---- Paying ---- */

// Sends pay_invoice over NWC and resolves with the wallet's actual answer: true on a result,
// false on an error or when the wallet does not answer in time.
export const zapOverNWC = async (pubkey: string, nwcEnc: string, invoice: string) => {
  try {
    const nwc = await decrypt(pubkey, nwcEnc);

    const nwcConfig = decodeNWCUri(nwc);

    if (nwcConfig.relays.length === 0) {
      zapFailed('Wallet connection has no relays');
      return false;
    }

    const request = await nip47.makeNwcRequestEvent(nwcConfig.pubkey, hexToBytes(nwcConfig.secret), invoice);

    return await new Promise<boolean>((resolve) => {
      let timer: ReturnType<typeof setTimeout>;

      const finish = (success: boolean, reason?: string) => {
        clearTimeout(timer);
        relayWorker.removeEventListener('message', handleNWCResponse);
        if (!success && reason) zapFailed(reason);
        resolve(success);
      };

      const handleNWCResponse = (e: MessageEvent<{ type: string, event: NostrEvent, secret: string, pubkey: string}>) => {
        if (e.data?.type !== 'NWC_RESPONSE') return;

        const { event, secret, pubkey: walletPubkey } = e.data;

        // Only the answer to this request; other zaps may be in flight at the same time.
        if (!event?.tags?.find(t => t[0] === 'e' && t[1] === request.id)) return;

        try {
          const decoded = nip04.decrypt(hexToBytes(secret), walletPubkey, event.content);
          const content = JSON.parse(decoded);

          if (content.error) {
            finish(false, content.error.message || content.error.code || 'Wallet refused the payment');
            return;
          }

          finish(!!content.result, content.result ? undefined : 'Wallet returned no result');
        } catch (err) {
          finish(false, 'Could not read the wallet response');
        }
      };

      timer = setTimeout(() => {
        finish(false, 'Payment status unknown — check your wallet');
      }, NWC_RESPONSE_TIMEOUT);

      relayWorker.addEventListener('message', handleNWCResponse);

      relayWorker.postMessage({ type: 'SEND_NWC', nwcData: {
        event: request,
        nwcConfig,
      }});
    });
  }
  catch (e: any) {
    logError('Failed NWC payment init: ', e);
    zapFailed(typeof e === 'string' ? e : 'Failed to start the wallet payment');
    return false;
  }
};

const payInvoice = async (sender: string, invoice: string, nwc?: string[]) => {
  if (nwc && nwc[1] && nwc[1].length > 0) {
    return await zapOverNWC(sender, nwc[1], invoice);
  }

  await enableWebLn();
  await sendPayment(invoice);

  return true;
};

/* ---- Recipient's lightning address ---- */

type PayInfo = {
  callback: string,
  minSendable: number,
  maxSendable: number,
  nostrPubkey: string,
};

// lud16/lud06 taken from a kind 0 signed by the recipient. The cache's copy of a profile can't be
// trusted on its own: a rewritten lud16 would send the zap to someone else.
const getVerifiedPayAddress = async (recipient: PrimalUser | string) => {
  const pubkey = typeof recipient === 'string' ? recipient : recipient.pubkey;

  let metadata: NostrUserContent | undefined =
    typeof recipient !== 'string' && isSignedMetadataOf(recipient.msg, pubkey) ?
      recipient.msg :
      undefined;

  if (!metadata) {
    metadata = await fetchSignedMetadata(pubkey);
  }

  if (!metadata) return zapFailed("Couldn't verify the recipient's lightning address");

  try {
    const content = JSON.parse(metadata.content);

    const lud16 = typeof content?.lud16 === 'string' ? content.lud16.trim() : '';
    const lud06 = typeof content?.lud06 === 'string' ? content.lud06.trim() : '';

    if (!lud16 && !lud06) return zapFailed('Recipient has no lightning address');

    return { lud16, lud06 };
  } catch {
    return zapFailed("Couldn't read the recipient's profile");
  }
};

const lnurlFromAddress = ({ lud16, lud06 }: { lud16: string, lud06: string }) => {
  if (lud16) {
    const at = lud16.lastIndexOf('@');
    const name = lud16.slice(0, at);
    const domain = lud16.slice(at + 1).toLowerCase();

    if (at < 1 || !/^[a-z0-9._+-]+$/i.test(name) || domain.length === 0) return undefined;

    try {
      // Only a bare host (and optional port): no path, credentials or query smuggled in the domain.
      if (new URL(`https://${domain}`).host !== domain) return undefined;
    } catch {
      return undefined;
    }

    return `https://${domain}/.well-known/lnurlp/${name}`;
  }

  try {
    const { words } = bech32.decode(lud06, 1023);
    const url = new URL(utils.utf8Decoder.decode(bech32.fromWords(words)));

    return url.protocol === 'https:' ? url.href : undefined;
  } catch {
    return undefined;
  }
};

const getPayInfo = async (recipient: PrimalUser | string): Promise<PayInfo | undefined> => {
  const address = await getVerifiedPayAddress(recipient);
  if (!address) return;

  const lnurl = lnurlFromAddress(address);
  if (!lnurl) return zapFailed('Invalid lightning address');

  try {
    const res = await fetch(lnurl);
    if (!res.ok) return zapFailed(`Lightning address server error (${res.status})`);

    const body = await res.json();

    if (body?.status === 'ERROR') return zapFailed(`Lightning address error: ${body.reason || 'unknown'}`);
    if (body?.tag !== 'payRequest') return zapFailed('Lightning address is not a pay request');
    if (!body.allowsNostr || typeof body.nostrPubkey !== 'string' || !/^[0-9a-f]{64}$/.test(body.nostrPubkey)) {
      return zapFailed("Recipient's wallet doesn't support zaps");
    }

    const minSendable = Number(body.minSendable);
    const maxSendable = Number(body.maxSendable);

    if (!Number.isFinite(minSendable) || !Number.isFinite(maxSendable)) {
      return zapFailed('Lightning address returned invalid limits');
    }

    let callback: URL;
    try {
      callback = new URL(body.callback);
    } catch {
      return zapFailed('Lightning address returned an invalid callback');
    }

    if (callback.protocol !== 'https:') return zapFailed('Lightning address callback is not secure');

    return { callback: callback.href, minSendable, maxSendable, nostrPubkey: body.nostrPubkey };
  } catch (e) {
    logError('Error fetching lnurl: ', e);
    return zapFailed("Couldn't reach the recipient's lightning address");
  }
};

/* ---- Invoice ---- */

const sha256Hex = async (text: string) => {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));

  return Array.from(new Uint8Array(digest)).map(b => b.toString(16).padStart(2, '0')).join('');
};

// Asks the recipient's LNURL server for an invoice and returns it only if it is exactly what the
// user agreed to pay: mainnet, the zap amount, not expired, and committed to this zap request.
// The server is run by the recipient, so its answer is untrusted (LUD-06, NIP-57).
const fetchZapInvoice = async (payInfo: PayInfo, msats: number, signedZapRequest: NostrRelaySignedEvent) => {
  if (!Number.isInteger(msats) || msats <= 0) return zapFailed('Invalid zap amount');

  if (msats < payInfo.minSendable || msats > payInfo.maxSendable) {
    return zapFailed(`Recipient accepts ${Math.ceil(payInfo.minSendable / 1000)} to ${Math.floor(payInfo.maxSendable / 1000)} sats`);
  }

  const zapRequestJson = JSON.stringify(signedZapRequest);
  // Sent URI-encoded inside the query parameter, as before, so servers see what they always saw.
  const zapRequestParam = encodeURIComponent(zapRequestJson);

  const url = new URL(payInfo.callback);
  url.searchParams.set('amount', String(msats));
  url.searchParams.set('nostr', zapRequestParam);

  let body: any;

  try {
    const res = await fetch(url.toString());
    if (!res.ok) return zapFailed(`Recipient's wallet error (${res.status})`);

    body = await res.json();
  } catch (e) {
    logError('Error fetching zap invoice: ', e);
    return zapFailed("Couldn't get an invoice from the recipient's wallet");
  }

  if (body?.status === 'ERROR') return zapFailed(`Recipient's wallet error: ${body.reason || 'unknown'}`);

  const pr = body?.pr;

  if (typeof pr !== 'string' || !pr.toLowerCase().startsWith('lnbc')) {
    return zapFailed("Recipient's wallet returned an invalid invoice");
  }

  let invoice: any;

  try {
    invoice = decodeBolt11(pr);
  } catch (e) {
    return zapFailed("Recipient's wallet returned an invalid invoice");
  }

  const section = (name: string) => (invoice.sections || []).find((s: { name: string }) => s.name === name)?.value;

  // Amountless invoices are rejected: the wallet would pay whatever amount it is told to.
  if (section('amount') !== String(msats)) {
    return zapFailed("Recipient's wallet returned an invoice for a different amount");
  }

  const timestamp = Number(section('timestamp'));
  const expiry = Number(section('expiry') ?? 3600);

  if (!Number.isFinite(timestamp) || timestamp + expiry <= Math.floor(Date.now() / 1000)) {
    return zapFailed("Recipient's wallet returned an expired invoice");
  }

  if (REQUIRE_DESCRIPTION_HASH) {
    const descriptionHash = `${section('description_hash') || ''}`.toLowerCase();
    const accepted = [await sha256Hex(zapRequestJson), await sha256Hex(zapRequestParam)];

    if (!accepted.includes(descriptionHash)) {
      return zapFailed("Recipient's wallet returned an invoice for a different payment");
    }
  }

  return pr;
};

/* ---- Zap pipeline ---- */

type ZapRun = {
  recipient: PrimalUser | string,
  msats: number,
  makeTemplate: () => NostrEventTemplate,
  sender: string,
  nwc?: string[],
};

// recipient's verified address -> pay request info -> sign zap request -> checked invoice -> pay
const runZap = async ({ recipient, msats, makeTemplate, sender, nwc }: ZapRun) => {
  lastZapError = '';

  try {
    const payInfo = await getPayInfo(recipient);
    if (!payInfo) return { success: false };

    const signedEvent = await signEvent(makeTemplate() as any) as NostrRelaySignedEvent;
    if (!signedEvent) return { success: false };

    const invoice = await fetchZapInvoice(payInfo, msats, signedEvent);
    if (!invoice) return { success: false };

    const success = await payInvoice(sender, invoice, nwc);

    return { success, event: success ? signedEvent : undefined };
  } catch (reason: any) {
    console.error('Failed to zap: ', reason);
    if (!lastZapError) {
      lastZapError = typeof reason === 'string' ? reason : (reason?.message || 'Zap failed');
    }
    return { success: false };
  }
};

const toMsats = (amountSats: number) => Math.round(amountSats * 1000);

const withComment = <T extends object>(payload: T, comment: string) =>
  comment.length > 0 ? { ...payload, comment } : payload;

const ensureATag = (zapReq: NostrEventTemplate, a: string) => {
  if (!zapReq.tags.find((t: string[]) => t[0] === 'a' && t[1] === a)) {
    zapReq.tags.push(['a', a]);
  }
  return zapReq;
};

export const zapNote = async (
  note: PrimalNote | PrimalUserPoll,
  sender: string | undefined,
  amount: number,
  comment = '',
  relays: string[],
  nwc?: string[],
) => {
  if (!sender) return false;

  const msats = toMsats(amount);

  const { success } = await runZap({
    recipient: note.user,
    msats,
    sender,
    nwc,
    makeTemplate: () => nip57.makeZapRequest(withComment({
      pubkey: note.pubkey,
      event: note.msg,
      amount: msats,
      relays,
    }, comment) as any),
  });

  return success;
}

export const zapArticle = async (
  note: PrimalArticle,
  sender: string | undefined,
  amount: number,
  comment = '',
  relays: string[],
  nwc?: string[],
) => {
  if (!sender) return false;

  const a = `${Kind.LongForm}:${note.pubkey}:${(note.msg.tags.find(t => t[0] === 'd') || [])[1]}`;
  const msats = toMsats(amount);

  const { success } = await runZap({
    recipient: note.user,
    msats,
    sender,
    nwc,
    makeTemplate: () => ensureATag(nip57.makeZapRequest(withComment({
      pubkey: note.pubkey,
      event: note.msg,
      amount: msats,
      relays,
    }, comment) as any), a),
  });

  return success;
}

export const zapProfile = async (
  profile: PrimalUser,
  sender: string | undefined,
  amount: number,
  comment = '',
  relays: string[],
  nwc?: string[],
) => {
  if (!sender || !profile) return false;

  const msats = toMsats(amount);

  const { success } = await runZap({
    recipient: profile,
    msats,
    sender,
    nwc,
    makeTemplate: () => nip57.makeZapRequest(withComment({
      pubkey: profile.pubkey,
      amount: msats,
      relays,
    }, comment) as any),
  });

  return success;
}

export const zapSubscription = async (
  subEvent: NostrRelaySignedEvent,
  recipient: PrimalUser,
  sender: string | undefined,
  relays: string[],
  exchangeRate?: Record<string, Record<string, number>>,
  nwc?: string[],
) => {
  if (!sender || !recipient) return false;

  const costTag = subEvent.tags.find(t => t [0] === 'amount');
  if (!costTag) return false;

  let msats = 0;

  if (costTag[2] === 'sats') {
    msats = parseInt(costTag[1]) * 1_000;
  }

  if (costTag[2] === 'msat') {
    msats = parseInt(costTag[1]);
  }

  if (costTag[2] === 'USD' && exchangeRate && exchangeRate['USD']) {
    let usd = parseFloat(costTag[1]);
    msats = Math.ceil(exchangeRate['USD'].sats * usd * 1_000);
  }

  // e.g. a USD price with no exchange rate: never send a 0 (or NaN) sat zap.
  if (!Number.isInteger(msats) || msats <= 0) {
    lastZapError = 'Could not determine the subscription price';
    return false;
  }

  const { success } = await runZap({
    recipient,
    msats,
    sender,
    nwc,
    makeTemplate: () => nip57.makeZapRequest({
      pubkey: recipient.pubkey,
      event: subEvent,
      amount: msats,
      relays,
    } as any),
  });

  return success;
}

export const zapDVM = async (
  dvm: PrimalDVM,
  author: PrimalUser,
  sender: string | undefined,
  amount: number,
  comment = '',
  relays: string[],
  nwc?: string[],
) => {
  if (!sender) return false;

  const a = `${Kind.DVM}:${dvm.pubkey}:${dvm.identifier}`;
  const msats = toMsats(amount);

  const { success } = await runZap({
    recipient: author,
    msats,
    sender,
    nwc,
    makeTemplate: () => ensureATag(nip57.makeZapRequest(withComment({
      pubkey: dvm.pubkey,
      event: dvm,
      amount: msats,
      relays,
    }, comment) as any), a),
  });

  return success;
}

export const zapStream = async (
  stream: StreamingData,
  host: PrimalUser | undefined,
  sender: string | undefined,
  amount: number,
  comment = '',
  relays: string[],
  nwc?: string[],
) => {
  if (!sender || !host) {
    return { success: false };
  }

  const a = `${Kind.LiveEvent}:${stream.pubkey}:${stream.id}`;
  const msats = toMsats(amount);

  return await runZap({
    recipient: host,
    msats,
    sender,
    nwc,
    makeTemplate: () => ensureATag(nip57.makeZapRequest(withComment({
      pubkey: host.pubkey,
      event: stream.event,
      amount: msats,
      relays,
    }, comment) as any), a),
  });
}

type ProfileZap = {
  pubkey: string
  amount: number
  comment?: string
  relays: string[]
}

type EventZap = {
  event: NostrEvent
  amount: number
  comment?: string
  relays: string[]
}

export function isReplaceableKind(kind: number): boolean {
  return kind === 0 || kind === 3 || (10000 <= kind && kind < 20000)
}

/** Events are **ephemeral**, which means they are not expected to be stored by relays. */
export function isEphemeralKind(kind: number): boolean {
  return 20000 <= kind && kind < 30000
}

/** Events are **addressable**, which means that, for each combination of `pubkey`, `kind` and the `d` tag, only the latest event is expected to be stored by relays, older versions are expected to be discarded. */
export function isAddressableKind(kind: number): boolean {
  return 30000 <= kind && kind < 40000
}


export function makeZapPollRequest(params: ProfileZap | EventZap, option: string): NostrEventTemplate {
  let zr: NostrEventTemplate = {
    kind: 9734,
    created_at: Math.round(Date.now() / 1000),
    content: params.comment || '',
    tags: [
      ['p', 'pubkey' in params ? params.pubkey : params.event.pubkey, params.relays[0]],
      ['amount', params.amount.toString()],
      ['relays', ...params.relays],
      ['poll_option', option],
    ],
  }

  if ('event' in params) {
    zr.tags.push(['e', params.event.id, params.relays[0]])
    if (isReplaceableKind(params.event.kind)) {
      const a = ['a', `${params.event.kind}:${params.event.pubkey}:`, params.relays[0]]
      zr.tags.push(a)
    } else if (isAddressableKind(params.event.kind)) {
      let d = params.event.tags.find(([t, v]) => t === 'd' && v)
      if (!d) throw new Error('d tag not found or is empty')
      const a = ['a', `${params.event.kind}:${params.event.pubkey}:${d[1]}`, params.relays[0]]
      zr.tags.push(a)
    }
    zr.tags.push(['k', params.event.kind.toString()])
  }

  return zr
}

export const zapVote = async (
  poll: PrimalUserPoll,
  sender: string | undefined,
  amount: number,
  option: string,
  comment = '',
  nwc?: string[],
) => {
  if (!sender) return false;

  const pTag = poll.msg.tags.find(t => t[0] === 'p' && t[3] !== 'mention');

  const receiverPubkey = pTag?.[1] || poll.pubkey;

  const msats = toMsats(amount);

  let relays = poll.tags.filter(t => t[0] === 'relay').map((t) => t[1]);

  if (relays.length === 0){
    relays = unwrap(accountStore.activeRelays);
  }

  const { success } = await runZap({
    // Pay the lightning address of whoever the zap request names, not always the poll author's.
    recipient: receiverPubkey === poll.pubkey ? poll.user : receiverPubkey,
    msats,
    sender,
    nwc,
    makeTemplate: () => makeZapPollRequest(withComment({
      pubkey: receiverPubkey,
      event: poll.msg,
      amount: msats,
      relays: [ ...relays ],
    }, comment) as any, option),
  });

  return success;
}

export const canUserReceiveZaps = (user: PrimalUser | undefined) => {
  return !!user && (!!user.lud16 || !!user.lud06);
}

export const convertToZap = (zapContent: NostrUserZaps) => {

  const bolt11 = (zapContent.tags.find(t => t[0] === 'bolt11') || [])[1];
  const zapEvent = JSON.parse((zapContent.tags.find(t => t[0] === 'description') || [])[1] || '{}');
  const senderPubkey = zapEvent.pubkey as string;
  const receiverPubkey = zapEvent.tags.find((t: string[]) => t[0] === 'p')[1] as string;

  let zappedId = '';
  let zappedKind: number = 0;

  const zap: PrimalZap = {
    id: zapContent.id,
    message: zapEvent.content || '',
    amount: parseBolt11(bolt11) || 0,
    sender: senderPubkey,
    reciver: receiverPubkey,
    created_at: zapContent.created_at,
    zappedId,
    zappedKind,
  };

  return zap;
}
