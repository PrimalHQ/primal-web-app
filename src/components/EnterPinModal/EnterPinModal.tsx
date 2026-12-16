import { useIntl } from '@cookbook/solid-intl';
import { Component, createEffect, createSignal } from 'solid-js';
import { useToastContext } from '../Toaster/Toaster';

import { nip19 } from '../../lib/nTools';

import { pin as tPin, actions as tActions } from '../../translations';

import styles from './EnterPinModal.module.scss';
import { hookForDev } from '../../lib/devTools';
import ButtonPrimary from '../Buttons/ButtonPrimary';
import TextInput from '../TextInput/TextInput';
import { unlockWithPin } from '../../lib/PrimalNostr';
import { logError } from '../../lib/logger';
import ButtonSecondary from '../Buttons/ButtonSecondary';
import AdvancedSearchDialog from '../AdvancedSearch/AdvancedSearchDialog';

const EnterPinModal: Component<{
  id?: string,
  open?: boolean,
  valueToDecrypt?: string,
  onSuccess?: (decryptedValue: string) => void,
  onAbort?: () => void,
  onForgot?: () => void,
}> = (props) => {

  const intl = useIntl();
  const toast = useToastContext();

  let pinInput: HTMLInputElement | undefined;

  const [pin, setPin] = createSignal('');

  const onConfirm = async() => {
    if (!isValidPin()) return;

    // Unlocks the key for this session (only the derived key is kept, not the PIN). A key stored
    // in the old format is upgraded to the current one on the way.
    const enc = await unlockWithPin(pin(), props.valueToDecrypt || '');

    // Don't keep the PIN around in the input either.
    setPin('');
    if (pinInput) pinInput.value = '';

    try {
      const decoded = nip19.decode(enc);

      if (decoded.type !== 'nsec' || !decoded.data) {
        throw('invalid-nsec-decoded');
      }

      // Execute callback
      props.onSuccess && props.onSuccess(enc);
    } catch(e) {
      logError('Failed to decode nsec: ', e);
      toast?.sendWarning('PIN is incorrect');
    }

  };

  createEffect(() => {
    if (props.open) {
      setTimeout(() => pinInput?.focus(), 200);
    }
  });

  const isValidPin = () => {
    return pin().length > 3;
  }

  const onKeyUp = (e: KeyboardEvent) => {
    if (e.code === 'Enter' && isValidPin()) {
      onConfirm();
    }
  };

  return (
    <AdvancedSearchDialog
      open={props.open}
      setOpen={(isOpen: boolean) => !isOpen && props.onAbort && props.onAbort()}
      title={
        <div class={styles.title}>
          {intl.formatMessage(tPin.enterTitle)}
        </div>
      }
      triggerClass={styles.hidden}
    >
      <div id={props.id} class={styles.modal}>
        <div class={styles.description}>
          {intl.formatMessage(tPin.enter)}
        </div>
        <div class={styles.inputs}>
          <TextInput
            type="password"
            ref={pinInput}
            value={pin()}
            onKeyUp={onKeyUp}
            onChange={(val: string) => setPin(val)}
            validationState={pin().length === 0 || isValidPin() ? 'valid' : 'invalid'}
            errorMessage={intl.formatMessage(tPin.invalidRePin)}
          />
        </div>
        <div class={styles.actions}>
          <ButtonPrimary
            onClick={onConfirm}
            disabled={!isValidPin()}
          >
            {intl.formatMessage(tActions.login)}
          </ButtonPrimary>

          <ButtonSecondary
            onClick={props.onForgot}
          >
            {intl.formatMessage(tActions.forgotPin)}
          </ButtonSecondary>
        </div>
      </div>
    </AdvancedSearchDialog>
  );
}

export default hookForDev(EnterPinModal);
