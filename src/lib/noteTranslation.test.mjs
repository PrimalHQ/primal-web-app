// Run with: node --test src/lib/noteTranslation.test.mjs
// (Node >= 22 strips types from the imported .ts module natively.)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  protectEntities,
  restoreEntities,
  shouldOfferTranslation,
  translateNoteText,
  clearTranslationCache,
  getTranslationConfig,
} from './noteTranslation.ts';

const NOTE =
  'Olá mundo! Veja https://example.com/a?b=1 e fale com nostr:npub1qqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqq ' +
  'sobre #nostr @alice — pague lnbc10u1pqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqq';

test('protects urls, nostr refs, hashtags, mentions and invoices', () => {
  const { text, entities } = protectEntities(NOTE);
  assert.equal(entities.length, 5);
  assert.ok(!text.includes('https://'));
  assert.ok(!text.includes('npub1'));
  assert.ok(!text.includes('#nostr'));
  assert.equal(restoreEntities(text, entities), NOTE);
});

test('restore is fail-closed on dropped or duplicated placeholders', () => {
  const { text, entities } = protectEntities('hello https://a.example and #tag');
  assert.throws(() => restoreEntities('hello only', entities), /dropped/);
  assert.throws(
    () => restoreEntities(`${text} __PRIMAL_ENTITY_0__`, entities),
    /corrupted/,
  );
  assert.throws(
    () => restoreEntities('__PRIMAL_ENTITY_9__ __PRIMAL_ENTITY_1__', entities),
    /corrupted/,
  );
});

test('shouldOfferTranslation requires prose, not just links', () => {
  assert.equal(shouldOfferTranslation('https://example.com/only-a-link'), false);
  assert.equal(shouldOfferTranslation(''), false);
  assert.equal(shouldOfferTranslation(undefined), false);
  assert.equal(shouldOfferTranslation('Bom dia a todos, como vocês estão?'), true);
});

test('translates via configured LibreTranslate endpoint and restores entities', async () => {
  clearTranslationCache();
  let sent;
  const fetchFn = async (url, init) => {
    sent = { url, body: JSON.parse(init.body) };
    return {
      ok: true,
      status: 200,
      json: async () => ({
        translatedText: sent.body.q.replace('Olá mundo', 'Hello world'),
      }),
    };
  };
  const out = await translateNoteText(
    NOTE,
    { targetLanguage: 'en-US', endpoint: 'https://translate.example/' },
    { fetchFn, onDeviceTranslator: async () => undefined },
  );
  assert.equal(sent.url, 'https://translate.example/translate');
  assert.equal(sent.body.target, 'en');
  assert.equal(sent.body.source, 'auto');
  assert.ok(out.startsWith('Hello world!'));
  assert.ok(out.includes('https://example.com/a?b=1'));
  assert.ok(out.includes('#nostr'));
});

test('prefers on-device translator and skips same-language notes', async () => {
  clearTranslationCache();
  const out = await translateNoteText(
    'Bonjour le monde',
    { targetLanguage: 'fr' },
    {
      onDeviceTranslator: async () => ({
        sourceLanguage: 'fr',
        translator: { translate: async () => 'should not be used' },
      }),
    },
  );
  assert.equal(out, 'Bonjour le monde');
});

test('no provider configured -> honest error, nothing sent anywhere', async () => {
  clearTranslationCache();
  await assert.rejects(
    translateNoteText('Hola mundo, esto es una nota', { targetLanguage: 'en' }, {
      onDeviceTranslator: async () => undefined,
    }),
    /No translation provider available/,
  );
});

test('endpoint failure surfaces instead of showing corrupted text', async () => {
  clearTranslationCache();
  const fetchFn = async () => ({ ok: false, status: 503, json: async () => ({}) });
  await assert.rejects(
    translateNoteText(
      'Hola mundo',
      { targetLanguage: 'en', endpoint: 'https://translate.example' },
      { fetchFn, onDeviceTranslator: async () => undefined },
    ),
    /503/,
  );
});

test('config defaults to browser language, endpoint only when configured', () => {
  const empty = { getItem: () => null };
  assert.deepEqual(getTranslationConfig(empty, 'pt-BR'), {
    targetLanguage: 'pt-BR',
    endpoint: undefined,
    apiKey: undefined,
  });
  const full = {
    getItem: (k) =>
      ({
        primalTranslationTargetLanguage: 'id',
        primalTranslationEndpoint: 'https://lt.example',
        primalTranslationApiKey: 'secret',
      })[k] ?? null,
  };
  assert.equal(getTranslationConfig(full, 'en').targetLanguage, 'id');
  assert.equal(getTranslationConfig(full, 'en').endpoint, 'https://lt.example');
});
