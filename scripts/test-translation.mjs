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
const { translateNote, hasTranslatableText, normalizeTranslationEndpoint, defaultNoteTranslationSettings, clearNoteTranslations, supportsOnDeviceTranslation } = await import(`data:text/javascript;base64,${Buffer.from(outputText).toString('base64')}`);
const settings = { endpoint: 'https://translate.example.org', targetLanguage: 'es' };
const originalFetch = globalThis.fetch;
const originalSelf = Object.getOwnPropertyDescriptor(globalThis, 'self');
const signal = () => new AbortController().signal;
const json = value => new Response(JSON.stringify(value), { headers: { 'Content-Type': 'application/json' } });

const mockOnDevice = (options = {}) => {
  const calls = { detected: [], translated: [], pairs: [], detectorDestroyed: 0, translatorDestroyed: 0 };
  Object.defineProperty(globalThis, 'self', { configurable: true, value: {
    LanguageDetector: {
      availability: async () => options.detectorAvailability || 'available',
      create: async ({ signal: requestSignal }) => {
        requestSignal.throwIfAborted();
        return {
          detect: async (text, { signal: detectionSignal }) => {
            detectionSignal.throwIfAborted();
            calls.detected.push(text);
            return [{ detectedLanguage: options.sourceLanguage || 'en' }];
          },
          destroy: () => calls.detectorDestroyed++,
        };
      },
    },
    Translator: {
      availability: async pair => {
        calls.pairs.push(pair);
        return options.translatorAvailability || 'available';
      },
      create: async ({ signal: requestSignal }) => {
        requestSignal.throwIfAborted();
        return {
          translate: async (text, { signal: translationSignal }) => {
            translationSignal.throwIfAborted();
            calls.translated.push(text);
            return options.translate ? options.translate(text, translationSignal) : text.replaceAll('Hello', 'Hola').replaceAll('good morning', 'buenos días');
          },
          destroy: () => calls.translatorDestroyed++,
        };
      },
    },
  } });
  return calls;
};

beforeEach(() => {
  clearNoteTranslations();
  Object.defineProperty(globalThis, 'self', { configurable: true, value: {} });
});
afterEach(() => {
  globalThis.fetch = originalFetch;
  if (originalSelf) Object.defineProperty(globalThis, 'self', originalSelf);
  else delete globalThis.self;
});

test('detects browser APIs without assuming model availability', () => {
  assert.equal(supportsOnDeviceTranslation(), false);
  mockOnDevice();
  assert.equal(supportsOnDeviceTranslation(), true);
  delete self.LanguageDetector;
  assert.equal(supportsOnDeviceTranslation(), false);
});

test('uses installed on-device models without any configured endpoint or network request', async () => {
  const calls = mockOnDevice();
  globalThis.fetch = () => assert.fail('On-device translation must not use fetch');
  assert.deepEqual(await translateNote('Hello @alice good morning', { ...settings, endpoint: '' }, signal()), {
    text: 'Hola @alice buenos días', sourceLanguage: 'en',
  });
  assert.deepEqual(calls.detected, ['Hello\ngood morning']);
  assert.deepEqual(calls.translated, ['Hello', 'good morning']);
  assert.deepEqual(calls.pairs, [{ sourceLanguage: 'en', targetLanguage: 'es' }]);
  assert.equal(calls.detectorDestroyed, 1);
  assert.equal(calls.translatorDestroyed, 1);
});

test('prefers on-device translation even when a fallback URL is configured', async () => {
  const calls = mockOnDevice();
  globalThis.fetch = () => assert.fail('Configured fallback must not override local translation');
  assert.equal((await translateNote('Hello', settings, signal())).text, 'Hola');
  assert.deepEqual(calls.translated, ['Hello']);
  await translateNote('Hello', { ...settings, endpoint: '' }, signal());
  assert.deepEqual(calls.translated, ['Hello'], 'local result should be cached independently of fallback URL');
});

