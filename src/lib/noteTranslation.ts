// On-device note translation for issue #133.
//
// Uses the browser's built-in Translator and LanguageDetector APIs
// (https://github.com/webmachinelearning/translation-api), which run
// locally in the browser. No note text is sent to Primal or to any
// third-party translation service, and no API key is needed.
// When the APIs are missing (most non-Chromium browsers today) the
// feature hides itself.

export type TranslationStatus =
  | 'unsupported'
  | 'same-language'
  | 'unavailable'
  | 'ok';

export type TranslationResult = {
  status: TranslationStatus,
  text?: string,
  sourceLanguage?: string,
};

type Segment = { text: string, protect: boolean };

// Tokens that must never be rewritten by a translator: links, nostr
// entities, lightning invoices, bitcoin URIs, hashtags, custom emoji
// shortcodes and legacy #[n] tag mentions.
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

// Keeps leading/trailing whitespace (including line breaks) untouched so
// the reassembled note keeps its layout.
const translateSegment = async (
  text: string,
  translate: (s: string) => Promise<string>,
) => {
  const m = text.match(/^(\s*)([\s\S]*?)(\s*)$/);
  if (!m || m[2].length === 0 || !/[\p{L}]/u.test(m[2])) return text;

  // Translate line by line so paragraph breaks survive.
  const lines = m[2].split(/(\r\n|\r|\n)/);
  const out: string[] = [];
  for (const line of lines) {
    if (/^(\r\n|\r|\n)$/.test(line) || !/[\p{L}]/u.test(line)) {
      out.push(line);
      continue;
    }
    const lead = line.match(/^\s*/)?.[0] || '';
    const trail = line.match(/\s*$/)?.[0] || '';
    const core = line.trim();
    out.push(lead + (await translate(core)) + trail);
  }

  return m[1] + out.join('') + m[3];
};

export const translateProtected = async (
  content: string,
  translate: (s: string) => Promise<string>,
) => {
  const segments = splitProtected(content);
  const parts: string[] = [];

  for (const seg of segments) {
    parts.push(seg.protect ? seg.text : await translateSegment(seg.text, translate));
  }

  return parts.join('');
};

// Text used for language detection: everything except protected tokens.
export const detectableText = (content: string) =>
  splitProtected(content)
    .filter(s => !s.protect)
    .map(s => s.text)
    .join(' ')
    .replace(/\s+/g, ' ')
    .trim();

export const baseLanguage = (tag: string | undefined) =>
  (tag || 'en').toLowerCase().split(/[-_]/)[0];

const api = () => globalThis as any;

export const isTranslationSupported = () =>
  typeof api().Translator !== 'undefined' &&
  typeof api().LanguageDetector !== 'undefined';

let detectorPromise: Promise<any> | undefined;
const translators = new Map<string, Promise<any>>();
const resultCache = new Map<string, TranslationResult>();

const getDetector = () => {
  if (!detectorPromise) {
    detectorPromise = api().LanguageDetector.create().catch((e: unknown) => {
      detectorPromise = undefined;
      throw e;
    });
  }
  return detectorPromise;
};

const getTranslator = (sourceLanguage: string, targetLanguage: string) => {
  const key = `${sourceLanguage}>${targetLanguage}`;
  let t = translators.get(key);
  if (!t) {
    t = api().Translator.create({ sourceLanguage, targetLanguage }).catch((e: unknown) => {
      translators.delete(key);
      throw e;
    });
    translators.set(key, t);
  }
  return t;
};

export const translateNoteContent = async (
  noteId: string,
  content: string,
  targetTag: string,
): Promise<TranslationResult> => {
  if (!isTranslationSupported()) return { status: 'unsupported' };

  const target = baseLanguage(targetTag);
  const cacheKey = `${noteId}:${target}`;
  const cached = resultCache.get(cacheKey);
  if (cached) return cached;

  const sample = detectableText(content);
  if (sample.length === 0) return { status: 'same-language' };

  const detector = await getDetector();
  const detected = await detector.detect(sample);
  const source = baseLanguage(detected?.[0]?.detectedLanguage);

  if (!source || source === 'und' || source === target) {
    const r: TranslationResult = { status: 'same-language', sourceLanguage: source };
    resultCache.set(cacheKey, r);
    return r;
  }

  const availability = await api().Translator.availability({
    sourceLanguage: source,
    targetLanguage: target,
  });

  if (availability === 'unavailable') {
    return { status: 'unavailable', sourceLanguage: source };
  }

  const translator = await getTranslator(source, target);
  const text = await translateProtected(content, (s) => translator.translate(s));

  const r: TranslationResult = { status: 'ok', text, sourceLanguage: source };
  resultCache.set(cacheKey, r);
  return r;
};

export const languageName = (code: string | undefined, displayIn: string) => {
  if (!code) return '';
  try {
    const names = new Intl.DisplayNames([displayIn], { type: 'language' });
    return names.of(code) || code;
  } catch {
    return code;
  }
};
