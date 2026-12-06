import { Component, Show, createMemo, createSignal, onCleanup, splitProps } from 'solid-js';
import { A } from '@solidjs/router';
import { useIntl } from '@cookbook/solid-intl';

import ParsedNote from '../../ParsedNote/ParsedNote';
import { Kind } from '../../../constants';
import { hookForDev } from '../../../lib/devTools';
import {
  TranslationResult,
  isTranslatableText,
  languageDisplayName,
  readTranslationSettings,
  resolveTargetLanguage,
  translateNoteText,
} from '../../../lib/noteTranslation';
import { accountStore } from '../../../stores/accountStore';
import { note as t } from '../../../translations';
import { PrimalNote } from '../../../types/primal';

import styles from './NoteTranslate.module.scss';

type TranslateState = 'idle' | 'loading' | 'translated' | 'same-language' | 'unavailable' | 'error';

const NoteTranslate: Component<{
  note: PrimalNote,
  id?: string,
  ignoreMedia?: boolean,
  ignoreLinebreaks?: boolean,
  noLinks?: 'links' | 'text',
  noPreviews?: boolean,
  shorten?: boolean,
  veryShort?: boolean,
  isEmbeded?: boolean,
  width?: number,
  margins?: number,
  noLightbox?: boolean,
  altEmbeds?: boolean,
  embedLevel?: number,
  rootNote?: PrimalNote,
  noPlaceholders?: boolean,
  footerSize?: 'xwide' | 'wide' | 'normal' | 'compact' | 'short' | 'mini',
  disableTranslation?: boolean,
}> = (props) => {

  const intl = useIntl();

  const [local, rest] = splitProps(props, ['note', 'disableTranslation']);

  const [state, setState] = createSignal<TranslateState>('idle');
  const [translation, setTranslation] = createSignal<TranslationResult | undefined>(undefined);
  const [showingOriginal, setShowingOriginal] = createSignal(false);
  const [sameLanguage, setSameLanguage] = createSignal<string | undefined>(undefined);

  let controller: AbortController | undefined;

  onCleanup(() => controller?.abort());

  // Memoized: reading settings parses localStorage, and the translatability
  // check runs the entity shield; neither should repeat on every render.
  const settings = createMemo(() => readTranslationSettings(accountStore.publicKey));
  const targetLanguage = createMemo(() => resolveTargetLanguage(settings()));

  const canOfferTranslation = createMemo(() => {
    return !local.disableTranslation
      && local.note.post.kind === Kind.Text
      && !props.isEmbeded
      && isTranslatableText(local.note.content);
  });

  const showingTranslation = () => state() === 'translated' && !showingOriginal() && !!translation();

  const translatedNote = (): PrimalNote => {
    const result = translation();
    return result ? { ...local.note, content: result.text } : local.note;
  };

  const sourceLanguageName = () => {
    const source = translation()?.sourceLanguage;
    return source ? languageDisplayName(source, targetLanguage()) : undefined;
  };

  const doTranslate = async (event: MouseEvent) => {
    event.preventDefault();
    event.stopPropagation();

    if (state() === 'loading') return;

    setState('loading');

    controller?.abort();
    controller = new AbortController();

    try {
      const outcome = await translateNoteText(local.note.content, settings(), controller.signal);

      switch (outcome.status) {
        case 'translated':
          setTranslation(outcome.result);
          setShowingOriginal(false);
          setState('translated');
          break;
        case 'same-language':
          setSameLanguage(outcome.sourceLanguage);
          setState('same-language');
          break;
        case 'unavailable':
          setState('unavailable');
          break;
        default:
          setState('idle');
      }
    } catch {
      if (!controller.signal.aborted) {
        setState('error');
      }
    }
  };

  const toggleOriginal = (event: MouseEvent) => {
    event.preventDefault();
    event.stopPropagation();
    setShowingOriginal((value) => !value);
  };

  return (
    <div class={styles.noteTranslate}>
      <Show
        when={showingTranslation()}
        fallback={<ParsedNote {...rest} note={local.note} />}
      >
        <ParsedNote {...rest} note={translatedNote()} />
      </Show>

      <Show when={canOfferTranslation()}>
        <div class={styles.controls} onClick={(event) => event.stopPropagation()}>
          <Show when={state() === 'idle'}>
            <button type="button" class={styles.translateButton} onClick={doTranslate}>
              {intl.formatMessage(t.translation.translate)}
            </button>
          </Show>

          <Show when={state() === 'loading'}>
            <span class={styles.status}>
              {intl.formatMessage(t.translation.translating)}
            </span>
          </Show>

          <Show when={state() === 'translated'}>
            <span class={styles.status}>
              <Show
                when={sourceLanguageName()}
                fallback={intl.formatMessage(t.translation.translated)}
              >
                {intl.formatMessage(t.translation.translatedFrom, { language: sourceLanguageName() })}
              </Show>
            </span>
            <button type="button" class={styles.translateButton} onClick={toggleOriginal}>
              {showingOriginal()
                ? intl.formatMessage(t.translation.translate)
                : intl.formatMessage(t.translation.showOriginal)}
            </button>
          </Show>

          <Show when={state() === 'same-language'}>
            <span class={styles.status}>
              {intl.formatMessage(t.translation.sameLanguage, {
                language: languageDisplayName(sameLanguage() || targetLanguage(), targetLanguage()),
              })}
            </span>
          </Show>

          <Show when={state() === 'error'}>
            <span class={styles.status}>
              {intl.formatMessage(t.translation.failed)}
            </span>
            <button type="button" class={styles.translateButton} onClick={doTranslate}>
              {intl.formatMessage(t.translation.retry)}
            </button>
          </Show>

          <Show when={state() === 'unavailable'}>
            <span class={styles.status}>
              {intl.formatMessage(t.translation.unavailable)}
            </span>
            <A class={styles.translateButton} href="/settings/translation">
              {intl.formatMessage(t.translation.configure)}
            </A>
          </Show>
        </div>
      </Show>
    </div>
  );
};

export default hookForDev(NoteTranslate);
