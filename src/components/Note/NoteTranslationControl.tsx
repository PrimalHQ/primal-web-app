import { Accessor, Component, createEffect, createMemo, createSignal, on, onCleanup, Show } from 'solid-js';
import { useIntl } from '@cookbook/solid-intl';
import { noteTranslation as t } from '../../translations';
import { PrimalNote } from '../../types/primal';
import {
  formatLanguageName,
  hasTranslatableText,
  translateNoteContent,
} from '../../lib/noteTranslator';

import styles from './NoteTranslationControl.module.scss';

export function createNoteTranslation(note: Accessor<PrimalNote>) {
  const [translatedText, setTranslatedText] = createSignal<string | null>(null);
  const [sourceLanguage, setSourceLanguage] = createSignal<string | undefined>(undefined);
  const [isTranslated, setIsTranslated] = createSignal(false);
  const [isLoading, setIsLoading] = createSignal(false);
  const [error, setError] = createSignal<string | null>(null);

  let activeController: AbortController | null = null;

  const cancelInFlight = () => {
    if (activeController) {
      activeController.abort();
      activeController = null;
    }
  };

  onCleanup(cancelInFlight);

  createEffect(
    on(
      () => note().post?.id || note().id,
      () => {
        cancelInFlight();
        setTranslatedText(null);
        setSourceLanguage(undefined);
        setIsTranslated(false);
        setIsLoading(false);
        setError(null);
      },
      { defer: true },
    ),
  );

  const displayedNote = createMemo<PrimalNote>(() => {
    const current = note();
    const translated = translatedText();
    if (!isTranslated() || !translated) return current;
    return {
      ...current,
      content: translated,
    };
  });

  const translate = async () => {
    const current = note();
    const content = current.content || '';
    if (!hasTranslatableText(content) || isLoading()) return;

    if (translatedText()) {
      setError(null);
      setIsTranslated(true);
      return;
    }

    cancelInFlight();
    const controller = new AbortController();
    activeController = controller;
    const targetNoteId = current.post?.id || current.id;

    setIsLoading(true);
    setError(null);

    try {
      const result = await translateNoteContent(content, {
        noteId: targetNoteId,
        signal: controller.signal,
      });

      if (controller.signal.aborted || (note().post?.id || note().id) !== targetNoteId) {
        return;
      }

      setTranslatedText(result.translatedText);
      setSourceLanguage(result.sourceLanguage);
      setIsTranslated(true);
    } catch (err) {
      if (controller.signal.aborted) return;
      setError(err instanceof Error ? err.message : 'Translation failed');
    } finally {
      if (activeController === controller) {
        activeController = null;
        setIsLoading(false);
      }
    }
  };

  const showOriginal = () => {
    setIsTranslated(false);
    setError(null);
  };

  return {
    displayedNote,
    isTranslated,
    isLoading,
    sourceLanguage,
    error,
    translate,
    showOriginal,
  };
}

export type NoteTranslationControlProps = {
  content: string;
  isTranslated: boolean;
  isLoading: boolean;
  sourceLanguage?: string;
  error?: string | null;
  onTranslate: () => void;
  onShowOriginal: () => void;
};

const NoteTranslationControl: Component<NoteTranslationControlProps> = (props) => {
  const intl = useIntl();

  const stopAndRun = (fn: () => void) => (e: MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    fn();
  };

  return (
    <Show when={hasTranslatableText(props.content)}>
      <div
        class={styles.translationBar}
        onClick={(e) => e.stopPropagation()}
      >
        <Show when={props.isLoading}>
          <button
            type="button"
            class={styles.translateButton}
            disabled
          >
            {intl.formatMessage(t.translating)}
          </button>
        </Show>

        <Show when={!props.isLoading && props.isTranslated}>
          <span class={styles.metaText}>
            {props.sourceLanguage
              ? intl.formatMessage(t.translatedFrom, {
                  language: formatLanguageName(props.sourceLanguage),
                })
              : intl.formatMessage(t.translated)}
          </span>
          <span class={styles.metaText}>·</span>
          <button
            type="button"
            class={styles.translateButton}
            onClick={stopAndRun(props.onShowOriginal)}
          >
            {intl.formatMessage(t.showOriginal)}
          </button>
        </Show>

        <Show when={!props.isLoading && !props.isTranslated && !props.error}>
          <button
            type="button"
            class={styles.translateButton}
            onClick={stopAndRun(props.onTranslate)}
          >
            {intl.formatMessage(t.translatePost)}
          </button>
        </Show>

        <Show when={!props.isLoading && !props.isTranslated && !!props.error}>
          <span class={styles.errorText}>
            {intl.formatMessage(t.failed)}
          </span>
          <span class={styles.metaText}>·</span>
          <button
            type="button"
            class={styles.translateButton}
            onClick={stopAndRun(props.onTranslate)}
          >
            {intl.formatMessage(t.retry)}
          </button>
        </Show>
      </div>
    </Show>
  );
};

export default NoteTranslationControl;
