import { Component, For, Show, createSignal } from 'solid-js';
import styles from './Settings.module.scss';

import { useIntl } from '@cookbook/solid-intl';
import { settings as t } from '../../translations';
import PageCaption from '../../components/PageCaption/PageCaption';
import { A } from '@solidjs/router';
import PageTitle from '../../components/PageTitle/PageTitle';
import {
  translationLanguages,
  updateTranslationSettings,
  useTranslationSettings,
} from '../../lib/translate';

const Translation: Component = () => {
  const intl = useIntl();
  const settings = useTranslationSettings();

  let urlInput: HTMLInputElement | undefined;
  let apiKeyInput: HTMLInputElement | undefined;

  const [invalidUrl, setInvalidUrl] = createSignal(false);

  const onUrlChange = () => {
    if (!urlInput) {
      return;
    }

    const value = urlInput.value.trim();

    if (value.length === 0) {
      setInvalidUrl(false);
      updateTranslationSettings({ libreTranslateUrl: '' });
      return;
    }

    try {
      const url = new URL(value);

      if (!['http:', 'https:'].includes(url.protocol)) {
        throw new Error('unsupported protocol');
      }

      setInvalidUrl(false);
      updateTranslationSettings({ libreTranslateUrl: value });
    } catch (e) {
      setInvalidUrl(true);
    }
  };

  const onApiKeyChange = () => {
    if (!apiKeyInput) {
      return;
    }

    updateTranslationSettings({ libreTranslateApiKey: apiKeyInput.value.trim() });
  };

  const onLanguageChange = (e: Event) => {
    const value = (e.currentTarget as HTMLSelectElement).value;
    updateTranslationSettings({ targetLanguage: value });
  };

  return (
    <div>
      <PageTitle title={`${intl.formatMessage(t.translation.title)} ${intl.formatMessage(t.title)}`} />

      <PageCaption>
        <A href='/settings'>{intl.formatMessage(t.index.title)}</A>:&nbsp;
        <div>{intl.formatMessage(t.translation.title)}</div>
      </PageCaption>

      <div class={styles.settingsContent}>
        <div class={styles.settingsCaption}>
          {intl.formatMessage(t.translation.caption)}
        </div>

        <div class={styles.settingsDescription}>
          {intl.formatMessage(t.translation.description)}
        </div>

        <div class={styles.settingsCaption}>
          {intl.formatMessage(t.translation.targetLanguage)}
        </div>

        <select
          class={styles.translationSelect}
          value={settings().targetLanguage}
          onChange={onLanguageChange}
        >
          <For each={translationLanguages}>
            {(language) => (
              <option value={language.code}>{language.name}</option>
            )}
          </For>
        </select>

        <div class={styles.settingsCaption}>
          {intl.formatMessage(t.translation.libreSection)}
        </div>

        <div class={styles.settingsDescription}>
          {intl.formatMessage(t.translation.libreDescription)}
        </div>

        <div class={styles.relayInput}>
          <input
            ref={urlInput}
            type="text"
            class={styles.noIcon}
            value={settings().libreTranslateUrl}
            placeholder={intl.formatMessage(t.translation.libreTranslateUrlPlaceholder)}
            onChange={onUrlChange}
          />
        </div>

        <Show when={invalidUrl()}>
          <div class={styles.invalidInput}>
            {intl.formatMessage(t.translation.invalidUrl)}
          </div>
        </Show>

        <Show when={settings().libreTranslateUrl.length > 0}>
          <div class={styles.settingsCaption}>
            {intl.formatMessage(t.translation.apiKey)}
          </div>

          <div class={styles.relayInput}>
            <input
              ref={apiKeyInput}
              type="password"
              class={styles.noIcon}
              value={settings().libreTranslateApiKey}
              placeholder={intl.formatMessage(t.translation.apiKeyPlaceholder)}
              onChange={onApiKeyChange}
            />
          </div>
        </Show>
      </div>
    </div>
  );
};

export default Translation;
