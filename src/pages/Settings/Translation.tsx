import { Component, createSignal, For, Show } from 'solid-js';
import { useIntl } from '@cookbook/solid-intl';
import { A } from '@solidjs/router';

import styles from './Settings.module.scss';
import PageTitle from '../../components/PageTitle/PageTitle';
import PageCaption from '../../components/PageCaption/PageCaption';
import CheckBox from '../../components/Checkbox/CheckBox';
import { settings as t } from '../../translations';
import {
  clearTranslationCache as clearLibTranslationCache,
  getBrowserLanguage,
  getBrowserOnDeviceAdapter,
  getTranslationSettings,
  languageDisplayName,
  normalizeLanguage,
  normalizeLibreEndpoint,
  resolveTargetLanguage,
  saveTranslationSettings,
  TRANSLATION_LANGUAGE_OPTIONS,
} from '../../lib/noteTranslation';
import { resetNoteTranslations } from '../../stores/noteTranslationStore';

const Translation: Component = () => {
  const intl = useIntl();

  const initial = getTranslationSettings();

  const [onDeviceEnabled, setOnDeviceEnabled] = createSignal(initial.onDeviceEnabled);
  const [endpoint, setEndpoint] = createSignal(initial.endpoint);
  const [apiKey, setApiKey] = createSignal(initial.apiKey);
  const [targetLanguage, setTargetLanguage] = createSignal(initial.targetLanguage);

  const [saved, setSaved] = createSignal(false);
  const [cleared, setCleared] = createSignal(false);
  const [error, setError] = createSignal('');

  const onDeviceAvailable = !!getBrowserOnDeviceAdapter();

  let savedTimer: ReturnType<typeof setTimeout> | undefined;
  let clearedTimer: ReturnType<typeof setTimeout> | undefined;

  const persist = (overrides?: Partial<{
    onDeviceEnabled: boolean,
    endpoint: string,
    apiKey: string,
    targetLanguage: string,
  }>) => {
    saveTranslationSettings({
      onDeviceEnabled: overrides?.onDeviceEnabled ?? onDeviceEnabled(),
      endpoint: overrides?.endpoint ?? endpoint(),
      apiKey: overrides?.apiKey ?? apiKey(),
      targetLanguage: overrides?.targetLanguage ?? targetLanguage(),
    });
  };

  const setMetadataTimer = (signalSetter: (value: boolean) => void, timer?: ReturnType<typeof setTimeout>) => {
    if (timer) clearTimeout(timer);
    signalSetter(true);
    return setTimeout(() => signalSetter(false), 2500);
  };

  const onDeviceChange = (checked: boolean) => {
    setOnDeviceEnabled(checked);
    persist({ onDeviceEnabled: checked });
    resetNoteTranslations();
  };

  const onTargetChange = (value: string) => {
    const previous = resolveTargetLanguage(getTranslationSettings());
    const next = normalizeLanguage(value) || getBrowserLanguage();

    setTargetLanguage(value);
    persist({ targetLanguage: value });

    // Already translated notes are stale for the new target language; drop
    // them (and discard any response still in flight).
    if (previous !== next) resetNoteTranslations();
  };

  const onSaveEndpoint = () => {
    const value = endpoint().trim();

    if (value && !normalizeLibreEndpoint(value)) {
      setError(intl.formatMessage(t.translation.invalidEndpoint));
      setSaved(false);
      return;
    }

    setError('');
    setEndpoint(value);
    persist({ endpoint: value });
    resetNoteTranslations();
    savedTimer = setMetadataTimer(setSaved, savedTimer);
  };

  const onClearCache = () => {
    clearLibTranslationCache();
    resetNoteTranslations();
    clearedTimer = setMetadataTimer(setCleared, clearedTimer);
  };

  return (
    <div>
      <PageTitle title={`${intl.formatMessage(t.translation.title)} ${intl.formatMessage(t.title)}`} />

      <PageCaption>
        <A href='/settings'>{intl.formatMessage(t.index.title)}</A>:&nbsp;
        <div>{intl.formatMessage(t.translation.title)}</div>
      </PageCaption>

      <div class={styles.settingsContent}>
        <div class={styles.settingsCaption}>{intl.formatMessage(t.translation.caption)}</div>
        <div class={styles.settingsDescription}>{intl.formatMessage(t.translation.description)}</div>

        <div class={styles.translationBlock}>
          <CheckBox
            checked={onDeviceEnabled()}
            onChange={onDeviceChange}
          >
            <div class={styles.translationCheckLabel}>
              {intl.formatMessage(t.translation.onDevice)}
            </div>
          </CheckBox>
          <div class={styles.settingsDescription}>{intl.formatMessage(t.translation.onDeviceHint)}</div>
          <div class={styles.translationStatus}>
            {intl.formatMessage(
              onDeviceAvailable
                ? t.translation.onDeviceDetected
                : t.translation.onDeviceNotDetected,
            )}
          </div>
        </div>

        <div class={styles.translationBlock}>
          <label class={styles.translationLabel} for="translation-target-language">
            {intl.formatMessage(t.translation.targetLanguage)}
          </label>
          <select
            id="translation-target-language"
            class={styles.translationSelect}
            value={targetLanguage()}
            onChange={(e) => onTargetChange(e.currentTarget.value)}
          >
            <option value="">
              {`${intl.formatMessage(t.translation.targetLanguageDefault)} (${languageDisplayName(getBrowserLanguage(), intl.locale)})`}
            </option>
            <For each={TRANSLATION_LANGUAGE_OPTIONS}>
              {(code) => (
                <option value={code}>{languageDisplayName(code, intl.locale)}</option>
              )}
            </For>
          </select>
          <div class={styles.settingsDescription}>{intl.formatMessage(t.translation.targetLanguageHint)}</div>
        </div>

        <div class={styles.translationBlock}>
          <label class={styles.translationLabel} for="translation-endpoint">
            {intl.formatMessage(t.translation.endpointLabel)}
          </label>
          <input
            id="translation-endpoint"
            class={styles.translationInput}
            type="url"
            autocomplete="off"
            spellcheck={false}
            value={endpoint()}
            placeholder={intl.formatMessage(t.translation.endpointPlaceholder)}
            onInput={(e) => setEndpoint(e.currentTarget.value)}
          />

          <label class={styles.translationLabel} for="translation-api-key">
            {intl.formatMessage(t.translation.apiKeyLabel)}
          </label>
          <input
            id="translation-api-key"
            class={styles.translationInput}
            type="password"
            autocomplete="off"
            value={apiKey()}
            placeholder={intl.formatMessage(t.translation.apiKeyPlaceholder)}
            onInput={(e) => setApiKey(e.currentTarget.value)}
          />

          <div class={styles.settingsDescription}>{intl.formatMessage(t.translation.endpointHint)}</div>

          <div class={styles.translationActions}>
            <button class={styles.translationButton} type="button" onClick={onSaveEndpoint}>
              {intl.formatMessage(t.translation.save)}
            </button>
            <Show when={saved()}>
              <span class={styles.translationStatus}>{intl.formatMessage(t.translation.saved)}</span>
            </Show>
            <Show when={error()}>
              <span class={styles.translationError}>{error()}</span>
            </Show>
          </div>
        </div>

        <div class={styles.translationBlock}>
          <button class={styles.translationButton} type="button" onClick={onClearCache}>
            {intl.formatMessage(t.translation.clearCache)}
          </button>
          <Show when={cleared()}>
            <span class={styles.translationStatus}>{intl.formatMessage(t.translation.cacheCleared)}</span>
          </Show>
        </div>
      </div>
    </div>
  );
};

export default Translation;
