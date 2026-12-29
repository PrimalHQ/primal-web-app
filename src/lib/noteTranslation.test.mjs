// Run with: node --experimental-strip-types --test src/lib/noteTranslation.test.mjs
// (Node >= 22.6 supports `--experimental-strip-types`; Node >= 22.18 runs it by default.)
import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
  clearTranslationCache,
  contentHash,
  getTranslationSettings,
  normalizeLanguage,
  normalizeLibreEndpoint,
  protectEntities,
  restoreEntities,
  saveTranslationSettings,
  shouldOfferTranslation,
  TRANSLATION_CACHE_LIMIT,
  TRANSLATION_SETTINGS_KEY,
  translateNoteContent,
  translationCacheKey,
  translationCacheSize,
  TranslationError,
  writeTranslationCache,
} from './noteTranslation.ts';

const NOTE =
  'Olá pessoal! Vejam https://example.com/a?b=1 e falem com nostr:npub1qqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqq sobre #nostr e @alice — paguem lnbc10u1pqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqq';

const NETWORK_SETTINGS = (endpoint = 'https://translate.example') => ({
  onDeviceEnabled: false,
  endpoint,
  apiKey: '',
  targetLanguage: 'en',
});

const stubFetch = (handler, calls = []) => async (url, init) => {
  const body = init?.body ? JSON.parse(init.body) : undefined;
  calls.push({ url, body, init });
  return handler({ url, body, init });
};

test('protects urls, nostr refs, hashtags, mentions, invoices, cashu, btc and emoji', () => {
  clearTranslationCache();

  const content = `${NOTE} cashuAeyJ0b2tlbiI6W119 bc1qw508d6qejxtdg4y5r3zarvary0c5xw7kygt080 :wave:`;
  const { text, entities, hash } = protectEntities(content);

  assert.ok(!text.includes('https://'));
  assert.ok(!text.includes('npub1'));
  assert.ok(!text.includes('#nostr'));
  assert.ok(!text.includes('@alice'));
  assert.ok(!text.includes('lnbc10u1'));
  assert.ok(!text.includes('cashuA'));
  assert.ok(!text.includes('bc1qw508'));
  assert.ok(!text.includes(':wave:'));
  assert.equal(entities.length, 8);
  assert.equal(hash, contentHash(content));
  assert.equal(restoreEntities(text, entities), content);
});

test('restore is fail-closed on dropped, duplicated or unknown placeholders', () => {
  const { text, entities } = protectEntities('hello https://a.example and #tag');

  assert.throws(() => restoreEntities('hello only', entities), (e) => e.code === 'CORRUPTED');
  assert.throws(
    () => restoreEntities(`${text} ${text}`, entities),
    (e) => e.code === 'CORRUPTED',
  );
  assert.throws(
    () => restoreEntities('[[9]] [[1]]', entities),
    (e) => e.code === 'CORRUPTED',
  );
});

test('restore tolerates translators adding spaces or full-width brackets around placeholders', () => {
  const { entities } = protectEntities('hello https://a.example');
  assert.equal(restoreEntities('hola [[ 0 ]] mundo', entities), 'hola https://a.example mundo');
  assert.equal(restoreEntities('hola ［［0］］ mundo', entities), 'hola https://a.example mundo');
});

test('shouldOfferTranslation only accepts prose', () => {
  assert.equal(shouldOfferTranslation(''), false);
  assert.equal(shouldOfferTranslation(undefined), false);
  assert.equal(shouldOfferTranslation('https://example.com/only-a-link'), false);
  assert.equal(shouldOfferTranslation('#nostr @alice nostr:npub1qqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqq'), false);
  assert.equal(shouldOfferTranslation('Bom dia a todos, como vocês estão?'), true);
  assert.equal(shouldOfferTranslation('gm'), true);
});

test('contentHash is deterministic and content-sensitive', () => {
  assert.equal(contentHash('hello'), contentHash('hello'));
  assert.notEqual(contentHash('hello'), contentHash('hello!'));
  assert.equal(contentHash('hello').length, 16);
});

