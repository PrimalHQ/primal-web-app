import test from 'node:test';
import assert from 'node:assert/strict';
import {
  protectEntities,
  restoreEntities,
  hasTranslatableText,
  splitIntoChunks,
  normalizeLanguage,
  translateNoteContent,
  clearTranslationCache,
  TranslationError,
} from '../src/lib/noteTranslation.ts';

const roundTrip = (content, transform = (t) => t) => {
  const p = protectEntities(content);
  return restoreEntities(transform(p.text), p);
};

test('protects and restores nostr entities, urls, hashtags and mentions', () => {
  const content = 'Hallo https://example.com/a?b=1 nostr:npub1qqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqp3yhq6 #Bitcoin @jack und lnbc10u1pxxxxxxxxxxxxxxxxxxxx fertig';
  const p = protectEntities(content);
  assert.ok(!p.text.includes('https://'));
  assert.ok(!p.text.includes('nostr:'));
  assert.ok(!p.text.includes('#Bitcoin'));
  assert.ok(!p.text.includes('@jack'));
  assert.ok(!p.text.includes('lnbc'));
  assert.equal(restoreEntities(p.text, p), content);
});

test('literal placeholder-like text in the source is not rewritten', () => {
  const content = 'Please compare PRIMALXLT0XLT with https://example.org/PRIMALXLT1XLT and https://example.com/x';
  assert.equal(roundTrip(content), content);
});

test('url containing a placeholder-looking token round trips', () => {
  const content = 'Siehe https://example.com/NTX001 und https://example.org/b';
  assert.equal(roundTrip(content), content);
});

test('restoration tolerates spaces inserted by a provider and fails closed otherwise', () => {
  const content = 'Bonjour https://a.example/x monde #nostr';
  const p = protectEntities(content);
  const spaced = p.text.replace(/PRIMALXLT(\d+)XLT/g, 'PRIMALXLT $1 XLT');
  assert.equal(restoreEntities(spaced, p), content);

  const dropped = p.text.replace(/PRIMALXLT0XLT/, '');
  assert.throws(() => restoreEntities(dropped, p), (e) => e instanceof TranslationError && e.code === 'entities_corrupted');

  const duplicated = p.text + ' PRIMALXLT0XLT';
  assert.throws(() => restoreEntities(duplicated, p), (e) => e.code === 'entities_corrupted');
});

test('does not offer translation for link-only or empty notes', () => {
  assert.equal(hasTranslatableText('https://example.com/image.jpg'), false);
  assert.equal(hasTranslatableText('#bitcoin'), false);
  assert.equal(hasTranslatableText(''), false);
  assert.equal(hasTranslatableText('Bonjour tout le monde'), true);
});

test('chunks long text under the limit without losing characters', () => {
  const text = ('Bonjour tout le monde. '.repeat(80));
  const chunks = splitIntoChunks(text, 500);
  assert.ok(chunks.length > 1);
  assert.ok(chunks.every(c => c.length <= 500));
  assert.equal(chunks.join(''), text);
});

test('normalizes language tags', () => {
  assert.equal(normalizeLanguage('en-US'), 'en');
  assert.equal(normalizeLanguage('pt-BR'), 'pt-BR');
  assert.equal(normalizeLanguage('zh-Hant-TW'), 'zh-TW');
  assert.equal(normalizeLanguage('zh-CN'), 'zh-CN');
  assert.equal(normalizeLanguage('de-DE'), 'de');
});

const settings = (over = {}) => ({
  targetLanguage: 'en',
  provider: 'auto',
  libreTranslateUrl: '',
  libreTranslateApiKey: '',
  mymemoryEnabled: true,
  ...over,
});

test('translates through MyMemory, restores entities and caches the result', async () => {
  clearTranslationCache();
  let calls = 0;
  const fetchFn = async (url) => {
    calls += 1;
    const q = new URL(url).searchParams.get('q');
    assert.ok(!q.includes('https://example.com'));
    return {
      ok: true,
      status: 200,
      json: async () => ({
        responseStatus: 200,
        responseData: { translatedText: q.replace('Bonjour', 'Hello').replace('monde', 'world'), detectedLanguage: 'fr' },
      }),
    };
  };

  const content = 'Bonjour https://example.com/x monde';
  const first = await translateNoteContent(content, settings(), { fetchFn, onDevice: null });
  assert.equal(first.translatedText, 'Hello https://example.com/x world');
  assert.equal(first.detectedLanguage, 'fr');
  assert.equal(first.provider, 'mymemory');
  assert.equal(first.fromCache, false);

  const second = await translateNoteContent(content, settings(), { fetchFn, onDevice: null });
  assert.equal(second.fromCache, true);
  assert.equal(calls, 1);
});

