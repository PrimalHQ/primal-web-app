// On-demand note translation helpers (issue #133).
//
// This module is intentionally self-contained (no imports from the rest of the
// app) so the pure logic can be unit-tested without a bundler.
//
// Privacy model:
//  - Nothing is sent anywhere until the reader presses "Translate".
//  - When the browser provides the on-device Translator / LanguageDetector
//    APIs they are preferred and no network request leaves the device.
//  - Otherwise only a LibreTranslate-compatible endpoint configured by the
//    reader is used. There is no default third-party endpoint.

export type TranslationProviderId = 'on-device' | 'libretranslate';

export type TranslationSettings = {
  onDeviceEnabled: boolean,
  endpoint: string,
  apiKey: string,
  // Empty string means "use the browser/UI language".
  targetLanguage: string,
};

export const DEFAULT_TRANSLATION_SETTINGS: TranslationSettings = {
  onDeviceEnabled: true,
  endpoint: '',
  apiKey: '',
  targetLanguage: '',
};

export const TRANSLATION_SETTINGS_KEY = 'noteTranslationSettings';
export const TRANSLATION_CACHE_KEY = 'noteTranslationCache';
export const TRANSLATION_CACHE_LIMIT = 200;
export const TRANSLATION_TIMEOUT_MS = 15_000;

export type TranslationErrorCode =
  | 'NOTHING_TO_TRANSLATE'
  | 'NO_PROVIDER'
  | 'PROVIDER_FAILED'
  | 'CORRUPTED'
  | 'INVALID_ENDPOINT';

export class TranslationError extends Error {
  code: TranslationErrorCode;
  detail?: string;

  constructor(code: TranslationErrorCode, message: string, detail?: string) {
    super(message);
    this.name = 'TranslationError';
    this.code = code;
    this.detail = detail;
  }
}

export const isTranslationError = (e: unknown): e is TranslationError =>
  e instanceof TranslationError || (!!e && typeof e === 'object' && (e as any).name === 'TranslationError');

// ---------------------------------------------------------------------------
// Settings
// ---------------------------------------------------------------------------

const getLocalStorage = (): Storage | undefined => {
  try {
    return typeof localStorage !== 'undefined' ? localStorage : undefined;
  } catch {
    return undefined;
  }
};

const toBoolean = (value: unknown, fallback: boolean) =>
  typeof value === 'boolean' ? value : fallback;

export const getTranslationSettings = (): TranslationSettings => {
  const storage = getLocalStorage();
  const defaults = { ...DEFAULT_TRANSLATION_SETTINGS };

  if (!storage) return defaults;

  try {
    const raw = storage.getItem(TRANSLATION_SETTINGS_KEY);
    if (!raw) return defaults;

    const parsed = JSON.parse(raw) || {};

    return {
      onDeviceEnabled: toBoolean(parsed.onDeviceEnabled, defaults.onDeviceEnabled),
      endpoint: typeof parsed.endpoint === 'string' ? parsed.endpoint.trim() : '',
      apiKey: typeof parsed.apiKey === 'string' ? parsed.apiKey : '',
      targetLanguage: typeof parsed.targetLanguage === 'string' ? parsed.targetLanguage : '',
    };
  } catch {
    return defaults;
  }
};

export const saveTranslationSettings = (settings: TranslationSettings) => {
  const storage = getLocalStorage();
  if (!storage) return;

  try {
    storage.setItem(TRANSLATION_SETTINGS_KEY, JSON.stringify({
      onDeviceEnabled: settings.onDeviceEnabled !== false,
      endpoint: (settings.endpoint || '').trim(),
      apiKey: settings.apiKey || '',
      targetLanguage: settings.targetLanguage || '',
    }));
  } catch {
    // Storage can be full or blocked; settings simply stay for this session.
  }
};

export const normalizeLanguage = (tag?: string | null): string => {
  if (!tag) return '';

  const clean = String(tag).trim().replace(/_/g, '-').toLowerCase();
  if (!clean) return '';

  return clean.split('-')[0];
};

export const getBrowserLanguage = (): string => {
  try {
    const g = globalThis as any;
    const lang = g.navigator?.languages?.[0] || g.navigator?.language || 'en';
    return normalizeLanguage(lang) || 'en';
  } catch {
    return 'en';
  }
};

export const resolveTargetLanguage = (settings: TranslationSettings): string =>
  normalizeLanguage(settings.targetLanguage) || getBrowserLanguage();

