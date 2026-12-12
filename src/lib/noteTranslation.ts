// Inline note translation (issue #133).
//
// Privacy-first provider chain:
//   1. On-device browser Translator API (no network, no API key), when the
//      browser exposes it together with language detection.
//   2. A user-configured LibreTranslate-compatible endpoint (BYO/self-hosted).
//      There is deliberately NO default third-party endpoint: note text is
//      never sent anywhere unless the user configured an endpoint themselves.
//
// URLs, Nostr references, Lightning invoices, Bitcoin addresses, hashtags
// and @mentions are replaced with placeholders before translation and
// restored afterwards. Restoration is fail-closed: if a provider drops,
// duplicates or mangles a placeholder, translation throws and the caller
// keeps showing the original note instead of corrupted text.

export type TranslationConfig = {
  targetLanguage: string;
  endpoint?: string;
  apiKey?: string;
};

export type ProtectedText = {
  text: string;
  entities: string[];
};

const PLACEHOLDER = (index: number) => `__PRIMAL_ENTITY_${index}__`;
const PLACEHOLDER_RE = /__PRIMAL_ENTITY_(\d+)__/g;

// Order matters: longer / more specific patterns first.
const ENTITY_PATTERNS: RegExp[] = [
  /https?:\/\/[^\s<>"')\]]+/gi, // URLs
  /nostr:(?:npub|nprofile|note|nevent|naddr)1[0-9a-z]+/gi, // nostr: refs
  /\b(?:npub|nprofile|note|nevent|naddr)1[0-9a-z]{20,}\b/gi, // bare bech32 refs
  /\bln(?:bc|tb|bcrt)[0-9a-z]{20,}\b/gi, // Lightning invoices / offers
  /\bbc1[0-9a-z]{20,}\b/gi, // bech32 Bitcoin addresses
  /\b[13][a-km-zA-HJ-NP-Z1-9]{25,34}\b/g, // legacy Bitcoin addresses
  /#[\p{L}\p{N}_]+/gu, // hashtags
  /@[\p{L}\p{N}_.]+/gu, // @mentions
];

export const protectEntities = (input: string): ProtectedText => {
  const entities: string[] = [];
  let text = input;
  for (const pattern of ENTITY_PATTERNS) {
    text = text.replace(pattern, (match) => {
      const placeholder = PLACEHOLDER(entities.length);
      entities.push(match);
      return placeholder;
    });
  }
  return { text, entities };
};

export const restoreEntities = (translated: string, entities: string[]): string => {
  const seen = new Set<number>();
  const restored = translated.replace(PLACEHOLDER_RE, (_match, rawIndex: string) => {
    const index = Number(rawIndex);
    if (!Number.isInteger(index) || index < 0 || index >= entities.length || seen.has(index)) {
      throw new Error('Translation provider corrupted protected entities');
    }
    seen.add(index);
    return entities[index];
  });
  if (seen.size !== entities.length) {
    throw new Error('Translation provider dropped protected entities');
  }
  return restored;
};

// Only offer translation when there is actual prose left after removing
// links/entities (a note that is just a URL or an image link needs none).
export const shouldOfferTranslation = (content: string | undefined): boolean => {
  if (!content) return false;
  const { text } = protectEntities(content);
  const letters = text.replace(PLACEHOLDER_RE, '').replace(/[^\p{L}]/gu, '');
  return letters.length >= 4;
};

const hashKey = (value: string): string => {
  let hash = 0x811c9dc5;
  for (let i = 0; i < value.length; i++) {
    hash ^= value.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(36);
};

const CACHE_LIMIT = 100;
const cache = new Map<string, string>();

export const clearTranslationCache = () => cache.clear();

type FetchFn = (url: string, init: Record<string, unknown>) => Promise<{
  ok: boolean;
  status: number;
  json: () => Promise<unknown>;
}>;

type OnDeviceTranslator = {
  translate: (text: string) => Promise<string>;
};

export type TranslateDeps = {
  fetchFn?: FetchFn;
  // Returns an on-device translator for the pair, or undefined when the
  // browser cannot translate on-device. Injectable for tests.
  onDeviceTranslator?: (
    targetLanguage: string,
  ) => Promise<{ translator: OnDeviceTranslator; sourceLanguage: string } | undefined>;
};

export const translateNoteText = async (
  content: string,
  config: TranslationConfig,
  deps: TranslateDeps = {},
): Promise<string> => {
  const target = (config.targetLanguage || 'en').split('-')[0].toLowerCase();
  const cacheKey = `${target}:${config.endpoint ?? 'on-device'}:${hashKey(content)}`;
  const cached = cache.get(cacheKey);
  if (cached !== undefined) {
    cache.delete(cacheKey);
    cache.set(cacheKey, cached);
    return cached;
  }

  const { text: protectedText, entities } = protectEntities(content);
  let translatedProtected: string | undefined;

  const onDevice = deps.onDeviceTranslator
    ? await deps.onDeviceTranslator(target)
    : await tryBrowserTranslator(protectedText, target);
  if (onDevice) {
    if (onDevice.sourceLanguage.split('-')[0].toLowerCase() === target) {
      return content; // already in the target language
    }
    translatedProtected = await onDevice.translator.translate(protectedText);
  } else if (config.endpoint) {
    const fetchFn = deps.fetchFn ?? (globalThis.fetch as unknown as FetchFn);
    const response = await fetchFn(`${config.endpoint.replace(/\/$/, '')}/translate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        q: protectedText,
        source: 'auto',
        target,
        format: 'text',
        ...(config.apiKey ? { api_key: config.apiKey } : {}),
      }),
    });
    if (!response.ok) {
      throw new Error(`Translation endpoint responded ${response.status}`);
    }
    const data = (await response.json()) as { translatedText?: unknown };
    if (typeof data.translatedText !== 'string' || !data.translatedText) {
      throw new Error('Translation endpoint returned no text');
    }
    translatedProtected = data.translatedText;
  } else {
    throw new Error(
      'No translation provider available: this browser has no on-device ' +
        'translator and no LibreTranslate endpoint is configured.',
    );
  }

  const restored = restoreEntities(translatedProtected, entities);
  cache.set(cacheKey, restored);
  if (cache.size > CACHE_LIMIT) {
    const oldest = cache.keys().next().value;
    if (oldest !== undefined) cache.delete(oldest);
  }
  return restored;
};

// Browser Translator + LanguageDetector APIs (Chrome). Returns undefined
// when unavailable so the caller can fall back to the configured endpoint.
const tryBrowserTranslator = async (
  protectedText: string,
  targetLanguage: string,
): Promise<{ translator: OnDeviceTranslator; sourceLanguage: string } | undefined> => {
  const scope = globalThis as Record<string, unknown>;
  const Translator = scope.Translator as
    | { create: (opts: Record<string, string>) => Promise<OnDeviceTranslator> }
    | undefined;
  const LanguageDetector = scope.LanguageDetector as
    | {
        create: () => Promise<{
          detect: (t: string) => Promise<Array<{ detectedLanguage: string }>>;
        }>;
      }
    | undefined;
  if (!Translator || !LanguageDetector) return undefined;
  try {
    const detector = await LanguageDetector.create();
    const [best] = await detector.detect(protectedText);
    if (!best?.detectedLanguage) return undefined;
    const translator = await Translator.create({
      sourceLanguage: best.detectedLanguage,
      targetLanguage,
    });
    return { translator, sourceLanguage: best.detectedLanguage };
  } catch {
    return undefined;
  }
};

export const getTranslationConfig = (
  storage: Pick<Storage, 'getItem'> | undefined =
    typeof localStorage !== 'undefined' ? localStorage : undefined,
  preferredLanguage: string | undefined =
    typeof navigator !== 'undefined' ? navigator.language : undefined,
): TranslationConfig => ({
  targetLanguage:
    storage?.getItem('primalTranslationTargetLanguage') || preferredLanguage || 'en',
  endpoint: storage?.getItem('primalTranslationEndpoint') || undefined,
  apiKey: storage?.getItem('primalTranslationApiKey') || undefined,
});
