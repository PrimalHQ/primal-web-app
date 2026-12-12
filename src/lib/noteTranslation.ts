// Inline note translation helpers for issue #133.
//
// Privacy-first provider chain:
// 1. On-device browser Translator API (+ LanguageDetector) when available.
//    Nothing leaves the device.
// 2. A user-configured LibreTranslate-compatible endpoint, only when the
//    user has explicitly set `primal-translate-endpoint` in localStorage.
//    There is intentionally no default third-party endpoint.
//
// URLs, nostr references, Lightning invoices, hashtags and mentions are
// placeholder-protected before translation and restored afterwards.
// Restoration is fail-closed: if a placeholder is lost or mangled by a
// provider, the original text is returned instead of a corrupted note.

type TranslationProvider = 'on-device' | 'configured-endpoint' | 'none';

export type NoteTranslationResult = {
  text: string;
  sourceLanguage?: string;
  targetLanguage: string;
  provider: TranslationProvider;
};

const ENDPOINT_STORAGE_KEY = 'primal-translate-endpoint';
const API_KEY_STORAGE_KEY = 'primal-translate-api-key';
const MAX_CACHE_ENTRIES = 100;

const translationCache = new Map<string, NoteTranslationResult>();

// Order matters: protect longer / more specific tokens first.
const PROTECTED_PATTERNS: RegExp[] = [
  /https?:\/\/[^\s<>"]+/gi,
  /nostr:[a-z0-9]+/gi,
  /\b(?:npub|nsec|note|nevent|nprofile|nrelay|naddr)1[0-9a-z]{20,}\b/gi,
  /\bln(?:bc|tb|bcrt)[0-9a-z]{20,}\b/gi,
  /#[\p{L}\p{N}_]+/gu,
  /@[\p{L}\p{N}._-]+/gu,
];

export const protectTokens = (text: string) => {
  const tokens: string[] = [];
  let protectedText = text;

  for (const pattern of PROTECTED_PATTERNS) {
    protectedText = protectedText.replace(pattern, (match) => {
      const placeholder = `\uE000${tokens.length}\uE001`;
      tokens.push(match);
      return placeholder;
    });
  }

  return { protectedText, tokens };
};

export const restoreTokens = (translated: string, tokens: string[]): string | undefined => {
  let restored = translated;

  for (let index = 0; index < tokens.length; index++) {
    const placeholder = `\uE000${index}\uE001`;
    if (!restored.includes(placeholder)) return undefined;
    restored = restored.split(placeholder).join(tokens[index]);
  }

  // Any leftover placeholder markers mean the provider mangled the text.
  if (/[\uE000\uE001]/.test(restored)) return undefined;

  return restored;
};

export const normalizeLanguage = (language?: string | null): string => {
  if (!language) return 'en';
  return language.toLowerCase().split('-')[0] || 'en';
};

export const browserLanguage = (): string => {
  if (typeof navigator === 'undefined') return 'en';
  return normalizeLanguage(navigator.language);
};

const cacheKey = (text: string, targetLanguage: string) => `${targetLanguage}\u0000${text}`;

const remember = (key: string, result: NoteTranslationResult) => {
  if (translationCache.size >= MAX_CACHE_ENTRIES) {
    const oldest = translationCache.keys().next().value;
    if (oldest) translationCache.delete(oldest);
  }
  translationCache.set(key, result);
};

type LanguageDetectorLike = {
  detect: (text: string) => Promise<Array<{ detectedLanguage: string; confidence: number }>>;
};

type TranslatorLike = {
  translate: (text: string) => Promise<string>;
};

const detectLanguageOnDevice = async (text: string): Promise<string | undefined> => {
  const detectorCtor = (globalThis as any).LanguageDetector;
  if (!detectorCtor?.create) return undefined;

  try {
    if (detectorCtor.availability) {
      const availability = await detectorCtor.availability();
      if (availability === 'unavailable') return undefined;
    }
    const detector: LanguageDetectorLike = await detectorCtor.create();
    const results = await detector.detect(text);
    const best = results?.[0];
    if (!best?.detectedLanguage || best.confidence < 0.5) return undefined;
    return normalizeLanguage(best.detectedLanguage);
  } catch {
    return undefined;
  }
};

const translateOnDevice = async (
  text: string,
  sourceLanguage: string,
  targetLanguage: string,
): Promise<string | undefined> => {
  const translatorCtor = (globalThis as any).Translator;
  if (!translatorCtor?.create) return undefined;

  try {
    if (translatorCtor.availability) {
      const availability = await translatorCtor.availability({
        sourceLanguage,
        targetLanguage,
      });
      if (availability === 'unavailable') return undefined;
    }
    const translator: TranslatorLike = await translatorCtor.create({
      sourceLanguage,
      targetLanguage,
    });
    return await translator.translate(text);
  } catch {
    return undefined;
  }
};

const configuredEndpoint = (): string | undefined => {
  try {
    if (typeof localStorage === 'undefined') return undefined;
    const endpoint = localStorage.getItem(ENDPOINT_STORAGE_KEY)?.trim();
    if (!endpoint) return undefined;
    const url = new URL(endpoint);
    if (url.protocol !== 'https:' && url.hostname !== 'localhost') return undefined;
    return url.toString();
  } catch {
    return undefined;
  }
};

const translateViaConfiguredEndpoint = async (
  text: string,
  sourceLanguage: string | undefined,
  targetLanguage: string,
): Promise<string | undefined> => {
  const endpoint = configuredEndpoint();
  if (!endpoint || typeof fetch === 'undefined') return undefined;

  const body: Record<string, string> = {
    q: text,
    source: sourceLanguage || 'auto',
    target: targetLanguage,
    format: 'text',
  };

  try {
    const apiKey = localStorage.getItem(API_KEY_STORAGE_KEY)?.trim();
    if (apiKey) body.api_key = apiKey;
  } catch {
    // Ignore storage errors; the endpoint may not need a key.
  }

  const response = await fetch(endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });

  if (!response.ok) return undefined;

  const data = await response.json().catch(() => undefined);
  return typeof data?.translatedText === 'string' ? data.translatedText : undefined;
};