test('protects URLs, Nostr identifiers, email, hashtags, emoji and payment tokens on-device', async () => {
  const calls = mockOnDevice();
  globalThis.fetch = () => assert.fail('Unexpected network request');
  const tokens = ['https://example.org', 'nostr:npub1abcdef', 'npub1abcdef', 'alice@example.org', '#nostr', ':sats:', 'lnbc100n1abc', 'bc1qabcdef', 'cashuAeyJ0b2tlbnMiOiJmaXh0dXJlIn0'];
  const text = `Hello ${tokens.join(' good morning ')} good morning`;
  const result = await translateNote(text, settings, signal());
  assert.equal(result.text, text.replaceAll('Hello', 'Hola').replaceAll('good morning', 'buenos días'));
  for (const token of tokens) {
    assert.ok(calls.translated.every(part => !part.includes(token)));
    assert.ok(calls.detected.every(part => !part.includes(token)));
  }
});

test('maps Traditional Chinese to a browser language tag', async () => {
  const calls = mockOnDevice({ translate: () => '你好' });
  globalThis.fetch = () => assert.fail('Unexpected network request');
  assert.equal((await translateNote('Hello', { ...settings, targetLanguage: 'zt', endpoint: '' }, signal())).text, '你好');
  assert.deepEqual(calls.pairs, [{ sourceLanguage: 'en', targetLanguage: 'zh-Hant' }]);
});

test('returns an already-matching language without creating a translator or using the network', async () => {
  const calls = mockOnDevice({ sourceLanguage: 'es' });
  globalThis.fetch = () => assert.fail('Unexpected network request');
  assert.deepEqual(await translateNote('Hola @alice', { ...settings, endpoint: '' }, signal()), { text: 'Hola @alice', sourceLanguage: 'es' });
  assert.deepEqual(calls.pairs, []);
  assert.equal(calls.detectorDestroyed, 1);
  assert.equal(calls.translatorDestroyed, 0);
});

test('falls back only when local detector models or the language pair are not ready', async () => {
  for (const options of [
    { detectorAvailability: 'unavailable' },
    { detectorAvailability: 'downloadable' },
    { translatorAvailability: 'unavailable' },
    { translatorAvailability: 'downloading' },
    { sourceLanguage: 'und' },
  ]) {
    clearNoteTranslations();
    const calls = mockOnDevice(options);
    let requests = 0;
    globalThis.fetch = async () => { requests++; return json({ translatedText: 'Hola' }); };
    assert.equal((await translateNote('Hello', settings, signal())).text, 'Hola');
    assert.equal(requests, 1);
    assert.deepEqual(calls.translated, []);
    assert.equal(calls.translatorDestroyed, 0);
  }
});

test('missing local models with no fallback sends nothing and reports the need for settings', async () => {
  mockOnDevice({ translatorAvailability: 'downloadable' });
  globalThis.fetch = () => assert.fail('No provider is configured');
  await assert.rejects(translateNote('Hello', { ...settings, endpoint: '' }, signal()), /On-device translation is unavailable/);
});

test('a local translation failure releases resources without silently sending text to the fallback', async () => {
  const calls = mockOnDevice({ translate: () => { throw new Error('Local model failed'); } });
  globalThis.fetch = () => assert.fail('Local errors must not silently send note text to a provider');
  await assert.rejects(translateNote('Hello', settings, signal()), /Local model failed/);
  assert.equal(calls.detectorDestroyed, 1);
  assert.equal(calls.translatorDestroyed, 1);
});

test('on-device cancellation releases resources without a fallback request or stale cache', { timeout: 2_000 }, async () => {
  const controller = new AbortController();
  const calls = mockOnDevice({ translate: (_, translationSignal) => {
    controller.abort();
    translationSignal.throwIfAborted();
  } });
  globalThis.fetch = () => assert.fail('Aborting must not call the fallback');
  await assert.rejects(translateNote('Hello', settings, controller.signal), { name: 'AbortError' });
  assert.equal(calls.detectorDestroyed, 1);
  assert.equal(calls.translatorDestroyed, 1);
  const retry = mockOnDevice();
  assert.equal((await translateNote('Hello', settings, signal())).text, 'Hola');
  assert.deepEqual(retry.translated, ['Hello']);
});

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
