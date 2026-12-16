import { useIntl } from '@cookbook/solid-intl';
import { Component, createEffect, createSignal, onCleanup, Show, } from 'solid-js';

import { login as tLogin } from '../../translations';

import styles from './LoginModal.module.scss';
import { hookForDev } from '../../lib/devTools';
import { SimplePool } from '../../lib/nTools';
import * as nip46 from '../../lib/nip46/nip46';
import AdvancedSearchDialog from '../AdvancedSearch/AdvancedSearchDialog';
import { accountStore, doAfterLogin, setLoginType, setPublicKey, showCreateAccount, showLogin } from '../../stores/accountStore';
import { useAppContext } from '../../contexts/AppContext';
import { decodeNWCUri, isSecureNWCUri } from '../../lib/wallet';

import { useToastContext } from '../Toaster/Toaster';
import QrCode from '../QrCode/QrCode';
import { generateAppKeys, generateClientConnectionUrl, getAppSK, storeBunker } from '../../lib/PrimalNip46';
import { logWarning } from '../../lib/logger';
import { useSettingsContext } from '../../contexts/SettingsContext';

import { addNWC, connectToNWCWallet } from '../../pages/Settings/NostrWalletConnect';
import { primalRemoteWalletLabel } from '../../constants';

export const BUNKER_RESPONSE_TIMEOUT = 8_000;

const GetStartedModal: Component<{
  id?: string,
  open?: boolean,
  onAbort?: () => void,
}> = (props) => {

  const intl = useIntl();
  const toaster = useToastContext();
  const settings = useSettingsContext();

  const [clientUrl, setClientUrl] = createSignal('');

  let bunkerInput: HTMLInputElement | undefined;


  const onAbort = () => {
    props.onAbort && props.onAbort();
  }

  const app = useAppContext();

  let pool: SimplePool | undefined;

  // The pending QR (nostrconnect) handshake. Closing the modal must end it: otherwise anyone who saw
  // the QR code could still log this browser into their own account minutes later.
  let handshake: AbortController | undefined;
  let handshakeId = 0;

  const stopHandshake = () => {
    handshake?.abort();
    handshake = undefined;
    handshakeId++;
  };

  createEffect(() => {
    if (!props.open) {
      stopHandshake();
    }
  });

  onCleanup(stopHandshake);

  const offerWallet = (nwc: string) => {
    const config = decodeNWCUri(nwc);

    // Only offer a well-formed wallet connection that uses encrypted (wss://) relays.
    if (!isSecureNWCUri(nwc) || config.relays.length === 0) return;

    app?.actions.openConfirmModal({
      title: 'Use wallet from your signer?',
      description: `Your signer offered a wallet connection (relay ${config.relays.join(', ')}). Connect it to Primal?`,
      confirmLabel: 'Connect wallet',
      abortLabel: 'Not now',
      onConfirm: () => {
        addNWC(primalRemoteWalletLabel, nwc);
        connectToNWCWallet(primalRemoteWalletLabel, nwc);
        app?.actions.closeConfirmModal();
      },
      onAbort: () => app?.actions.closeConfirmModal(),
    });
  };

  createEffect(() => {
    if (!props.open) return;

    setupSigner();
    setTimeout(() => {
      bunkerInput?.focus();
    }, 100);
  });

  const setupSigner = async () => {
    // One handshake per open: a new one replaces (and cancels) any earlier one.
    stopHandshake();

    const controller = new AbortController();
    const id = handshakeId;
    handshake = controller;

    // Still the handshake the user is looking at, and nobody logged in meanwhile.
    const isCurrent = () =>
      id === handshakeId && !controller.signal.aborted && props.open && !accountStore.publicKey;

    let signer: nip46.BunkerSigner | undefined;

    try {
      // A fresh client key and secret for each QR code (never while a remote-signer session is
      // in use: that session relies on the current key).
      generateAppKeys({ reset: accountStore.loginType !== 'nip46' });
      const cUrl = generateClientConnectionUrl();

      if (cUrl.length === 0) return;

      setClientUrl(cUrl);

      const sec = getAppSK();

      if (!sec) return;

      let offeredNWC: string | undefined;

      pool = new SimplePool();
      signer = await nip46.BunkerSigner.fromURI(sec, cUrl, {
        pool,
        signal: controller.signal,
        setNWC: (n) => offeredNWC = n,
      });

      const pk = await signer.getPublicKey();

      if (!isCurrent()) {
        signer.close();
        return;
      }

      storeBunker(signer);
      localStorage.removeItem('clientConnectionUrl');

      setLoginType('nip46');
      setPublicKey(pk);
      doAfterLogin(pk);

      // A wallet is only connected when the user agrees to it.
      if (offeredNWC) offerWallet(offeredNWC);

      props.onAbort && props.onAbort();
    } catch (reason: any) {
      try { signer?.close(); } catch (e) { /* not open */ }

      // The code expired while the modal is still open: show a new one.
      if (`${reason?.message || reason}`.startsWith('Connection timed out') && isCurrent()) {
        setupSigner();
        return;
      }

      logWarning('Failed to setup signer: ', reason)
    }
  }

  return (
    <AdvancedSearchDialog
      open={props.open}
      setOpen={(isOpen: boolean) => !isOpen && props.onAbort && props.onAbort()}
      title={
        <div class={styles.gstitle}>
          {intl.formatMessage(tLogin.title)}
        </div>
      }
      triggerClass={styles.hidden}
      noPadding={true}
    >
      <div id={props.id} class={styles.gsModal}>
        <div class={styles.getStartedDialog}>
          <div class={`${styles.img} ${['sunset', 'midnight'].includes(settings?.theme || '') ? styles.ssDark : styles.ssLight}`}></div>
          <div class={styles.simpleDesc}>
            <div class={styles.loginExplain}>
              The simplest way to login:
            </div>
            <div class={styles.loginList}>
              <div class={styles.loginListItem}>
                <div class={styles.number}>1</div>
                <div class={styles.itemLabel}>
                  Open your Primal mobile app
                </div>
              </div>

              <div class={styles.loginListItem}>
                <div class={styles.number}>2</div>
                <div class={styles.itemLabel}>
                  Select “Remote Login” from the side menu
                </div>
              </div>

              <div class={styles.loginListItem}>
                <div class={styles.number}>3</div>
                <div class={styles.itemLabel}>
                  Scan the code below:
                </div>
              </div>
            </div>

            <div class={styles.qrCode}
              onClick={() => {
                navigator.clipboard.writeText(clientUrl());
                toaster?.sendSuccess('Copied nostr connect uri')
              }}
            >
              <Show when={clientUrl().length > 0}>
                <div class={styles.actualQr}>
                  <QrCode
                    data={clientUrl()}
                    width={200}
                    height={200}
                    ecl="H"
                  />
                </div>
              </Show>
            </div>

            <div class={styles.footer}>
              <div class={styles.newToPrimal}>
                <div>New to Primal?</div>
                <button onClick={() => {
                props.onAbort && props.onAbort();
                showCreateAccount();
              }}>Create account</button>
              </div>

              <button onClick={() => {
                props.onAbort && props.onAbort();
                showLogin();
              }}>Advanced login options</button>
            </div>
          </div>
        </div>
      </div>
    </AdvancedSearchDialog>
  );
}

export default hookForDev(GetStartedModal);
