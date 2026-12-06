import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// noteTranslation imports app modules for settings persistence and the
// browser language; stub them so the pure logic can be tested in isolation.
vi.mock('../utils', () => ({
  getLang: () => 'en-US',
}));

vi.mock('./localStore', () => ({
  getStorage: () => ({}),
  setStorage: () => undefined,
}));

import {
  clearTranslationCache,
  countLetters,
  hashText,
  isTranslatableText,
  normalizeLanguage,
  restoreNoteText,
  shieldNoteText,
  translateNoteText,
  type TranslationSettings,
} from './noteTranslation';

// Minimal localStorage shim for the cache persistence layer.
const storage = new Map<string, string>();
(globalThis as any).localStorage = {
  getItem: (key: string) => storage.get(key) ?? null,
  setItem: (key: string, value: string) => storage.set(key, value),
  removeItem: (key: string) => storage.delete(key),
};

const roundTrip = (text: string) => {
  const { payload, slots, prefix } = shieldNoteText(text);
  return { payload, slots, restored: restoreNoteText(payload, slots, prefix) };
};

describe('shieldNoteText / restoreNoteText', () => {
  it('round-trips plain text unchanged', () => {
    const text = 'Hello world, this is a simple note.';
    const { payload, restored } = roundTrip(text);
    expect(payload).toBe(text);
    expect(restored).toBe(text);
  });

  it('shields npub mentions and restores them verbatim', () => {
    const npub = 'npub1qqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqq';
    const text = `Hey nostr:${npub} check this out`;
    const { payload, slots, restored } = roundTrip(text);
    expect(payload).not.toContain(npub);
    expect(slots).toEqual([`nostr:${npub}`]);
    expect(restored).toBe(text);
  });

  it('shields URLs but keeps trailing sentence punctuation outside', () => {
    const text = 'Read this: https://example.com/path?q=1.';
    const { payload, slots, restored } = roundTrip(text);
    expect(slots).toEqual(['https://example.com/path?q=1']);
    expect(payload.endsWith('.')).toBe(true);
    expect(restored).toBe(text);
  });

  it('shields hashtags, legacy mentions and emoji shortcodes', () => {
    const text = 'gm #[0] #nostr :wave:';
    const { payload, slots, restored } = roundTrip(text);
    expect(payload).not.toContain('#nostr');
    expect(slots).toContain('#[0]');
    expect(slots).toContain('#nostr');
    expect(slots).toContain(':wave:');
    expect(restored).toBe(text);
  });

  it('shields lightning invoices and bitcoin addresses', () => {
    const invoice = 'lnbc10u1p3qqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqq';
    const address = 'bc1qar0srrr7xfkvy5l643lydnw9re59gtzzwf5mdq';
    const text = `pay ${invoice} or ${address} please`;
    const { payload, slots, restored } = roundTrip(text);
    expect(payload).not.toContain(invoice);
    expect(payload).not.toContain(address);
    expect(slots).toContain(invoice);
    expect(slots).toContain(address);
    expect(restored).toBe(text);
  });

  it('never sends a pasted nsec to the provider', () => {
    const nsec = 'nsec1qqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqq';
    const { payload, restored } = roundTrip(`oops ${nsec} leaked`);
    expect(payload).not.toContain(nsec);
    expect(restored).toContain(nsec);
  });

  it('survives marker-like substrings inside entities (adversarial)', () => {
    // A URL containing digits and marker-ish text must not corrupt restore.
    const text = 'see https://example.com/NTX0NTX and https://example.com/a1b2c3';
    const { restored } = roundTrip(text);
    expect(restored).toBe(text);
  });

  it('restores entities even when the provider reorders surrounding words', () => {
    const text = 'Check https://example.com now please';
    const { payload, slots, prefix } = shieldNoteText(text);
    const fakeTranslation = payload.replace('Check', 'Mira').replace('now please', 'ahora por favor');
    expect(restoreNoteText(fakeTranslation, slots, prefix))
      .toBe('Mira https://example.com ahora por favor');
  });
});

