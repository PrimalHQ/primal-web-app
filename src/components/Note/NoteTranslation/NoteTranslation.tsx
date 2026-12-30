import { Component, Show } from 'solid-js';
import { createStore } from 'solid-js/store';
import { useIntl } from '@cookbook/solid-intl';

import { PrimalNote } from '../../../types/primal';
import ParsedNote from '../../ParsedNote/ParsedNote';
import {
  browserPreferredLanguage,
  translateNoteText,
} from '../../../lib/noteTranslation';
import { noteTranslation as t } from '../../../translations';

import styles from './NoteTranslation.module.scss';

type NoteTranslationEntry = {
  status: 'loading' | 'translated' | 'same-language' | 'unavailable' | 'error';
  text?: string;
  error?: string;
  showOriginal?: boolean;
};

// Shared between every rendered copy of the same note (primary, feed, thread)
// so translating once shows the translation everywhere.
const [entries, setEntries] = createStore<Record<string, NoteTranslationEntry>>({});

const entryKey = (noteId: string, language: string) => `${noteId}::${language}`;

const NoteTranslation: Component<{
  note: PrimalNote,
  [key: string]: any,
}> = (props) => {
  const intl = useIntl();

  const language = () => browserPreferredLanguage() || 'en';

  const entry = () => entries[entryKey(props.note.noteId, language())];

  const translatedText = () => {
    const current = entry();
    if (!current || current.status !== 'translated' || current.showOriginal) return undefined;
    return current.text || undefined;
  };

  const hasText = () => !!(props.note.content || '').trim();

  const translate = async (event?: MouseEvent) => {
    event?.stopPropagation();
    event?.preventDefault();

    const key = entryKey(props.note.noteId, language());
    if (entries[key]?.status === 'loading') return;

    setEntries(key, { status: 'loading', showOriginal: false });

    const outcome = await translateNoteText(
      props.note.noteId,
      props.note.content || '',
      language(),
    );

    if (outcome.status === 'translated') {
      setEntries(key, { status: 'translated', text: outcome.text, showOriginal: false });
    } else if (outcome.status === 'same-language') {
      setEntries(key, { status: 'same-language' });
    } else if (outcome.status === 'unavailable') {
      setEntries(key, { status: 'unavailable' });
    } else {
      setEntries(key, { status: 'error', error: outcome.message });
    }
  };

  const toggleOriginal = (event?: MouseEvent) => {
    event?.stopPropagation();
    event?.preventDefault();

    const key = entryKey(props.note.noteId, language());
    const current = entries[key];
    if (!current || current.status !== 'translated') return;

    setEntries(key, 'showOriginal', !current.showOriginal);
  };

  return (
    <div class={styles.wrap}>
      <Show
        when={translatedText()}
        keyed
        fallback={<ParsedNote {...props} note={props.note} />}
      >
        {(text) => <ParsedNote {...props} note={{ ...props.note, content: text }} />}
      </Show>

      <Show when={hasText()}>
        <div class={styles.bar}>
          <Show when={!entry()}>
            <button class={styles.action} onClick={translate}>
              {intl.formatMessage(t.translate)}
            </button>
          </Show>

          <Show when={entry()?.status === 'loading'}>
            <span class={styles.muted}>{intl.formatMessage(t.translating)}</span>
          </Show>

          <Show when={entry()?.status === 'translated'}>
            <button class={styles.action} onClick={toggleOriginal}>
              {entry()?.showOriginal ? intl.formatMessage(t.translate) : intl.formatMessage(t.showOriginal)}
            </button>
          </Show>

          <Show when={entry()?.status === 'same-language'}>
            <span class={styles.muted}>{intl.formatMessage(t.sameLanguage)}</span>
          </Show>

          <Show when={entry()?.status === 'unavailable'}>
            <span class={styles.muted}>{intl.formatMessage(t.unavailable)}</span>
          </Show>

          <Show when={entry()?.status === 'error'}>
            <span class={styles.muted}>
              {intl.formatMessage(t.failed)}
              <button class={styles.action} onClick={translate}>
                {intl.formatMessage(t.translate)}
              </button>
            </span>
          </Show>
        </div>
      </Show>
    </div>
  );
};

export default NoteTranslation;
