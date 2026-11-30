import assert from 'node:assert/strict';
import test from 'node:test';
import { hasTranslatableNoteText, translateNoteContent } from '../src/lib/translation.ts';

const settings = { endpoint: 'https://example.org/translate', apiKey: '', targetLanguage: 'en' };

test('offers translation for letters in non-Latin scripts', () => {
  for (const note of ['\u65e5\u672c\u8a9e', '\u0645\u0631\u062d\u0628\u0627']) {
    assert.equal(hasTranslatableNoteText(note), true);
  }
});

test('does not offer translation for a URL and a bare Nostr reference', () => {
  assert.equal(hasTranslatableNoteText('https://example.org/path nostr:npub1abcdef'), false);
});

test('round-trips URLs, Nostr references, and Unicode hashtags literally', async (t) => {
  const entities = 'https://example.org/?q=$& nostr:npub1abcdef #caf\u00e9';
  let sent;
  t.mock.method(globalThis, 'fetch', async (_url, { body }) => {
    sent = JSON.parse(body);
    return Response.json({
      translatedText: sent.q.replace('Hola', 'Hello'),
      detectedLanguage: { language: 'es' },
    });
  });

  const result = await translateNoteContent(`Hola ${entities}`, settings);
  assert.equal(result.translatedText, `Hello ${entities}`);
  assert.equal(result.detectedLanguage, 'es');
  for (const entity of entities.split(' ')) assert.ok(!sent.q.includes(entity));
});

test('does not replace placeholder-like text that was already in the note', async (t) => {
  t.mock.method(globalThis, 'fetch', async (_url, { body }) =>
    Response.json({ translatedText: JSON.parse(body).q.replace('Hola', 'Hello') }));
  const suffix = 'PRIMALTRANSLATIONTOKEN0END https://example.org/';
  const result = await translateNoteContent(`Hola ${suffix}`, settings);
  assert.equal(result.translatedText, `Hello ${suffix}`);
});

test('rejects translations that lose or duplicate protected entities', async (t) => {
  let responseText = () => 'Hello';
  t.mock.method(globalThis, 'fetch', async (_url, { body }) =>
    Response.json({ translatedText: responseText(JSON.parse(body).q) }));

  const translate = () => translateNoteContent('Hola https://example.org/', settings);
  await assert.rejects(translate, /translation_response_invalid/);
  responseText = text => `${text} ${text}`;
  await assert.rejects(translate, /translation_response_invalid/);
});
