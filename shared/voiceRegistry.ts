import { toBcp47LanguageCode } from './languages.js';
import type { VoiceProfileId } from './types.js';

export interface LanguageVoiceSpec {
  languageCode: 'te-IN' | 'hi-IN' | 'gu-IN' | 'en-IN';
  model: 'bulbul:v3' | 'bulbul:v4-flash';
  speaker: string;
  personaLabel: string;
  pace: number;
  sampleRate: 22050;
  enablePreprocessing: true;
  sourceNote: string;
}

export interface VoiceProfileDefinition {
  id: VoiceProfileId;
  label: string;
  description: string;
  model: 'bulbul:v3' | 'bulbul:v4-flash';
  defaultPace: number;
  defaultSpeakers: Record<'te-IN' | 'hi-IN' | 'gu-IN' | 'en-IN', LanguageVoiceSpec>;
}

/**
 * Validated Bulbul v3 short speaker IDs supported on Sarvam `/text-to-speech` (`model: "bulbul:v3"`).
 * Preserves the exact speaker names & 0.92x conversational cadence observed in the reference BolSetu voice setup
 * (`priya` Hindi, `kavitha` Telugu, `aditya` English) plus verified Gujarati (`pooja` / `shreya`).
 */
export const DEFAULT_BULBUL_V3_SPEAKERS: Record<string, string> = {
  'te-IN': 'kavitha',
  'hi-IN': 'priya',
  'gu-IN': 'pooja',
  'en-IN': 'aditya',
};

export const BULBUL_V3_SPEAKER_ALLOWLIST = new Set([
  'shubh',
  'priya',
  'ritu',
  'rahul',
  'ishita',
  'ratan',
  'kavya',
  'kavitha',
  'shreya',
  'dev',
  'amit',
  'neha',
  'pooja',
  'rohan',
  'simran',
  'varun',
  'manan',
  'ashutosh',
  'suhani',
  'aditya',
  'rupali',
  'roopa',
  'soham',
]);

/**
 * Validated Bulbul v4 Flash persona IDs (`<name>_<lang>_<style>`).
 */
export const DEFAULT_BULBUL_V4_FLASH_SPEAKERS: Record<string, string> = {
  'te-IN': 'pooja_te_conversation',
  'hi-IN': 'kavya_hi_conversational',
  'gu-IN': 'pooja_gu_conversational',
  'en-IN': 'simran_en_customer',
};

export const BULBUL_V4_FLASH_PERSONAS = new Set([
  // Telugu (te-IN)
  'pooja_te_conversation',
  'kavitha_te_conversation',
  'kavitha_te_narration',
  'tarun_te_narration',
  // Hindi (hi-IN)
  'kavya_hi_conversational',
  'aditya_hi_conversational',
  'aparna_hi_customer',
  'rahul_hi_conversational',
  'sumit_hi_conversational',
  'aayan_hi_conversational',
  'amit_hi_conversational',
  'ashutosh_hi_conversational',
  'kabir_hi_conversational',
  'manan_hi_conversational',
  'mani_hi_conversational',
  'mohit_hi_conversational',
  // Gujarati (gu-IN)
  'pooja_gu_conversational',
  'pooja_gu_customer',
  'bhavik_gu_conversation',
  // English (en-IN)
  'simran_en_customer',
  'ishita_en_customer',
  'dev_en_conversational',
  'neha_en_customer',
  'roopa_en_conversational',
  // Code-mixed (enhi)
  'shubh_enhi_ads',
  'simran_enhi_customer',
]);

/**
 * Central multilingual voice registry used identically by Voice Bridge,
 * Civic Issue Reporting, and Settings audition controls.
 */
