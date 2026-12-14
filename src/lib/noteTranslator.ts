export type TranslationProvider = 'browser' | 'libretranslate' | 'mymemory';

export type NoteTranslationResult = {
  translatedText: string;
  sourceLanguage?: string;
  targetLanguage: string;
  provider: TranslationProvider;
};

export type TranslateNoteOptions = {
  noteId?: string;
  targetLanguage?: string;
  signal?: AbortSignal;
  fetchImpl?: typeof fetch;
  customEndpoint?: string;
};

type BrowserLanguageDetection = {
  detectedLanguage?: string;
  confidence?: number;
};

type BrowserLanguageDetectorInstance = {
  detect: (input: string) => Promise<BrowserLanguageDetection[]>;
  destroy?: () => void;
};

type BrowserLanguageDetectorGlobal = {
  availability?: () => Promise<string>;
  create: () => Promise<BrowserLanguageDetectorInstance>;
};

type BrowserTranslatorInstance = {
  translate: (input: string) => Promise<string>;
  destroy?: () => void;
};

type BrowserTranslatorGlobal = {
  availability?: (opts: { sourceLanguage: string; targetLanguage: string }) => Promise<string>;
  create: (opts: { sourceLanguage: string; targetLanguage: string }) => Promise<BrowserTranslatorInstance>;
};

const MAX_CACHE_ENTRIES = 200;
const MYMEMORY_MAX_CHUNK_CHARS = 450;
const REQUEST_TIMEOUT_MS = 12_000;

const translationCache = new Map<string, NoteTranslationResult>();

