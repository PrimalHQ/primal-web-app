// Run with: node --experimental-strip-types --test src/lib/noteTranslation.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';

import {
  protectTokens,
  restoreTokens,
  normalizeLanguageTag,
  pickPreferredLanguage,
  splitForTranslation,
  translateWithEndpoint,
  translateNoteText,
  clearTranslationCache,
  translationCacheSize,
  cacheKey,
  setCachedTranslation,
  getCachedTranslation,
  TRANSLATION_CACHE_LIMIT,
} from './noteTranslation.ts';

const NPUB = 'npub1qqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqq';

test('protectTokens replaces URLs, nostr refs, hashtags, emails and invoices', () => {
  const text = `Check https://example.com/path?a=1#frag, ask nostr:${NPUB} or ${NPUB} about #Nostr @alice@example.com invoicing lnbc1${'q'.repeat(120)}`;
  const { text: protectedText, tokens } = protectTokens(text);

  assert.equal(tokens.length, 6);
  assert.ok(tokens.includes('https://example.com/path?a=1#frag'));
  assert.ok(tokens.includes(`nostr:${NPUB}`));
  assert.ok(tokens.includes(NPUB));
  assert.ok(tokens.includes('#Nostr'));
  assert.ok(tokens.includes('alice@example.com'));
  assert.ok(!protectedText.includes('https://'));
  assert.ok(!protectedText.includes('#Nostr'));
  assert.ok(protectedText.includes('⟦0⟧'));

  const restored = restoreTokens(protectedText, tokens);
  assert.equal(restored, text);
});

test('protectTokens leaves plain text untouched', () => {
  const text = 'Hola, esto es una nota normal sin enlaces.';
  const { text: protectedText, tokens } = protectTokens(text);
  assert.equal(protectedText, text);
  assert.deepEqual(tokens, []);
  assert.equal(restoreTokens(protectedText, tokens), text);
});

test('restoreTokens accepts whitespace a translator adds inside placeholders', () => {
  const { tokens } = protectTokens('mira https://primal.net hoy');
  const translated = 'look at (⟦ 0 ⟧) today';

  // The translator dropped ⟦...⟧ into parentheses: still restorable.
  assert.equal(restoreTokens(translated, tokens), 'look at (https://primal.net) today');
});

test('restoreTokens fails closed when a placeholder is missing or duplicated', () => {
  const { tokens } = protectTokens('mira https://primal.net y #nostr');
  assert.equal(tokens.length, 2);

  assert.equal(restoreTokens('see ⟦0⟧ and', tokens), null);
  assert.equal(restoreTokens('see ⟦0⟧ and ⟦0⟧', tokens), null);
  assert.equal(restoreTokens('see ⟦0⟧ and ⟦9⟧', tokens), null);
  assert.equal(restoreTokens('sin lugar', tokens), null);
});

test('normalizeLanguageTag and pickPreferredLanguage', () => {
  assert.equal(normalizeLanguageTag('es-AR'), 'es');
  assert.equal(normalizeLanguageTag('EN_us'), 'en');
  assert.equal(normalizeLanguageTag('und'), '');
  assert.equal(normalizeLanguageTag(''), '');
  assert.equal(normalizeLanguageTag(undefined), '');

  assert.equal(pickPreferredLanguage(['es-AR', 'en']), 'es');
  assert.equal(pickPreferredLanguage(['und', 'pt-BR']), 'pt');
  assert.equal(pickPreferredLanguage([]), '');
});

test('splitForTranslation keeps the whole text and respects the limit', () => {
  const sentence = 'Esta es una oración razonablemente larga para probar el troceado. ';
  const text = sentence.repeat(30).trim();
  const chunks = splitForTranslation(text, 300);

  assert.ok(chunks.length > 1);
  assert.ok(chunks.every((chunk) => chunk.length <= 300));
  assert.equal(chunks.join('').replace(/\s+/g, ' ').trim(), text.replace(/\s+/g, ' ').trim());
});

test('splitForTranslation keeps paragraphs and short text intact', () => {
  assert.deepEqual(splitForTranslation('hola'), ['hola']);
  const withBreak = 'Primero\n\nSegundo';
  assert.equal(splitForTranslation(withBreak, 100).join(''), withBreak);
});

test('translation cache is bounded and evicts the oldest entry', () => {
  clearTranslationCache();
  for (let i = 0; i < TRANSLATION_CACHE_LIMIT + 5; i++) {
    setCachedTranslation(cacheKey(`note-${i}`, 'en'), { text: `t${i}`, provider: 'device' });
  }
  assert.equal(translationCacheSize(), TRANSLATION_CACHE_LIMIT);
  assert.equal(getCachedTranslation(cacheKey('note-0', 'en')), undefined);
  assert.ok(getCachedTranslation(cacheKey(`note-${TRANSLATION_CACHE_LIMIT + 4}`, 'en')));

  // Reading refreshes recency.
  getCachedTranslation(cacheKey(`note-${TRANSLATION_CACHE_LIMIT + 4}`, 'en'));
  setCachedTranslation(cacheKey('note-new', 'en'), { text: 'new', provider: 'device' });
  assert.ok(getCachedTranslation(cacheKey(`note-${TRANSLATION_CACHE_LIMIT + 4}`, 'en')));
  clearTranslationCache();
  assert.equal(translationCacheSize(), 0);
});