export const CENTRAL_VOICE_REGISTRY: Record<VoiceProfileId, VoiceProfileDefinition> = {
  reference_v3: {
    id: 'reference_v3',
    label: 'BoloSetu Classic (Reference Bulbul v3 @ 0.92x)',
    description:
      'Preserves the clear 0.92x conversational cadence and speaker IDs from the reference repository (Priya · Kavitha · Aditya · Pooja) via Sarvam Bulbul v3.',
    model: 'bulbul:v3',
    defaultPace: 0.92,
    defaultSpeakers: {
      'te-IN': {
        languageCode: 'te-IN',
        model: 'bulbul:v3',
        speaker: 'kavitha',
        personaLabel: 'Kavitha (Melodious Telugu · Reference v3)',
        pace: 0.92,
        sampleRate: 22050,
        enablePreprocessing: true,
        sourceNote: 'Sarvam Bulbul v3 conversational speaker matching reference te-IN configuration.',
      },
      'hi-IN': {
        languageCode: 'hi-IN',
        model: 'bulbul:v3',
        speaker: 'priya',
        personaLabel: 'Priya (Warm Hindi · Reference v3)',
        pace: 0.92,
        sampleRate: 22050,
        enablePreprocessing: true,
        sourceNote: 'Sarvam Bulbul v3 warm speaker matching reference hi-IN configuration.',
      },
      'gu-IN': {
        languageCode: 'gu-IN',
        model: 'bulbul:v3',
        speaker: 'pooja',
        personaLabel: 'Pooja (Clear Gujarati · Verified v3)',
        pace: 0.92,
        sampleRate: 22050,
        enablePreprocessing: true,
        sourceNote: 'Verified Sarvam Bulbul v3 native Gujarati speaker (gu-IN).',
      },
      'en-IN': {
        languageCode: 'en-IN',
        model: 'bulbul:v3',
        speaker: 'aditya',
        personaLabel: 'Aditya (Articulate Indian English · Reference v3)',
        pace: 0.92,
        sampleRate: 22050,
        enablePreprocessing: true,
        sourceNote: 'Sarvam Bulbul v3 Indian English speaker matching reference en-IN configuration.',
      },
    },
  },
  sarvam_v4_flash: {
    id: 'sarvam_v4_flash',
    label: 'Sarvam Bulbul v4 Flash (Language-Locked Personas)',
    description:
      'Low-latency Bulbul v4 Flash neural voices with strict language-locked conversational personas per Indian language.',
    model: 'bulbul:v4-flash',
    defaultPace: 0.92,
    defaultSpeakers: {
      'te-IN': {
        languageCode: 'te-IN',
        model: 'bulbul:v4-flash',
        speaker: 'pooja_te_conversation',
        personaLabel: 'Pooja (Telugu Conversation · v4-flash)',
        pace: 0.92,
        sampleRate: 22050,
        enablePreprocessing: true,
        sourceNote: 'Sarvam Bulbul v4 Flash language-locked te-IN persona.',
      },
      'hi-IN': {
        languageCode: 'hi-IN',
        model: 'bulbul:v4-flash',
        speaker: 'kavya_hi_conversational',
        personaLabel: 'Kavya (Hindi Conversational · v4-flash)',
        pace: 0.92,
        sampleRate: 22050,
        enablePreprocessing: true,
        sourceNote: 'Sarvam Bulbul v4 Flash language-locked hi-IN persona.',
      },
      'gu-IN': {
        languageCode: 'gu-IN',
        model: 'bulbul:v4-flash',
        speaker: 'pooja_gu_conversational',
        personaLabel: 'Pooja (Gujarati Conversational · v4-flash)',
        pace: 0.92,
        sampleRate: 22050,
        enablePreprocessing: true,
        sourceNote: 'Sarvam Bulbul v4 Flash language-locked gu-IN persona.',
      },
      'en-IN': {
        languageCode: 'en-IN',
        model: 'bulbul:v4-flash',
        speaker: 'simran_en_customer',
        personaLabel: 'Simran (Indian English · v4-flash)',
        pace: 0.92,
        sampleRate: 22050,
        enablePreprocessing: true,
        sourceNote: 'Sarvam Bulbul v4 Flash language-locked en-IN persona.',
      },
    },
  },
};

export interface SelectableSpeakerOption {
  id: string;
  label: string;
  model: 'bulbul:v3' | 'bulbul:v4-flash' | 'any';
  languages: string;
}

