import { Component, For, Show, createSignal } from 'solid-js';
import { A } from '@solidjs/router';
import { useIntl } from '@cookbook/solid-intl';

import styles from './Settings.module.scss';

import PageCaption from '../../components/PageCaption/PageCaption';
import PageTitle from '../../components/PageTitle/PageTitle';
import CheckBox from '../../components/Checkbox/CheckBox';
import TextInput from '../../components/TextInput/TextInput';
import ButtonLink from '../../components/Buttons/ButtonLink';
import { useToastContext } from '../../components/Toaster/Toaster';
import {
  TranslationProviderMode,
  TranslationSettings,
  browserTranslationAvailable,
  clearTranslationCache,
  readTranslationSettings,
  saveTranslationSettings,
  translationLanguages,
} from '../../lib/noteTranslation';
import { accountStore } from '../../stores/accountStore';
import { settings as t } from '../../translations';

const Translation: Component = () => {

  const intl = useIntl();
  const toaster = useToastContext();

  const [settings, setSettings] = createSignal<TranslationSettings>(
    readTranslationSettings(accountStore.publicKey),
  );

  const update = (patch: Partial<TranslationSettings>) => {
    const next = { ...settings(), ...patch };
    setSettings(next);
    saveTranslationSettings(accountStore.publicKey, next);
  };

  const providers: { value: TranslationProviderMode, label: () => string }[] = [
    { value: 'auto', label: () => intl.formatMessage(t.translation.providerAuto) },
    { value: 'browser', label: () => intl.formatMessage(t.translation.providerBrowser) },
    { value: 'libretranslate', label: () => intl.formatMessage(t.translation.providerLibre) },
  ];

  const clearCache = () => {
    clearTranslationCache();
    toaster?.sendSuccess(intl.formatMessage(t.translation.cacheCleared));
  };

  return (
    <div>
      <PageTitle title={`${intl.formatMessage(t.translation.title)} ${intl.formatMessage(t.title)}`} />

      <PageCaption>
        <A href='/settings' >{intl.formatMessage(t.index.title)}</A>:&nbsp;
        <div>{intl.formatMessage(t.translation.title)}</div>
      </PageCaption>

      <div class={styles.settingsContent}>
        <div class={styles.settingsCaption}>
          {intl.formatMessage(t.translation.caption)}
        </div>

        <div class={styles.settingsDescription}>
          {intl.formatMessage(t.translation.description)}
        </div>

        <div class={`${styles.settingsCaption} ${styles.secondCaption}`}>
          {intl.formatMessage(t.translation.targetLanguage)}
        </div>

        <div class={styles.translationLanguages}>
          <For each={translationLanguages}>
            {(language) => (
              <button
                class={`${styles.translationLanguage} ${settings().targetLanguage === language.value ? styles.selected : ''}`}
                onClick={() => update({ targetLanguage: language.value })}
              >
                {language.label}
              </button>
            )}
          </For>
        </div>

        <div class={`${styles.settingsCaption} ${styles.secondCaption}`}>
          {intl.formatMessage(t.translation.provider)}
        </div>

        <For each={providers}>
          {(provider) => (
            <div>
              <CheckBox
                checked={settings().provider === provider.value}
                onChange={() => update({ provider: provider.value })}
              >
                <div class={styles.appearanceCheckLabel}>{provider.label()}</div>
              </CheckBox>
            </div>
          )}
        </For>

        <Show when={!browserTranslationAvailable()}>
          <div class={styles.settingsDescription}>
            {intl.formatMessage(t.translation.browserUnavailable)}
          </div>
        </Show>

        <Show when={settings().provider !== 'browser'}>
          <div class={styles.translationEndpoint}>
            <TextInput
              label={intl.formatMessage(t.translation.endpoint)}
              placeholder={intl.formatMessage(t.translation.endpointPlaceholder)}
              value={settings().libreTranslateEndpoint}
              onChange={(value) => update({ libreTranslateEndpoint: value })}
              type="text"
              name="libreTranslateEndpoint"
            />
            <TextInput
              label={intl.formatMessage(t.translation.apiKey)}
              value={settings().libreTranslateApiKey}
              onChange={(value) => update({ libreTranslateApiKey: value })}
              type="password"
              name="libreTranslateApiKey"
            />
          </div>
        </Show>

        <div class={styles.translationCache}>
          <ButtonLink onClick={clearCache}>
            {intl.formatMessage(t.translation.clearCache)}
          </ButtonLink>
        </div>
      </div>
    </div>
  );
};

export default Translation;
