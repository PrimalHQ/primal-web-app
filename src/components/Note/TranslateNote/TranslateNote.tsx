import { Component, createSignal, Show } from 'solid-js';
import { PrimalNote } from '../../../types/primal';
import {
  getTranslationConfig,
  shouldOfferTranslation,
  translateNoteText,
} from '../../../lib/noteTranslation';

import styles from './TranslateNote.module.scss';

// Inline "Translate post" action (issue #133). Translation runs on-device
// when the browser supports it, otherwise through a LibreTranslate
// endpoint the user configured themselves — see lib/noteTranslation.ts.
const TranslateNote: Component<{ note: PrimalNote }> = (props) => {
  const [translated, setTranslated] = createSignal<string | undefined>();
  const [showOriginal, setShowOriginal] = createSignal(false);
  const [loading, setLoading] = createSignal(false);
  const [error, setError] = createSignal<string | undefined>();

  const content = () => props.note.post.content;

  const onTranslate = async () => {
    if (translated()) {
      setShowOriginal(!showOriginal());
      return;
    }
    setLoading(true);
    setError(undefined);
    try {
      const result = await translateNoteText(content(), getTranslationConfig());
      setTranslated(result);
      setShowOriginal(false);
    } catch (e) {
      // Fail closed: keep the original note visible, surface the reason.
      setError(e instanceof Error ? e.message : 'Translation failed');
    } finally {
      setLoading(false);
    }
  };

  return (
    <Show when={shouldOfferTranslation(content())}>
      <div class={styles.translateNote}>
        <button
          type="button"
          class={styles.translateButton}
          disabled={loading()}
          onClick={onTranslate}
        >
          {loading()
            ? 'Translating…'
            : translated() && !showOriginal()
              ? 'Show original'
              : 'Translate post'}
        </button>
        <Show when={translated() && !showOriginal()}>
          <div class={styles.translatedText}>{translated()}</div>
        </Show>
        <Show when={error()}>
          <div class={styles.translateError}>{error()}</div>
        </Show>
      </div>
    </Show>
  );
};

export default TranslateNote;
