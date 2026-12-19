import { Component, JSX, Show, createSignal, onCleanup, onMount } from 'solid-js';
import { useIntl } from '@cookbook/solid-intl';
import { PrimalNote } from '../../types/primal';
import { translation as t } from '../../translations';
import {
  TranslationResult,
  hasTranslatableNoteText,
  isTranslationConfigured,
  translateNoteContent,
  translationSettingsChanged,
} from '../../lib/translation';
import styles from './NoteTranslation.module.scss';

type NoteTranslationProps = {
  note: PrimalNote,
  children: (note: PrimalNote, translated: boolean, direction?: 'auto' | 'rtl') => JSX.Element,
  primary?: boolean,
};

const translationDirection = (language: string) => {
  try {
    const script = new Intl.Locale(language).maximize().script || '';
    if (/^(Arab|Hebr|Syrc|Thaa|Nkoo|Adlm|Rohg|Samr|Mand|Mend)$/.test(script)) return 'rtl';
  }
  catch {
    // Custom providers may use language codes that Intl does not recognize.
  }
  return 'auto';
};

const NoteTranslation: Component<NoteTranslationProps> = (props) => {
  const [settingsRevision, setSettingsRevision] = createSignal(0);

  onMount(() => {
    const refresh = () => setSettingsRevision(revision => revision + 1);
    window.addEventListener(translationSettingsChanged, refresh);
    onCleanup(() => window.removeEventListener(translationSettingsChanged, refresh));
  });

  return (
    <Show when={JSON.stringify([props.note.id, props.note.content, settingsRevision()])} keyed>
      {(_noteKey) => <NoteTranslationSession {...props} />}
    </Show>
  );
};

const NoteTranslationSession: Component<NoteTranslationProps> = (props) => {

  const intl = useIntl();

  const [loading, setLoading] = createSignal(false);
  const [showTranslated, setShowTranslated] = createSignal(false);
  const [result, setResult] = createSignal<TranslationResult>();
  const [error, setError] = createSignal('');

  const translatable = () => hasTranslatableNoteText(props.note.content || '');

  const translatedNote = (translation: TranslationResult): PrimalNote => ({
    ...props.note,
    content: translation.translatedText,
  });

  const label = () => {
    if (loading()) return intl.formatMessage(t.translating);
    if (result() && showTranslated()) return intl.formatMessage(t.showOriginal);
    if (result()) return intl.formatMessage(t.showTranslation);

    return intl.formatMessage(t.translate);
  };

  const displayError = () => {
    const code = error();

    if (code === 'translation_endpoint_missing') {
      return intl.formatMessage(t.configureProvider);
    }

    if (code.startsWith('translation_request_failed')) {
      return intl.formatMessage(t.requestFailed);
    }

    return intl.formatMessage(t.genericError);
  };

  const onTranslate = async (event: MouseEvent) => {
    event.preventDefault();
    event.stopPropagation();

    if (result()) {
      setShowTranslated(show => !show);
      return;
    }

    if (!isTranslationConfigured()) {
      setError('translation_endpoint_missing');
      return;
    }

    setLoading(true);
    setError('');

    try {
      const translation = await translateNoteContent(props.note.content || '');
      setResult(translation);
      setShowTranslated(true);
    }
    catch (e) {
      const message = e instanceof Error ? e.message : 'translation_unknown_error';
      setError(message);
    }
    finally {
      setLoading(false);
    }
  };

  return (
    <>
      <Show when={showTranslated() && result()} keyed fallback={props.children(props.note, false)}>
        {translation => props.children(translatedNote(translation), true, translationDirection(translation.targetLanguage))}
      </Show>
      <Show when={translatable()}>
        <div class={`${styles.translation} ${props.primary ? styles.primary : ''}`}>
          <div class={styles.actions}>
            <button
              type="button"
              class={styles.button}
              disabled={loading()}
              onClick={onTranslate}
            >
              {label()}
            </button>

            <Show when={result()?.detectedLanguage && showTranslated()}>
              <span class={styles.meta}>
                {intl.formatMessage(t.detectedSource, { language: result()?.detectedLanguage })}
              </span>
            </Show>

            <Show when={result()?.fromCache && showTranslated()}>
              <span class={styles.meta}>
                {intl.formatMessage(t.fromCache)}
              </span>
            </Show>
          </div>

          <Show when={error()}>
            <div class={styles.error} role="status">
              {displayError()} <a href="/settings/translation" onClick={event => event.stopPropagation()}>
                {intl.formatMessage(t.settingsLink)}
              </a>
            </div>
          </Show>
        </div>
      </Show>
    </>
  );
};

export default NoteTranslation;
