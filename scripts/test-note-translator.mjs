import assert from 'node:assert/strict';
import test from 'node:test';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const tempDir = mkdtempSync(join(tmpdir(), 'primal-note-translator-'));

execFileSync(
  join(process.cwd(), 'node_modules', '.bin', 'tsc'),
  [
    'src/lib/noteTranslator.ts',
    '--module', 'es2020',
    '--target', 'es2020',
    '--moduleResolution', 'node',
    '--outDir', tempDir,
    '--skipLibCheck',
  ],
  { stdio: 'inherit' },
);

const mod = await import(pathToFileURL(join(tempDir, 'noteTranslator.js')).href);

test.after(() => {
  rmSync(tempDir, { recursive: true, force: true });
});

test('maskProtectedTokens and restoreProtectedTokens preserve Nostr URIs, URLs, hashtags, emojis, and invoices in one pass', () => {
  const original =
    'Hola nostr:npub1qqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqs9a2c4 ' +
    'mira https://primal.net/e/note1abc #bitcoin :nostr_ostrich: ' +
    'lnbc100n1p0qqqqqqqqqqqqqqqqqqqqqqqqqqqq';

  const { maskedText, tokens, sentinelPrefix } = mod.maskProtectedTokens(original);

  assert.equal(tokens.length, 5);
  assert.ok(!maskedText.includes('nostr:npub1'));
  assert.ok(!maskedText.includes('https://primal.net'));
  assert.ok(!maskedText.includes('#bitcoin'));
  assert.ok(!maskedText.includes(':nostr_ostrich:'));
  assert.ok(!maskedText.includes('lnbc100n1'));

  const restored = mod.restoreProtectedTokens(maskedText, tokens, sentinelPrefix);
  assert.equal(restored, original);
});

test('maskProtectedTokens avoids collisions when input already contains PTKN sentinel text', () => {
  const adversarial = 'Literal [[PTKN_0]] text with https://example.com and #nostr';
  const { maskedText, tokens, sentinelPrefix } = mod.maskProtectedTokens(adversarial);

  assert.notEqual(sentinelPrefix, 'PTKN');
  assert.equal(mod.restoreProtectedTokens(maskedText, tokens, sentinelPrefix), adversarial);
});

test('hasTranslatableText returns false for media/link/mention-only notes and true for natural language', () => {
  assert.equal(mod.hasTranslatableText('https://example.com/pic.jpg #bitcoin'), false);
  assert.equal(mod.hasTranslatableText('nostr:nevent1qqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqq'), false);
  assert.equal(mod.hasTranslatableText('   !!! 12345  '), false);
  assert.equal(mod.hasTranslatableText('Bonjour tout le monde! https://primal.net'), true);
});

test('detectScriptLanguageHint identifies Japanese, Chinese, Korean, Cyrillic, and Arabic', () => {
  assert.equal(mod.detectScriptLanguageHint('こんにちは世界 https://primal.net'), 'ja');
  assert.equal(mod.detectScriptLanguageHint('你好世界'), 'zh');
  assert.equal(mod.detectScriptLanguageHint('안녕하세요 비트코인'), 'ko');
  assert.equal(mod.detectScriptLanguageHint('Привет мир'), 'ru');
  assert.equal(mod.detectScriptLanguageHint('مرحبا بالعالم'), 'ar');
  assert.equal(mod.detectScriptLanguageHint('Hello world'), undefined);
});

test('splitIntoChunks keeps chunks within maxLength and never splits inside sentinel placeholders', () => {
  const repeated = 'Hola mundo Nostr [[PTKN_0]] '.repeat(35);
  const chunks = mod.splitIntoChunks(repeated, 120);

  assert.ok(chunks.length > 1);
  for (const chunk of chunks) {
    assert.ok(chunk.length <= 120, `Chunk exceeded limit: ${chunk.length}`);
    assert.equal((chunk.match(/\[\[/g) || []).length, (chunk.match(/\]\]/g) || []).length);
  }
  assert.equal(chunks.join(''), repeated);
});

test('translateNoteContent uses MyMemory fallback, restores protected tokens, and caches by noteId+lang', async () => {
  mod.clearTranslationCache();
  let calls = 0;
  const mockFetch = async (url) => {
    calls += 1;
    const parsed = new URL(url);
    const q = parsed.searchParams.get('q') || '';
    return {
      ok: true,
      status: 200,
      json: async () => ({
        responseStatus: 200,
        responseData: {
          translatedText: q.replace('Hola mundo', 'Hello world'),
          detectedLanguage: 'es',
        },
      }),
    };
  };

  const note = 'Hola mundo https://primal.net #bitcoin';
  const first = await mod.translateNoteContent(note, {
    noteId: 'note-1',
    targetLanguage: 'en-US',
    fetchImpl: mockFetch,
  });

  assert.equal(first.translatedText, 'Hello world https://primal.net #bitcoin');
  assert.equal(first.sourceLanguage, 'es');
  assert.equal(first.targetLanguage, 'en');
  assert.equal(first.provider, 'mymemory');
  assert.equal(calls, 1);

  const second = await mod.translateNoteContent(note, {
    noteId: 'note-1',
    targetLanguage: 'en',
    fetchImpl: mockFetch,
  });

  assert.equal(second.translatedText, first.translatedText);
  assert.equal(calls, 1);
});

test('translateNoteContent prefers browser Translator API when available', async () => {
  mod.clearTranslationCache();
  const prevDetector = globalThis.LanguageDetector;
  const prevTranslator = globalThis.Translator;

  globalThis.LanguageDetector = {
    availability: async () => 'available',
    create: async () => ({
      detect: async () => [{ detectedLanguage: 'fr', confidence: 0.99 }],
      destroy: () => {},
    }),
  };
  globalThis.Translator = {
    availability: async () => 'available',
    create: async () => ({
      translate: async (input) => input.replace('Bonjour', 'Hello'),
      destroy: () => {},
    }),
  };

  try {
    let fetchCalled = false;
    const result = await mod.translateNoteContent('Bonjour #nostr', {
      noteId: 'note-browser',
      targetLanguage: 'en',
      fetchImpl: async () => {
        fetchCalled = true;
        throw new Error('should not call network when browser translator succeeds');
      },
    });

    assert.equal(fetchCalled, false);
    assert.equal(result.provider, 'browser');
    assert.equal(result.sourceLanguage, 'fr');
    assert.equal(result.translatedText, 'Hello #nostr');
  } finally {
    globalThis.LanguageDetector = prevDetector;
    globalThis.Translator = prevTranslator;
  }
});

test('translateNoteContent supports custom LibreTranslate-compatible endpoint', async () => {
  mod.clearTranslationCache();
  const mockFetch = async (url, init) => {
    assert.equal(url, 'https://translate.example/translate');
    const body = JSON.parse(init.body);
    return {
      ok: true,
      status: 200,
      json: async () => ({
        translatedText: body.q.replace('Guten Tag', 'Good day'),
        detectedLanguage: { language: 'de' },
      }),
    };
  };

  const result = await mod.translateNoteContent('Guten Tag https://primal.net', {
    noteId: 'note-lt',
    targetLanguage: 'en',
    customEndpoint: 'https://translate.example/translate',
    fetchImpl: mockFetch,
  });

  assert.equal(result.provider, 'libretranslate');
  assert.equal(result.sourceLanguage, 'de');
  assert.equal(result.translatedText, 'Good day https://primal.net');
});
