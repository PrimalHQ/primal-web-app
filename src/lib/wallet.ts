import { Event } from "nostr-tools";
import { APP_ID, relayWorker } from "../App";
import { Kind } from "../constants";
import { logInfo } from "./logger";
import { isRelayUrl } from "./url";
import { isSocketServerUrl } from "./serverOverrides";
import { Relay, relayInit } from "./nTools";
import { decrypt, signEvent } from "./nostrAPI";
import { sendMessage, subTo } from "./sockets";


const ACTIVE_WALLET_STATUS = '2';

export const checkPrimalWalletActive = async (pubkey: string, socket: WebSocket) => {
  return new Promise<boolean>(async (resolve) => {
    const subId = `check_availability_${APP_ID}`;

    let timer = setTimeout(() => {
      resolve(false);
    }, 5_000);

    let isActive = false;

    const unsub = subTo(socket, subId, (type, _, content) => {
      if (type === 'EOSE') {
        unsub();
        socket.close();
        clearTimeout(timer);
        resolve(isActive)
      }

      if (type === 'EVENT') {
        isActive = content?.content === ACTIVE_WALLET_STATUS;
      }

      if (type === 'NOTICE') {
        unsub();
        clearTimeout(timer);
        socket.close();
        resolve(false);
      }
    });

    const content = JSON.stringify(
      ["is_user", { pubkey }],
    );

    const event = {
      content,
      kind: Kind.WALLET_NWC_ACTIVE,
      created_at: Math.ceil((new Date()).getTime() / 1000),
      tags: [],
    };

    try {
      const signedEvent = await signEvent(event, { isRead: true });

      sendMessage(socket, JSON.stringify([
        "REQ",
        subId,
        { cache: ["wallet", { operation_event: signedEvent }] },
      ]));
    } catch (e) {
      resolve(false);
    }
  });
};

export const connectPrimalWalletActive = async (appname: string, socket: WebSocket) => {
  return new Promise<string>(async (resolve) => {
    const subId = `connect_primal_wallet_${APP_ID}`;

    let timer = setTimeout(() => {
      resolve('');
    }, 5_000);

    let url = '';

    const unsub = subTo(socket, subId, (type, _, content) => {
      if (type === 'EOSE') {
        unsub();
        socket.close();
        clearTimeout(timer);
        resolve(url)
      }

      if (type === 'EVENT') {
        const cont = JSON.parse(content?.content || '{}');
        url = cont.uri || '';
      }

      if (type === 'NOTICE') {
        unsub();
        clearTimeout(timer);
        socket.close();
        resolve('');
      }
    });

    const content = JSON.stringify(
      ["nwc_connect", { appname }],
    );

    const event = {
      content,
      kind: Kind.WALLET_NWC_CONNECTION,
      created_at: Math.ceil((new Date()).getTime() / 1000),
      tags: [],
    };

    try {
      const signedEvent = await signEvent(event);

      sendMessage(socket, JSON.stringify([
        "REQ",
        subId,
        { cache: ["wallet", { operation_event: signedEvent }] },
      ]));
    } catch (e) {
      resolve('');
    }
  });
};

export type NWCConfig = {
  pubkey: string,
  relays: string[],
  secret: string,
  lud16?: string,
};

export const decodeNWCUri = (uri: string) => {
  // Uri format:
  // nostr+walletconnect://[pubkey]?relay=[relay]&secret=[secret]&lud16=[lud16]

  let res: NWCConfig = {
    pubkey: '',
    relays: [],
    secret: '',
  };

  // Stored strings were URI-encoded (sometimes twice) before encryption: keep decoding them the
  // same way, so existing wallets keep working.
  let url = '';

  try {
    url = decodeURIComponent(uri);

    if (url.includes('%3A%2F%2F')) {
      url = decodeURIComponent(url)
    }
  } catch {
    return res;
  }

  const pIndex = url.indexOf('://');

  const protocol = url.slice(0, pIndex);
  const address = url.slice(pIndex+3)

  if (protocol !== 'nostr+walletconnect') return res;

  const [pubkey, query] = address.split('?');

  res.pubkey = pubkey;

  const searchParams = new URLSearchParams(query);

  for (const param of searchParams.entries()) {
    if (param[0] === 'relay') {
      res.relays.push(param[1]);
      continue;
    }

    if (param[0] === 'secret') {
      res.secret = param[1];
      continue;
    }

    if (param[0] === 'lud16') {
      res.lud16 = param[1];
      continue;
    }
  }

  // A wallet connection decides where payments go: refuse anything that isn't a well-formed one
  // (an empty config makes callers refuse to connect or pay).
  const isHex64 = (v: string) => /^[0-9a-f]{64}$/i.test(v);
  const relays = res.relays.filter(isRelayUrl);

  if (!isHex64(res.pubkey) || !isHex64(res.secret) || relays.length === 0) {
    return { pubkey: '', relays: [], secret: '' } as NWCConfig;
  }

  return { ...res, pubkey: res.pubkey.toLowerCase(), relays };
};

export const isValidNWCUri = (uri: string) => decodeNWCUri(uri).pubkey.length > 0;

// For a NEW wallet connection: valid, and every relay is wss:// (ws:// only to this machine).
// Existing wallets are not re-checked, so nobody's connected wallet stops working.
export const isSecureNWCUri = (uri: string) => {
  const config = decodeNWCUri(uri);
  return config.pubkey.length > 0 && config.relays.every(isSocketServerUrl);
};

export const sendNWCInfoEvent = async (nwcConfig: NWCConfig) => {
  const handleNWCInfo = (e: MessageEvent<{ type: string, event: Event }>) => {
    if (e.data.type !== 'NWC_INFO_RESPONSE') return;

    relayWorker.removeEventListener('message', handleNWCInfo);
    logInfo('GOT EVENT: ', e);
  };

  relayWorker.addEventListener('message', handleNWCInfo);

  relayWorker.postMessage({ type: 'NWC_INFO', nwcData: { nwcConfig }})
};
