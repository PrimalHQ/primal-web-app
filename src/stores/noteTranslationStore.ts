import { createStore, produce } from "solid-js/store";
import {
  clearTranslationCache as clearLibTranslationCache,
  isTranslationError,
  translateNoteContent,
} from "../lib/noteTranslation";
import type { TranslateNoteOptions } from "../lib/noteTranslation";
import type { PrimalNote } from "../types/primal";

export type NoteTranslationStatus = 'loading' | 'done' | 'error';

export type NoteTranslationState = {
  status: NoteTranslationStatus,
  translatedText?: string,
  detectedLanguage?: string,
  targetLanguage?: string,
  provider?: string,
  alreadyInLanguage?: boolean,
  showingOriginal?: boolean,
  sourceLanguage?: string,
  errorCode?: string,
  errorDetail?: string,
};

type Store = {
  items: Record<string, NoteTranslationState>,
};

const [noteTranslationStore, setNoteTranslationStore] = createStore<Store>({
  items: {},
});

// Every reset (e.g. the reader changes their target language) bumps the
// generation so responses for older settings are discarded when they arrive.
let generation = 0;
const requestIds: Record<string, number> = {};

export { noteTranslationStore };

export const translationStateFor = (noteId: string): NoteTranslationState | undefined =>
  noteTranslationStore.items[noteId];

export const isTranslationInFlight = (noteId: string): boolean =>
  noteTranslationStore.items[noteId]?.status === 'loading';

export const translateNote = async (
  note: PrimalNote,
  sourceLanguage?: string,
  options?: TranslateNoteOptions,
) => {
  const noteId = note.post.id;

  if (!noteId) return;

  requestIds[noteId] = (requestIds[noteId] || 0) + 1;
  const requestId = requestIds[noteId];
  const requestGeneration = generation;

  setNoteTranslationStore('items', noteId, {
    status: 'loading',
    translatedText: undefined,
    detectedLanguage: undefined,
    targetLanguage: undefined,
    provider: undefined,
    alreadyInLanguage: undefined,
    showingOriginal: false,
    sourceLanguage,
    errorCode: undefined,
    errorDetail: undefined,
  });

  try {
    const result = await translateNoteContent(note.content, { ...options, sourceLanguage });

    if (requestGeneration !== generation || requestIds[noteId] !== requestId) return;

    setNoteTranslationStore('items', noteId, {
      status: 'done',
      translatedText: result.text,
      detectedLanguage: result.detectedLanguage,
      targetLanguage: result.targetLanguage,
      provider: result.provider,
      alreadyInLanguage: result.alreadyInLanguage,
      showingOriginal: false,
      sourceLanguage,
      errorCode: undefined,
      errorDetail: undefined,
    });
  } catch (e) {
    if (requestGeneration !== generation || requestIds[noteId] !== requestId) return;

    if (isTranslationError(e)) {
      setNoteTranslationStore('items', noteId, {
        status: 'error',
        errorCode: e.code,
        errorDetail: e.detail || e.message,
      });
    } else {
      setNoteTranslationStore('items', noteId, {
        status: 'error',
        errorCode: 'PROVIDER_FAILED',
        errorDetail: e instanceof Error ? e.message : String(e),
      });
    }
  }
};

export const toggleShowingOriginal = (noteId: string) => {
  const state = noteTranslationStore.items[noteId];
  if (!state || state.status !== 'done' || state.alreadyInLanguage) return;

  setNoteTranslationStore('items', noteId, 'showingOriginal', (value) => !value);
};

// Drops every translation (and any in-flight response) — used when the reader
// changes their target language or wants a fresh start.
export const resetNoteTranslations = () => {
  generation += 1;

  for (const key of Object.keys(requestIds)) {
    requestIds[key] += 1;
  }

  setNoteTranslationStore(produce((store) => {
    store.items = {};
  }));
};

export const clearNoteTranslationCache = () => {
  clearLibTranslationCache();
};

// The content the note body should render: the translation while it is shown,
// otherwise undefined (meaning "render the original note").
export const displayedTranslation = (noteId: string): string | undefined => {
  const state = noteTranslationStore.items[noteId];
  if (!state || state.status !== 'done' || state.showingOriginal || state.alreadyInLanguage) {
    return undefined;
  }

  return state.translatedText;
};