describe('isTranslatableText', () => {
  it('rejects empty and entity-only notes', () => {
    expect(isTranslatableText('')).toBe(false);
    expect(isTranslatableText('https://example.com')).toBe(false);
    expect(isTranslatableText('#nostr #bitcoin')).toBe(false);
    expect(isTranslatableText('ok')).toBe(false);
  });

  it('accepts notes with real prose', () => {
    expect(isTranslatableText('Bonjour le monde')).toBe(true);
    expect(isTranslatableText('你好世界')).toBe(true);
    expect(isTranslatableText('see https://example.com for details')).toBe(true);
  });
});

describe('normalizeLanguage', () => {
  it('normalizes BCP-47 tags', () => {
    expect(normalizeLanguage('en-US')).toEqual({ full: 'en-US', base: 'en' });
    expect(normalizeLanguage('zh_CN').base).toBe('zh');
    expect(normalizeLanguage('PT-br').base).toBe('pt');
  });

  it('falls back to English for empty input', () => {
    expect(normalizeLanguage('')).toEqual({ full: 'en', base: 'en' });
  });
});

describe('hashText', () => {
  it('is stable and input-sensitive', () => {
    expect(hashText('hello')).toBe(hashText('hello'));
    expect(hashText('hello')).not.toBe(hashText('hellp'));
    expect(hashText('hello')).toMatch(/^[0-9a-f]{8}$/);
  });

  it('countLetters counts unicode letters only', () => {
    expect(countLetters('abc 123 !?')).toBe(3);
    expect(countLetters('你好a')).toBe(3);
  });
});

describe('translateNoteText', () => {
  const libreSettings: TranslationSettings = {
    targetLanguage: 'en',
    provider: 'libretranslate',
    libreTranslateEndpoint: 'https://libre.example.com/',
    libreTranslateApiKey: '',
  };

  beforeEach(() => {
    storage.clear();
    clearTranslationCache();
    vi.restoreAllMocks();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('translates via LibreTranslate and restores shielded entities', async () => {
    const fetchMock = vi.fn(async (_url: string, init: any) => {
      const body = JSON.parse(init.body);
      expect(body.target).toBe('en');
      expect(body.q).not.toContain('https://example.com');
      return {
        ok: true,
        json: async () => ({
          translatedText: body.q.replace('Bonjour', 'Hello'),
          detectedLanguage: { language: 'fr', confidence: 98 },
        }),
      };
    });
    vi.stubGlobal('fetch', fetchMock);

    const outcome = await translateNoteText('Bonjour https://example.com', libreSettings);
    expect(outcome.status).toBe('translated');
    if (outcome.status === 'translated') {
      expect(outcome.result.text).toBe('Hello https://example.com');
      expect(outcome.result.sourceLanguage).toBe('fr');
      expect(outcome.result.provider).toBe('libretranslate');
    }
  });

  it('reports same-language instead of translating', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => ({
      ok: true,
      json: async () => ({
        translatedText: 'Hello world',
        detectedLanguage: { language: 'en', confidence: 99 },
      }),
    })));

    const outcome = await translateNoteText('Hello world this is English', libreSettings);
    expect(outcome.status).toBe('same-language');
  });

  it('serves repeat translations from cache without a second request', async () => {
    const fetchMock = vi.fn(async () => ({
      ok: true,
      json: async () => ({
        translatedText: 'Hello world',
        detectedLanguage: { language: 'fr', confidence: 90 },
      }),
    }));
    vi.stubGlobal('fetch', fetchMock);

    await translateNoteText('Bonjour le monde entier', libreSettings);
    const second = await translateNoteText('Bonjour le monde entier', libreSettings);
    expect(second.status).toBe('translated');
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('fails closed with unavailable when no provider is configured', async () => {
    const outcome = await translateNoteText('Bonjour le monde entier', {
      targetLanguage: 'en',
      provider: 'auto',
      libreTranslateEndpoint: '',
      libreTranslateApiKey: '',
    });
    expect(outcome.status).toBe('unavailable');
  });

  it('propagates provider failures so the UI can offer retry', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: false, status: 503 })));
    await expect(translateNoteText('Bonjour le monde entier', libreSettings))
      .rejects.toThrow(/503/);
  });

  it('returns not-translatable for entity-only text', async () => {
    const outcome = await translateNoteText('https://example.com', libreSettings);
    expect(outcome.status).toBe('not-translatable');
  });
});