export const translateNote = async (
  text: string,
  targetLanguage: string = browserLanguage(),
): Promise<NoteTranslationResult> => {
  const target = normalizeLanguage(targetLanguage);
  const key = cacheKey(text, target);
  const cached = translationCache.get(key);
  if (cached) return cached;

  const { protectedText, tokens } = protectTokens(text);
  const sourceLanguage = await detectLanguageOnDevice(protectedText);

  if (sourceLanguage && sourceLanguage === target) {
    const result: NoteTranslationResult = {
      text,
      sourceLanguage,
      targetLanguage: target,
      provider: 'none',
    };
    remember(key, result);
    return result;
  }

  let translated: string | undefined;
  let provider: TranslationProvider = 'none';

  if (sourceLanguage) {
    translated = await translateOnDevice(protectedText, sourceLanguage, target);
    if (translated) provider = 'on-device';
  }

  if (!translated) {
    translated = await translateViaConfiguredEndpoint(protectedText, sourceLanguage, target);
    if (translated) provider = 'configured-endpoint';
  }

  if (!translated) {
    throw new Error('No translation provider available');
  }

  const restored = restoreTokens(translated, tokens);
  if (restored === undefined) {
    throw new Error('Translation provider corrupted protected tokens');
  }

  const result: NoteTranslationResult = {
    text: restored,
    sourceLanguage,
    targetLanguage: target,
    provider,
  };
  remember(key, result);
  return result;
};

export const translateNoteText = async (
  text: string,
  targetLanguage: string = browserLanguage(),
): Promise<string> => (await translateNote(text, targetLanguage)).text;