// Matches Nostr entities, URLs, lightning invoices/LNURLs, hashtags, and custom emoji shortcodes.
const PROTECTED_TOKEN_REGEX =
  /(?:nostr:(?:npub|nprofile|note|nevent|naddr|nsec)1[023456789acdefghjklmnpqrstuvwxyz]+|\b(?:npub|nprofile|note|nevent|naddr)1[023456789acdefghjklmnpqrstuvwxyz]{20,}\b|https?:\/\/[^\s<>()]+|\b(?:lnbc|lntb|lnbcrt|lnurl)[0-9a-z]{20,}\b|(?:^|(?<=\s))#[A-Za-z0-9_\u00C0-\u024F]+|:[a-zA-Z0-9_+-]{2,40}:)/gi;

export function normalizeLanguageCode(lang?: string | null): string {
  if (!lang || typeof lang !== 'string') return 'en';
  const cleaned = lang.trim().toLowerCase().replace('_', '-');
  if (!cleaned || cleaned === 'und' || cleaned === 'auto') return 'en';
  const [base] = cleaned.split('-');
  return base || 'en';
}

export function getUserPreferredLanguage(): string {
  if (typeof navigator === 'undefined') return 'en';
  const primary =
    (Array.isArray(navigator.languages) && navigator.languages.length > 0
      ? navigator.languages[0]
      : navigator.language) || 'en';
  return normalizeLanguageCode(primary);
}

export function formatLanguageName(langCode: string, displayLocale?: string): string {
  const normalized = normalizeLanguageCode(langCode);
  try {
    if (typeof Intl !== 'undefined' && typeof Intl.DisplayNames === 'function') {
      const displayNames = new Intl.DisplayNames([displayLocale || getUserPreferredLanguage()], {
        type: 'language',
      });
      const label = displayNames.of(normalized);
      if (label) return label;
    }
  } catch {
    // Fall back to uppercase ISO code when Intl.DisplayNames rejects a locale.
  }
  return normalized.toUpperCase();
}

export type MaskedContent = {
  maskedText: string;
  tokens: string[];
  sentinelPrefix: string;
};

/**
 * Replaces non-translatable Nostr entities, URLs, hashtags, lightning invoices,
 * and custom emoji shortcodes with collision-free sentinel tokens.
 */
export function maskProtectedTokens(content: string): MaskedContent {
  let sentinelPrefix = 'PTKN';
  while (content.includes(sentinelPrefix)) {
    sentinelPrefix += 'X';
  }

  const tokens: string[] = [];
  const maskedText = content.replace(PROTECTED_TOKEN_REGEX, (match) => {
    const idx = tokens.push(match) - 1;
    return `[[${sentinelPrefix}_${idx}]]`;
  });

  return { maskedText, tokens, sentinelPrefix };
}

/**
 * Restores masked tokens in a single pass so replacement text containing
 * sentinel-like substrings can never be re-expanded.
 */
export function restoreProtectedTokens(
  translated: string,
  tokens: string[],
  sentinelPrefix: string,
): string {
  if (tokens.length === 0) return translated;
  const escaped = sentinelPrefix.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const pattern = new RegExp(`\\[\\[\\s*${escaped}_(\\d+)\\s*\\]\\]`, 'g');
  return translated.replace(pattern, (full, idxStr: string) => {
    const idx = Number(idxStr);
    return Number.isInteger(idx) && idx >= 0 && idx < tokens.length ? tokens[idx] : full;
  });
}

/**
 * Returns true if the note contains meaningful natural-language text after
 * stripping URLs, Nostr mentions, hashtags, invoices, and punctuation.
 */
export function hasTranslatableText(content: string): boolean {
  if (!content) return false;
  const stripped = content
    .replace(PROTECTED_TOKEN_REGEX, ' ')
    .replace(/[\d\s\p{P}\p{S}]+/gu, '');
  return stripped.length >= 2;
}

/**
 * Lightweight script-based hint for non-Latin scripts so obvious cross-script
 * notes can be detected even when the browser LanguageDetector API is absent.
 */
export function detectScriptLanguageHint(text: string): string | undefined {
  const sample = text.replace(PROTECTED_TOKEN_REGEX, ' ');
  const counts: Array<[string, number]> = [
    ['ja', (sample.match(/[\u3040-\u309F\u30A0-\u30FF]/g) || []).length],
    ['ko', (sample.match(/[\uAC00-\uD7AF\u1100-\u11FF]/g) || []).length],
    ['zh', (sample.match(/[\u4E00-\u9FFF]/g) || []).length],
    ['ru', (sample.match(/[\u0400-\u04FF]/g) || []).length],
    ['ar', (sample.match(/[\u0600-\u06FF]/g) || []).length],
    ['he', (sample.match(/[\u0590-\u05FF]/g) || []).length],
    ['hi', (sample.match(/[\u0900-\u097F]/g) || []).length],
    ['th', (sample.match(/[\u0E00-\u0E7F]/g) || []).length],
    ['el', (sample.match(/[\u0370-\u03FF]/g) || []).length],
  ];

  // Japanese mixes kana + kanji; prioritize Japanese when kana is present.
  const jaCount = counts[0][1];
  if (jaCount >= 2) return 'ja';

  let bestLang: string | undefined;
  let bestCount = 0;
  for (const [lang, count] of counts) {
    if (count > bestCount) {
      bestCount = count;
      bestLang = lang;
    }
  }
  return bestCount >= 2 ? bestLang : undefined;
}

/**
 * Splits text into chunks <= maxLength without breaking protected sentinel tokens
 * or words whenever possible.
 */
export function splitIntoChunks(text: string, maxLength = MYMEMORY_MAX_CHUNK_CHARS): string[] {
  if (text.length <= maxLength) return [text];

  const chunks: string[] = [];
  let remaining = text;

  while (remaining.length > maxLength) {
    const slice = remaining.slice(0, maxLength);
    let splitAt = -1;

    const lastNewline = slice.lastIndexOf('\n');
    if (lastNewline >= Math.floor(maxLength * 0.4)) {
      splitAt = lastNewline + 1;
    } else {
      const sentenceMatch = slice.match(/^([\s\S]*[.!?。！？])\s+/);
      if (sentenceMatch && sentenceMatch[1].length >= Math.floor(maxLength * 0.4)) {
        splitAt = sentenceMatch[1].length + 1;
      } else {
        const lastSpace = slice.lastIndexOf(' ');
        if (lastSpace >= Math.floor(maxLength * 0.3)) {
          splitAt = lastSpace + 1;
        }
      }
    }

    if (splitAt <= 0) {
      splitAt = maxLength;
    }

    // Avoid splitting inside a [[PTKN_N]] placeholder.
    const openBracket = remaining.lastIndexOf('[[', splitAt);
    const closeBracket = openBracket >= 0 ? remaining.indexOf(']]', openBracket) : -1;
    if (openBracket > 0 && closeBracket >= splitAt) {
      splitAt = openBracket;
    }

    chunks.push(remaining.slice(0, splitAt));
    remaining = remaining.slice(splitAt);
  }

  if (remaining.length > 0) {
    chunks.push(remaining);
  }
  return chunks;
}

function setCachedTranslation(key: string, value: NoteTranslationResult): void {
  if (translationCache.has(key)) {
    translationCache.delete(key);
  } else if (translationCache.size >= MAX_CACHE_ENTRIES) {
    const oldestKey = translationCache.keys().next().value;
    if (oldestKey !== undefined) {
      translationCache.delete(oldestKey);
    }
  }
  translationCache.set(key, value);
}

export function getCachedTranslation(
  noteId: string,
  targetLanguage: string,
): NoteTranslationResult | undefined {
  return translationCache.get(`${noteId}:${normalizeLanguageCode(targetLanguage)}`);
}

export function clearTranslationCache(): void {
  translationCache.clear();
}

function getBrowserLanguageDetector(): BrowserLanguageDetectorGlobal | undefined {
  const g = globalThis as unknown as { LanguageDetector?: BrowserLanguageDetectorGlobal };
  return g.LanguageDetector && typeof g.LanguageDetector.create === 'function'
    ? g.LanguageDetector
    : undefined;
}

function getBrowserTranslator(): BrowserTranslatorGlobal | undefined {
  const g = globalThis as unknown as { Translator?: BrowserTranslatorGlobal };
  return g.Translator && typeof g.Translator.create === 'function'
    ? g.Translator
    : undefined;
}

async function detectSourceLanguageBrowser(text: string): Promise<string | undefined> {
  const Detector = getBrowserLanguageDetector();
  if (!Detector) return detectScriptLanguageHint(text);

  try {
    if (Detector.availability) {
      const avail = await Detector.availability();
      if (avail === 'unavailable') return detectScriptLanguageHint(text);
    }
    const detector = await Detector.create();
    try {
      const results = await detector.detect(text);
      const top = results?.[0];
      if (top?.detectedLanguage && top.detectedLanguage !== 'und' && (top.confidence ?? 0) >= 0.4) {
        return normalizeLanguageCode(top.detectedLanguage);
      }
    } finally {
      detector.destroy?.();
    }
  } catch {
    // Fall back to script hint on any browser API failure.
  }

  return detectScriptLanguageHint(text);
}

async function tryBrowserTranslate(
  maskedText: string,
  targetLanguage: string,
): Promise<NoteTranslationResult | null> {
  const Translator = getBrowserTranslator();
  if (!Translator) return null;

  const sourceLanguage = await detectSourceLanguageBrowser(maskedText);
  if (!sourceLanguage || sourceLanguage === targetLanguage) return null;

  try {
    if (Translator.availability) {
      const avail = await Translator.availability({ sourceLanguage, targetLanguage });
      if (avail === 'unavailable') return null;
    }
    const translator = await Translator.create({ sourceLanguage, targetLanguage });
    try {
      const translatedText = await translator.translate(maskedText);
      if (!translatedText) return null;
      return {
        translatedText,
        sourceLanguage,
        targetLanguage,
        provider: 'browser',
      };
    } finally {
      translator.destroy?.();
    }
  } catch {
    return null;
  }
}

async function fetchWithTimeout(
  fetchImpl: typeof fetch,
  url: string,
  init: RequestInit,
  externalSignal?: AbortSignal,
): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

  const onExternalAbort = () => controller.abort();
  if (externalSignal) {
    if (externalSignal.aborted) {
      clearTimeout(timer);
      controller.abort();
    } else {
      externalSignal.addEventListener('abort', onExternalAbort, { once: true });
    }
  }

  try {
    return await fetchImpl(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
    externalSignal?.removeEventListener('abort', onExternalAbort);
  }
}

async function translateViaLibreTranslate(
  maskedText: string,
  targetLanguage: string,
  endpoint: string,
  fetchImpl: typeof fetch,
  signal?: AbortSignal,
): Promise<NoteTranslationResult> {
  const response = await fetchWithTimeout(
    fetchImpl,
    endpoint,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        q: maskedText,
        source: 'auto',
        target: targetLanguage,
        format: 'text',
      }),
    },
    signal,
  );

  if (!response.ok) {
    throw new Error(`Translation endpoint returned HTTP ${response.status}`);
  }

  const data = (await response.json()) as {
    translatedText?: string;
    detectedLanguage?: { language?: string };
  };
  if (!data.translatedText) {
    throw new Error('Translation endpoint returned empty text');
  }

  return {
    translatedText: data.translatedText,
    sourceLanguage: data.detectedLanguage?.language
      ? normalizeLanguageCode(data.detectedLanguage.language)
      : undefined,
    targetLanguage,
    provider: 'libretranslate',
  };
}

