/** LibreTranslate-first note translation (v1): POST /translate + in-memory LRU cache.
 *  Instance-URL configureerbaar via localStorage 'primal_translation_url'; default = publieke instantie.
 *  Doeltaal default = device-locale. */

const DEFAULT_INSTANCE = 'https://libretranslate.com';
const MAX_CACHE = 128;

const cache = new Map<string, string>();

function instanceUrl(): string {
  try {
    return localStorage.getItem('primal_translation_url') || DEFAULT_INSTANCE;
  } catch {
    return DEFAULT_INSTANCE;
  }
}

export async function translateText(text: string, source = 'auto', target?: string): Promise<string | null> {
  const lang = target || (navigator.language || 'en').slice(0, 2);
  const key = `${instanceUrl()}|${source}|${lang}|${text}`;
  const hit = cache.get(key);
  if (hit) return hit;

  try {
    const res = await fetch(`${instanceUrl()}/translate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ q: text, source, target: lang, format: 'text' }),
    });
    if (!res.ok) return null;
    const data = await res.json();
    const translated = typeof data?.translatedText === 'string' ? data.translatedText : null;
    if (translated) {
      if (cache.size >= MAX_CACHE) {
        const oldest = cache.keys().next().value;
        if (oldest !== undefined) cache.delete(oldest);
      }
      cache.set(key, translated);
    }
    return translated;
  } catch {
    return null;
  }
}
