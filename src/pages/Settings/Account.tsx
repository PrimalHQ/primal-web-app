import { Component, createSignal, onCleanup, Show } from 'solid-js';
import styles from './Settings.module.scss';

import { useIntl } from '@cookbook/solid-intl';
import { settings as t, actions as tActions } from '../../translations';
import PageCaption from '../../components/PageCaption/PageCaption';
import { A } from '@solidjs/router';
import PageTitle from '../../components/PageTitle/PageTitle';
import Avatar from '../../components/Avatar/Avatar';
import { hexToNpub } from '../../lib/keys';
import { accountStore } from '../../stores/accountStore';
import { readSecFromStorage } from '../../lib/localStore';
import { pinEncodePrefix } from '../../constants';
import EnterPinModal from '../../components/EnterPinModal/EnterPinModal';

const Account: Component = () => {

  const intl = useIntl();

  const [isCoppied, setIsCoppied] = createSignal('');

  const onCopy = (text: string) => {
    navigator.clipboard.writeText(text);
    setIsCoppied(text);

    setTimeout(() => setIsCoppied(''), 2_000);
  };

  // The private key isn't kept in memory. A key stored without a PIN is read from storage; a
  // PIN-protected one asks for the PIN each time, and is kept only while this page is open.
  const [revealedSec, setRevealedSec] = createSignal<string>();
  const [pinRequest, setPinRequest] = createSignal<{ cipher: string, then: (nsec: string) => void }>();

  onCleanup(() => setRevealedSec(undefined));

  const withPrivateKey = (then: (nsec: string) => void) => {
    const revealed = revealedSec();
    if (revealed) return then(revealed);

    const stored = readSecFromStorage();
    if (!stored) return;

    if (!stored.startsWith(pinEncodePrefix)) {
      setRevealedSec(stored);
      return then(stored);
    }

    setPinRequest({ cipher: stored, then });
  };

  const onCopyPrivateKey = () => withPrivateKey((nsec) => {
    onCopy(nsec);
    setIsCoppied('privkey');
    setTimeout(() => setIsCoppied(''), 2_000);
  });

  return (
    <div>
      <PageTitle title={`${intl.formatMessage(t.account.title)} ${intl.formatMessage(t.title)}`} />

      <PageCaption>
        <A href='/settings' >{intl.formatMessage(t.index.title)}</A>:&nbsp;
        <div>{intl.formatMessage(t.account.title)}</div>
      </PageCaption>

      <div class={styles.settingsContent}>
        <div class={styles.securityWarning}>
          <div class={styles.securityIcon}></div>
          <div class={styles.securityMessage}>
            {intl.formatMessage(t.account.description, {
              link: <a href="https://getalby.com" target='_blank'>Alby</a>,
            })}
          </div>
        </div>

        <div class={styles.settingsAccountCaption}>
          <div class={styles.caption}>
            {intl.formatMessage(t.account.pubkey)}
          </div>
          <button
            class={styles.copy}
            onClick={() => onCopy(hexToNpub(accountStore.publicKey) || '')}
          >
            <Show when={isCoppied() === hexToNpub(accountStore.publicKey)}>
              <div class={styles.checkIcon}></div>
            </Show>
            {intl.formatMessage(tActions.copyPubkey)}
          </button>
        </div>

        <div class={styles.settingsKeyArea}>
          <Avatar
            src={accountStore.activeUser?.picture}
            size="vs"
          />
          <div class={styles.key}>
            {hexToNpub(accountStore.publicKey)}
          </div>
        </div>

        <div class={styles.settingsDescription}>
          {intl.formatMessage(t.account.pubkeyDesc)}
        </div>


        <div class={styles.settingsAccountCaption}>
          <div class={styles.caption}>
            {intl.formatMessage(t.account.privkey)}
          </div>
          <button
            class={styles.copy}
            onClick={onCopyPrivateKey}
          >
            <Show when={isCoppied() === 'privkey'}>
              <div class={styles.checkIcon}></div>
            </Show>
            {intl.formatMessage(tActions.copyPrivkey)}
          </button>
        </div>

        <div class={styles.settingsKeyArea}>
          <div class={styles.icon}>
            <div class={styles.keyIcon}></div>
          </div>
          <input
            class={styles.key}
            value={revealedSec() || ''}
            placeholder='••••••••••••••••••••••••••••••••'
            readOnly={true}
            type="password"
            onFocus={() => withPrivateKey(() => {})}
          />
        </div>

        <div class={styles.settingsDescription}>
          {intl.formatMessage(t.account.privkeyDesc)}
        </div>
      </div>

      <EnterPinModal
        open={!!pinRequest()}
        valueToDecrypt={pinRequest()?.cipher}
        onSuccess={(nsec: string) => {
          const request = pinRequest();
          setPinRequest(undefined);
          setRevealedSec(nsec);
          request?.then(nsec);
        }}
        onAbort={() => setPinRequest(undefined)}
      />

    </div>
  )
}

export default Account;
