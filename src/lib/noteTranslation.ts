import { getLang } from "../utils";
import { getStorage, setStorage } from "./localStore";

// ---------------------------------------------------------------------------
// Note translation (#133)
//
// Design constraints:
// - Translation only ever runs after an explicit user action (tapping
//   "Translate"). Note text is never sent anywhere automatically.
// - No undocumented endpoints and no bundled API keys. Providers, in order:
//   1. The browser's built-in Translator API (on-device, zero config).
//   2. A user-configured LibreTranslate-compatible endpoint (self-hostable).
// - Nostr entities, URLs, hashtags, invoices and addresses are shielded
//   before translation and restored afterwards, so they are never mangled.
// - Results are cached (bounded) keyed by content hash + target language.
// ---------------------------------------------------------------------------

export type TranslationProviderMode = 'auto' | 'browser' | 'libretranslate';

export type TranslationSettings = {
  // BCP-47 tag, or '' to follow the browser language.
  targetLanguage: string,
  provider: TranslationProviderMode,
  libreTranslateEndpoint: string,
  libreTranslateApiKey: string,
};

export const defaultTranslationSettings: TranslationSettings = {
  targetLanguage: '',
  provider: 'auto',
  libreTranslateEndpoint: '',
  libreTranslateApiKey: '',
};

export type TranslationResult = {
  text: string,
  sourceLanguage: string | undefined,
  targetLanguage: string,
  provider: 'browser' | 'libretranslate',
};

export type TranslationOutcome =
  | { status: 'translated', result: TranslationResult }
  | { status: 'same-language', sourceLanguage: string }
  | { status: 'not-translatable' }
  | { status: 'unavailable' };

// ---------------------------------------------------------------------------
// Settings persistence (device-local, via the existing LocalStore)
// ---------------------------------------------------------------------------

export const readTranslationSettings = (pubkey: string | undefined): TranslationSettings => {
  if (!pubkey) return { ...defaultTranslationSettings };

  const stored = getStorage(pubkey).translationSettings;

  return { ...defaultTranslationSettings, ...(stored || {}) };
};

export const saveTranslationSettings = (pubkey: string | undefined, settings: TranslationSettings) => {
  if (!pubkey) return;

  const store = getStorage(pubkey);
  store.translationSettings = { ...settings };
  setStorage(pubkey, store);
};

export const resolveTargetLanguage = (settings: TranslationSettings): string => {
  return normalizeLanguage(settings.targetLanguage || getLang() || 'en').full;
};

// ---------------------------------------------------------------------------
// Language helpers
// ---------------------------------------------------------------------------

export const normalizeLanguage = (tag: string): { full: string, base: string } => {
  const cleaned = (tag || '').trim().replace(/_/g, '-');

  if (!cleaned) return { full: 'en', base: 'en' };

  try {
    const locale = new Intl.Locale(cleaned);
    const full = locale.toString();
    return { full, base: locale.language.toLowerCase() };
  } catch {
    const base = cleaned.split('-')[0].toLowerCase();
    return { full: base || 'en', base: base || 'en' };
  }
};

export const languageDisplayName = (tag: string, inLanguage: string): string => {
  try {
    const names = new Intl.DisplayNames([inLanguage], { type: 'language' });
    return names.of(tag) || tag;
  } catch {
    return tag;
  }
};

