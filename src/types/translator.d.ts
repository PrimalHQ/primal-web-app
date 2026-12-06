// Minimal typings for the built-in Translator and LanguageDetector APIs
// (https://developer.chrome.com/docs/ai/translator-api). Remove this file
// once TypeScript ships them in lib.dom.

type TranslationAvailability = 'unavailable' | 'downloadable' | 'downloading' | 'available';

interface Translator {
  translate(input: string): Promise<string>;
}

interface TranslatorConstructor {
  availability(options: { sourceLanguage: string, targetLanguage: string }): Promise<TranslationAvailability>;
  create(options: {
    sourceLanguage: string,
    targetLanguage: string,
    monitor?: ((m: { state: TranslationAvailability }) => void) | undefined,
  }): Promise<Translator>;
}

interface LanguageDetector {
  detect(input: string): Promise<{ detectedLanguage: string, confidence: number }[]>;
}

interface LanguageDetectorConstructor {
  create(options?: { monitor?: ((m: { state: TranslationAvailability }) => void) | undefined }): Promise<LanguageDetector>;
}

declare var Translator: TranslatorConstructor;
declare var LanguageDetector: LanguageDetectorConstructor;
