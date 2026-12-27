import { Component, createSignal, For, onCleanup, Show } from 'solid-js';
import styles from './Settings.module.scss';
import local from './Translation.module.scss';

import { useIntl } from '@cookbook/solid-intl';
import { settings as t } from '../../translations';
import PageCaption from '../../components/PageCaption/PageCaption';
import { A } from '@solidjs/router';
import PageTitle from '../../components/PageTitle/PageTitle';
import CheckBox from '../../components/Checkbox/CheckBox';
import ButtonPrimary from '../../components/Buttons/ButtonPrimary';
import {
  browserLanguage,
  getTranslationSettings,
  languageDisplayName,
  saveTranslationSettings,
  TRANSLATION_LANGUAGES,
  TranslationProvider,
} from '../../lib/noteTranslation';

const Translation: Component = () => {
  const intl = useIntl();
  const initial = getTranslationSettings();

  const storedLanguage = () => {
    try {
      return localStorage.getItem('primalTranslationTargetLanguage') || '';
    }
    catch {
      return '';
    }
  };

  const [targetLanguage, setTargetLanguage] = createSignal(storedLanguage());
  const [provider, setProvider] = createSignal<TranslationProvider>(initial.provider);
  const [libreUrl, setLibreUrl] = createSignal(initial.libreTranslateUrl);
  const [libreKey, setLibreKey] = createSignal(initial.libreTranslateApiKey);
  const [mymemoryEnabled, setMymemoryEnabled] = createSignal(initial.mymemoryEnabled);
  const [saved, setSaved] = createSignal(false);
  let savedTimer: ReturnType<typeof setTimeout> | undefined;

  onCleanup(() => {
    if (savedTimer) clearTimeout(savedTimer);
  });

  const browser = browserLanguage();

  const languages = () => {
    const list = [...TRANSLATION_LANGUAGES];
    if (browser && !list.includes(browser)) list.unshift(browser);
    if (initial.targetLanguage && !list.includes(initial.targetLanguage)) list.unshift(initial.targetLanguage);
    return list;
  };

  const onSave = () => {
    saveTranslationSettings({
      targetLanguage: targetLanguage(),
      provider: provider(),
      libreTranslateUrl: libreUrl(),
      libreTranslateApiKey: libreKey(),
      mymemoryEnabled: mymemoryEnabled(),
    });

    if (!targetLanguage()) {
      try {
        localStorage.removeItem('primalTranslationTargetLanguage');
      }
      catch {}
    }

    setSaved(true);
    if (savedTimer) clearTimeout(savedTimer);
    savedTimer = setTimeout(() => setSaved(false), 2_000);
  };

  return (
    <div>
      <PageTitle title={`${intl.formatMessage(t.translation.title)} ${intl.formatMessage(t.index.title)}`} />

      <PageCaption>
        <A href='/settings' >{intl.formatMessage(t.index.title)}</A>:&nbsp;
        <div>{intl.formatMessage(t.translation.title)}</div>
      </PageCaption>

      <div class={styles.settingsContent}>
        <div class={styles.settingsCaption}>
          {intl.formatMessage(t.translation.caption)}
        </div>

        <div class={local.field}>
          <label for="translation-target">{intl.formatMessage(t.translation.targetLanguage)}</label>
          <select
            id="translation-target"
            class={local.control}
            value={targetLanguage()}
            onChange={(e) => setTargetLanguage(e.currentTarget.value)}
          >
            <option value="">
              {intl.formatMessage(t.translation.browserDefault, {
                language: languageDisplayName(browser, intl.locale),
              })}
            </option>
            <For each={languages()}>
              {(code) => <option value={code} selected={code === targetLanguage()}>{languageDisplayName(code, intl.locale)}</option>}
            </For>
          </select>
        </div>

        <div class={local.field}>
          <label for="translation-provider">{intl.formatMessage(t.translation.provider)}</label>
          <select
            id="translation-provider"
            class={local.control}
            value={provider()}
            onChange={(e) => setProvider(e.currentTarget.value as TranslationProvider)}
          >
            <option value="auto">{intl.formatMessage(t.translation.providerAuto)}</option>
            <option value="ondevice">{intl.formatMessage(t.translation.providerOnDevice)}</option>
            <option value="libretranslate">{intl.formatMessage(t.translation.providerLibre)}</option>
            <option value="mymemory">{intl.formatMessage(t.translation.providerMyMemory)}</option>
          </select>
        </div>

        <div class={local.field}>
          <label for="translation-libre-url">{intl.formatMessage(t.translation.libreUrl)}</label>
          <input
            id="translation-libre-url"
            class={local.control}
            type="url"
            value={libreUrl()}
            placeholder="https://libretranslate.example.com"
            onInput={(e) => setLibreUrl(e.currentTarget.value)}
          />
        </div>

        <div class={local.field}>
          <label for="translation-libre-key">{intl.formatMessage(t.translation.libreKey)}</label>
          <input
            id="translation-libre-key"
            class={local.control}
            type="password"
            autocomplete="off"
            value={libreKey()}
            onInput={(e) => setLibreKey(e.currentTarget.value)}
          />
          <div class={local.hint}>{intl.formatMessage(t.translation.libreHint)}</div>
        </div>

        <div class={local.checkbox}>
          <CheckBox
            checked={mymemoryEnabled()}
            onChange={(checked: boolean) => setMymemoryEnabled(checked)}
          >
            <div class={styles.appearanceCheckLabel}>
              {intl.formatMessage(t.translation.mymemory)}
            </div>
          </CheckBox>
        </div>

        <div class={local.hint}>{intl.formatMessage(t.translation.privacy)}</div>

        <div class={local.actions}>
          <ButtonPrimary onClick={onSave}>
            {intl.formatMessage(t.translation.save)}
          </ButtonPrimary>
          <Show when={saved()}>
            <span class={local.saved}>{intl.formatMessage(t.translation.saved)}</span>
          </Show>
        </div>
      </div>
    </div>
  );
};

export default Translation;
