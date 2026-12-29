// Run with: node --experimental-strip-types --test src/stores/noteTranslationStore.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';

import { clearTranslationCache } from '../lib/noteTranslation.ts';
import {
  displayedTranslation,
  noteTranslationStore,
  resetNoteTranslations,
  toggleShowingOriginal,
  translateNote,
} from './noteTranslationStore.ts';

const makeNote = (id, content) => ({ post: { id }, content });

const SETTINGS = { onDeviceEnabled: true, endpoint: '', apiKey: '', targetLanguage: 'en' };

test('translates a note and toggles between translation and original', async () => {
  resetNoteTranslations();
  clearTranslationCache();

  const adapter = {
    detect: async () => 'pt',
    translate: async (text) => text.replace('Olá', 'Hello'),
  };

  await translateNote(makeNote('n1', 'Olá mundo'), undefined, {
    settings: SETTINGS,
    onDevice: adapter,
  });

  assert.equal(noteTranslationStore.items.n1.status, 'done');
  assert.equal(noteTranslationStore.items.n1.provider, 'on-device');
  assert.equal(displayedTranslation('n1'), 'Hello mundo');

  toggleShowingOriginal('n1');
  assert.equal(displayedTranslation('n1'), undefined);

  toggleShowingOriginal('n1');
  assert.equal(displayedTranslation('n1'), 'Hello mundo');
});

test('a failed translation keeps an error code and leaves the original text', async () => {
  resetNoteTranslations();
  clearTranslationCache();

  await translateNote(makeNote('n2', 'Hola mundo'), undefined, {
    settings: SETTINGS,
    onDevice: null,
  });

  assert.equal(noteTranslationStore.items.n2.status, 'error');
  assert.equal(noteTranslationStore.items.n2.errorCode, 'NO_PROVIDER');
  assert.equal(displayedTranslation('n2'), undefined);
});

test('changing the target language drops finished and in-flight translations', async () => {
  resetNoteTranslations();
  clearTranslationCache();

  let release;
  const gate = new Promise((resolve) => { release = resolve; });

  const adapter = {
    detect: async () => 'pt',
    translate: async () => {
      await gate;
      return 'Hello mundo';
    },
  };

  const pending = translateNote(makeNote('n3', 'Olá mundo'), undefined, {
    settings: SETTINGS,
    onDevice: adapter,
  });

  assert.equal(noteTranslationStore.items.n3.status, 'loading');

  resetNoteTranslations();
  release();
  await pending;

  assert.equal(noteTranslationStore.items.n3, undefined, 'stale response must be discarded');
});

test('already-in-language results do not replace the note text', async () => {
  resetNoteTranslations();
  clearTranslationCache();

  const adapter = {
    detect: async () => 'en',
    translate: async () => 'unused',
  };

  await translateNote(makeNote('n4', 'Hello world'), undefined, {
    settings: SETTINGS,
    onDevice: adapter,
  });

  assert.equal(noteTranslationStore.items.n4.status, 'done');
  assert.equal(noteTranslationStore.items.n4.alreadyInLanguage, true);
  assert.equal(displayedTranslation('n4'), undefined);
});