export const languageDisplayName = (code?: string | null, uiLocale?: string): string => {
  const base = normalizeLanguage(code);
  if (!base) return '';

  try {
    const DisplayNames = (Intl as any).DisplayNames;
    if (typeof DisplayNames === 'function') {
      const names = new DisplayNames([normalizeLanguage(uiLocale) || 'en'], { type: 'language' });
      const name = names.of(base);
      if (name) return name.charAt(0).toUpperCase() + name.slice(1);
    }
  } catch {
    // Fall through to the raw code below.
  }

  return base.toUpperCase();
};

// Languages offered in the settings picker (besides the browser default).
export const TRANSLATION_LANGUAGE_OPTIONS: string[] = [
  'en', 'ar', 'bn', 'de', 'el', 'es', 'fa', 'fr', 'he', 'hi', 'id', 'it', 'ja',
  'ko', 'nl', 'pl', 'pt', 'ru', 'sv', 'th', 'tr', 'uk', 'ur', 'vi', 'zh',
];

// ---------------------------------------------------------------------------
// Entity protection
// ---------------------------------------------------------------------------

export type ProtectedEntity = {
  placeholder: string,
  original: string,
};

export type ProtectedContent = {
  // Content with every protected entity replaced by a `[[n]]` placeholder.
  text: string,
  entities: ProtectedEntity[],
  // Stable hash of the original content.
  hash: string,
};

// Order matters: longer / more specific forms come first so that a URL that
// contains an `@` or a hashtag is protected as a single URL.
const ENTITY_PATTERN_SOURCE = [
  // nostr:npub1..., npub1..., note1..., nevent1..., naddr1..., nprofile1..., nrelay1...
  '(?:nostr:)?(?:npub|nprofile|note|nevent|naddr|nrelay)1[0-9a-z]+',
  // URLs (also cover www. without a scheme)
  '(?:https?:\\/\\/|www\\.)[^\\s<>"\'`]+',
  // Lightning invoices / LNURL
  '(?:lightning:)?(?:lnbc|lntb|lnbcrt|lnbs|lntbs|lnurl)[0-9a-z]+',
  // Cashu tokens
  'cashu[ab][0-9a-z_+=]{8,}',
  // Lightning addresses / e-mail addresses
  '[a-z0-9._%+\\-]+@[a-z0-9.\\-]+\\.[a-z]{2,}',
  // Bitcoin addresses
  'bc1[0-9ac-hj-np-z]{8,87}',
  // Hashtags
  '#[\\p{L}\\p{N}_\\-]+',
  // Emoji shortcodes
  ':[a-z0-9_+\\-]+:',
  // @mentions
  '@[a-z0-9_][a-z0-9_.\\-]*',
].join('|');

const ENTITY_PATTERN = new RegExp(ENTITY_PATTERN_SOURCE, 'giu');
const PLACEHOLDER_PATTERN = /\[\s*\[\s*(\d+)\s*\]\s*\]/g;

export const placeholderFor = (index: number) => `[[${index}]]`;

export const contentHash = (input: string): string => {
  // Two independent 32-bit FNV-1a style hashes so cache keys stay short while
  // collisions stay unlikely. Synchronous on purpose (usable before any await).
  let h1 = 0x811c9dc5;
  let h2 = (0x9e3779b9 ^ input.length) >>> 0;

  for (let i = 0; i < input.length; i++) {
    const c = input.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 0x01000193) >>> 0;
    h2 = Math.imul(h2 ^ c, 0x85ebca6b) >>> 0;
  }

  return h1.toString(16).padStart(8, '0') + h2.toString(16).padStart(8, '0');
};

export const protectEntities = (content: string): ProtectedContent => {
  const source = content || '';
  const entities: ProtectedEntity[] = [];

  const text = source.replace(ENTITY_PATTERN, (match) => {
    const index = entities.length;
    const placeholder = placeholderFor(index);
    entities.push({ placeholder, original: match });
    return placeholder;
  });

  return { text, entities, hash: contentHash(source) };
};

const normalizeBrackets = (value: string) =>
  value.replace(/［/g, '[').replace(/］/g, ']').replace(/【/g, '[').replace(/】/g, ']');

