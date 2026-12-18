import { Component, createSignal, Show } from 'solid-js';
import { useIntl } from '@cookbook/solid-intl';
import { PrimalNote } from '../../types/primal';
import ParsedNote, { ParsedNoteProps } from '../ParsedNote/ParsedNote';
import { actions as tActions, note as tNote } from '../../translations';
import { isTranslatableContent, translateText, TranslationResult } from '../../lib/translate';
import { hookForDev } from '../../lib/devTools';

import styles from './NoteTranslation.module.scss';

type NoteTranslationProps = ParsedNoteProps & {
  note: PrimalNote,
};

const NoteTranslation: Component<NoteTranslationProps> = (props) => {
  const intl = useIntl();

  const [translation, setTranslation] = createSignal<TranslationResult>();
  const [showOriginal, setShowOriginal] = createSignal(false);
  const [isTranslating, setIsTranslating] = createSignal(false);
  const [failed, setFailed] = createSignal(false);

  const translated = () => !!translation() && !translation()?.sameLanguage;
  const isShowingTranslation = () => translated() && !showOriginal();

  const translatedNote = (): PrimalNote => ({
    ...props.note,
    content: translation()?.text || '',
  });

  const doTranslate = async (e: MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();

    if (isTranslating()) {
      return;
    }

    setFailed(false);
    setIsTranslating(true);

    try {
      const result = await translateText(props.note.content);

      if (result.sameLanguage) {
        setTranslation(undefined);
      } else {
        setTranslation(result);
        setShowOriginal(false);
      }
    } catch (error) {
      setFailed(true);
    } finally {
      setIsTranslating(false);
    }
  };

  const toggleOriginal = (e: MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();

    setShowOriginal(v => !v);
  };

  return (
    <>
      <Show
        when={isShowingTranslation()}
        fallback={<ParsedNote {...props} />}
      >
        <ParsedNote {...props} note={translatedNote()} />
      </Show>

      <Show when={isTranslatableContent(props.note.content)}>
        <div class={styles.translationBar}>
          <Show
            when={translated()}
            fallback={
              <button
                class={styles.translateAction}
                disabled={isTranslating()}
                onClick={doTranslate}
              >
                {intl.formatMessage(isTranslating() ? tNote.translating : tActions.translatePost)}
              </button>
            }
          >
            <button class={styles.translateAction} onClick={toggleOriginal}>
              {intl.formatMessage(showOriginal() ? tActions.showTranslation : tActions.showOriginal)}
            </button>
          </Show>

          <Show when={failed()}>
            <span class={styles.translationError}>
              {intl.formatMessage(tNote.translateFailed)}
            </span>
          </Show>
        </div>
      </Show>
    </>
  );
};

export default hookForDev(NoteTranslation);
