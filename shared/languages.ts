import type { LanguageConfig } from './types.js';

/**
 * Extensible language registry for BoloSetu.
 * New Indian languages can be appended here without changing UI or provider logic.
 */
export const SUPPORTED_LANGUAGES: LanguageConfig[] = [
  {
    code: 'te',
    bcp47: 'te-IN',
    sarvamCode: 'te-IN',
    name: 'Telugu',
    nativeName: 'తెలుగు',
    ttsLang: 'te-IN',
    sampleGreeting: 'నమస్కారం, నేను సహాయం కోసం మాట్లాడుతున్నాను.',
  },
  {
    code: 'hi',
    bcp47: 'hi-IN',
    sarvamCode: 'hi-IN',
    name: 'Hindi',
    nativeName: 'हिन्दी',
    ttsLang: 'hi-IN',
    sampleGreeting: 'नमस्ते, मैं सहायता के लिए बात कर रहा हूँ।',
  },
  {
    code: 'gu',
    bcp47: 'gu-IN',
    sarvamCode: 'gu-IN',
    name: 'Gujarati',
    nativeName: 'ગુજરાતી',
    ttsLang: 'gu-IN',
    sampleGreeting: 'નમસ્તે, હું મદદ માટે વાત કરી રહ્યો છું.',
  },
  {
    code: 'en',
    bcp47: 'en-IN',
    sarvamCode: 'en-IN',
    name: 'English',
    nativeName: 'English',
    ttsLang: 'en-IN',
    sampleGreeting: 'Hello, I am speaking to request assistance.',
  },
];

export const LANGUAGE_MAP: Record<string, LanguageConfig> = Object.fromEntries(
  SUPPORTED_LANGUAGES.map((lang) => [lang.code, lang])
);

export function getLanguageConfig(code: string): LanguageConfig | undefined {
  const normalized = normalizeLanguageCode(code);
  return LANGUAGE_MAP[normalized];
}

export function normalizeLanguageCode(code: string): string {
  if (!code) return 'en';
  const trimmed = code.trim().toLowerCase();
  if (trimmed === 'auto' || trimmed === 'unknown') return trimmed;
  if (trimmed.includes('-')) {
    return trimmed.split('-')[0];
  }
  return trimmed;
}

/**
 * Convert short language code ('te', 'hi', 'gu', 'en') or locale to standard BCP-47 ('te-IN', etc.).
 */
export function toBcp47LanguageCode(code: string): string {
  if (!code) return 'en-IN';
  const trimmed = code.trim();
  if (trimmed.toLowerCase() === 'auto') return 'auto';
  if (trimmed.toLowerCase() === 'unknown') return 'unknown';
  const cfg = getLanguageConfig(trimmed);
  return cfg?.bcp47 ?? 'en-IN';
}

/**
 * Deterministic script-based language detection for Telugu, Devanagari (Hindi),
 * Gujarati, and Latin (English). Falls back to 'unknown' if ambiguous.
 */
export function detectLanguageByScript(text: string): string {
  if (!text || !text.trim()) return 'unknown';

  const teluguMatches = text.match(/[\u0C00-\u0C7F]/g)?.length ?? 0;
  const devanagariMatches = text.match(/[\u0900-\u097F]/g)?.length ?? 0;
  const gujaratiMatches = text.match(/[\u0A80-\u0AFF]/g)?.length ?? 0;
  const latinMatches = text.match(/[A-Za-z]/g)?.length ?? 0;

  const scores: Array<[string, number]> = [
    ['te', teluguMatches],
    ['hi', devanagariMatches],
    ['gu', gujaratiMatches],
    ['en', latinMatches],
  ];

  scores.sort((a, b) => b[1] - a[1]);
  const [topLang, topScore] = scores[0];
  return topScore > 0 ? topLang : 'unknown';
}

export function detectLanguageWithMix(text: string): {
  primary: string;
  scriptsDetected: string[];
  isCodeMixed: boolean;
} {
  if (!text || !text.trim()) {
    return { primary: 'unknown', scriptsDetected: [], isCodeMixed: false };
  }

  const counts: Array<[string, number]> = [
    ['te', text.match(/[\u0C00-\u0C7F]/g)?.length ?? 0],
    ['hi', text.match(/[\u0900-\u097F]/g)?.length ?? 0],
    ['gu', text.match(/[\u0A80-\u0AFF]/g)?.length ?? 0],
    ['en', text.match(/[A-Za-z]/g)?.length ?? 0],
  ];

  const nonZero = counts.filter(([, count]) => count > 0).sort((a, b) => b[1] - a[1]);
  if (nonZero.length === 0) {
    return { primary: 'unknown', scriptsDetected: [], isCodeMixed: false };
  }

  const indicTop = nonZero.find(([code]) => code !== 'en');
  const enEntry = nonZero.find(([code]) => code === 'en');
  // Preserve Indic primary script when Indic + English code-mixing occurs
  const primary =
    indicTop && enEntry && indicTop[1] >= 2 ? indicTop[0] : nonZero[0][0];

  return {
    primary,
    scriptsDetected: nonZero.map(([code]) => code),
    isCodeMixed: nonZero.length > 1,
  };
}
