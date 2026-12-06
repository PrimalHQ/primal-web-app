// Note content translation for issue #133.
//
// Uses the browser's built-in Translator and LanguageDetector APIs
// (https://developer.chrome.com/docs/ai/translator-api), which run
// locally in the browser: no note text leaves the device, no API key
// and no third-party service is involved. When the APIs are missing
// the feature reports `unsupported` and the UI hides itself.

export type TranslationStatus = 'unsupported' | 'same-language' | 'unavailable' | 'error' | 'ok';

export type TranslationResult = {
  status: TranslationStatus,
  text?: string,
  sourceLanguage?: string,
};

type Segment = { text: string, protect: boolean };

// Tokens that must survive translation untouched: links, nostr entities,
// lightning invoices, bitcoin URIs, hashtags, emoji shortcodes and the
// legacy #[n] tag references used by parsed notes.
const protectedTokenRegex = new RegExp(
  [
    'https?:\\/\\/[^\\s]+',
    '(?:nostr:)?(?:npub|nprofile|note|nevent|naddr)1[qpzry9x8gf2tvdw0s3jn54khce6mua7l]+',
    'lnbc[a-zA-Z0-9]+',
    'bitcoin:[^\\s]+',
    '#\\[\\d+\\]',
    '#[\\p{L}\\p{N}_]+',
    ':[a-zA-Z0-9_\\-]+:',
  ].join('|'),
  'gu',
);

export const splitProtected = (content: string): Segment[] => {
  const segments: Segment[] = [];
  let last = 0;

  for (const match of content.matchAll(protectedTokenRegex)) {
    const start = match.index || 0;
    if (start > last) {
      segments.push({ text: content.slice(last, start), protect: false });
    }
    segments.push({ text: match[0], protect: true });
    last = start + match[0].length;
  }

  if (last < content.length) {
    segments.push({ text: content.slice(last), protect: false });
  }

  return segments;
};

const detector = (): LanguageDetector | undefined => {
  if (typeof LanguageDetector === 'undefined') return undefined;
  return LanguageDetector.create();
};

const translatorFor = async (source: string, target: string): Promise<Translator | undefined> => {
  if (typeof Translator === 'undefined') return undefined;
  const availability = await Translator.availability({ sourceLanguage: source, targetLanguage: target });
  if (availability === 'unavailable') return undefined;
  return Translator.create({ sourceLanguage: source, targetLanguage: target, monitor: undefined });
};

const cache = new Map<string, string>();
const CACHE_LIMIT = 300;

const cacheGet = (key: string): string | undefined => {
  const hit = cache.get(key);
  if (hit !== undefined) {
    cache.delete(key);
    cache.set(key, hit);
  }
  return hit;
};

const cacheSet = (key: string, value: string) => {
  if (cache.has(key)) cache.delete(key);
  cache.set(key, value);
  if (cache.size > CACHE_LIMIT) {
    cache.delete(cache.keys().next().value as string);
  }
};

export const isSupported = (): boolean => (
  typeof Translator !== 'undefined' && typeof LanguageDetector !== 'undefined'
);

export const translateNote = async (
  content: string,
  target: string,
): Promise<TranslationResult> => {
  if (!isSupported()) return { status: 'unsupported' };

  const targetLang = target.slice(0, 2).toLowerCase();

  let sourceLang = 'en';
  try {
    const d = await detector();
    if (d) {
      const results = await d.detect(content);
      if (results && results.length > 0) {
        sourceLang = results[0].detectedLanguage;
      }
    }
  } catch (e) {
    return { status: 'error' };
  }

  if (sourceLang.slice(0, 2).toLowerCase() === targetLang) {
    return { status: 'same-language', sourceLanguage: sourceLang };
  }

  const cacheKey = `${sourceLang}>${targetLang}:${content}`;
  const cached = cacheGet(cacheKey);
  if (cached !== undefined) {
    return { status: 'ok', text: cached, sourceLanguage: sourceLang };
  }

  let translator: Translator | undefined;
  try {
    translator = await translatorFor(sourceLang, targetLang);
  } catch (e) {
    return { status: 'unavailable', sourceLanguage: sourceLang };
  }

  if (!translator) {
    return { status: 'unavailable', sourceLanguage: sourceLang };
  }

  const segments = splitProtected(content);
  let failure = false;

  const translated = await Promise.all(segments.map(async (segment) => {
    if (segment.protect || segment.text.trim().length === 0) return segment.text;
    try {
      return await translator.translate(segment.text);
    } catch (e) {
      failure = true;
      return segment.text;
    }
  }));

  if (failure) return { status: 'error', sourceLanguage: sourceLang };

  const result = translated.join('');
  cacheSet(cacheKey, result);
  return { status: 'ok', text: result, sourceLanguage: sourceLang };
};
