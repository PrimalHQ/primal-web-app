// Inline note translation helpers.
//
// Everything in this module is framework-free and DOM-free so it can be unit
// tested with `node --test` (see noteTranslation.test.mjs).
//
// Privacy: the preferred provider is the browser's on-device Translator API
// (Chrome 138+). Only when it is not available does the user's own
// LibreTranslate-compatible endpoint get used, and only if the user configured
// one. There is no default third-party endpoint.
//
// Safety: URLs, Nostr entities, invoices, emails and hashtags are replaced by
// neutral placeholders before the text leaves the note and restored afterwards.
// Restoration fails closed: if any placeholder is missing (the provider dropped
// or rewrote it) the translation is discarded instead of showing mangled text.

export const TRANSLATION_ENDPOINT_STORAGE_KEY = 'primal-note-translation-endpoint';
export const TRANSLATION_API_KEY_STORAGE_KEY = 'primal-note-translation-api-key';

export const TRANSLATION_CACHE_LIMIT = 100;
export const MAX_TRANSLATION_CHUNK_CHARS = 1000;

export type TranslationProvider = 'device' | 'libretranslate';

export type TranslationOutcome =
  | { status: 'translated'; text: string; provider: TranslationProvider }
  | { status: 'same-language' }
  | { status: 'unavailable' }
  | { status: 'error'; message: string };

