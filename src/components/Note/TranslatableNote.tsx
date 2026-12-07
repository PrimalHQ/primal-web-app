import { useIntl } from '@cookbook/solid-intl';
import { batch, Component, createEffect, createSignal, on, onCleanup, Show } from 'solid-js';
import { useSettingsContext } from '../../contexts/SettingsContext';
import { hasTranslatableText, NoteTranslation, supportsOnDeviceTranslation, translateNote } from '../../lib/translation';
import { noteTranslation as t } from '../../translations';
import ParsedNote, { ParsedNoteProps } from '../ParsedNote/ParsedNote';
import styles from './TranslatableNote.module.scss';

const TranslatableNote: Component<ParsedNoteProps> = (props) => {
  const intl = useIntl();
  const settings = useSettingsContext();
  const [translation, setTranslation] = createSignal<NoteTranslation>();
  const [showTranslation, setShowTranslation] = createSignal(false);
  const [loading, setLoading] = createSignal(false);
  const [failed, setFailed] = createSignal(false);
  let request: AbortController | undefined;

  const reset = () => {
    request?.abort();
    request = undefined;
    batch(() => {
      setTranslation(undefined);
      setShowTranslation(false);
      setLoading(false);
      setFailed(false);
    });
  };

  createEffect(on([
    () => props.note.noteId,
    () => props.note.content,
    () => settings?.noteTranslation.endpoint,
    () => settings?.noteTranslation.targetLanguage,
  ], reset));
  onCleanup(() => request?.abort());

  const toggleTranslation = async () => {
    if (loading() || !settings) return;
    if (translation()) {
      setShowTranslation(value => !value);
      return;
    }

    const controller = new AbortController();
    request = controller;
    setLoading(true);
    setFailed(false);

    try {
      const result = await translateNote(props.note.content, settings.noteTranslation, controller.signal);
      if (request !== controller) return;
      setTranslation(result);
      setShowTranslation(true);
    } catch {
      if (request === controller && !controller.signal.aborted) setFailed(true);
    } finally {
      if (request === controller) {
        request = undefined;
        setLoading(false);
      }
    }
  };

  return (
    <>
      <Show
        keyed
        when={showTranslation() ? translation()?.text : undefined}
        fallback={<ParsedNote {...props} />}
      >
        {text => <ParsedNote {...props} note={{ ...props.note, content: text }} />}
      </Show>
      <Show when={hasTranslatableText(props.note.content)}>
        <div class={styles.translation} onClick={event => event.stopPropagation()} aria-busy={loading()}>
          <Show
            when={supportsOnDeviceTranslation() || settings?.noteTranslation.endpoint}
            fallback={
              <a href="/settings/appearance" title={intl.formatMessage(t.configure)}>
                {intl.formatMessage(t.translate)}
              </a>
            }
          >
            <button type="button" disabled={loading()} onClick={toggleTranslation}>
              {intl.formatMessage(loading() ? t.loading : translation() ? showTranslation() ? t.showOriginal : t.showTranslation : t.translate)}
            </button>
          </Show>
          <span role="status" aria-live="polite">
            <Show when={showTranslation() && translation()?.sourceLanguage}>
              {intl.formatMessage(t.sourceLanguage, { language: translation()?.sourceLanguage })}
            </Show>
          </span>
          <Show when={failed()}>
            <span class={styles.error} role="alert">
              {intl.formatMessage(t.failed)}{' '}
              <a href="/settings/appearance">{intl.formatMessage(t.configure)}</a>
            </span>
          </Show>
        </div>
      </Show>
    </>
  );
};

export default TranslatableNote;
