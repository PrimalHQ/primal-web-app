import { Component, createSignal, Match, Show, Switch } from 'solid-js';
import { useIntl } from '@cookbook/solid-intl';

import { PrimalNote } from '../../types/primal';
import ParsedNote from '../ParsedNote/ParsedNote';
import { noteTranslation as t } from '../../translations';
import { getLang } from '../../utils';
import {
  isTranslationSupported,
  languageName,
  translateNoteContent,
  TranslationResult,
} from '../../lib/noteTranslation';

import styles from './TranslateNote.module.scss';

type State = 'idle' | 'loading' | 'shown' | 'error';

const TranslateNote: Component<{
  note: PrimalNote,
  width?: number,
  margins?: number,
}> = (props) => {
  const intl = useIntl();

  const [state, setState] = createSignal<State>('idle');
  const [result, setResult] = createSignal<TranslationResult>();

  const target = () => getLang() || 'en';

  const hasText = () => (props.note.content || '').trim().length > 0;

  const translatedNote = (): PrimalNote => ({
    ...props.note,
    content: result()?.text || '',
  });

  const sourceName = () => languageName(result()?.sourceLanguage, target());

  const onTranslate = async (e: MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();

    if (state() === 'shown') {
      setState('idle');
      return;
    }

    if (result()?.status === 'ok') {
      setState('shown');
      return;
    }

    setState('loading');
    try {
      const r = await translateNoteContent(props.note.id, props.note.content || '', target());
      setResult(r);
      setState('shown');
    } catch (err) {
      console.warn('note translation failed', err);
      setState('error');
    }
  };

  return (
    <Show when={isTranslationSupported() && hasText()}>
      <div class={styles.translateNote} onClick={(e) => e.stopPropagation()}>
        <button
          class={styles.link}
          onClick={onTranslate}
          disabled={state() === 'loading'}
        >
          <Switch fallback={intl.formatMessage(t.translate)}>
            <Match when={state() === 'loading'}>
              {intl.formatMessage(t.translating)}
            </Match>
            <Match when={state() === 'shown'}>
              {intl.formatMessage(t.hide)}
            </Match>
          </Switch>
        </button>

        <Show when={state() === 'error'}>
          <div class={styles.status}>{intl.formatMessage(t.failed)}</div>
        </Show>

        <Show when={state() === 'shown'}>
          <Switch>
            <Match when={result()?.status === 'ok'}>
              <div class={styles.translation}>
                <div class={styles.caption}>
                  {intl.formatMessage(t.translatedFrom, { language: sourceName() })}
                </div>
                <ParsedNote
                  note={translatedNote()}
                  width={props.width}
                  margins={props.margins}
                  ignoreMedia={true}
                  noPreviews={true}
                  noLightbox={true}
                  noPlaceholders={true}
                  embedLevel={2}
                />
              </div>
            </Match>
            <Match when={result()?.status === 'same-language'}>
              <div class={styles.status}>{intl.formatMessage(t.sameLanguage)}</div>
            </Match>
            <Match when={result()?.status === 'unavailable'}>
              <div class={styles.status}>
                {intl.formatMessage(t.unavailable, { language: sourceName() })}
              </div>
            </Match>
          </Switch>
        </Show>
      </div>
    </Show>
  );
};

export default TranslateNote;