test('same-language MyMemory response keeps the original', async () => {
  clearTranslationCache();
  const fetchFn = async () => ({
    ok: true,
    status: 200,
    json: async () => ({
      responseStatus: 403,
      responseDetails: 'PLEASE SELECT TWO DISTINCT LANGUAGES',
      responseData: { translatedText: 'PLEASE SELECT TWO DISTINCT LANGUAGES' },
    }),
  });
  const result = await translateNoteContent('Hello everyone, how are you?', settings(), { fetchFn, onDevice: null });
  assert.equal(result.sameLanguage, true);
  assert.equal(result.translatedText, 'Hello everyone, how are you?');
});

test('prefers a configured LibreTranslate endpoint and sends the api key only there', async () => {
  clearTranslationCache();
  let seen;
  const fetchFn = async (url, init) => {
    seen = { url, body: JSON.parse(init.body) };
    return {
      ok: true,
      status: 200,
      json: async () => ({ translatedText: 'Hello world', detectedLanguage: { language: 'de', confidence: 90 } }),
    };
  };
  const result = await translateNoteContent('Hallo Welt', settings({ libreTranslateUrl: 'https://lt.example.com/' , libreTranslateApiKey: 'user-key' }), { fetchFn, onDevice: null });
  assert.equal(seen.url, 'https://lt.example.com/translate');
  assert.equal(seen.body.api_key, 'user-key');
  assert.equal(seen.body.target, 'en');
  assert.equal(result.provider, 'libretranslate');
  assert.equal(result.detectedLanguage, 'de');
  assert.equal(result.translatedText, 'Hello world');
});

test('uses the on-device translator first when available', async () => {
  clearTranslationCache();
  const fetchFn = async () => { throw new Error('network should not be used'); };
  const onDevice = async () => ({ text: 'Hello', sourceLanguage: 'es', detectedLanguage: 'es' });
  const result = await translateNoteContent('Hola', settings(), { fetchFn, onDevice });
  assert.equal(result.provider, 'ondevice');
  assert.equal(result.translatedText, 'Hello');
});

test('fails closed when no provider is enabled', async () => {
  clearTranslationCache();
  await assert.rejects(
    translateNoteContent('Bonjour', settings({ mymemoryEnabled: false }), { onDevice: null }),
    (e) => e instanceof TranslationError && e.code === 'no_provider',
  );
});

test('provider failure that corrupts entities is rejected', async () => {
  clearTranslationCache();
  const fetchFn = async () => ({
    ok: true,
    status: 200,
    json: async () => ({ responseStatus: 200, responseData: { translatedText: 'Hello world', detectedLanguage: 'fr' } }),
  });
  await assert.rejects(
    translateNoteContent('Bonjour https://example.com monde', settings(), { fetchFn, onDevice: null }),
    (e) => e.code === 'entities_corrupted',
  );
});

test('falls back to MyMemory when the saved LibreTranslate server fails in auto mode', async () => {
  clearTranslationCache();
  const calls = [];
  const fetchFn = async (url) => {
    calls.push(url);
    if (url.startsWith('https://lt.example.com')) {
      return { ok: false, status: 502, json: async () => ({}) };
    }
    return {
      ok: true,
      status: 200,
      json: async () => ({ responseStatus: 200, responseData: { translatedText: 'Hello world', detectedLanguage: 'de' } }),
    };
  };
  const result = await translateNoteContent('Hallo Welt', settings({ libreTranslateUrl: 'https://lt.example.com' }), { fetchFn, onDevice: null });
  assert.equal(result.provider, 'mymemory');
  assert.equal(result.translatedText, 'Hello world');
  assert.equal(calls.length, 2);
});

test('does not fall back to MyMemory when LibreTranslate is the chosen provider', async () => {
  clearTranslationCache();
  const fetchFn = async () => ({ ok: false, status: 502, json: async () => ({}) });
  await assert.rejects(
    translateNoteContent('Hallo Welt', settings({ provider: 'libretranslate', libreTranslateUrl: 'https://lt.example.com' }), { fetchFn, onDevice: null }),
    (e) => e instanceof TranslationError && e.code === 'request_failed',
  );
});

test('rejects non-http LibreTranslate URLs without leaking the api key', async () => {
  clearTranslationCache();
  let called = false;
  await assert.rejects(
    () => translateNoteContent(
      'Hola mundo desde Nostr',
      {
        targetLanguage: 'en',
        provider: 'libretranslate',
        libreTranslateUrl: '/relative-path',
        libreTranslateApiKey: 'secret-key',
        mymemoryEnabled: false,
      },
      {
        onDevice: null,
        fetchFn: async () => {
          called = true;
          return { ok: true, status: 200, json: async () => ({ translatedText: 'nope' }) };
        },
      },
    ),
    (err) => err instanceof TranslationError && err.code === 'request_failed',
  );
  assert.equal(called, false);
});
