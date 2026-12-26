export type TranslationProvider = 'auto' | 'ondevice' | 'libretranslate' | 'mymemory';

export type TranslationSettings = {
  targetLanguage: string,
  provider: TranslationProvider,
  libreTranslateUrl: string,
  libreTranslateApiKey: string,
  mymemoryEnabled: boolean,
};

export type TranslationResult = {
  translatedText: string,
  detectedLanguage?: string,
  targetLanguage: string,
  provider: 'ondevice' | 'libretranslate' | 'mymemory' | 'none',
  sameLanguage: boolean,
  fromCache: boolean,
};

export type TranslationErrorCode =
  | 'no_provider'
  | 'request_failed'
  | 'invalid_response'
  | 'entities_corrupted'
  | 'quota_exceeded';

export class TranslationError extends Error {
  code: TranslationErrorCode;

  constructor(code: TranslationErrorCode, message?: string) {
    super(message || code);
    this.code = code;
  }
}

export const translationSettingsChanged = 'primal-translation-settings-changed';

const STORAGE_KEYS = {
  targetLanguage: 'primalTranslationTargetLanguage',
  provider: 'primalTranslationProvider',
  libreTranslateUrl: 'primalTranslationLibreTranslateUrl',
  libreTranslateApiKey: 'primalTranslationLibreTranslateApiKey',
  mymemoryEnabled: 'primalTranslationMyMemoryEnabled',
};

export const MYMEMORY_URL = 'https://api.mymemory.translated.net/get';
export const MYMEMORY_MAX_CHARS = 500;

const storage = (): Storage | undefined => {
  try {
    return typeof localStorage === 'undefined' ? undefined : localStorage;
  }
  catch {
    return undefined;
  }
};

export const browserLanguage = (): string => {
  if (typeof navigator === 'undefined') return 'en';

  const lang = (navigator.languages && navigator.languages[0]) || navigator.language || 'en';
  return normalizeLanguage(lang) || 'en';
};

export const normalizeLanguage = (lang: string | undefined): string => {
  if (!lang) return '';

  const parts = lang.trim().toLowerCase().replace(/_/g, '-').split('-').filter(Boolean);
  if (parts.length === 0) return '';

  const base = parts[0];

  if (base === 'zh') {
    const traditional = parts.includes('hant') || parts.includes('tw') || parts.includes('hk') || parts.includes('mo');
    return traditional ? 'zh-TW' : 'zh-CN';
  }

  if (base === 'pt') {
    return parts.includes('pt') && parts.includes('br') ? 'pt-BR' : parts.includes('br') ? 'pt-BR' : 'pt';
  }

  return base;
};

export const getTranslationSettings = (): TranslationSettings => {
  const store = storage();
  const provider = store?.getItem(STORAGE_KEYS.provider) as TranslationProvider | null;
  const validProviders: TranslationProvider[] = ['auto', 'ondevice', 'libretranslate', 'mymemory'];

  return {
    targetLanguage: normalizeLanguage(store?.getItem(STORAGE_KEYS.targetLanguage) || '') || browserLanguage(),
    provider: provider && validProviders.includes(provider) ? provider : 'auto',
    libreTranslateUrl: store?.getItem(STORAGE_KEYS.libreTranslateUrl)?.trim() || '',
    libreTranslateApiKey: store?.getItem(STORAGE_KEYS.libreTranslateApiKey)?.trim() || '',
    mymemoryEnabled: store?.getItem(STORAGE_KEYS.mymemoryEnabled) !== 'false',
  };
};

export const saveTranslationSettings = (settings: Partial<TranslationSettings>) => {
  const store = storage();
  if (!store) return;

  const write = (key: string, value: string | undefined) => {
    if (value === undefined) return;
    if (value.trim() === '') store.removeItem(key);
    else store.setItem(key, value.trim());
  };

  if (settings.targetLanguage !== undefined) {
    write(STORAGE_KEYS.targetLanguage, normalizeLanguage(settings.targetLanguage));
  }
  if (settings.provider !== undefined) store.setItem(STORAGE_KEYS.provider, settings.provider);
  write(STORAGE_KEYS.libreTranslateUrl, settings.libreTranslateUrl);
  write(STORAGE_KEYS.libreTranslateApiKey, settings.libreTranslateApiKey);
  if (settings.mymemoryEnabled !== undefined) {
    store.setItem(STORAGE_KEYS.mymemoryEnabled, settings.mymemoryEnabled ? 'true' : 'false');
  }

  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(translationSettingsChanged));
  }
};

export type ProtectedText = {
  text: string,
  entities: string[],
  pattern: RegExp,
};