async function translateViaMyMemory(
  maskedText: string,
  targetLanguage: string,
  fetchImpl: typeof fetch,
  signal?: AbortSignal,
): Promise<NoteTranslationResult> {
  const chunks = splitIntoChunks(maskedText, MYMEMORY_MAX_CHUNK_CHARS);
  const translatedChunks: string[] = [];
  let detectedSource: string | undefined = detectScriptLanguageHint(maskedText);

  for (const chunk of chunks) {
    const trimmed = chunk.trim();
    if (!trimmed) {
      translatedChunks.push(chunk);
      continue;
    }

    const sourceParam = detectedSource && detectedSource !== targetLanguage ? detectedSource : 'autodetect';
    const url =
      `https://api.mymemory.translated.net/get?q=${encodeURIComponent(chunk)}` +
      `&langpair=${encodeURIComponent(`${sourceParam}|${targetLanguage}`)}`;

    const response = await fetchWithTimeout(fetchImpl, url, { method: 'GET' }, signal);
    if (!response.ok) {
      throw new Error(`MyMemory returned HTTP ${response.status}`);
    }

    const payload = (await response.json()) as {
      responseStatus?: number;
      responseDetails?: string;
      responseData?: {
        translatedText?: string;
        detectedLanguage?: string;
      };
    };

    if (payload.responseStatus && payload.responseStatus >= 400) {
      throw new Error(payload.responseDetails || `MyMemory error ${payload.responseStatus}`);
    }

    const chunkTranslation = payload.responseData?.translatedText;
    if (!chunkTranslation) {
      throw new Error('MyMemory returned empty translation');
    }

    if (!detectedSource && payload.responseData?.detectedLanguage) {
      detectedSource = normalizeLanguageCode(payload.responseData.detectedLanguage);
    }

    translatedChunks.push(chunkTranslation);
  }

  return {
    translatedText: translatedChunks.join(''),
    sourceLanguage: detectedSource,
    targetLanguage,
    provider: 'mymemory',
  };
}

