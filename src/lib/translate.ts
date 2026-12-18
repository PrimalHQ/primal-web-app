import { createSignal } from "solid-js";

export type TranslationLanguage = {
  code: string,
  name: string,
};

export const translationLanguages: TranslationLanguage[] = [
  { code: 'en', name: 'English' },
  { code: 'ja', name: 'Japanese' },
  { code: 'es', name: 'Spanish' },
  { code: 'fr', name: 'French' },
  { code: 'de', name: 'German' },
  { code: 'it', name: 'Italian' },
  { code: 'pt', name: 'Portuguese' },
  { code: 'ru', name: 'Russian' },
  { code: 'uk', name: 'Ukrainian' },
  { code: 'zh', name: 'Chinese' },
  { code: 'ko', name: 'Korean' },
  { code: 'ar', name: 'Arabic' },
  { code: 'hi', name: 'Hindi' },
  { code: 'nl', name: 'Dutch' },
  { code: 'pl', name: 'Polish' },
  { code: 'tr', name: 'Turkish' },
  { code: 'sv', name: 'Swedish' },
  { code: 'da', name: 'Danish' },
  { code: 'no', name: 'Norwegian' },
  { code: 'fi', name: 'Finnish' },
  { code: 'cs', name: 'Czech' },
  { code: 'sk', name: 'Slovak' },
  { code: 'hu', name: 'Hungarian' },
  { code: 'ro', name: 'Romanian' },
  { code: 'bg', name: 'Bulgarian' },
  { code: 'el', name: 'Greek' },
  { code: 'he', name: 'Hebrew' },
  { code: 'vi', name: 'Vietnamese' },
  { code: 'th', name: 'Thai' },
  { code: 'id', name: 'Indonesian' },
];

export type TranslationSettings = {
  targetLanguage: string,
  libreTranslateUrl: string,
  libreTranslateApiKey: string,
};

export type TranslationResult = {
  text: string,
  sourceLang?: string,
  provider: 'on-device' | 'libretranslate',
  sameLanguage?: boolean,
};

const STORAGE_KEY = 'primalTranslationSettings';

const supportsLanguage = (code: string) => translationLanguages.some(l => l.code === code);

const browserLanguage = () => {
  try {
    const lang = (navigator.language || 'en').split('-')[0].toLowerCase();
    return supportsLanguage(lang) ? lang : 'en';
  } catch (e) {
    return 'en';
  }
};

export const defaultTranslationSettings: TranslationSettings = {
  targetLanguage: browserLanguage(),
  libreTranslateUrl: '',
  libreTranslateApiKey: '',
};

const readSettings = (): TranslationSettings => {
  try {
    const stored = localStorage.getItem(STORAGE_KEY);

    if (!stored) {
      return { ...defaultTranslationSettings };
    }

    const parsed = JSON.parse(stored);

    return {
      targetLanguage: supportsLanguage(parsed?.targetLanguage) ?
        parsed.targetLanguage : defaultTranslationSettings.targetLanguage,
      libreTranslateUrl: typeof parsed?.libreTranslateUrl === 'string' ?
        parsed.libreTranslateUrl : '',
      libreTranslateApiKey: typeof parsed?.libreTranslateApiKey === 'string' ?
        parsed.libreTranslateApiKey : '',
    };
  } catch (e) {
    return { ...defaultTranslationSettings };
  }
};

const [translationSettings, setTranslationSettingsStore] =
  createSignal<TranslationSettings>(readSettings());

export const useTranslationSettings = () => translationSettings;

export const updateTranslationSettings = (patch: Partial<TranslationSettings>) => {
  const next = { ...translationSettings(), ...patch };

  setTranslationSettingsStore(next);

  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  } catch (e) {
    // storage might be unavailable (private mode, quota, ...)
  }
};

