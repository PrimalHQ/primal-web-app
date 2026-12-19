import { Component, For, Show, createEffect, createSignal, on, onCleanup } from 'solid-js';
import { useIntl } from '@cookbook/solid-intl';
import { noteTranslation as t } from '../../translations';
import { prose, translateNote, type TranslationResult } from '../../lib/noteTranslation';
import type { NoteContent } from './ParsedNote';
import styles from './NoteTranslation.module.scss';

const storageKey = 'noteTranslationLanguage';
const languages = [
  'ar', 'bg', 'bn', 'cs', 'da', 'de', 'el', 'en', 'es', 'fi', 'fr', 'he', 'hi',
  'hr', 'hu', 'id', 'it', 'ja', 'kn', 'ko', 'lt', 'mr', 'nl', 'no', 'pl', 'pt',
  'ro', 'ru', 'sk', 'sl', 'sv', 'ta', 'te', 'th', 'tr', 'uk', 'vi', 'zh', 'zh-Hant',
];

const names = typeof Intl.DisplayNames === 'function' ?
  new Intl.DisplayNames(navigator.language, { type: 'language' }) : undefined;
const languageName = (code: string) => names?.of(code) || code;
const browserLanguage = () => {
  const locale = new Intl.Locale(navigator.language);
  if (locale.language === 'zh' && locale.maximize().script === 'Hant') return 'zh-Hant';
  return locale.language;
};

function savedPreference() {
  try {
    const value = localStorage.getItem(storageKey);
    return value && languages.includes(value) ? value : '';
  } catch {
    return '';
  }
}

const [preference, setPreference] = createSignal(savedPreference());
const target = () => preference() || browserLanguage();

const LanguageOptions = () => (
  <For each={languages}>{code => <option value={code}>{languageName(code)}</option>}</For>
);

export const TranslationPreference: Component = () => {
  const intl = useIntl();
  return (
    <label class={styles.preference}>
      {intl.formatMessage(t.target)}
      <select value={preference()} onChange={event => {
        const value = event.currentTarget.value;
        setPreference(value);
        try {
          localStorage.setItem(storageKey, value);
        } catch {
          // The selection still works for this tab when storage is disabled.
        }
      }}>
        <option value="">{intl.formatMessage(t.browserDefault)} ({languageName(browserLanguage())})</option>
        <LanguageOptions />
      </select>
    </label>
  );
};

export type Translation = Extract<TranslationResult, { state: 'done' }>;

export const NoteTranslation: Component<{
  content: NoteContent[],
  onChange: (result?: Translation) => void,
}> = (props) => {
  const intl = useIntl();
  const [source, setSource] = createSignal('');
  const [result, setResult] = createSignal<TranslationResult | { state: 'busy' | 'error' }>();
  let active: AbortController | undefined;

  function reset() {
    active?.abort();
    setResult(undefined);
    props.onChange();
  }

  createEffect(on(target, reset, { defer: true }));
  onCleanup(() => active?.abort());

  async function translate(download = false) {
    active?.abort();
    props.onChange();
    const request = new AbortController();
    active = request;
    setResult({ state: 'busy' });
    try {
      const response = await translateNote(prose(props.content), source(), target(), request.signal, download);
      if (request.signal.aborted) return;
      if ('source' in response) setSource(response.source);
      setResult(response);
      if (response.state === 'done') props.onChange(response);
    } catch {
      if (!request.signal.aborted) setResult({ state: 'error' });
    }
  }

  const action = () => {
    switch (result()?.state) {
      case 'done': return t.original;
      case 'busy': return t.cancel;
      case 'download': return t.download;
      case 'error': return t.retry;
      default: return t.translate;
    }
  };

  const status = () => {
    const state = result()?.state;
    if (!state || state === 'done' || state === 'download') return '';
    return intl.formatMessage(t[state]);
  };

  return (
    <div class={styles.controls} onClick={event => event.stopPropagation()}>
      <button type="button" onClick={() => {
        const state = result()?.state;
        if (state === 'busy' || state === 'done') reset();
        else void translate(state === 'download');
      }}>
        {intl.formatMessage(action())}
      </button>
      <Show when={!!result()}>
        <label>
          {intl.formatMessage(t.source)}
          <select value={source()} onChange={event => {
            setSource(event.currentTarget.value);
            void translate();
          }}>
            <option value="">{intl.formatMessage(t.auto)}</option>
            <Show when={source() && !languages.includes(source())}>
              <option value={source()}>{languageName(source())}</option>
            </Show>
            <LanguageOptions />
          </select>
        </label>
      </Show>
      <span role="status">{status()}</span>
    </div>
  );
};