function getConfiguredTranslateEndpoint(): string | undefined {
  try {
    const metaEnv = (import.meta as unknown as { env?: Record<string, string | undefined> }).env;
    const configured = metaEnv?.VITE_TRANSLATE_API_URL?.trim();
    return configured || undefined;
  } catch {
    return undefined;
  }
}

export async function translateNoteContent(
  content: string,
  options: TranslateNoteOptions = {},
): Promise<NoteTranslationResult> {
  const targetLanguage = normalizeLanguageCode(options.targetLanguage || getUserPreferredLanguage());
  const cacheKey = options.noteId ? `${options.noteId}:${targetLanguage}` : undefined;

  if (cacheKey) {
    const cached = translationCache.get(cacheKey);
    if (cached) return cached;
  }

  if (!hasTranslatableText(content)) {
    return {
      translatedText: content,
      targetLanguage,
      provider: 'browser',
    };
  }

  const { maskedText, tokens, sentinelPrefix } = maskProtectedTokens(content);
  const fetchImpl = options.fetchImpl || globalThis.fetch;

  let rawResult: NoteTranslationResult | null = await tryBrowserTranslate(maskedText, targetLanguage);

  if (!rawResult) {
    const endpoint = options.customEndpoint || getConfiguredTranslateEndpoint();
    if (endpoint) {
      rawResult = await translateViaLibreTranslate(
        maskedText,
        targetLanguage,
        endpoint,
        fetchImpl,
        options.signal,
      );
    } else {
      rawResult = await translateViaMyMemory(
        maskedText,
        targetLanguage,
        fetchImpl,
        options.signal,
      );
    }
  }

  const finalResult: NoteTranslationResult = {
    ...rawResult,
    translatedText: restoreProtectedTokens(rawResult.translatedText, tokens, sentinelPrefix),
  };

  if (cacheKey) {
    setCachedTranslation(cacheKey, finalResult);
  }

  return finalResult;
}
