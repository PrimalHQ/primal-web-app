// Browser translation is optional. Keep the API surface local for TS 5.2.
type Availability = 'unavailable' | 'downloadable' | 'downloading' | 'available';
type Pair = { sourceLanguage: string, targetLanguage: string };
type BrowserModels = {
  LanguageDetector?: {
    availability(): Promise<Availability>;
    create(options: { signal: AbortSignal }): Promise<{
      detect(text: string): Promise<{ detectedLanguage: string }[]>;
      destroy(): void;
    }>;
  };
  Translator?: {
    availability(pair: Pair): Promise<Availability>;
    create(options: Pair & { signal: AbortSignal }): Promise<{
      translate(text: string, options: { signal: AbortSignal }): Promise<string>;
      destroy(): void;
    }>;
  };
};

type Part = { type: string, tokens: string[] };
type Run = { index: number, text: string };
export type TranslationResult =
  | { state: 'choose' }
  | { state: 'download' | 'same' | 'unsupported', source: string }
  | { state: 'done', source: string, target: string, lines: Map<number, string> };

// ParsedNote already separates links, Nostr entities, media and line breaks.
// Only translate its visible prose. Never run model output through the parser.
export function prose(parts: readonly Part[]): Run[] {
  return parts.flatMap((part, index) => {
    if (part.type !== 'text') return [];
    const text = part.tokens.join('').trim().replaceAll('&lt;', '<').replaceAll('&gt;', '>');
    return /\p{L}/u.test(text) ? [{ index, text }] : [];
  });
}

const cache = new Map<string, string>();

export async function translateNote(
  runs: Run[],
  source: string,
  target: string,
  signal: AbortSignal,
  download = false,
  models: BrowserModels = globalThis as BrowserModels,
): Promise<TranslationResult> {
  const { Translator, LanguageDetector } = models;
  if (!Translator || !runs.length) return { state: 'unsupported', source };

  if (!source) {
    if (!LanguageDetector) return { state: 'choose' };
    const status = await LanguageDetector.availability();
    if (status === 'unavailable') return { state: 'choose' };
    if (status !== 'available' && !download) return { state: 'download', source };

    signal.throwIfAborted();
    const detector = await LanguageDetector.create({ signal });
    try {
      const sample = runs.map(run => run.text).join('\n').slice(0, 2000);
      const [best] = await detector.detect(sample);
      source = best?.detectedLanguage ?? '';
      if (!source || source === 'und') return { state: 'choose' };
    } finally {
      detector.destroy();
    }
    // Downloading the detector may have consumed the original user gesture.
    download = false;
  }

  signal.throwIfAborted();
  if (source === target) return { state: 'same', source };
  const pair = { sourceLanguage: source, targetLanguage: target };
  const lines = new Map<number, string>();
  let translator: Awaited<ReturnType<typeof Translator.create>> | undefined;
  try {
    for (const { index, text } of runs) {
      signal.throwIfAborted();
      const key = JSON.stringify([source, target, text]);
      let line = cache.get(key);
      if (line === undefined) {
        if (!translator) {
          const status = await Translator.availability(pair);
          if (status === 'unavailable') return { state: 'unsupported', source };
          if (status !== 'available' && !download) return { state: 'download', source };
          signal.throwIfAborted();
          translator = await Translator.create({ ...pair, signal });
        }
        line = (await translator.translate(text, { signal })).trim();
        signal.throwIfAborted();
        if (!line) throw new Error('Empty translation');
        if (key.length + line.length <= 16000) {
          const oldest = cache.keys().next().value;
          if (cache.size >= 100 && oldest !== undefined) cache.delete(oldest);
          cache.set(key, line);
        }
      }
      lines.set(index, line);
    }
    return { state: 'done', source, target, lines };
  } finally {
    translator?.destroy();
  }
}
