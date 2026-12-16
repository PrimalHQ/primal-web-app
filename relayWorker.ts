import { Kind } from './src/constants';
import { SimplePool } from './src/lib/nTools';
import { NWCConfig } from './src/lib/wallet';
import { NostrRelaySignedEvent } from './src/types/primal';

type WorkerMessageType = {
  type: string,
  eventData?: { event: NostrRelaySignedEvent, relays: string[], hintRelays?: string[] },
  relays?: string[],
  nwcData?: { event: NostrRelaySignedEvent, nwcConfig: NWCConfig },
  devMode?: boolean,
}

// Set from the INIT message: workers can't read localStorage, so the app
// tells the worker whether developer mode is on. Logs stay silent otherwise.
let devMode = false;

const logWarning = (...rest: any[]) => {
  if (devMode) console.warn(...rest);
};

// @ts-ignore
let relayPool: SimplePool | undefined;

// TODO: MAKE THIS A GLOBAL WORKER THAT HANDLES RELAY POOLS
self.addEventListener('message', (e: MessageEvent<WorkerMessageType>) => {
  const { type, eventData, relays, nwcData } = e.data;

  if (type === 'INIT') {
    devMode = e.data.devMode === true;
  }

  if (type === 'INIT' || !relayPool) {
    // @ts-ignore
    relayPool = new SimplePool({ enablePing: false, enableReconnect: true });
  }

  if (type === 'OPEN_RELAYS' && relays) {
    for (let i=0; i < relays.length; i++) {
      const url = relays[i];
      try {
        relayPool.ensureRelay(url)
          .then(r => self.postMessage({ type: 'RELAY_OPENED', relay: r.url }))
          .catch(e => logWarning('Failed to open relay: ', url, e));
      } catch (e) {
        logWarning('Failed to open relay: ', url, e);
      }
    }
  }

  if (type === 'CLOSE_RELAYS' && relays) {
    relayPool.close(relays);
    self.postMessage('RELAYS_CLOSED');
  }

  if (type === 'SEND_NWC' && nwcData) {
    const { event, nwcConfig: { relays, pubkey, secret } } = nwcData;

    const subInfo = relayPool.subscribe(
      relays,
      {
        kinds: [Kind.WalletInfo, Kind.WalletResponse],
        authors: [pubkey],
      },
      {
        onevent: (eInfo) => {
          if (!relayPool) {
            subInfo.close();
            return;
          }

          if (eInfo.kind === Kind.WalletInfo && eInfo.content.split(' ').includes('pay_invoice')) {
            relayPool.publish(relays, event);
            return;
          }

          if (eInfo.kind === Kind.WalletResponse) {
            if (!eInfo.tags.find(t => t[0] === 'e' && t[1] === event.id)) return;

            subInfo.close();
            self.postMessage({
              type: 'NWC_RESPONSE',
              secret,
              pubkey,
              event: eInfo,
            })
          }
        }
      }
    )

  }

  if (type === 'NWC_INFO' && nwcData) {
    const {  nwcConfig: { relays, pubkey, } } = nwcData;

    const sub = relayPool.subscribe(
      relays,
      {
        kinds: [Kind.WalletInfo],
        authors: [pubkey],
      },
      {
        onevent: (e) => {
          self.postMessage({ type: 'NWC_INFO_RESPONSE', event: e });
        },
        oneose: () => {
          sub.close();
        }
      }
    )
  }

  if (type === 'SEND_EVENT' && eventData) {
    const { event, relays, hintRelays } = eventData;
    self.postMessage({ type: 'ENQUE_EVENT', event });

    // Hint relays are named by other people's events: publish to them once, through a separate pool
    // without reconnects, and close it afterwards, so they never join the long-lived pool.
    if (hintRelays && hintRelays.length > 0) {
      // @ts-ignore
      const hintPool = new SimplePool({ enablePing: false, enableReconnect: false });
      const closeHints = () => {
        try { hintPool.close(hintRelays); } catch (e) { /* already closed */ }
      };
      const timer = setTimeout(closeHints, 10_000);

      Promise.allSettled(hintPool.publish(hintRelays, event)).finally(() => {
        clearTimeout(timer);
        closeHints();
      });
    }

    const unsub = relayPool.subscribe(
      relays,
      {
        kinds: [event.kind],
        authors: [event.pubkey],
      },
      {
        onevent: (e) => {
          unsub.close();
        }
      }
    )

    Promise.any(relayPool.publish(relays, event)).then(() => {
      self.postMessage({ type: 'EVENT_SENT', event });
      self.postMessage({ type: 'DEQUE_EVENT', event });
    }).catch(reason => {
      if (reason instanceof AggregateError) {
        logWarning('Failed to publish the event: ', reason);

        const shouldRetry = reason.errors.some(e => e.message.startsWith('rate-limited:') || e.message.startsWith('error:'));

        if (shouldRetry) {
          self.postMessage({ type: 'EVENT_NOT_SENT', success: false, event, reason: reason.errors[0].message || '' });
          return;
        }

        self.postMessage({ type: 'EVENT_SENT', event });
        self.postMessage({ type: 'DEQUE_EVENT', event });
        return;
      }

      self.postMessage({ type: 'EVENT_NOT_SENT', success: false, event, reason });
    })
  }
});
