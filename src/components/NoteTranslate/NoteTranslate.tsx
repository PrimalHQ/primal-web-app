import { Component, Show, createSignal, onMount } from 'solid-js';
import { useIntl } from '@cookbook/solid-intl';

import { useSettingsContext } from '../../contexts/SettingsContext';
import { translateNote, isSupported, TranslationResult } from '../../lib/noteTranslation';
import { noteTranslation as t } from '../../translations';

import styles from './NoteTranslate.module.scss';

const NoteTranslate: Component<{ content: string }> = (props) => {

  const intl = useIntl();
  const settings = useSettingsContext();

  const [result, setResult] = createSignal<TranslationResult | undefined>();
  const [busy, setBusy] = createSignal(false);
  const [supported, setSupported] = createSignal(false);

  onMount(() => setSupported(isSupported()));

  const target = () => settings?.locale || 'en-us';

  const doTranslate = async () => {
    if (busy() || result()) return;
    setBusy(true);

    const res = await translateNote(props.content, target());
    setResult(res);
    setBusy(false);
  };

  const reset = () => setResult(undefined);

  const label = () => {
    const r = result();
    if (!r) return t.translate;
    if (r.status === 'same-language') return t.sameLanguage;
    if (r.status === 'unsupported') return t.unsupported;
    if (r.status === 'unavailable') return t.unavailable;
    if (r.status === 'error') return t.error;
    return t.showOriginal;
  };

  return (
    <Show when={supported() && props.content.length > 0}>
      <div class={styles.wrapper}>
        <Show
          when={result()?.status === 'ok' && result()?.text}
          fallback={
            <button
              class={styles.action}
              disabled={busy() || (result() !== undefined && result()?.status !== 'ok')}
              onClick={doTranslate}
            >
              <Show when={!busy()} fallback={t.working}>
                {label()}
              </Show>
            </button>
          }
        >
          <div class={styles.result}>
            <div class={styles.text}>{result()?.text}</div>
            <button class={styles.action} onClick={reset}>{t.showOriginal}</button>
          </div>
        </Show>
      </div>
    </Show>
  );
};

export default NoteTranslate;
