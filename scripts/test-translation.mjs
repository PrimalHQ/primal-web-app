import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, test } from 'node:test';
import ts from 'typescript';

// Use the project's existing compiler; no test framework or runtime dependency.
const source = readFileSync(new URL('../src/lib/translation.ts', import.meta.url), 'utf8');
const { outputText, diagnostics } = ts.transpileModule(source, {
  compilerOptions: { target: ts.ScriptTarget.ESNext, module: ts.ModuleKind.ESNext },
  reportDiagnostics: true,
});
assert.equal(diagnostics.length, 0);
const { translateNote, hasTranslatableText, normalizeTranslationEndpoint, defaultNoteTranslationSettings, clearNoteTranslations } = await import(`data:text/javascript;base64,${Buffer.from(outputText).toString('base64')}`);
const settings = { endpoint: 'https://translate.example.org', targetLanguage: 'es' };
const originalFetch = globalThis.fetch;
const signal = () => new AbortController().signal;
const json = value => new Response(JSON.stringify(value), { headers: { 'Content-Type': 'application/json' } });

beforeEach(() => clearNoteTranslations());
afterEach(() => { globalThis.fetch = originalFetch; });

test('default preferences choose no provider and use the browser language', () => {
  const defaults = defaultNoteTranslationSettings();
  assert.equal(defaults.endpoint, '');
  assert.match(defaults.targetLanguage, /^[a-z]{2,3}$/);
});

test('normalizes base and full URLs, supports a path prefix and local self-hosting', () => {
  assert.equal(normalizeTranslationEndpoint(' https://example.org/ '), 'https://example.org/translate');
  assert.equal(normalizeTranslationEndpoint('https://example.org/api/translate/'), 'https://example.org/api/translate');
  assert.equal(normalizeTranslationEndpoint('https://example.org/api'), 'https://example.org/api/translate');
  assert.equal(normalizeTranslationEndpoint('http://localhost:5000'), 'http://localhost:5000/translate');
  assert.equal(normalizeTranslationEndpoint('http://[::1]:5000'), 'http://[::1]:5000/translate');
  assert.equal(normalizeTranslationEndpoint(''), '');
  for (const url of ['http://example.org', 'ftp://example.org', 'https://user:password@example.org', 'https://example.org?key=secret', 'https://example.org/#secret']) {
    assert.throws(() => normalizeTranslationEndpoint(url));
  }
});

test('no request is made for an unconfigured service, invalid language or oversized note', async () => {
  globalThis.fetch = () => assert.fail('Unexpected request');
  await assert.rejects(translateNote('Hello', { ...settings, endpoint: '' }, signal()));
  await assert.rejects(translateNote('Hello', { ...settings, targetLanguage: 'not-a-code' }, signal()));
  await assert.rejects(translateNote('a'.repeat(20_001), settings, signal()));
});

test('posts plain prose with auto-detection and no reader credentials or referrer', async () => {
  let count = 0;
  globalThis.fetch = async (url, init) => {
    count++;
    assert.equal(url, 'https://translate.example.org/translate');
    assert.equal(init.method, 'POST');
    assert.equal(init.credentials, 'omit');
    assert.equal(init.referrerPolicy, 'no-referrer');
    assert.equal(init.cache, 'no-store');
    assert.equal(init.redirect, 'error');
    assert.deepEqual(init.headers, { 'Content-Type': 'application/json' });
    assert.deepEqual(JSON.parse(init.body), { q: 'Hello world', source: 'auto', target: 'es', format: 'text' });
    return json({ translatedText: 'Hola mundo', detectedLanguage: { language: 'en' } });
  };
  assert.deepEqual(await translateNote('Hello world', settings, signal()), { text: 'Hola mundo', sourceLanguage: 'en' });
  assert.equal(count, 1);
});

test('keeps Nostr entities, URLs, mentions, hashtags and payment tokens out of requests', async () => {
  const entities = [
    'nostr:npub1abcdef', 'npub1abcdef', 'nprofile1abcdef', 'note1abcdef',
    'nevent1abcdef', 'naddr1abcdef', 'nsec1abcdef', 'nrelay1abcdef', '#[0]',
    'https://example.org/a?x=1&y=2', 'wss://relay.example.org', '@alice', '#nostr', '#日本語', ':sats:',
    'alice@example.org', 'lnbc100n1abcdef', 'lnbcrt1abcdef', 'lnurl1abcdef',
    'lightning:lnbc100n1abcdef', 'lno1abcdef', 'lni1abcdef', 'lnr1abcdef',
    'cashuAeyJ0b2tlbnMiOiJmaXh0dXJlIn0', 'cashu:fixture', 'bc1qabcdef', 'tb1qabcdef',
    '1BoatSLRHtKNngkdXEeobR76b53LETtpyT', 'bitcoin:bc1qabcdef', 'a'.repeat(64),
  ];
  const text = `Bonjour ${entities.join(' merci\nBonjour ')} merci`;
  globalThis.fetch = async (_, init) => {
    const { q } = JSON.parse(init.body);
    assert.ok(Array.isArray(q));
    for (const entity of entities) assert.ok(q.every(part => !part.includes(entity)), entity);
    return json({
      translatedText: q.map(part => part.replaceAll('Bonjour', 'Hello').replaceAll('merci', 'thanks')),
      detectedLanguage: q.map(() => ({ language: 'fr' })),
    });
  };
  assert.deepEqual(await translateNote(text, settings, signal()), {
    text: text.replaceAll('Bonjour', 'Hello').replaceAll('merci', 'thanks'),
    sourceLanguage: 'fr',
  });
});

