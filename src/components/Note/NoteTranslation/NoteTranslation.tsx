import { Component, createSignal, JSX, onCleanup, onMount, Show } from 'solid-js';
import { useIntl } from '@cookbook/solid-intl';
import { A } from '@solidjs/router';
import { PrimalNote } from '../../../types/primal';
import { note as t } from '../../../translations';
import {
  getTranslationSettings,
  hasTranslatableText,
  languageDisplayName,
  translateNoteContent,
  TranslationError,
  TranslationResult,
  translationSettingsChanged,
} from '../../../lib/noteTranslation';

import styles from './NoteTranslation.module.scss';

export type NoteTranslationProps = {
  note: PrimalNote,
  children: (note: PrimalNote, translated: boolean) => JSX.Element,
  primary?: boolean,
};

const NoteTranslation: Component<NoteTranslationProps> = (props) => (
  <Show when={JSON.stringify([props.note.id, props.note.content])} keyed>
    {(_sessionKey) => <NoteTranslationSession {...props} />}
  </Show>
);

const NoteTranslationSession: Component<NoteTranslationProps> = (props) => {
  const intl = useIntl();

  const [loading, setLoading] = createSignal(false);
  const [showTranslated, setShowTranslated] = createSignal(false);
  const [result, setResult] = createSignal<TranslationResult>();
  const [error, setError] = createSignal<string>('');
  const [targetLanguage, setTargetLanguage] = createSignal(getTranslationSettings().targetLanguage);

  let requestId = 0;

  const content = () => props.note.content || '';
  const translatable = () => hasTranslatableText(content());

  const reset = () => {
    requestId += 1;
    setLoading(false);
    setShowTranslated(false);
    setResult(undefined);
    setError('');
    setTargetLanguage(getTranslationSettings().targetLanguage);
  };

  onMount(() => {
    window.addEventListener(translationSettingsChanged, reset);
  });

  onCleanup(() => {
    requestId += 1;
    window.removeEventListener(translationSettingsChanged, reset);
  });

  const translatedNote = (translation: TranslationResult): PrimalNote => ({
    ...props.note,
    content: translation.translatedText,
  });

  const label = () => {
    if (loading()) return intl.formatMessage(t.translation.translating);
    if (result()?.sameLanguage) return intl.formatMessage(t.translation.alreadyInLanguage);
    if (result() && showTranslated()) return intl.formatMessage(t.translation.showOriginal);
    if (result()) return intl.formatMessage(t.translation.showTranslation);

    return intl.formatMessage(t.translation.translateTo, {
      language: languageDisplayName(targetLanguage(), intl.locale),
    });
  };

  const detectedLabel = () => {
    const detected = result()?.detectedLanguage;
    if (!detected) return '';
    return intl.formatMessage(t.translation.translatedFrom, {
      language: languageDisplayName(detected, intl.locale),
    });
  };

  const onTranslate = async (event: MouseEvent) => {
    event.preventDefault();
    event.stopPropagation();

    if (loading()) return;

    if (result()) {
      if (result()?.sameLanguage) return;
      setShowTranslated(show => !show);
      return;
    }

    const id = ++requestId;
    const requestedContent = content();

    setLoading(true);
    setError('');

    try {
      const translation = await translateNoteContent(requestedContent);

      if (id !== requestId || requestedContent !== content()) return;

      setResult(translation);
      setShowTranslated(!translation.sameLanguage);
    }
    catch (e) {
      if (id !== requestId) return;

      const code = e instanceof TranslationError ? e.code : 'request_failed';

      if (code === 'no_provider') setError(intl.formatMessage(t.translation.noProvider));
      else if (code === 'quota_exceeded') setError(intl.formatMessage(t.translation.quotaExceeded));
      else setError(intl.formatMessage(t.translation.failed));
    }
    finally {
      if (id === requestId) setLoading(false);
    }
  };

  const showingTranslation = () => !!result() && showTranslated() && !result()?.sameLanguage;

  return (
    <>
      <Show
        when={showingTranslation() ? result() : undefined}
        keyed
        fallback={props.children(props.note, false)}
      >
        {(translation) => props.children(translatedNote(translation), true)}
      </Show>

      <Show when={translatable()}>
        <div class={`${styles.translation} ${props.primary ? styles.primary : ''}`}>
          <button
            type="button"
            class={styles.button}
            disabled={loading() || !!result()?.sameLanguage}
            aria-busy={loading()}
            onClick={onTranslate}
          >
            {label()}
          </button>

          <Show when={showingTranslation() && detectedLabel()}>
            <span class={styles.meta}>{detectedLabel()}</span>
          </Show>

          <Show when={error()}>
            <span class={styles.error} role="status">
              {error()}{' '}
              <A
                href="/settings/translation"
                class={styles.settingsLink}
                onClick={(event: MouseEvent) => event.stopPropagation()}
              >
                {intl.formatMessage(t.translation.settingsLink)}
              </A>
            </span>
          </Show>
        </div>
      </Show>
    </>
  );
};

export default NoteTranslation;
