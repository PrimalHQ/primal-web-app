import { Component, createEffect, createSignal, Show } from 'solid-js';
import { translateNoteText, browserLanguage } from '../../../lib/noteTranslation';

import styles from './TranslateNote.module.scss';

const TranslateNote: Component<{ text: string }> = (props) => {
  const [translated, setTranslated] = createSignal<string | undefined>(undefined);
  const [showOriginal, setShowOriginal] = createSignal(false);
  const [isTranslating, setIsTranslating] = createSignal(false);
  const [hasError, setHasError] = createSignal(false);

  // Reset when the note text changes (e.g. list recycling).
  createEffect(() => {
    props.text;
    setTranslated(undefined);
    setShowOriginal(false);
    setHasError(false);
  });

  const toggle = async (event: MouseEvent) => {
    event.preventDefault();
    event.stopPropagation();

    if (translated()) {
      setShowOriginal((value) => !value);
      return;
    }

    if (isTranslating()) return;

    setIsTranslating(true);
    setHasError(false);

    try {
      const result = await translateNoteText(props.text, browserLanguage());
      setTranslated(result);
      setShowOriginal(false);
    } catch (error) {
      console.warn('Note translation failed', error);
      setHasError(true);
    } finally {
      setIsTranslating(false);
    }
  };

  return (
    <div class={styles.translateNote}>
      <button
        type="button"
        class={styles.translateButton}
        disabled={isTranslating()}
        onClick={toggle}
      >
        {isTranslating()
          ? 'Translating…'
          : translated() && !showOriginal()
            ? 'Show original'
            : 'Translate post'}
      </button>
      <Show when={translated() && !showOriginal()}>
        <div class={styles.translatedText}>{translated()}</div>
      </Show>
      <Show when={hasError()}>
        <div class={styles.translateError}>
          Translation unavailable. Your text was not sent anywhere by default.
        </div>
      </Show>
    </div>
  );
};

export default TranslateNote;
