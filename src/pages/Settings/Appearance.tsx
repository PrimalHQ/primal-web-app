import { Component, createEffect, createSignal, Show } from 'solid-js';
import styles from './Settings.module.scss';

import ThemeChooser from '../../components/ThemeChooser/ThemeChooser';
import { useIntl } from '@cookbook/solid-intl';
import { settings as t, noteTranslation as tTranslation } from '../../translations';
import { normalizeTranslationEndpoint, supportsOnDeviceTranslation } from '../../lib/translation';
import ButtonPrimary from '../../components/Buttons/ButtonPrimary';
import PageCaption from '../../components/PageCaption/PageCaption';
import { A } from '@solidjs/router';
import PageTitle from '../../components/PageTitle/PageTitle';
import CheckBox from '../../components/Checkbox/CheckBox';
import { useSettingsContext } from '../../contexts/SettingsContext';

const Appearance: Component = () => {

  const settings = useSettingsContext();
  const intl = useIntl();
  const [endpoint, setEndpoint] = createSignal('');
  const [targetLanguage, setTargetLanguage] = createSignal('en');
  const [translationStatus, setTranslationStatus] = createSignal<'saved' | 'invalidSettings'>();

  createEffect(() => {
    setEndpoint(settings?.noteTranslation.endpoint || '');
    setTargetLanguage(settings?.noteTranslation.targetLanguage || 'en');
  });

  const saveTranslation = (event: SubmitEvent) => {
    event.preventDefault();
    try {
      const language = targetLanguage().trim().toLowerCase();
      if (!/^[a-z]{2,3}$/.test(language)) throw new Error('Invalid language code');
      settings?.actions.setNoteTranslation({
        endpoint: normalizeTranslationEndpoint(endpoint()),
        targetLanguage: language,
      });
      setTranslationStatus('saved');
    } catch {
      setTranslationStatus('invalidSettings');
    }
  };

  return (
    <div>
      <PageTitle title={`${intl.formatMessage(t.appearance.title)} ${intl.formatMessage(t.title)}`} />

      <PageCaption>
        <A href='/settings' >{intl.formatMessage(t.index.title)}</A>:&nbsp;
        <div>{intl.formatMessage(t.appearance.title)}</div>
      </PageCaption>

      <div class={styles.settingsContent}>
        <div class={styles.settingsCaption}>
          {intl.formatMessage(t.appearance.caption)}
        </div>

        <ThemeChooser />

        <div>
          <CheckBox
            checked={settings?.isAnimated !== undefined ? settings.isAnimated : true}
            onChange={settings?.actions.setAnimation}
          >
            <div class={styles.appearanceCheckLabel}>Show Animations</div>
          </CheckBox>
        </div>

        <div>
          <CheckBox
            checked={settings?.useSystemTheme !== undefined ? settings.useSystemTheme : false}
            onChange={settings?.actions.setUseSystemTheme}
          >
            <div class={styles.appearanceCheckLabel}>
              Automatically set Dark or Light mode based on your system settings
            </div>
          </CheckBox>
        </div>
      </div>

      <form class={`${styles.settingsContent} ${styles.translationSettings}`} onSubmit={saveTranslation}>
        <div class={styles.bigCaption}>{intl.formatMessage(tTranslation.title)}</div>
        <p class={styles.settingsDescription}>{intl.formatMessage(tTranslation.privacy)}</p>
        <p class={styles.settingsDescription}>
          {intl.formatMessage(supportsOnDeviceTranslation() ? tTranslation.onDeviceSupported : tTranslation.onDeviceUnsupported)}
        </p>
        <label for="translation_endpoint">{intl.formatMessage(tTranslation.endpoint)}</label>
        <input
          id="translation_endpoint"
          type="url"
          value={endpoint()}
          placeholder="https://translate.example.org"
          onInput={event => {
            setEndpoint(event.currentTarget.value);
            setTranslationStatus(undefined);
          }}
        />
        <label for="translation_language">{intl.formatMessage(tTranslation.targetLanguage)}</label>
        <input
          id="translation_language"
          type="text"
          value={targetLanguage()}
          required
          maxLength={3}
          pattern="[a-zA-Z]{2,3}"
          aria-describedby="translation_language_help"
          onInput={event => {
            setTargetLanguage(event.currentTarget.value);
            setTranslationStatus(undefined);
          }}
        />
        <p id="translation_language_help" class={styles.settingsDescription}>
          {intl.formatMessage(tTranslation.languageHelp)}
        </p>
        <ButtonPrimary type="submit">{intl.formatMessage(tTranslation.save)}</ButtonPrimary>
        <Show when={translationStatus()}>
          {status => <p class={styles.settingsDescription} role="status">{intl.formatMessage(tTranslation[status()])}</p>}
        </Show>
      </form>
    </div>
  )
}

export default Appearance;