// Languages offered in the settings picker. Values are BCP-47 tags; the
// LibreTranslate provider maps them to ISO 639-1 where needed.
export const translationLanguages: { value: string, label: string }[] = [
  { value: '', label: 'Browser language' },
  { value: 'en', label: 'English' },
  { value: 'es', label: 'Español' },
  { value: 'pt', label: 'Português' },
  { value: 'de', label: 'Deutsch' },
  { value: 'fr', label: 'Français' },
  { value: 'it', label: 'Italiano' },
  { value: 'nl', label: 'Nederlands' },
  { value: 'pl', label: 'Polski' },
  { value: 'ru', label: 'Русский' },
  { value: 'uk', label: 'Українська' },
  { value: 'tr', label: 'Türkçe' },
  { value: 'ar', label: 'العربية' },
  { value: 'fa', label: 'فارسی' },
  { value: 'hi', label: 'हिन्दी' },
  { value: 'id', label: 'Bahasa Indonesia' },
  { value: 'vi', label: 'Tiếng Việt' },
  { value: 'th', label: 'ไทย' },
  { value: 'ja', label: '日本語' },
  { value: 'ko', label: '한국어' },
  { value: 'zh-CN', label: '简体中文' },
  { value: 'zh-TW', label: '繁體中文' },
  { value: 'sv', label: 'Svenska' },
  { value: 'fi', label: 'Suomi' },
  { value: 'cs', label: 'Čeština' },
  { value: 'el', label: 'Ελληνικά' },
  { value: 'he', label: 'עברית' },
];

// ---------------------------------------------------------------------------
// Entity shielding
//
// Protected spans are replaced with markers of the form `${prefix}${i}${prefix}`
// where `prefix` is chosen so that it does not occur anywhere in the source
// text. Restoration is a single regex pass, so restored entity text is never
// rescanned and can never collide with a marker (the prefix is absent from
// the source, hence absent from every entity). This keeps shield/restore a
// true round-trip even for adversarial inputs such as URLs that contain
// marker-like substrings.
// ---------------------------------------------------------------------------

const BECH32 = '[qpzry9x8gf2tvdw0s3jn54khce6mua7l]';

const ENTITY_PATTERNS: RegExp[] = [
  // nostr: URIs and bare bech32 identifiers (npub, nprofile, note, nevent,
  // naddr, nrelay). nsec is intentionally included so a pasted secret key is
  // never sent to a translation provider.
  new RegExp(`nostr:(?:npub|nprofile|note|nevent|naddr|nrelay|nsec)1${BECH32}+`, 'gi'),
  new RegExp(`\\b(?:npub|nprofile|note|nevent|naddr|nrelay|nsec)1${BECH32}+\\b`, 'gi'),
  // Legacy positional tag mentions: #[0], #[12], ...
  /#\[\d+\]/g,
  // Unified bitcoin URIs carrying a lightning invoice.
  /\bbitcoin:\S*?lightning=(?:lnbc|lntb|lnbcrt)[a-z0-9]+/gi,
  // Lightning invoices and LNURL.
  /\bln(?:bc|tb|bcrt)[a-z0-9]{20,}\b/gi,
  new RegExp(`\\blnurl1${BECH32}+\\b`, 'gi'),
  // Cashu tokens.
  /\bcashu[AB][a-zA-Z0-9\-_]{20,}\b/g,
  // Bitcoin addresses (bech32 + legacy base58).
  new RegExp(`\\bbc1${BECH32}{8,}\\b`, 'gi'),
  /\b[13][a-km-zA-HJ-NP-Z1-9]{25,39}\b/g,
  // URLs (trailing sentence punctuation is peeled off below).
  /https?:\/\/\S+/gi,
  // Lightning addresses and e-mail-like tokens.
  /\b[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}\b/g,
  // Hashtags (unicode-aware).
  /#[\p{L}\p{N}_]+/gu,
  // Custom emoji shortcodes.
  /:[a-zA-Z0-9_+-]+:/g,
];

const TRAILING_PUNCTUATION = /[.,;:!?)\]}>'"]+$/;

export type ShieldedText = {
  payload: string,
  slots: string[],
  prefix: string,
};

const pickPrefix = (source: string): string => {
  // Deterministic candidates derived from the content hash; the first one
  // absent from the source wins. The fallback appends private-use chars,
  // which cannot be produced by the loop above more than a few times.
  const seed = hashText(source);
  let candidate = `NTX${seed}`;

  while (source.includes(candidate)) {
    candidate = `${candidate}X`;
  }

  return candidate;
};

