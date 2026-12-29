import { Component, For, JSX, Show } from 'solid-js';
import { useIntl } from '@cookbook/solid-intl';

import { PrimalNote } from '../../../types/primal';
import ParsedNote from '../../ParsedNote/ParsedNote';
import { noteTranslate as t } from '../../../translations';
import {
  getTranslationSettings,
  languageDisplayName,
  resolveTargetLanguage,
  shouldOfferTranslation,
  TRANSLATION_LANGUAGE_OPTIONS,
} from '../../../lib/noteTranslation';
import {
  displayedTranslation,
  noteTranslationStore,
  toggleShowingOriginal,
  translateNote,
} from '../../../stores/noteTranslationStore';

import styles from './NoteTranslation.module.scss';

type ContentProps = {
  note: PrimalNote,
  shorten?: boolean,
  width?: number,
  margins?: number,
  footerSize?: 'xwide' | 'wide' | 'normal' | 'compact' | 'short' | 'mini',
  ignoreMedia?: boolean,
  noLightbox?: boolean,
  altEmbeds?: boolean,
  noLinks?: 'links' | 'text',
  veryShort?: boolean,
};

// Renders the note body. While a translation is being shown this swaps in the
// translated text (with every link/mention/hashtag already restored), otherwise
// it renders the original note untouched.
export const TranslatableNoteContent: Component<ContentProps> = (props) => {
  const translated = () => displayedTranslation(props.note.post.id);

  const render = (note: PrimalNote) => (
    <ParsedNote
      note={note}
      shorten={props.shorten}
      width={props.width}
      margins={props.margins}
      footerSize={props.footerSize}
      ignoreMedia={props.ignoreMedia}
      noLightbox={props.noLightbox}
      altEmbeds={props.altEmbeds}
      noLinks={props.noLinks}
      veryShort={props.veryShort}
    />
  );

  return (
    <Show when={translated()} keyed fallback={render(props.note)}>
      {(text: string) => render({ ...props.note, content: text })}
    </Show>
  );
};

// Inline translation controls shown right below a note's content.
const NoteTranslation: Component<{ note: PrimalNote }> = (props) => {
  const intl = useIntl();

  const noteId = () => props.note.post.id;
  const state = () => noteTranslationStore.items[noteId()];
  const offer = () => shouldOfferTranslation(props.note.content);

  const targetLanguage = () =>
    state()?.targetLanguage || resolveTargetLanguage(getTranslationSettings());

  const detectedName = () => languageDisplayName(state()?.detectedLanguage, intl.locale);

  const errorMessage = (code?: string) => {
    switch (code) {
      case 'NOTHING_TO_TRANSLATE':
        return intl.formatMessage(t.errorNothing);
      case 'NO_PROVIDER':
        return intl.formatMessage(t.errorNoProvider);
      case 'INVALID_ENDPOINT':
        return intl.formatMessage(t.errorInvalidEndpoint);
      case 'CORRUPTED':
        return intl.formatMessage(t.errorCorrupted);
      default:
        return intl.formatMessage(t.errorFailed);
    }
  };

  const onTranslate = (e: MouseEvent, sourceLanguage?: string) => {
    e.preventDefault();
    e.stopPropagation();
    translateNote(props.note, sourceLanguage || undefined);
  };

  const onToggle = (e: MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    toggleShowingOriginal(noteId());
  };

  const onSourceChange: JSX.EventHandlerUnion<HTMLSelectElement, Event> = (e) => {
    e.preventDefault();
    e.stopPropagation();
    translateNote(props.note, e.currentTarget.value || undefined);
  };

  return (
    <Show when={offer()}>
      <div
        class={styles.container}
        onClick={(e) => {
          // The note body navigates to the thread on click; controls must not.
          e.preventDefault();
          e.stopPropagation();
        }}
      >
        <Show when={!state()}>
          <button class={styles.action} type="button" onClick={(e) => onTranslate(e)}>
            {intl.formatMessage(t.translatePost)}
          </button>
        </Show>

        <Show when={state()?.status === 'loading'}>
          <span class={styles.status}>{intl.formatMessage(t.translating)}</span>
        </Show>

        <Show when={state()?.status === 'error'}>
          <button class={styles.action} type="button" onClick={(e) => onTranslate(e)}>
            {intl.formatMessage(t.translatePost)}
          </button>
          <span class={styles.error} title={state()?.errorDetail || ''}>
            {errorMessage(state()?.errorCode)}
          </span>
          <button class={styles.retry} type="button" onClick={(e) => onTranslate(e)}>
            {intl.formatMessage(t.retry)}
          </button>
        </Show>

        <Show when={state()?.status === 'done'}>
          <Show
            when={!state()?.alreadyInLanguage}
            fallback={
              <>
                <span class={styles.detected}>
                  {intl.formatMessage(t.alreadyInLanguage, {
                    language: detectedName() || languageDisplayName(targetLanguage(), intl.locale),
                  })}
                </span>
                <label class={styles.sourcePicker}>
                  <span>{intl.formatMessage(t.translateFromLabel)}</span>
                  <select
                    class={styles.select}
                    value={state()?.sourceLanguage || ''}
                    onChange={onSourceChange}
                  >
                    <option value="">{intl.formatMessage(t.sourceAuto)}</option>
                    <For each={TRANSLATION_LANGUAGE_OPTIONS}>
                      {(code) => (
                        <option value={code}>{languageDisplayName(code, intl.locale)}</option>
                      )}
                    </For>
                  </select>
                </label>
              </>
            }
          >
            <button class={styles.action} type="button" onClick={onToggle}>
              {state()?.showingOriginal
                ? intl.formatMessage(t.translatePost)
                : intl.formatMessage(t.showOriginal)}
            </button>
            <Show when={state()?.detectedLanguage}>
              <span class={styles.detected}>
                {intl.formatMessage(t.translatedFrom, { language: detectedName() })}
              </span>
            </Show>
          </Show>
        </Show>
      </div>
    </Show>
  );
};

export default NoteTranslation;