// Restores placeholders in the translated text. Fail-closed: if any placeholder
// is missing, duplicated, or out of range the translation is rejected instead of
// showing a note with corrupted or missing links/mentions.
export const restoreEntities = (translated: string, entities: ProtectedEntity[]): string => {
  const seen = new Set<number>();

  const restored = normalizeBrackets(translated || '').replace(PLACEHOLDER_PATTERN, (_match, rawIndex) => {
    const index = Number(rawIndex);

    if (!Number.isInteger(index) || index < 0 || index >= entities.length) {
      throw new TranslationError('CORRUPTED', 'Translation returned an unknown placeholder', `index=${rawIndex}`);
    }

    if (seen.has(index)) {
      throw new TranslationError('CORRUPTED', 'Translation duplicated a protected placeholder', `index=${index}`);
    }

    seen.add(index);
    return entities[index].original;
  });

  if (seen.size !== entities.length) {
    const missing: number[] = [];
    for (let i = 0; i < entities.length; i++) {
      if (!seen.has(i)) missing.push(i);
    }
    throw new TranslationError('CORRUPTED', 'Translation dropped a protected placeholder', `missing=${missing.join(',')}`);
  }

  return restored;
};

// True when the note has actual prose worth translating (not just a link,
// hashtag, mention, emoji code, invoice...).
export const shouldOfferTranslation = (content?: string): boolean => {
  if (!content || !content.trim()) return false;

  const { text } = protectEntities(content);
  // Remove placeholders, then anything that is not a letter or digit.
  const prose = text.replace(PLACEHOLDER_PATTERN, ' ').replace(/[^\p{L}\p{N}]+/gu, '');
  const letters = prose.match(/\p{L}/gu) || [];

  return letters.length >= 2;
};

// ---------------------------------------------------------------------------
// Cache
// ---------------------------------------------------------------------------

export type TranslationCacheEntry = {
  text: string,
  detectedLanguage?: string,
  provider?: string,
  alreadyInLanguage?: boolean,
  at: number,
};

type CacheStore = {
  entries: Record<string, TranslationCacheEntry>,
  order: string[],
};

let memoryCache: CacheStore | undefined;

const emptyCache = (): CacheStore => ({ entries: {}, order: [] });

const loadCache = (): CacheStore => {
  if (memoryCache) return memoryCache;

  const storage = getLocalStorage();
  if (storage) {
    try {
      const raw = storage.getItem(TRANSLATION_CACHE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === 'object' && parsed.entries && Array.isArray(parsed.order)) {
          memoryCache = {
            entries: parsed.entries,
            order: parsed.order.filter((key: string) => !!parsed.entries[key]),
          };
          return memoryCache;
        }
      }
    } catch {
      // Ignore a broken cache and start fresh.
    }
  }

  memoryCache = emptyCache();
  return memoryCache;
};

const persistCache = () => {
  const storage = getLocalStorage();
  if (!storage || !memoryCache) return;

  try {
    storage.setItem(TRANSLATION_CACHE_KEY, JSON.stringify(memoryCache));
  } catch {
    // Cache is a convenience; never break translation over it.
  }
};

export const translationCacheKey = (content: string, targetLanguage: string, sourceLanguage?: string) =>
  `${contentHash(content)}:${normalizeLanguage(targetLanguage) || 'en'}:${normalizeLanguage(sourceLanguage) || 'auto'}`;

export const readTranslationCache = (key: string): TranslationCacheEntry | undefined => {
  const cache = loadCache();
  const entry = cache.entries[key];
  if (!entry) return undefined;

  // Move to the most-recent end of the LRU order.
  cache.order = cache.order.filter((k) => k !== key);
  cache.order.push(key);

  return entry;
};

export const writeTranslationCache = (key: string, entry: TranslationCacheEntry) => {
  const cache = loadCache();

  cache.entries[key] = entry;
  cache.order = cache.order.filter((k) => k !== key);
  cache.order.push(key);

  while (cache.order.length > TRANSLATION_CACHE_LIMIT) {
    const oldest = cache.order.shift();
    if (oldest) delete cache.entries[oldest];
  }

  persistCache();
};

export const clearTranslationCache = () => {
  memoryCache = emptyCache();
  const storage = getLocalStorage();

  try {
    storage?.removeItem(TRANSLATION_CACHE_KEY);
  } catch {
    // ignore
  }
};

export const translationCacheSize = (): number => {
  const cache = loadCache();
  return cache.order.length;
};

// ---------------------------------------------------------------------------
// Providers
// ---------------------------------------------------------------------------

export type OnDeviceAdapter = {
  detect: (text: string) => Promise<string | undefined>,
  translate: (text: string, sourceLanguage: string, targetLanguage: string) => Promise<string>,
};