export const shieldNoteText = (text: string): ShieldedText => {
  const prefix = pickPrefix(text);
  const slots: string[] = [];

  let payload = text;

  for (const pattern of ENTITY_PATTERNS) {
    payload = payload.replace(pattern, (match) => {
      let entity = match;
      let suffix = '';

      if (/^https?:\/\//i.test(match)) {
        const trailing = match.match(TRAILING_PUNCTUATION);
        if (trailing && trailing[0].length < match.length) {
          suffix = trailing[0];
          entity = match.slice(0, match.length - suffix.length);
        }
      }

      const index = slots.length;
      slots.push(entity);
      return `${prefix}${index}${prefix}${suffix}`;
    });
  }

  return { payload, slots, prefix };
};

export const restoreNoteText = (payload: string, slots: string[], prefix: string): string => {
  if (slots.length === 0) return payload;

  const escaped = prefix.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const marker = new RegExp(`${escaped}(\\d+)${escaped}`, 'g');

  return payload.replace(marker, (whole, indexText: string) => {
    const index = Number(indexText);
    return index >= 0 && index < slots.length ? slots[index] : whole;
  });
};

// ---------------------------------------------------------------------------
// Translatability + hashing
// ---------------------------------------------------------------------------

const LETTER = /\p{L}/gu;

export const countLetters = (text: string): number => {
  return (text.match(LETTER) || []).length;
};

// Letters in the shielded payload excluding the markers themselves (markers
// contain letters, so counting them would make entity-only notes look like
// prose).
export const countPayloadLetters = (shielded: ShieldedText): number => {
  const escaped = shielded.prefix.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const withoutMarkers = shielded.payload.replace(new RegExp(`${escaped}\\d+${escaped}`, 'g'), ' ');

  return countLetters(withoutMarkers);
};

export const isTranslatableText = (text: string): boolean => {
  if (!text) return false;

  return countPayloadLetters(shieldNoteText(text)) >= 3;
};

export const hashText = (text: string): string => {
  // FNV-1a 32-bit, hex encoded. Used for cache keys and marker prefixes;
  // collision resistance beyond that is not required.
  let hash = 0x811c9dc5;

  for (let i = 0; i < text.length; i++) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }

  return (hash >>> 0).toString(16).padStart(8, '0');
};

// ---------------------------------------------------------------------------
// Bounded translation cache (memory + localStorage)
// ---------------------------------------------------------------------------

type CacheEntry = {
  text: string,
  sourceLanguage: string | undefined,
  provider: 'browser' | 'libretranslate',
};

const CACHE_STORAGE_KEY = 'primalNoteTranslations';
const CACHE_MAX_ENTRIES = 200;
const CACHE_MAX_BYTES = 256 * 1024;

const cache = new Map<string, CacheEntry>();
let cacheLoaded = false;

const cacheKey = (payload: string, targetLanguage: string, providerMode: TranslationProviderMode) => {
  return `${hashText(payload)}:${targetLanguage}:${providerMode}`;
};

const loadCache = () => {
  if (cacheLoaded) return;
  cacheLoaded = true;

  try {
    const raw = localStorage.getItem(CACHE_STORAGE_KEY);
    if (!raw) return;

    const entries = JSON.parse(raw) as [string, CacheEntry][];
    for (const [key, entry] of entries.slice(-CACHE_MAX_ENTRIES)) {
      if (entry && typeof entry.text === 'string') {
        cache.set(key, entry);
      }
    }
  } catch {
    // A corrupt cache must never break note rendering.
  }
};

const persistCache = () => {
  try {
    let serialized = JSON.stringify([...cache.entries()]);

    while (serialized.length > CACHE_MAX_BYTES && cache.size > 0) {
      const oldest = cache.keys().next().value as string;
      cache.delete(oldest);
      serialized = JSON.stringify([...cache.entries()]);
    }

    localStorage.setItem(CACHE_STORAGE_KEY, serialized);
  } catch {
    // Storage full or unavailable: the in-memory cache still works.
  }
};