test('normalizeLanguage and normalizeLibreEndpoint', () => {
  assert.equal(normalizeLanguage('en-US'), 'en');
  assert.equal(normalizeLanguage('pt_BR'), 'pt');
  assert.equal(normalizeLanguage(''), '');
  assert.equal(normalizeLanguage(undefined), '');

  assert.equal(normalizeLibreEndpoint('https://translate.example/'), 'https://translate.example/translate');
  assert.equal(normalizeLibreEndpoint('https://translate.example'), 'https://translate.example/translate');
  assert.equal(normalizeLibreEndpoint('translate.example/'), 'https://translate.example/translate');
  assert.equal(normalizeLibreEndpoint('https://translate.example/translate'), 'https://translate.example/translate');
  assert.equal(normalizeLibreEndpoint('not a url'), '');
  assert.equal(normalizeLibreEndpoint(''), '');
});

test('on-device translation is preferred, protects entities and reports the detected language', async () => {
  clearTranslationCache();

  let sentText = '';
  let sentSource = '';
  let sentTarget = '';
  let detectCalls = 0;

  const adapter = {
    detect: async () => {
      detectCalls++;
      return 'pt-BR';
    },
    translate: async (text, source, target) => {
      sentText = text;
      sentSource = source;
      sentTarget = target;
      return text.replace('Olá pessoal', 'Hello everyone').replace('Vejam', 'Check out');
    },
  };

  const out = await translateNoteContent(NOTE, {
    settings: { onDeviceEnabled: true, endpoint: '', apiKey: '', targetLanguage: 'en' },
    onDevice: adapter,
  });

  assert.equal(detectCalls, 1);
  assert.equal(out.provider, 'on-device');
  assert.equal(out.detectedLanguage, 'pt');
  assert.equal(out.targetLanguage, 'en');
  assert.equal(out.cached, false);
  assert.equal(out.alreadyInLanguage, false);
  assert.equal(sentSource, 'pt');
  assert.equal(sentTarget, 'en');
  assert.ok(!sentText.includes('https://'), 'URL must not be sent to the translator');
  assert.ok(!sentText.includes('npub1'), 'nostr ref must not be sent to the translator');
  assert.ok(out.text.startsWith('Hello everyone! Check out'));
  assert.ok(out.text.includes('https://example.com/a?b=1'));
  assert.ok(out.text.includes('nostr:npub1qqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqq'));
  assert.ok(out.text.includes('#nostr'));
  assert.ok(out.text.includes('@alice'));
  assert.ok(out.text.includes('lnbc10u1p'));
});

test('does not call the translator when the note is already in the target language', async () => {
  clearTranslationCache();

  let translateCalls = 0;
  const adapter = {
    detect: async () => 'en',
    translate: async () => {
      translateCalls++;
      return 'nope';
    },
  };

  const out = await translateNoteContent('Hello everyone, this is a note', {
    settings: { onDeviceEnabled: true, endpoint: '', apiKey: '', targetLanguage: 'en' },
    onDevice: adapter,
  });

  assert.equal(translateCalls, 0);
  assert.equal(out.alreadyInLanguage, true);
  assert.equal(out.detectedLanguage, 'en');
  assert.equal(out.text, 'Hello everyone, this is a note');
  assert.equal(out.provider, 'on-device');
});

test('per-note source language override skips detection and is passed to the provider', async () => {
  clearTranslationCache();

  let detected = 0;
  let sentSource = '';
  const adapter = {
    detect: async () => {
      detected++;
      return 'en';
    },
    translate: async (text, source) => {
      sentSource = source;
      return text.replace('Gift', 'Geschenk');
    },
  };

  const out = await translateNoteContent('Gift #Berlin', {
    settings: { onDeviceEnabled: true, endpoint: '', apiKey: '', targetLanguage: 'en' },
    onDevice: adapter,
    sourceLanguage: 'de',
  });

  assert.equal(detected, 0);
  assert.equal(sentSource, 'de');
  assert.equal(out.detectedLanguage, 'de');
  assert.equal(out.provider, 'on-device');
  assert.equal(out.text, 'Geschenk #Berlin');
});

