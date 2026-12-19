// node --experimental-strip-types --test tests/noteTranslation.test.mjs
import assert from 'node:assert/strict';
import test from 'node:test';
import { prose, translateNote } from '../src/lib/noteTranslation.ts';

function models(language = 'de') {
  const calls = [];
  const api = {
    LanguageDetector: {
      availability: async () => 'available',
      create: async () => ({
        detect: async text => {
          calls.push(['detect', text]);
          return [{ detectedLanguage: language }];
        },
        destroy: () => calls.push('release detector'),
      }),
    },
    Translator: {
      availability: async () => 'available',
      create: async ({ sourceLanguage, targetLanguage }) => ({
        translate: async text => {
          calls.push(['translate', text]);
          return [sourceLanguage, targetLanguage, text].join('/');
        },
        destroy: () => calls.push('release translator'),
      }),
    },
  };
  return { api, calls };
}

function run(api, text, source = '', target = 'en', download = false) {
  return translateNote([{ index: 0, text }], source, target, new AbortController().signal, download, api);
}

test('only rendered prose is sent to the models, with the original part indices', async () => {
  const { api, calls } = models();
  const parts = [
    { type: 'text', tokens: ['Das', ' ', 'Haus', ' '] },
    { type: 'usermention', tokens: ['nostr:npub1example'] },
    { type: 'hashtag', tokens: ['#Berlin'] },
    { type: 'link', tokens: ['https://example.org'] },
    { type: 'image', tokens: ['https://example.org/pic.jpg'] },
    { type: 'lnbc', tokens: ['lnbc1example'] },
    { type: 'text', tokens: ['!', '  ', '42'] },
    { type: 'linebreak', tokens: ['__LB__'] },
    { type: 'text', tokens: ['&lt;hier&gt;'] },
  ];
  const result = await translateNote(prose(parts), '', 'fr', new AbortController().signal, false, api);
  assert.equal(result.state, 'done');
  assert.deepEqual([...result.lines], [[0, 'de/fr/Das Haus'], [8, 'de/fr/<hier>']]);
  assert.deepEqual(calls, [
    ['detect', 'Das Haus\n<hier>'], 'release detector',
    ['translate', 'Das Haus'], ['translate', '<hier>'], 'release translator',
  ]);
});

test('a reader can correct a same-language guess and cache by both languages', async () => {
  const { api, calls } = models('en');
  assert.equal((await run(api, 'Gift')).state, 'same');
  for (const [from, to] of [['de', 'en'], ['de', 'en'], ['sv', 'en'], ['de', 'fr']]) {
    const result = await run(api, 'Gift', from, to);
    assert.equal(result.lines.get(0), [from, to, 'Gift'].join('/'));
  }
  assert.equal(calls.filter(c => c[0] === 'translate').length, 3);
});

test('missing or inconclusive detection allows manual selection', async () => {
  const { api } = models('und');
  assert.equal((await run(api, 'test')).state, 'choose');
  delete api.LanguageDetector;
  assert.equal((await run(api, 'test')).state, 'choose');
  assert.equal((await run(api, 'test', 'it')).state, 'done');
  assert.equal((await run({}, 'test')).state, 'unsupported');
});

test('waits for explicit download consent and handles unsupported pairs', async () => {
  const { api, calls } = models();
  api.LanguageDetector.availability = async () => 'downloadable';
  api.Translator.availability = async () => 'downloading';
  assert.deepEqual(await run(api, 'Wort'), { state: 'download', source: '' });
  assert.deepEqual(calls, []);
  assert.deepEqual(await run(api, 'Wort', '', 'en', true), { state: 'download', source: 'de' });
  assert.equal((await run(api, 'Wort', 'de', 'en', true)).state, 'done');
  api.Translator.availability = async () => 'unavailable';
  assert.equal((await run(api, 'Hallo', 'de')).state, 'unsupported');
});

test('a late answer cannot replace a corrected translation or populate the cache', async () => {
  const { api } = models();
  const slow = models().api;
  let finish;
  let started;
  const ready = new Promise(resolve => { started = resolve; });
  let released = false;
  slow.Translator.create = async () => ({
    translate: () => new Promise(resolve => { finish = resolve; started(); }),
    destroy: () => { released = true; },
  });
  const old = new AbortController();
  const pending = translateNote([{ index: 0, text: 'Tag' }], 'de', 'fr', old.signal, false, slow);
  await ready;
  old.abort();
  assert.equal((await run(api, 'Tag', 'en', 'fr')).lines.get(0), 'en/fr/Tag');
  finish('old result');
  await assert.rejects(pending, { name: 'AbortError' });
  assert.equal(released, true);
  assert.equal((await run(api, 'Tag', 'de', 'fr')).lines.get(0), 'de/fr/Tag');
});

test('a failed translation releases its model and allows a retry', async () => {
  const { api } = models();
  let released = false;
  api.Translator.create = async () => ({
    translate: async () => '  ',
    destroy: () => { released = true; },
  });
  await assert.rejects(run(api, 'Leer', 'de'), /Empty translation/);
  assert.equal(released, true);
  assert.equal((await run(models().api, 'Leer', 'de')).state, 'done');
});

test('a repeated fragment is reused until evicted from the bounded cache', async () => {
  const { api, calls } = models();
  for (let i = 0; i <= 100; i++) await run(api, 'Wort ' + i, 'de');
  await run(api, 'Wort 100', 'de');
  await run(api, 'Wort 0', 'de');
  assert.equal(calls.filter(c => c[0] === 'translate').length, 102);
});

test('an entity-only note needs no detector or translator', async () => {
  const { api, calls } = models();
  const runs = prose([{ type: 'hashtag', tokens: ['#Berlin'] }, { type: 'text', tokens: ['!'] }]);
  assert.deepEqual(runs, []);
  await translateNote(runs, '', 'en', new AbortController().signal, false, api);
  assert.deepEqual(calls, []);
});
