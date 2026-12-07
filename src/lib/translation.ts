export type NoteTranslationSettings = {
  endpoint: string,
  targetLanguage: string,
};

export type NoteTranslation = {
  text: string,
  sourceLanguage?: string,
};

// No public instance is selected on the user's behalf. LibreTranslate can be
// self-hosted without API keys; deployments may also choose a trusted instance.
export const defaultNoteTranslationSettings = (): NoteTranslationSettings => {
  const language = typeof navigator === 'undefined' ? 'en' : navigator.language;
  const targetLanguage = /^zh-(TW|HK|Hant)/i.test(language) ? 'zt' : language.split('-')[0].toLowerCase();
  return { endpoint: '', targetLanguage };
};

export const normalizeTranslationEndpoint = (value: string) => {
  if (!value.trim()) return '';

  const url = new URL(value.trim());
  const local = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);

  if ((url.protocol !== 'https:' && !(local && url.protocol === 'http:')) || url.username || url.password || url.search || url.hash) {
    throw new Error('Use an HTTPS LibreTranslate URL, or HTTP on localhost.');
  }

  let pathname = url.pathname.replace(/\/+$/, '');
  if (!pathname.endsWith('/translate')) pathname += '/translate';
  url.pathname = pathname;
  return url.href;
};

// Translate only prose. These values never reach the provider, and are joined
// back verbatim, avoiding placeholders that machine translation might corrupt.
const protectedContent = /((?:https?:\/\/|wss?:\/\/|nostr:|lightning:|bitcoin:|cashu:)\S+|\b(?:npub1|nprofile1|note1|nevent1|naddr1|nsec1|nrelay1|lnurl1|lno1|lni1|lnr1|bc1|tb1)[a-z0-9]+|\bln(?:bc|tb|bcrt)[a-z0-9]+|\bcashu[ab][a-z0-9_-]+|\b[13][a-km-zA-HJ-NP-Z1-9]{25,34}\b|\b[a-f0-9]{64}\b|[\p{L}\p{N}_.+-]+@[\p{L}\p{N}.-]+\.[\p{L}]{2,}|#\[\d+\]|[@#][\p{L}\p{N}_]+|:[a-z0-9_+-]+:)/giu;

export const hasTranslatableText = (text: string) => /\p{L}/u.test(text.replace(protectedContent, ''));

const translations = new Map<string, NoteTranslation>();
const cacheLimit = 100;
const maxTextLength = 20_000;

export const clearNoteTranslations = () => translations.clear();

export const translateNote = async (text: string, settings: NoteTranslationSettings, signal: AbortSignal): Promise<NoteTranslation> => {
  const endpoint = normalizeTranslationEndpoint(settings.endpoint);
  const target = settings.targetLanguage.trim().toLowerCase();
  if (!endpoint || !/^[a-z]{2,3}$/.test(target)) throw new Error('Translation settings are incomplete.');
  if (text.length > maxTextLength) throw new Error('This note exceeds the translation limit.');
  signal.throwIfAborted();

  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  const contentHash = Array.from(new Uint8Array(hash), byte => byte.toString(16).padStart(2, '0')).join('');
  const key = JSON.stringify([endpoint, target, contentHash]);
  signal.throwIfAborted();

  const cached = translations.get(key);
  if (cached) {
    translations.delete(key);
    translations.set(key, cached);
    return cached;
  }

  const queries: string[] = [];
  const parts = text.split(protectedContent).map((part, index) => {
    if (index % 2 || !/\p{L}/u.test(part)) return { text: part };
    const queryIndex = queries.push(part.trim()) - 1;
    return {
      text: part,
      queryIndex,
      before: part.match(/^\s*/u)![0],
      after: part.match(/\s*$/u)![0],
    };
  });

  if (!queries.length) return { text };
  if (queries.length > 100) throw new Error('This note contains too many text fragments.');

  const controller = new AbortController();
  const abort = () => controller.abort();
  signal.addEventListener('abort', abort, { once: true });
  const timeout = setTimeout(abort, 15_000);

  try {
    const response = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        q: queries.length === 1 ? queries[0] : queries,
        source: 'auto',
        target,
        format: 'text',
      }),
      credentials: 'omit',
      referrerPolicy: 'no-referrer',
      cache: 'no-store',
      redirect: 'error',
      signal: controller.signal,
    });

    if (!response.ok) throw new Error('The translation service is unavailable.');
    const data = await response.json();
    const translated = Array.isArray(data?.translatedText) ? data.translatedText : [data?.translatedText];

    if (data?.error || translated.length !== queries.length || translated.some((value: unknown) => typeof value !== 'string' || !value.trim()) || translated.join('').length > maxTextLength * 4) {
      throw new Error('The translation service returned an invalid response.');
    }
    signal.throwIfAborted();
    controller.signal.throwIfAborted();

    const detected = Array.isArray(data.detectedLanguage) ? data.detectedLanguage[0] : data.detectedLanguage;
    const result: NoteTranslation = {
      text: parts.map(part => part.queryIndex === undefined ? part.text : `${part.before}${translated[part.queryIndex]}${part.after}`).join(''),
      sourceLanguage: typeof detected?.language === 'string' && /^[a-z]{2,3}(?:-[a-z]{2,4})?$/i.test(detected.language) ? detected.language : undefined,
    };

    if (translations.size >= cacheLimit) translations.delete(translations.keys().next().value!);
    translations.set(key, result);
    return result;
  } finally {
    clearTimeout(timeout);
    signal.removeEventListener('abort', abort);
  }
};