// Nostr entities, links and hashtags must survive translation untouched.
const entityRegex = /(nostr:[a-z0-9]+|https?:\/\/[^\s]+|#[\p{L}\p{N}_-]+)/giu;

const protectEntities = (text: string) => {
  const entities: string[] = [];

  const replaced = text.replace(entityRegex, (match) => {
    const index = entities.push(match) - 1;
    return `[[${index}]]`;
  });

  return { replaced, entities };
};

const restoreEntities = (text: string, entities: string[]) =>
  text.replace(/\[\[\s*(\d+)\s*\]\]/g, (match, index) => entities[Number(index)] ?? match);

export const isTranslatableContent = (content?: string) => {
  if (!content) {
    return false;
  }

  const text = content.replace(entityRegex, ' ').trim();

  return /[\p{L}]{2,}/u.test(text);
};

const getLanguageDetector = (): any => {
  try {
    const g: any = globalThis;
    return g.LanguageDetector;
  } catch (e) {
    return undefined;
  }
};

const getTranslator = (): any => {
  try {
    const g: any = globalThis;
    return g.Translator;
  } catch (e) {
    return undefined;
  }
};

const detectLanguageOnDevice = async (text: string): Promise<string | undefined> => {
  const Detector = getLanguageDetector();

  if (!Detector || typeof Detector.create !== 'function') {
    return undefined;
  }

  try {
    if (typeof Detector.availability === 'function') {
      const availability = await Detector.availability();

      if (availability === 'unavailable') {
        return undefined;
      }
    }

    const detector = await Detector.create();
    const results = await detector.detect(text);
    const detected = results?.[0]?.detectedLanguage;

    if (!detected) {
      return undefined;
    }

    return String(detected).split('-')[0].toLowerCase();
  } catch (e) {
    return undefined;
  }
};

const translateOnDevice = async (text: string, target: string): Promise<TranslationResult | undefined> => {
  const Translator = getTranslator();

  if (!Translator || typeof Translator.create !== 'function') {
    return undefined;
  }

  try {
    const sourceLang = await detectLanguageOnDevice(text);

    if (!sourceLang) {
      return undefined;
    }

    if (sourceLang === target) {
      return { text, sourceLang, provider: 'on-device', sameLanguage: true };
    }

    if (typeof Translator.availability === 'function') {
      const availability = await Translator.availability({
        sourceLanguage: sourceLang,
        targetLanguage: target,
      });

      if (availability === 'unavailable') {
        return undefined;
      }
    }

    const translator = await Translator.create({
      sourceLanguage: sourceLang,
      targetLanguage: target,
    });

    const translated = await translator.translate(text);

    if (typeof translated !== 'string' || translated.length === 0) {
      return undefined;
    }

    return { text: translated, sourceLang, provider: 'on-device' };
  } catch (e) {
    return undefined;
  }
};

const translateWithLibreTranslate = async (
  text: string,
  target: string,
  settings: TranslationSettings,
): Promise<TranslationResult | undefined> => {
  const baseUrl = settings.libreTranslateUrl.trim().replace(/\/+$/, '');

  if (baseUrl.length === 0) {
    return undefined;
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 20_000);

  try {
    const payload: Record<string, string> = {
      q: text,
      source: 'auto',
      target,
      format: 'text',
    };

    const apiKey = settings.libreTranslateApiKey.trim();

    if (apiKey.length > 0) {
      payload.api_key = apiKey;
    }

    const response = await fetch(`${baseUrl}/translate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      signal: controller.signal,
    });

    if (!response.ok) {
      return undefined;
    }

    const data = await response.json();

    if (typeof data?.translatedText !== 'string') {
      return undefined;
    }

    const detected = data?.detectedLanguage?.language;
    const sourceLang = typeof detected === 'string' ?
      detected.split('-')[0].toLowerCase() : undefined;

    return {
      text: data.translatedText,
      sourceLang,
      provider: 'libretranslate',
      sameLanguage: !!sourceLang && sourceLang === target,
    };
  } catch (e) {
    return undefined;
  } finally {
    clearTimeout(timeout);
  }
};

const cache = new Map<string, TranslationResult>();
const CACHE_LIMIT = 500;

export const clearTranslationCache = () => cache.clear();

const cacheResult = (key: string, result: TranslationResult) => {
  if (cache.size >= CACHE_LIMIT) {
    const oldest = cache.keys().next().value;

    if (oldest !== undefined) {
      cache.delete(oldest);
    }
  }

  cache.set(key, result);
};

export const translateText = async (
  text: string,
  targetLanguage?: string,
): Promise<TranslationResult> => {
  const settings = translationSettings();
  const target = (targetLanguage || settings.targetLanguage || 'en').toLowerCase();
  const trimmed = text.trim();

  if (trimmed.length === 0) {
    return { text, provider: 'on-device', sameLanguage: true };
  }

  const cacheKey = `${target}|${trimmed}`;
  const cached = cache.get(cacheKey);

  if (cached) {
    return cached;
  }

  const { replaced, entities } = protectEntities(trimmed);

  const restore = (result: TranslationResult): TranslationResult => ({
    ...result,
    text: restoreEntities(result.text, entities),
  });

  const onDevice = await translateOnDevice(replaced, target);

  if (onDevice) {
    const result = restore(onDevice);
    cacheResult(cacheKey, result);
    return result;
  }

  const libre = await translateWithLibreTranslate(replaced, target, settings);

  if (libre) {
    const result = restore(libre);
    cacheResult(cacheKey, result);
    return result;
  }

  throw new Error('Translation is not available');
};