// Spans that must reach the translator untouched.
const PROTECTED_PATTERNS: RegExp[] = [
  // http(s) links (must come before hashtags/emails so fragments stay inside).
  // The last character cannot be sentence punctuation, so trailing commas or
  // periods are left outside the protected span.
  /https?:\/\/[^\s<>"'`]*[^\s<>"'`.,;:!?)\]]/gi,
  // nostr: URIs (npub, note, nevent, naddr, nprofile, nwc, ...).
  /nostr:[a-z0-9]+/gi,
  // Bare bech32 Nostr entities.
  /\b(?:npub1|nsec1|note1|nevent1|nprofile1|naddr1|nrelay1|nwc1)[02-9ac-hj-np-z]{20,}\b/gi,
  // BOLT11 invoices.
  /\bln(?:bc|tbs|bcrt)[0-9a-z]{100,}\b/gi,
  // Email addresses and NIP-05 identifiers.
  /\b[\w.+-]+@[\w-]+(?:\.[\w-]+)+\b/gi,
  // Hashtags (letters, digits, underscore, hyphen; unicode aware).
  /#[\p{L}\p{N}_-]+/gu,
];

const PLACEHOLDER_PATTERN = /⟦\s*(\d+)\s*⟧/g;

export type ProtectedText = {
  text: string;
  tokens: string[];
};

type Span = { start: number; end: number };

function findProtectedSpans(text: string): Span[] {
  const spans: Span[] = [];

  for (const pattern of PROTECTED_PATTERNS) {
    // Each pattern is global; reset before use to be safe across calls.
    pattern.lastIndex = 0;
    let match: RegExpExecArray | null;
    while ((match = pattern.exec(text)) !== null) {
      if (match[0].length > 0) {
        spans.push({ start: match.index, end: match.index + match[0].length });
      }
      // Guard against zero-length matches looping forever.
      if (match[0].length === 0) {
        pattern.lastIndex += 1;
      }
    }
  }

  spans.sort((a, b) => a.start - b.start || b.end - a.end);

  const merged: Span[] = [];
  for (const span of spans) {
    const last = merged[merged.length - 1];
    if (last && span.start < last.end) {
      last.end = Math.max(last.end, span.end);
    } else {
      merged.push({ ...span });
    }
  }

  return merged;
}

/**
 * Replaces protected spans (links, Nostr entities, invoices, emails, hashtags)
 * with placeholders `⟦0⟧`, `⟦1⟧`, ... in order of appearance.
 */
export function protectTokens(text: string): ProtectedText {
  const spans = findProtectedSpans(text);
  if (spans.length === 0) return { text, tokens: [] };

  const tokens: string[] = [];
  let result = '';
  let cursor = 0;

  for (const span of spans) {
    result += text.slice(cursor, span.start);
    const index = tokens.length;
    tokens.push(text.slice(span.start, span.end));
    result += `⟦${index}⟧`;
    cursor = span.end;
  }

  result += text.slice(cursor);

  return { text: result, tokens };
}

/**
 * Restores placeholders. Returns null (fail closed) when a placeholder is
 * missing or appears more than once, so a mangled translation is never shown.
 */
export function restoreTokens(translated: string, tokens: string[]): string | null {
  if (tokens.length === 0) return translated;

  const seen = new Set<number>();
  let invalid = false;

  const replaced = translated.replace(PLACEHOLDER_PATTERN, (_match, rawIndex: string) => {
    const index = Number(rawIndex);
    if (!Number.isInteger(index) || index < 0 || index >= tokens.length || seen.has(index)) {
      invalid = true;
      return '';
    }
    seen.add(index);
    return tokens[index];
  });

  if (invalid || seen.size !== tokens.length) return null;

  return replaced;
}

/**
 * Normalises a BCP 47 tag to its primary subtag: "es-AR" -> "es", "EN" -> "en".
 * Returns '' for missing or "und" tags.
 */
export function normalizeLanguageTag(tag?: string | null): string {
  if (!tag) return '';
  const primary = tag.trim().split(/[-_]/)[0].toLowerCase();
  if (!primary || primary === 'und' || primary === 'mul') return '';
  return primary;
}

/** Picks the user's preferred language from a list of BCP 47 tags. */
export function pickPreferredLanguage(tags?: readonly string[] | null): string {
  if (!tags) return '';
  for (const tag of tags) {
    const normalized = normalizeLanguageTag(tag);
    if (normalized) return normalized;
  }
  return '';
}

/** Browser language preference, safe to call in SSR/tests. */
export function browserPreferredLanguage(): string {
  const nav = (globalThis as any).navigator;
  if (!nav) return '';
  return pickPreferredLanguage(nav.languages) || normalizeLanguageTag(nav.language);
}

/**
 * Splits text into chunks no longer than `maxChars`, preferring paragraph and
 * sentence boundaries and never splitting inside a placeholder.
 */
export function splitForTranslation(text: string, maxChars = MAX_TRANSLATION_CHUNK_CHARS): string[] {
  if (text.length <= maxChars) return [text];

  const chunks: string[] = [];
  const paragraphs = text.split(/(\n+)/);

  const pushSentencePieces = (line: string, separator: string) => {
    const sentences = line.split(/(?<=[.!?。！？…]["'”’)\]]*\s+)/);
    let current = '';
    for (const sentence of sentences) {
      if (current && (current + sentence).length > maxChars) {
        chunks.push(current);
        current = sentence;
      } else {
        current += sentence;
      }
    }
    while (current.length > maxChars) {
      // Last resort: hard cut at a whitespace boundary.
      let cut = current.lastIndexOf(' ', maxChars);
      if (cut <= 0) cut = maxChars;
      chunks.push(current.slice(0, cut));
      current = current.slice(cut);
    }
    if (current) chunks.push(current + separator);
  };

  for (const paragraph of paragraphs) {
    if (!paragraph) continue;
    if (/^\n+$/.test(paragraph)) {
      if (chunks.length > 0) chunks[chunks.length - 1] += paragraph;
      continue;
    }
    pushSentencePieces(paragraph, '');
  }

  return chunks.filter((chunk) => chunk.length > 0);
}

// ---------------------------------------------------------------------------
// Providers
// ---------------------------------------------------------------------------

type DeviceTranslator = {
  translate: (text: string, options?: { sourceLanguage?: string; targetLanguage: string }) => Promise<string>;
};

export type DeviceWorkers = {
  availability: (input: { sourceLanguage: string; targetLanguage: string }) => Promise<string>;
  create: (input: { sourceLanguage: string; targetLanguage: string }) => Promise<DeviceTranslator>;
  detect: (text: string) => Promise<string>;
};

/**
 * Wraps the browser Translator/LanguageDetector APIs. Returns null when the
 * APIs are not available, which means "use the configured endpoint instead".
 */
export function createDeviceWorkers(): DeviceWorkers | null {
  const Translator = (globalThis as any).Translator;
  const LanguageDetector = (globalThis as any).LanguageDetector;
  if (!Translator || typeof Translator.create !== 'function') return null;

  return {
    async availability(input) {
      try {
        if (typeof Translator.availability === 'function') {
          return String(await Translator.availability(input));
        }
        return 'available';
      } catch {
        return 'unavailable';
      }
    },
    async create(input) {
      const translator = await Translator.create(input);
      return {
        translate: async (text, options) => {
          if (typeof translator.translate === 'function') {
            return String(await translator.translate(text, options as any));
          }
          return String(await translator.translate(text));
        },
      };
    },
    async detect(text) {
      if (!LanguageDetector || typeof LanguageDetector.create !== 'function') return '';
      try {
        const detector = await LanguageDetector.create();
        const results = await detector.detect(text);
        if (Array.isArray(results) && results.length > 0) {
          return String(results[0].detectedLanguage || '');
        }
      } catch {
        // Ignore: fall through to unknown source language.
      }
      return '';
    },
  };
}

export type FetchLike = (input: string, init?: any) => Promise<any>;

export type EndpointConfig = {
  endpoint: string;
  apiKey?: string;
};

export function readEndpointConfig(storage?: any): EndpointConfig | null {
  try {
    const store = storage || (globalThis as any).localStorage;
    if (!store) return null;
    const endpoint = String(store.getItem(TRANSLATION_ENDPOINT_STORAGE_KEY) || '').trim();
    if (!/^https?:\/\//i.test(endpoint)) return null;
    const apiKey = String(store.getItem(TRANSLATION_API_KEY_STORAGE_KEY) || '').trim() || undefined;
    return { endpoint, apiKey };
  } catch {
    return null;
  }
}

export async function translateWithEndpoint(
  config: EndpointConfig,
  text: string,
  sourceLanguage: string | null,
  targetLanguage: string,
  fetchImpl?: FetchLike,
): Promise<string> {
  const doFetch: FetchLike = fetchImpl || ((globalThis as any).fetch as FetchLike);
  if (typeof doFetch !== 'function') throw new Error('fetch is not available');

  const url = config.endpoint.replace(/\/+$/, '') + '/translate';
  const payload: Record<string, string> = {
    q: text,
    source: sourceLanguage || 'auto',
    target: targetLanguage,
    format: 'text',
  };
  if (config.apiKey) payload.api_key = config.apiKey;

  const response = await doFetch(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(payload),
  });

  if (!response || !response.ok) {
    const status = response ? response.status : 'network';
    throw new Error(`translation endpoint returned ${status}`);
  }

  const data = await response.json();
  if (!data || typeof data.translatedText !== 'string') {
    throw new Error('translation endpoint returned no text');
  }
  return data.translatedText;
}

// ---------------------------------------------------------------------------
// Cache
// ---------------------------------------------------------------------------

const cache = new Map<string, { text: string; provider: TranslationProvider }>();

export function cacheKey(noteId: string, targetLanguage: string): string {
  return `${noteId}::${targetLanguage}`;
}

export function getCachedTranslation(key: string) {
  const hit = cache.get(key);
  if (!hit) return undefined;
  // Refresh recency.
  cache.delete(key);
  cache.set(key, hit);
  return hit;
}

export function setCachedTranslation(key: string, value: { text: string; provider: TranslationProvider }) {
  if (cache.has(key)) cache.delete(key);
  cache.set(key, value);
  while (cache.size > TRANSLATION_CACHE_LIMIT) {
    const oldest = cache.keys().next().value;
    if (oldest === undefined) break;
    cache.delete(oldest);
  }
}

export function clearTranslationCache() {
  cache.clear();
}

export function translationCacheSize() {
  return cache.size;
}

// ---------------------------------------------------------------------------
// Orchestrator
// ---------------------------------------------------------------------------

export type TranslateDeps = {
  workers?: DeviceWorkers | null;
  endpoint?: EndpointConfig | null;
  fetchImpl?: FetchLike;
};

/**
 * Translates a note's text into the target language.
 *
 * Order: on-device browser translator, then the user's configured
 * LibreTranslate-compatible endpoint. If neither is available the outcome is
 * `unavailable` instead of calling an unknown third party.
 */
export async function translateNoteText(
  noteId: string,
  rawText: string,
  targetLanguage: string,
  deps: TranslateDeps = {},
): Promise<TranslationOutcome> {
  const target = normalizeLanguageTag(targetLanguage);
  const text = (rawText || '').trim();
  if (!target || !text) return { status: 'unavailable' };

  const key = cacheKey(noteId, target);
  const cached = getCachedTranslation(key);
  if (cached) return { status: 'translated', ...cached };

  const { text: protectedText, tokens } = protectTokens(text);

  const workers = deps.workers === undefined ? createDeviceWorkers() : deps.workers;
  const endpoint = deps.endpoint === undefined ? readEndpointConfig() : deps.endpoint;

  // 1. On-device.
  if (workers) {
    try {
      let source = await workers.detect(protectedText);
      source = normalizeLanguageTag(source);

      if (source && source === target) return { status: 'same-language' };

      if (source) {
        const availability = await workers.availability({
          sourceLanguage: source,
          targetLanguage: target,
        });
        if (availability !== 'unavailable') {
          const translator = await workers.create({ sourceLanguage: source, targetLanguage: target });
          const pieces: string[] = [];
          for (const chunk of splitForTranslation(protectedText)) {
            pieces.push(await translator.translate(chunk, { sourceLanguage: source, targetLanguage: target }));
          }
          const restored = restoreTokens(pieces.join(''), tokens);
          if (restored !== null) {
            // Same output as the original means there was nothing to translate.
            if (restored.trim() === text) return { status: 'same-language' };
            const value = { text: restored, provider: 'device' as const };
            setCachedTranslation(key, value);
            return { status: 'translated', ...value };
          }
        }
      }
    } catch {
      // Fall through to the configured endpoint.
    }
  }

  // 2. User-configured LibreTranslate-compatible endpoint.
  if (endpoint) {
    try {
      const pieces: string[] = [];
      for (const chunk of splitForTranslation(protectedText)) {
        pieces.push(await translateWithEndpoint(endpoint, chunk, null, target, deps.fetchImpl));
      }
      const restored = restoreTokens(pieces.join(''), tokens);
      if (restored !== null) {
        if (restored.trim() === text) return { status: 'same-language' };
        const value = { text: restored, provider: 'libretranslate' as const };
        setCachedTranslation(key, value);
        return { status: 'translated', ...value };
      }
      return { status: 'error', message: 'translation could not be restored' };
    } catch (error: any) {
      return { status: 'error', message: String(error?.message || error) };
    }
  }

  return { status: 'unavailable' };
}