test('token-only, emoji-only and empty notes are not offered or sent for translation', async () => {
  globalThis.fetch = () => assert.fail('Unexpected request');
  for (const text of ['', '123 🎉', 'https://example.org #nostr nostr:npub1abcdef lno1abcdef']) {
    assert.equal(hasTranslatableText(text), false);
    assert.deepEqual(await translateNote(text, settings, signal()), { text });
  }
  assert.equal(hasTranslatableText('你好'), true);
  assert.equal(hasTranslatableText('Hello @alice'), true);
});

test('preserves edge whitespace and treats returned HTML as text data', async () => {
  globalThis.fetch = async () => json({ translatedText: '<img src=x onerror=alert(1)> & <script>alert(2)</script>' });
  const result = await translateNote('  Hello\n', settings, signal());
  assert.equal(result.text, '  <img src=x onerror=alert(1)> & <script>alert(2)</script>\n');
});

test('caches by content hash, normalized endpoint and target language', async () => {
  let count = 0;
  globalThis.fetch = async () => { count++; return json({ translatedText: 'Hola' }); };
  await translateNote('Hello', settings, signal());
  await translateNote('Hello', { ...settings, endpoint: `${settings.endpoint}/translate/` }, signal());
  assert.equal(count, 1);
  await translateNote('Hello', { ...settings, targetLanguage: 'fr' }, signal());
  await translateNote('Hello', { ...settings, endpoint: 'https://other.example.org' }, signal());
  await translateNote('Good morning', settings, signal());
  assert.equal(count, 4);
  clearNoteTranslations();
  await translateNote('Hello', settings, signal());
  assert.equal(count, 5);
});

test('cache evicts its oldest entry at 100 translations', async () => {
  let count = 0;
  globalThis.fetch = async () => { count++; return json({ translatedText: 'Hola' }); };
  for (let i = 0; i < 101; i++) await translateNote(`Hello ${i}`, settings, signal());
  await translateNote('Hello 100', settings, signal());
  assert.equal(count, 101);
  await translateNote('Hello 0', settings, signal());
  assert.equal(count, 102);
});

test('HTTP, network, malformed and mismatched responses fail without poisoning the cache', async () => {
  const responses = [
    () => new Response('Too many requests', { status: 429 }),
    () => { throw new TypeError('Network unavailable'); },
    () => new Response('invalid json'),
    () => json({ translatedText: '' }),
    () => json({ translatedText: ['Hola', 'extra'] }),
    () => json({ translatedText: 123 }),
    () => json({ error: 'Provider rejected the request', translatedText: 'Hola' }),
    () => json(null),
  ];
  for (const respond of responses) {
    globalThis.fetch = async () => respond();
    await assert.rejects(translateNote('Hello', settings, signal()));
  }
  globalThis.fetch = async () => json({ translatedText: 'Hola' });
  assert.equal((await translateNote('Hello', settings, signal())).text, 'Hola');
});

test('a batch response must contain one translation for each prose fragment', async () => {
  globalThis.fetch = async () => json({ translatedText: 'Hola' });
  await assert.rejects(translateNote('Hello @alice good morning', settings, signal()));
});

test('a pre-aborted request sends nothing, including when the result was cached', async () => {
  globalThis.fetch = async () => json({ translatedText: 'Hola' });
  await translateNote('Hello', settings, signal());
  const controller = new AbortController();
  controller.abort();
  globalThis.fetch = () => assert.fail('Unexpected request');
  await assert.rejects(translateNote('Hello', settings, controller.signal), { name: 'AbortError' });
});

test('in-flight cancellation rejects without caching a stale response', { timeout: 2_000 }, async () => {
  const controller = new AbortController();
  let started;
  const ready = new Promise(resolve => { started = resolve; });
  globalThis.fetch = (_, init) => new Promise((_, reject) => {
    init.signal.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')), { once: true });
    started();
  });
  const pending = translateNote('Hello', settings, controller.signal);
  await ready;
  controller.abort();
  await assert.rejects(pending, { name: 'AbortError' });
  globalThis.fetch = async () => json({ translatedText: 'Hola' });
  assert.equal((await translateNote('Hello', settings, signal())).text, 'Hola');
});

test('a stalled provider times out and releases its abort listener', { timeout: 2_000 }, async t => {
  t.mock.method(globalThis, 'setTimeout', callback => { queueMicrotask(callback); return 0; });
  globalThis.fetch = (_, init) => new Promise((_, reject) => {
    init.signal.addEventListener('abort', () => reject(new DOMException('Timed out', 'AbortError')), { once: true });
  });
  await assert.rejects(translateNote('Hello', settings, signal()), { name: 'AbortError' });
});