test('translates through the configured LibreTranslate endpoint and caches by content hash', async () => {
  clearTranslationCache();

  const calls = [];
  const fetchFn = stubFetch(({ body }) => ({
    ok: true,
    status: 200,
    json: async () => ({
      translatedText: body.q.replace('Olá pessoal', 'Hello everyone'),
      detectedLanguage: { language: 'pt', confidence: 0.9 },
    }),
  }), calls);

  const settings = NETWORK_SETTINGS('https://translate.example/');

  const first = await translateNoteContent(NOTE, { settings, fetchFn, onDevice: null });
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, 'https://translate.example/translate');
  assert.equal(calls[0].body.target, 'en');
  assert.equal(calls[0].body.source, 'auto');
  assert.equal(calls[0].body.format, 'text');
  assert.equal(calls[0].body.api_key, undefined);
  assert.equal(first.provider, 'libretranslate');
  assert.equal(first.cached, false);
  assert.equal(first.detectedLanguage, 'pt');
  assert.ok(first.text.startsWith('Hello everyone!'));
  assert.ok(first.text.includes('https://example.com/a?b=1'));
  assert.ok(first.text.includes('#nostr'));

  const second = await translateNoteContent(NOTE, { settings, fetchFn, onDevice: null });
  assert.equal(calls.length, 1, 'second call must be served from the cache');
  assert.equal(second.cached, true);
  assert.equal(second.text, first.text);
});

test('cache is keyed by target language so a new target re-translates', async () => {
  clearTranslationCache();

  const calls = [];
  const fetchFn = stubFetch(({ body }) => ({
    ok: true,
    status: 200,
    json: async () => ({ translatedText: `${body.target}:${body.q}` }),
  }), calls);

  const settings = NETWORK_SETTINGS();
  await translateNoteContent(NOTE, { settings, fetchFn, onDevice: null });

  await translateNoteContent(NOTE, {
    settings: { ...settings, targetLanguage: 'es' },
    fetchFn,
    onDevice: null,
  });

  assert.equal(calls.length, 2);
  assert.equal(calls[1].body.target, 'es');
  assert.equal(
    translationCacheKey(NOTE, 'en') !== translationCacheKey(NOTE, 'es'),
    true,
  );
});

test('sends the API key when configured', async () => {
  clearTranslationCache();

  const calls = [];
  const fetchFn = stubFetch(() => ({
    ok: true,
    status: 200,
    json: async () => ({ translatedText: 'Hello' }),
  }), calls);

  await translateNoteContent('Hola mundo', {
    settings: { onDeviceEnabled: false, endpoint: 'https://lt.example', apiKey: 'secret-key', targetLanguage: 'en' },
    fetchFn,
    onDevice: null,
  });

  assert.equal(calls[0].body.api_key, 'secret-key');
});

test('provider failures surface as errors instead of broken text', async () => {
  clearTranslationCache();

  const settings = NETWORK_SETTINGS();

  await assert.rejects(
    translateNoteContent(NOTE, {
      settings,
      onDevice: null,
      fetchFn: stubFetch(() => ({ ok: false, status: 503, json: async () => ({}) })),
    }),
    (e) => e instanceof TranslationError && e.code === 'PROVIDER_FAILED' && e.detail === 'HTTP 503',
  );

  await assert.rejects(
    translateNoteContent(NOTE, {
      settings,
      onDevice: null,
      fetchFn: stubFetch(() => ({ ok: true, status: 200, json: async () => ({}) })),
    }),
    (e) => e.code === 'PROVIDER_FAILED',
  );

  await assert.rejects(
    translateNoteContent(NOTE, {
      settings,
      onDevice: null,
      fetchFn: stubFetch(() => {
        throw new Error('network down');
      }),
    }),
    (e) => e.code === 'PROVIDER_FAILED',
  );
});

test('a translation that drops a protected placeholder is rejected (fail closed)', async () => {
  clearTranslationCache();

  const settings = NETWORK_SETTINGS();
  const fetchFn = stubFetch(() => ({
    ok: true,
    status: 200,
    json: async () => ({ translatedText: 'Hello everyone, look at the link' }),
  }));

  await assert.rejects(
    translateNoteContent(NOTE, { settings, fetchFn, onDevice: null }),
    (e) => e.code === 'CORRUPTED',
  );

  assert.equal(translationCacheSize(), 0, 'corrupted results must not be cached');
});