export const VOICE_SPEAKER_CATALOG: SelectableSpeakerOption[] = [
  {
    id: 'auto',
    label: 'Automatic (Recommended · Best Voice Per Language)',
    model: 'any',
    languages: 'te-IN, hi-IN, gu-IN, en-IN',
  },
  // Reference Bulbul v3 speakers
  { id: 'priya', label: 'Priya (Warm Female · Reference Hindi)', model: 'bulbul:v3', languages: 'hi-IN, gu-IN' },
  { id: 'kavitha', label: 'Kavitha (Melodious Female · Reference Telugu)', model: 'bulbul:v3', languages: 'te-IN' },
  { id: 'aditya', label: 'Aditya (Articulate Male · Reference Indian English)', model: 'bulbul:v3', languages: 'en-IN, hi-IN' },
  { id: 'pooja', label: 'Pooja (Clear Female · Verified Gujarati / Hindi)', model: 'bulbul:v3', languages: 'gu-IN, hi-IN, te-IN' },
  { id: 'neha', label: 'Neha (Conversational Female · Reference v3)', model: 'bulbul:v3', languages: 'hi-IN, en-IN' },
  { id: 'rahul', label: 'Rahul (Friendly Male · Reference v3)', model: 'bulbul:v3', languages: 'hi-IN' },
  { id: 'simran', label: 'Simran (Expressive Female · Reference v3)', model: 'bulbul:v3', languages: 'hi-IN, en-IN' },
  // Bulbul v4-flash personas
  { id: 'kavya_hi_conversational', label: 'Kavya (Hindi Conversational · v4-flash)', model: 'bulbul:v4-flash', languages: 'hi-IN' },
  { id: 'pooja_te_conversation', label: 'Pooja (Telugu Conversation · v4-flash)', model: 'bulbul:v4-flash', languages: 'te-IN' },
  { id: 'kavitha_te_conversation', label: 'Kavitha (Telugu Conversation · v4-flash)', model: 'bulbul:v4-flash', languages: 'te-IN' },
  { id: 'pooja_gu_conversational', label: 'Pooja (Gujarati Conversational · v4-flash)', model: 'bulbul:v4-flash', languages: 'gu-IN' },
  { id: 'simran_en_customer', label: 'Simran (Indian English · v4-flash)', model: 'bulbul:v4-flash', languages: 'en-IN' },
  { id: 'dev_en_conversational', label: 'Dev (Indian English Conversational · v4-flash)', model: 'bulbul:v4-flash', languages: 'en-IN' },
];

/**
 * Ensures every v4-flash persona matches its target language (never speaks Hindi/Telugu/Gujarati with an en persona).
 */
export function isPersonaCompatibleWithLanguage(
  speaker: string,
  targetBcp47: string,
  model: 'bulbul:v3' | 'bulbul:v4-flash'
): boolean {
  if (!speaker || speaker === 'auto') return true;
  if (model === 'bulbul:v3') {
    return BULBUL_V3_SPEAKER_ALLOWLIST.has(speaker);
  }
  if (!BULBUL_V4_FLASH_PERSONAS.has(speaker)) return false;
  const shortLang = targetBcp47.split('-')[0].toLowerCase();
  return speaker.includes(`_${shortLang}_`) || speaker.includes(`_enhi_`);
}

export function resolveVoiceSpecForLanguage(
  targetLanguage: string,
  options?: {
    voiceProfile?: VoiceProfileId;
    modelOverride?: 'bulbul:v3' | 'bulbul:v4-flash';
    requestedSpeaker?: string;
    pace?: number;
  }
): LanguageVoiceSpec {
  const bcp47 = toBcp47LanguageCode(targetLanguage) as 'te-IN' | 'hi-IN' | 'gu-IN' | 'en-IN';
  const profileId: VoiceProfileId =
    options?.modelOverride === 'bulbul:v3'
      ? 'reference_v3'
      : options?.modelOverride === 'bulbul:v4-flash'
        ? 'sarvam_v4_flash'
        : options?.voiceProfile ?? 'reference_v3';

  const profile = CENTRAL_VOICE_REGISTRY[profileId];
  const baseSpec = profile.defaultSpeakers[bcp47] ?? profile.defaultSpeakers['en-IN'];
  const cleanReqSpeaker =
    options?.requestedSpeaker && options.requestedSpeaker !== 'auto'
      ? options.requestedSpeaker.trim()
      : undefined;

  const chosenSpeaker =
    cleanReqSpeaker && isPersonaCompatibleWithLanguage(cleanReqSpeaker, bcp47, profile.model)
      ? cleanReqSpeaker
      : baseSpec.speaker;

  const resolvedPace =
    typeof options?.pace === 'number' && Number.isFinite(options.pace)
      ? Math.min(2.0, Math.max(0.5, options.pace))
      : baseSpec.pace;

  return {
    ...baseSpec,
    languageCode: bcp47,
    speaker: chosenSpeaker,
    pace: resolvedPace,
  };
}