const cacheGet = (key: string): CacheEntry | undefined => {
  loadCache();

  const entry = cache.get(key);
  if (!entry) return undefined;

  // Refresh LRU position.
  cache.delete(key);
  cache.set(key, entry);
  return entry;
};

const cacheSet = (key: string, entry: CacheEntry) => {
  loadCache();

  cache.delete(key);
  cache.set(key, entry);

  while (cache.size > CACHE_MAX_ENTRIES) {
    const oldest = cache.keys().next().value as string;
    cache.delete(oldest);
  }

  persistCache();
};

export const clearTranslationCache = () => {
  cache.clear();
  cacheLoaded = true;

  try {
    localStorage.removeItem(CACHE_STORAGE_KEY);
  } catch {
    // ignore
  }
};

// ---------------------------------------------------------------------------
// Providers
// ---------------------------------------------------------------------------

// Minimal typings for the Translator / LanguageDetector web APIs, which are
// not part of the TypeScript DOM lib version used by this project.
type BrowserTranslator = {
  translate: (text: string) => Promise<string>,
  destroy?: () => void,
};

type BrowserLanguageDetector = {
  detect: (text: string) => Promise<{ detectedLanguage: string, confidence: number }[]>,
  destroy?: () => void,
};

type TranslatorFactory = {
  availability: (options: { sourceLanguage: string, targetLanguage: string }) => Promise<string>,
  create: (options: { sourceLanguage: string, targetLanguage: string }) => Promise<BrowserTranslator>,
};

type LanguageDetectorFactory = {
  availability: () => Promise<string>,
  create: () => Promise<BrowserLanguageDetector>,
};

const translatorFactory = (): TranslatorFactory | undefined => {
  return (globalThis as any).Translator as TranslatorFactory | undefined;
};

const languageDetectorFactory = (): LanguageDetectorFactory | undefined => {
  return (globalThis as any).LanguageDetector as LanguageDetectorFactory | undefined;
};

export const browserTranslationAvailable = (): boolean => {
  return !!translatorFactory();
};

export const detectLanguage = async (text: string): Promise<string | undefined> => {
  const factory = languageDetectorFactory();
  if (!factory) return undefined;

  try {
    const availability = await factory.availability();
    if (availability === 'unavailable') return undefined;

    const detector = await factory.create();
    try {
      const results = await detector.detect(text.slice(0, 1000));
      const best = results && results[0];
      return best && best.confidence >= 0.5 ? best.detectedLanguage : undefined;
    } finally {
      detector.destroy?.();
    }
  } catch {
    return undefined;
  }
};

const translateWithBrowser = async (
  text: string,
  sourceLanguage: string,
  targetLanguage: string,
): Promise<string> => {
  const factory = translatorFactory();
  if (!factory) throw new Error('Browser translation is not available');

  const availability = await factory.availability({ sourceLanguage, targetLanguage });
  if (availability === 'unavailable') {
    throw new Error(`Browser translation does not support ${sourceLanguage} -> ${targetLanguage}`);
  }

  const translator = await factory.create({ sourceLanguage, targetLanguage });
  try {
    return await translator.translate(text);
  } finally {
    translator.destroy?.();
  }
};

const normalizeLibreEndpoint = (endpoint: string): string => {
  return endpoint.trim().replace(/\/+$/, '').replace(/\/translate$/, '');
};