test('no provider configured gives an honest NO_PROVIDER error', async () => {
  clearTranslationCache();

  await assert.rejects(
    translateNoteContent('Hola mundo, esto es una nota', {
      settings: { onDeviceEnabled: true, endpoint: '', apiKey: '', targetLanguage: 'en' },
      onDevice: null,
    }),
    (e) => e.code === 'NO_PROVIDER',
  );
});

test('on-device failure falls back to the configured endpoint', async () => {
  clearTranslationCache();

  const calls = [];
  const fetchFn = stubFetch(({ body }) => ({
    ok: true,
    status: 200,
    json: async () => ({ translatedText: body.q.replace('Olá', 'Hello') }),
  }), calls);

  const adapter = {
    detect: async () => 'pt',
    translate: async () => {
      throw new TranslationError('PROVIDER_FAILED', 'model not available');
    },
  };

  const out = await translateNoteContent(NOTE, {
    settings: { onDeviceEnabled: true, endpoint: 'https://lt.example', apiKey: '', targetLanguage: 'en' },
    onDevice: adapter,
    fetchFn,
  });

  assert.equal(calls.length, 1);
  assert.equal(out.provider, 'libretranslate');
  assert.ok(out.text.includes('https://example.com/a?b=1'));
});

test('notes with nothing to translate are rejected before any provider call', async () => {
  clearTranslationCache();

  let called = 0;
  await assert.rejects(
    translateNoteContent('https://example.com/only-a-link', {
      settings: NETWORK_SETTINGS(),
      onDevice: null,
      fetchFn: async () => {
        called++;
        return { ok: true, json: async () => ({}) };
      },
    }),
    (e) => e.code === 'NOTHING_TO_TRANSLATE',
  );
  assert.equal(called, 0);
});

test('the cache is bounded and evicts the least recently used entries', () => {
  clearTranslationCache();

  for (let i = 0; i < TRANSLATION_CACHE_LIMIT + 25; i++) {
    writeTranslationCache(`key-${i}`, {
      text: `text-${i}`,
      provider: 'libretranslate',
      at: i,
    });
  }

  assert.equal(translationCacheSize(), TRANSLATION_CACHE_LIMIT);

  // The oldest keys were evicted, the newest are kept.
  writeTranslationCache('newest', { text: 'newest', provider: 'libretranslate', at: 1 });
  assert.equal(translationCacheSize(), TRANSLATION_CACHE_LIMIT);
});

test('settings are persisted to localStorage with sane defaults', () => {
  const storage = new Map();
  const previous = globalThis.localStorage;

  globalThis.localStorage = {
    getItem: (key) => (storage.has(key) ? storage.get(key) : null),
    setItem: (key, value) => storage.set(key, String(value)),
    removeItem: (key) => storage.delete(key),
  };

  try {
    clearTranslationCache();

    assert.deepEqual(getTranslationSettings(), {
      onDeviceEnabled: true,
      endpoint: '',
      apiKey: '',
      targetLanguage: '',
    });

    saveTranslationSettings({
      onDeviceEnabled: false,
      endpoint: '  https://lt.example  ',
      apiKey: 'k',
      targetLanguage: 'es',
    });

    assert.ok(storage.get(TRANSLATION_SETTINGS_KEY));
    assert.deepEqual(getTranslationSettings(), {
      onDeviceEnabled: false,
      endpoint: 'https://lt.example',
      apiKey: 'k',
      targetLanguage: 'es',
    });

    storage.set(TRANSLATION_SETTINGS_KEY, '{not json');
    assert.deepEqual(getTranslationSettings(), {
      onDeviceEnabled: true,
      endpoint: '',
      apiKey: '',
      targetLanguage: '',
    });
  } finally {
    if (previous === undefined) delete globalThis.localStorage;
    else globalThis.localStorage = previous;
    clearTranslationCache();
  }
});