// Returns an adapter over the browser built-in Translator / LanguageDetector
// APIs (Chrome 138+ / Edge), or undefined when the browser lacks them.
export const getBrowserOnDeviceAdapter = (): OnDeviceAdapter | undefined => {
  const g = globalThis as any;
  const hasTranslator = !!g.Translator && typeof g.Translator.create === 'function';
  const hasDetector = !!g.LanguageDetector && typeof g.LanguageDetector.create === 'function';

  if (!hasTranslator || !hasDetector) return undefined;

  return {
    detect: async (text: string) => {
      try {
        if (typeof g.LanguageDetector.available === 'function') {
          const availability = await g.LanguageDetector.available();
          if (availability === 'unavailable') return undefined;
        }

        const detector = await g.LanguageDetector.create();
        const results = await detector.detect(text);
        const detected = Array.isArray(results) ? results[0] : undefined;

        return detected?.detectedLanguage ? normalizeLanguage(detected.detectedLanguage) : undefined;
      } catch {
        return undefined;
      }
    },
    translate: async (text: string, sourceLanguage: string, targetLanguage: string) => {
      try {
        if (typeof g.Translator.available === 'function') {
          const availability = await g.Translator.available({
            sourceLanguage,
            targetLanguage,
          });
          if (availability === 'unavailable') {
            throw new TranslationError('PROVIDER_FAILED', 'On-device translation is not available for this language pair');
          }
        }

        const translator = await g.Translator.create({ sourceLanguage, targetLanguage });
        const result = await translator.translate(text);

        if (typeof result !== 'string' || !result.length) {
          throw new TranslationError('PROVIDER_FAILED', 'On-device translator returned an empty result');
        }

        return result;
      } catch (e) {
        if (isTranslationError(e)) throw e;
        throw new TranslationError('PROVIDER_FAILED', 'On-device translation failed', e instanceof Error ? e.message : String(e));
      }
    },
  };
};

export const normalizeLibreEndpoint = (endpoint: string): string => {
  let value = (endpoint || '').trim();
  if (!value) return '';

  if (!/^https?:\/\//i.test(value)) value = `https://${value}`;

  try {
    const url = new URL(value);
    if (!['http:', 'https:'].includes(url.protocol)) return '';
  } catch {
    return '';
  }

  value = value.replace(/\/+$/, '');

  return /\/translate$/i.test(value) ? value : `${value}/translate`;
};

export type LibreTranslateOptions = {
  endpoint: string,
  apiKey?: string,
  target: string,
  source?: string,
  fetchFn?: typeof fetch,
  timeoutMs?: number,
};

export const callLibreTranslate = async (
  text: string,
  options: LibreTranslateOptions,
): Promise<{ text: string, detectedLanguage?: string }> => {
  const url = normalizeLibreEndpoint(options.endpoint);

  if (!url) {
    throw new TranslationError('INVALID_ENDPOINT', 'Translation endpoint is not a valid http(s) URL');
  }

  const fetchFn = options.fetchFn || (globalThis as any).fetch?.bind(globalThis);
  if (typeof fetchFn !== 'function') {
    throw new TranslationError('PROVIDER_FAILED', 'No fetch implementation available');
  }

  const body: Record<string, string> = {
    q: text,
    source: normalizeLanguage(options.source) || 'auto',
    target: normalizeLanguage(options.target) || 'en',
    format: 'text',
  };

  if (options.apiKey) body.api_key = options.apiKey;

  const controller = new AbortController();
  const timeoutMs = options.timeoutMs || TRANSLATION_TIMEOUT_MS;
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  let response: any;
  try {
    response = await fetchFn(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Accept': 'application/json',
      },
      body: JSON.stringify(body),
      signal: controller.signal,
    });
  } catch (e) {
    clearTimeout(timer);
    throw new TranslationError(
      'PROVIDER_FAILED',
      'Translation service could not be reached',
      e instanceof Error ? e.message : String(e),
    );
  } finally {
    clearTimeout(timer);
  }

  if (!response || !response.ok) {
    throw new TranslationError(
      'PROVIDER_FAILED',
      'Translation service returned an error',
      `HTTP ${response?.status ?? 'unknown'}`,
    );
  }

  let data: any;
  try {
    data = await response.json();
  } catch {
    throw new TranslationError('PROVIDER_FAILED', 'Translation service returned invalid JSON');
  }

  const translated = typeof data?.translatedText === 'string' ? data.translatedText : undefined;
  if (!translated) {
    throw new TranslationError('PROVIDER_FAILED', 'Translation service returned no translatedText');
  }

  let detected = data?.detectedLanguage;
  if (detected && typeof detected === 'object') detected = detected.language;

  return {
    text: translated,
    detectedLanguage: typeof detected === 'string' ? normalizeLanguage(detected) : undefined,
  };
};