function fakeWorkers({ source = 'es', availability = 'available', output, detectCalls = { count: 0 } } = {}) {
  const calls = { create: 0, translate: 0 };
  return {
    calls,
    workers: {
      async detect() {
        detectCalls.count += 1;
        return source;
      },
      async availability() {
        return availability;
      },
      async create() {
        calls.create += 1;
        return {
          async translate(text) {
            calls.translate += 1;
            return output ? output(text) : text;
          },
        };
      },
    },
  };
}

test('translateNoteText uses the on-device translator and restores placeholders', async () => {
  clearTranslationCache();
  const { workers, calls } = fakeWorkers({
    source: 'es',
    output: (text) => text.replace('mira', 'look at'),
  });

  const outcome = await translateNoteText(
    'n1',
    'mira https://primal.net y #Nostr',
    'en-US',
    { workers, endpoint: null },
  );

  assert.equal(outcome.status, 'translated');
  assert.equal(outcome.provider, 'device');
  assert.equal(outcome.text, 'look at https://primal.net y #Nostr');
  assert.equal(calls.translate, 1);

  // Second call hits the cache: no new translation work.
  const again = await translateNoteText('n1', 'mira https://primal.net y #Nostr', 'en', { workers, endpoint: null });
  assert.equal(again.status, 'translated');
  assert.equal(calls.translate, 1);
});

test('translateNoteText skips notes already in the target language', async () => {
  clearTranslationCache();
  const { workers, calls } = fakeWorkers({ source: 'es' });
  const outcome = await translateNoteText('n2', 'hola mundo', 'es-AR', { workers, endpoint: null });
  assert.equal(outcome.status, 'same-language');
  assert.equal(calls.translate, 0);
});

test('translateNoteText discards a translation that lost a placeholder', async () => {
  clearTranslationCache();
  const { workers } = fakeWorkers({
    source: 'es',
    // Simulates a provider that rewrites or drops ⟦0⟧.
    output: () => 'look at it',
  });
  const outcome = await translateNoteText('n3', 'mira https://primal.net', 'en', { workers, endpoint: null });
  assert.equal(outcome.status, 'unavailable');
  assert.equal(translationCacheSize(), 0);
});

test('translateNoteText falls back to the configured LibreTranslate endpoint', async () => {
  clearTranslationCache();
  const requests = [];
  const fetchImpl = async (url, init) => {
    requests.push({ url, body: JSON.parse(init.body) });
    const q = JSON.parse(init.body).q;
    return {
      ok: true,
      status: 200,
      async json() {
        return { translatedText: q.replace('hola', 'hello') };
      },
    };
  };

  const outcome = await translateNoteText('n4', 'hola https://primal.net', 'en', {
    workers: null,
    endpoint: { endpoint: 'https://translate.example.test/' },
    fetchImpl,
  });

  assert.equal(outcome.status, 'translated');
  assert.equal(outcome.provider, 'libretranslate');
  assert.equal(outcome.text, 'hello https://primal.net');
  assert.equal(requests.length, 1);
  assert.equal(requests[0].url, 'https://translate.example.test/translate');
  assert.equal(requests[0].body.source, 'auto');
  assert.equal(requests[0].body.target, 'en');
  assert.equal(requests[0].body.format, 'text');
  assert.ok(!('api_key' in requests[0].body));
});

test('translateNoteText reports endpoint failures without caching them', async () => {
  clearTranslationCache();
  const fetchImpl = async () => ({ ok: false, status: 503, async json() { return {}; } });
  const outcome = await translateNoteText('n5', 'hola', 'en', {
    workers: null,
    endpoint: { endpoint: 'https://translate.example.test' },
    fetchImpl,
  });
  assert.equal(outcome.status, 'error');
  assert.equal(outcome.message, 'translation endpoint returned 503');
  assert.equal(translationCacheSize(), 0);
});

test('translateNoteText returns unavailable when no provider exists', async () => {
  clearTranslationCache();
  const outcome = await translateNoteText('n6', 'hola', 'en', { workers: null, endpoint: null });
  assert.equal(outcome.status, 'unavailable');
});

test('translateWithEndpoint sends the API key only when configured', async () => {
  const seen = [];
  const fetchImpl = async (_url, init) => {
    const body = JSON.parse(init.body);
    seen.push(body);
    return { ok: true, status: 200, async json() { return { translatedText: body.q }; } };
  };
  await translateWithEndpoint({ endpoint: 'https://lt.example.test', apiKey: 'secret' }, 'hola', 'es', 'en', fetchImpl);
  assert.equal(seen[0].source, 'es');
  assert.equal(seen[0].api_key, 'secret');
});