const ENTITY_PATTERNS: RegExp[] = [
  /https?:\/\/[^\s<>"'\])]+/gi,
  /nostr:(?:npub|nprofile|note|nevent|naddr|nrelay)1[02-9ac-hj-np-z]+/gi,
  /\b(?:npub|nprofile|note|nevent|naddr|nrelay)1[02-9ac-hj-np-z]{20,}\b/gi,
  /\b(?:lightning:)?(?:ln(?:bc|tb|bcrt)[0-9]*[munp]?1[02-9ac-hj-np-z]{20,}|ln(?:url|o|i)1[02-9ac-hj-np-z]{20,})\b/gi,
  /\bcashu[ab][0-9a-z_-]{20,}=*/gi,
  /\b(?:bitcoin:)?bc1[02-9ac-hj-np-z]{20,}\b/gi,
  /\b[13][a-km-zA-HJ-NP-Z1-9]{25,34}\b/g,
  /\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi,
  /```[\s\S]*?```|`[^`\n]+`/g,
  /:[a-z0-9_+-]+:/gi,
  /#[\p{L}\p{M}\p{N}_]+/gu,
  /(^|[^\p{L}\p{N}_@/])@[\p{L}\p{N}_]+/gu,
];

const chooseNamespace = (content: string) => {
  let ns = 'PRIMALXLT';
  const upper = content.toUpperCase();
  while (upper.includes(ns)) ns += 'Q';
  return ns;
};

export const protectEntities = (content: string): ProtectedText => {
  const ns = chooseNamespace(content);
  const entities: string[] = [];

  const hold = (match: string) => {
    entities.push(match);
    return `${ns}${entities.length - 1}XLT`;
  };

  let text = content;

  for (const pattern of ENTITY_PATTERNS) {
    text = text.replace(pattern, (...args: any[]) => {
      const match: string = args[0];

      if (pattern.source.startsWith('(^|') && typeof args[1] === 'string') {
        const lead: string = args[1];
        return lead + hold(match.slice(lead.length));
      }

      return hold(match);
    });
  }

  return {
    text,
    entities,
    pattern: new RegExp(`${ns}\\s*(\\d+)\\s*XLT`, 'gi'),
  };
};

export const restoreEntities = (translated: string, protectedText: ProtectedText): string => {
  const { entities, pattern } = protectedText;
  const seen = new Set<number>();

  pattern.lastIndex = 0;

  const restored = translated.replace(pattern, (match, rawIndex: string) => {
    const index = Number(rawIndex);

    if (!Number.isInteger(index) || index < 0 || index >= entities.length || seen.has(index)) {
      throw new TranslationError('entities_corrupted');
    }

    seen.add(index);

    return entities[index];
  });

  if (seen.size !== entities.length) {
    throw new TranslationError('entities_corrupted');
  }

  return restored;
};

export const hasTranslatableText = (content: string | undefined): boolean => {
  if (!content) return false;

  const { text, pattern } = protectEntities(content);
  const prose = text.replace(new RegExp(pattern.source, 'gi'), ' ');
  const letters = prose.match(/\p{L}/gu) || [];

  return letters.length >= 3;
};

export const splitIntoChunks = (text: string, limit = MYMEMORY_MAX_CHARS): string[] => {
  if (text.length <= limit) return [text];

  const chunks: string[] = [];
  let rest = text;

  while (rest.length > limit) {
    const window = rest.slice(0, limit);
    let cut = -1;

    for (const sep of ['\n', '. ', '! ', '? ', '。', ' ']) {
      const at = window.lastIndexOf(sep);
      if (at > limit * 0.3) {
        cut = at + sep.length;
        break;
      }
    }

    if (cut <= 0) cut = limit;

    const head = rest.slice(0, cut);
    const open = head.search(/[A-Z]*PRIMALXLT[A-Z]*\d*$/);
    if (open > 0 && !/XLT$/.test(head)) cut = open;

    chunks.push(rest.slice(0, cut));
    rest = rest.slice(cut);
  }

  if (rest.length > 0) chunks.push(rest);

  return chunks;
};

const CACHE_LIMIT = 200;
const cache = new Map<string, TranslationResult>();

export const clearTranslationCache = () => cache.clear();

const cacheGet = (key: string) => {
  const hit = cache.get(key);
  if (!hit) return undefined;
  cache.delete(key);
  cache.set(key, hit);
  return { ...hit, fromCache: true };
};

const cacheSet = (key: string, value: TranslationResult) => {
  cache.set(key, value);
  if (cache.size > CACHE_LIMIT) {
    const oldest = cache.keys().next().value;
    if (oldest !== undefined) cache.delete(oldest);
  }
};

type FetchLike = (url: string, init?: Record<string, unknown>) => Promise<{
  ok: boolean,
  status: number,
  json: () => Promise<any>,
}>;

type ProviderOutput = {
  text: string,
  detectedLanguage?: string,
};

export type TranslateDeps = {
  fetchFn?: FetchLike,
  onDevice?: ((text: string, target: string) => Promise<(ProviderOutput & { sourceLanguage: string }) | undefined>) | null,
};

const browserOnDevice = async (
  text: string,
  target: string,
): Promise<(ProviderOutput & { sourceLanguage: string }) | undefined> => {
  const scope = globalThis as Record<string, any>;
  const Translator = scope.Translator;
  const LanguageDetector = scope.LanguageDetector;

  if (!Translator?.create || !LanguageDetector?.create) return undefined;

  try {
    const detector = await LanguageDetector.create();
    const detected = await detector.detect(text);
    const source = detected?.[0]?.detectedLanguage;
    if (!source || source === 'und') return undefined;

    if (normalizeLanguage(source) === target) {
      return { text, sourceLanguage: source, detectedLanguage: source };
    }

    if (typeof Translator.availability === 'function') {
      const availability = await Translator.availability({ sourceLanguage: source, targetLanguage: target });
      if (availability === 'unavailable') return undefined;
    }

    const translator = await Translator.create({ sourceLanguage: source, targetLanguage: target });
    const translated = await translator.translate(text);
    translator.destroy?.();

    if (typeof translated !== 'string') return undefined;

    return { text: translated, sourceLanguage: source, detectedLanguage: source };
  }
  catch {
    return undefined;
  }
};

const libreTranslateUrl = (base: string) => {
  const trimmed = base.trim().replace(/\/+$/, '');
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  }
  catch {
    throw new TranslationError('request_failed', 'invalid_url');
  }
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    throw new TranslationError('request_failed', 'invalid_url');
  }
  return /\/translate$/i.test(trimmed) ? trimmed : `${trimmed}/translate`;
};

const translateLibre = async (
  text: string,
  target: string,
  settings: TranslationSettings,
  fetchFn: FetchLike,
): Promise<ProviderOutput> => {
  const body: Record<string, string> = {
    q: text,
    source: 'auto',
    target: target === 'zh-CN' ? 'zh' : target,
    format: 'text',
  };

  if (settings.libreTranslateApiKey) body.api_key = settings.libreTranslateApiKey;

  let response;
  try {
    response = await fetchFn(libreTranslateUrl(settings.libreTranslateUrl), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
  }
  catch {
    throw new TranslationError('request_failed');
  }

  if (!response.ok) throw new TranslationError('request_failed', `HTTP ${response.status}`);

  const data = await response.json().catch(() => undefined);
  const translated = data?.translatedText;

  if (typeof translated !== 'string') throw new TranslationError('invalid_response');

  const detected = data?.detectedLanguage;
  const detectedLanguage = typeof detected === 'string' ? detected :
    typeof detected?.language === 'string' ? detected.language : undefined;

  return { text: translated, detectedLanguage };
};

const isSameLanguageError = (details: string) =>
  /DISTINCT LANGUAGES|SAME LANGUAGE/i.test(details);

const translateMyMemoryChunk = async (
  chunk: string,
  target: string,
  fetchFn: FetchLike,
): Promise<ProviderOutput & { sameLanguage?: boolean }> => {
  if (chunk.trim() === '') return { text: chunk };

  const params = new URLSearchParams({ q: chunk, langpair: `autodetect|${target}`, mt: '1' });

  let response;
  try {
    response = await fetchFn(`${MYMEMORY_URL}?${params.toString()}`, { method: 'GET' });
  }
  catch {
    throw new TranslationError('request_failed');
  }

  const data = await response.json().catch(() => undefined);
  if (!data) throw new TranslationError(response.ok ? 'invalid_response' : 'request_failed');

  const status = Number(data.responseStatus);
  const details = String(data.responseDetails || '');
  const translated = data.responseData?.translatedText;

  if (isSameLanguageError(details) || (typeof translated === 'string' && isSameLanguageError(translated))) {
    return { text: chunk, sameLanguage: true };
  }

  if (data.quotaFinished || /QUOTA/i.test(details)) throw new TranslationError('quota_exceeded');
  if (/QUERY LENGTH LIMIT/i.test(details)) throw new TranslationError('request_failed', details);
  if (!response.ok || (status && status !== 200)) throw new TranslationError('request_failed', details);
  if (typeof translated !== 'string' || translated.length === 0) throw new TranslationError('invalid_response');

  const detected = data.responseData?.detectedLanguage;

  return {
    text: translated,
    detectedLanguage: typeof detected === 'string' ? detected : undefined,
  };
};

const translateMyMemory = async (
  text: string,
  target: string,
  fetchFn: FetchLike,
): Promise<ProviderOutput & { sameLanguage?: boolean }> => {
  const chunks = splitIntoChunks(text);
  const out: string[] = [];
  let detectedLanguage: string | undefined;
  let sameCount = 0;
  let translatedCount = 0;

  for (const chunk of chunks) {
    const result = await translateMyMemoryChunk(chunk, target, fetchFn);

    if (result.sameLanguage) {
      sameCount += 1;
      out.push(chunk);
      continue;
    }

    if (chunk.trim() !== '') translatedCount += 1;
    if (!detectedLanguage && result.detectedLanguage) detectedLanguage = result.detectedLanguage;

    const lead = chunk.match(/^\s*/)?.[0] || '';
    const tail = chunk.match(/\s*$/)?.[0] || '';
    out.push(lead + result.text.trim() + tail);
  }

  return {
    text: out.join(''),
    detectedLanguage,
    sameLanguage: sameCount > 0 && translatedCount === 0,
  };
};

export const translateNoteContent = async (
  content: string,
  settings: TranslationSettings = getTranslationSettings(),
  deps: TranslateDeps = {},
): Promise<TranslationResult> => {
  const target = normalizeLanguage(settings.targetLanguage) || browserLanguage();
  const fetchFn = deps.fetchFn ?? (globalThis.fetch as unknown as FetchLike);

  const providerKey = `${settings.provider}|${settings.libreTranslateUrl}|${settings.mymemoryEnabled}`;
  const key = `${providerKey}|${target}|${content}`;

  const cached = cacheGet(key);
  if (cached) return cached;

  const protectedText = protectEntities(content);
  const source = protectedText.text;

  let output: (ProviderOutput & { sameLanguage?: boolean }) | undefined;
  let used: TranslationResult['provider'] = 'none';

  const allowOnDevice = settings.provider === 'auto' || settings.provider === 'ondevice';
  const allowLibre = (settings.provider === 'auto' || settings.provider === 'libretranslate') && !!settings.libreTranslateUrl;
  const allowMyMemory = settings.provider === 'mymemory' || (settings.provider === 'auto' && settings.mymemoryEnabled);

  if (allowOnDevice && deps.onDevice !== null) {
    const onDevice = deps.onDevice ?? browserOnDevice;
    const result = await onDevice(source, target);
    if (result) {
      output = result;
      used = 'ondevice';
      if (normalizeLanguage(result.sourceLanguage) === target) {
        output = { ...result, sameLanguage: true };
      }
    }
  }

  if (!output && allowLibre) {
    try {
      output = await translateLibre(source, target, settings, fetchFn);
      used = 'libretranslate';
    }
    catch (e) {
      // in auto mode a broken LibreTranslate server shouldn't block the MyMemory fallback
      if (!allowMyMemory) throw e;
    }
  }

  if (!output && allowMyMemory) {
    output = await translateMyMemory(source, target, fetchFn);
    used = 'mymemory';
  }

  if (!output) throw new TranslationError('no_provider');

  const sameLanguage = !!output.sameLanguage ||
    (!!output.detectedLanguage && normalizeLanguage(output.detectedLanguage) === target);

  const result: TranslationResult = {
    translatedText: sameLanguage ? content : restoreEntities(output.text, protectedText),
    detectedLanguage: output.detectedLanguage ? normalizeLanguage(output.detectedLanguage) : undefined,
    targetLanguage: target,
    provider: used,
    sameLanguage,
    fromCache: false,
  };

  cacheSet(key, result);

  return result;
};

export const languageDisplayName = (code: string | undefined, uiLocale = 'en'): string => {
  if (!code) return '';

  try {
    const names = new Intl.DisplayNames([uiLocale], { type: 'language' });
    return names.of(code) || code;
  }
  catch {
    return code;
  }
};

export const TRANSLATION_LANGUAGES = [
  'en', 'es', 'pt', 'pt-BR', 'fr', 'de', 'it', 'nl', 'pl', 'cs', 'sk', 'hu', 'ro',
  'sv', 'da', 'no', 'fi', 'el', 'tr', 'ru', 'uk', 'bg', 'sr', 'hr', 'he', 'ar',
  'fa', 'hi', 'bn', 'id', 'ms', 'th', 'vi', 'ja', 'ko', 'zh-CN', 'zh-TW',
];