// ---------------------------------------------------------------------------
// Orchestrator
// ---------------------------------------------------------------------------

export type TranslateNoteOptions = {
  settings?: TranslationSettings,
  targetLanguage?: string,
  // Explicit "translate from" choice for a single note; overrides detection.
  sourceLanguage?: string,
  fetchFn?: typeof fetch,
  // Test seam: pass `null` to force the network provider, or an adapter to stub it.
  onDevice?: OnDeviceAdapter | null,
  timeoutMs?: number,
};

export type TranslateNoteResult = {
  text: string,
  detectedLanguage?: string,
  targetLanguage: string,
  provider: TranslationProviderId,
  cached: boolean,
  alreadyInLanguage: boolean,
};

export const translateNoteContent = async (
  content: string,
  options: TranslateNoteOptions = {},
): Promise<TranslateNoteResult> => {
  const settings = options.settings || getTranslationSettings();
  const targetLanguage = normalizeLanguage(options.targetLanguage) || resolveTargetLanguage(settings);
  const sourceOverride = normalizeLanguage(options.sourceLanguage);

  if (!shouldOfferTranslation(content)) {
    throw new TranslationError('NOTHING_TO_TRANSLATE', 'This note has no text to translate');
  }

  const { text: protectedText, entities } = protectEntities(content);
  const cacheKey = translationCacheKey(content, targetLanguage, sourceOverride);
  const cached = readTranslationCache(cacheKey);

  if (cached) {
    return {
      text: cached.text,
      detectedLanguage: cached.detectedLanguage,
      targetLanguage,
      provider: (cached.provider as TranslationProviderId) || 'libretranslate',
      cached: true,
      alreadyInLanguage: !!cached.alreadyInLanguage,
    };
  }

  const onDevice = options.onDevice === undefined
    ? (settings.onDeviceEnabled ? getBrowserOnDeviceAdapter() : undefined)
    : (options.onDevice || undefined);

  let result: { text: string, detectedLanguage?: string } | undefined;
  let provider: TranslationProviderId | undefined;
  let alreadyInLanguage = false;
  let onDeviceError: TranslationError | undefined;

  // 1) On-device translation (no network).
  if (onDevice) {
    let source = sourceOverride;

    if (!source) {
      try {
        source = normalizeLanguage(await onDevice.detect(protectedText));
      } catch {
        source = '';
      }
    }

    if (source === targetLanguage) {
      alreadyInLanguage = true;
      result = { text: content, detectedLanguage: source };
      provider = 'on-device';
    } else if (source) {
      try {
        const translated = await onDevice.translate(protectedText, source, targetLanguage);
        result = { text: restoreEntities(translated, entities), detectedLanguage: source };
        provider = 'on-device';
      } catch (e) {
        onDeviceError = isTranslationError(e)
          ? e
          : new TranslationError('PROVIDER_FAILED', 'On-device translation failed', e instanceof Error ? e.message : String(e));
      }
    }
  }

  // 2) User-configured LibreTranslate-compatible endpoint.
  if (!result && settings.endpoint) {
    const response = await callLibreTranslate(protectedText, {
      endpoint: settings.endpoint,
      apiKey: settings.apiKey,
      target: targetLanguage,
      source: sourceOverride || 'auto',
      fetchFn: options.fetchFn,
      timeoutMs: options.timeoutMs,
    });

    const detected = normalizeLanguage(response.detectedLanguage) || sourceOverride || undefined;

    if (detected && detected === targetLanguage) {
      alreadyInLanguage = true;
      result = { text: content, detectedLanguage: detected };
    } else {
      result = { text: restoreEntities(response.text, entities), detectedLanguage: detected };
    }

    provider = 'libretranslate';
  }

  if (!result || !provider) {
    if (onDeviceError) throw onDeviceError;

    throw new TranslationError(
      'NO_PROVIDER',
      'No translation provider is available. Enable on-device translation or configure an endpoint in Settings → Translation.',
    );
  }

  if (!alreadyInLanguage) {
    writeTranslationCache(cacheKey, {
      text: result.text,
      detectedLanguage: result.detectedLanguage,
      provider,
      alreadyInLanguage,
      at: Date.now(),
    });
  }

  return {
    ...result,
    targetLanguage,
    provider,
    cached: false,
    alreadyInLanguage,
  };
};