const translateWithLibre = async (
  text: string,
  sourceLanguage: string | undefined,
  targetLanguage: string,
  settings: TranslationSettings,
  signal?: AbortSignal,
): Promise<{ text: string, sourceLanguage: string | undefined }> => {
  const base = normalizeLibreEndpoint(settings.libreTranslateEndpoint);
  if (!base) throw new Error('No LibreTranslate endpoint configured');

  const timeout = AbortSignal.timeout(15000);
  // AbortSignal.any is not available in older browsers; fall back to the
  // timeout alone (component-level abort then just drops the result).
  const combined = signal && typeof AbortSignal.any === 'function'
    ? AbortSignal.any([signal, timeout])
    : timeout;

  const response = await fetch(`${base}/translate`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      q: text,
      source: sourceLanguage ? normalizeLanguage(sourceLanguage).base : 'auto',
      target: normalizeLanguage(targetLanguage).base,
      format: 'text',
      ...(settings.libreTranslateApiKey ? { api_key: settings.libreTranslateApiKey } : {}),
    }),
    signal: combined,
  });

  if (!response.ok) {
    throw new Error(`LibreTranslate request failed (${response.status})`);
  }

  const data = await response.json() as {
    translatedText?: string,
    detectedLanguage?: { language?: string, confidence?: number },
  };

  if (!data.translatedText) {
    throw new Error('LibreTranslate returned no translation');
  }

  return {
    text: data.translatedText,
    sourceLanguage: data.detectedLanguage?.language,
  };
};

// ---------------------------------------------------------------------------
// Main entry point
// ---------------------------------------------------------------------------

export const translateNoteText = async (
  noteText: string,
  settings: TranslationSettings,
  signal?: AbortSignal,
): Promise<TranslationOutcome> => {
  const target = resolveTargetLanguage(settings);
  const targetBase = normalizeLanguage(target).base;

  const shielded = shieldNoteText(noteText);
  const { payload, slots, prefix } = shielded;

  if (countPayloadLetters(shielded) < 3) {
    return { status: 'not-translatable' };
  }

  const key = cacheKey(payload, target, settings.provider);
  const cached = cacheGet(key);

  if (cached) {
    return {
      status: 'translated',
      result: {
        text: restoreNoteText(cached.text, slots, prefix),
        sourceLanguage: cached.sourceLanguage,
        targetLanguage: target,
        provider: cached.provider,
      },
    };
  }

  const detected = await detectLanguage(payload);

  if (detected && normalizeLanguage(detected).base === targetBase) {
    return { status: 'same-language', sourceLanguage: detected };
  }

  const wantBrowser = settings.provider === 'auto' || settings.provider === 'browser';
  const wantLibre = settings.provider === 'auto' || settings.provider === 'libretranslate';

  let lastError: unknown;

  if (wantBrowser && browserTranslationAvailable() && detected) {
    try {
      const translated = await translateWithBrowser(payload, detected, target);
      cacheSet(key, { text: translated, sourceLanguage: detected, provider: 'browser' });

      return {
        status: 'translated',
        result: {
          text: restoreNoteText(translated, slots, prefix),
          sourceLanguage: detected,
          targetLanguage: target,
          provider: 'browser',
        },
      };
    } catch (error) {
      lastError = error;
      if (settings.provider === 'browser') throw error;
    }
  } else if (settings.provider === 'browser' && !browserTranslationAvailable()) {
    return { status: 'unavailable' };
  }

  if (wantLibre && settings.libreTranslateEndpoint.trim()) {
    const { text: translated, sourceLanguage } = await translateWithLibre(
      payload, detected, target, settings, signal,
    );

    const source = sourceLanguage || detected;

    if (source && normalizeLanguage(source).base === targetBase) {
      return { status: 'same-language', sourceLanguage: source };
    }

    cacheSet(key, { text: translated, sourceLanguage: source, provider: 'libretranslate' });

    return {
      status: 'translated',
      result: {
        text: restoreNoteText(translated, slots, prefix),
        sourceLanguage: source,
        targetLanguage: target,
        provider: 'libretranslate',
      },
    };
  }

  if (lastError) throw lastError;

  return { status: 'unavailable' };
};
