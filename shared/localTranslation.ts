import {
  SUPPORTED_LANGUAGES,
  detectLanguageWithMix,
  getLanguageConfig,
  normalizeLanguageCode,
} from './languages.js';
import { verifyPreservedEntities } from './entities.js';
import { findVerifiedPhraseMatch } from './phrasebook.js';
import type {
  LanguageConfig,
  PreservedEntity,
  TranslationProviderId,
  TranslationProviderStatus,
  TranslationResult,
} from './types.js';

export interface TranslationProvider {
  readonly id: TranslationProviderId;
  translate(
    text: string,
    sourceLanguage: string,
    targetLanguage: string
  ): Promise<TranslationResult>;
  detectLanguage(text: string): Promise<string>;
  getSupportedLanguages(): LanguageConfig[];
  getProviderStatus(): TranslationProviderStatus;
}

interface CivicTemplateSpec {
  id: string;
  patterns: RegExp[];
  baseSentence: Record<string, string>;
  withLocationSentence: Record<string, (location: string) => string>;
}

const CIVIC_TEMPLATES: CivicTemplateSpec[] = [
  {
    id: 'water_leak_template',
    patterns: [
      /\b(water|pipe|pipeline|tap)\b.*\b(leak|leaking|leakage|burst|broken)\b/i,
      /\b(leak|leaking|leakage|burst|broken)\b.*\b(water|pipe|pipeline|tap)\b/i,
      /(నీటి|నీరు|పైపు).*(లీక్|పగిలి|కార)/,
      /(पानी|पाइप|नल).*(लीक|फट|बह)/,
      /(પાણી|પાઇપ|નળ).*(લીક|ફાટ|વહ)/,
      /(paani|pani).*(leak|pipe)/i,
    ],
    baseSentence: {
      te: 'మా ప్రాంతంలో నీటి పైపు లీక్ అవుతోంది.',
      hi: 'हमारे क्षेत्र में पानी का पाइप लीक हो रहा है।',
      gu: 'અમારા વિસ્તારમાં પાણીની પાઇપ લીક થઈ રહી છે.',
      en: 'There is a water pipeline leak in our area.',
    },
    withLocationSentence: {
      te: (loc) => `${loc} వద్ద నీటి పైపు లీక్ అవుతోంది.`,
      hi: (loc) => `${loc} के पास पानी का पाइप लीक हो रहा है।`,
      gu: (loc) => `${loc} પાસે પાણીની પાઇપ લીક થઈ રહી છે.`,
      en: (loc) => `There is a water pipeline leak near ${loc}.`,
    },
  },
  {
    id: 'no_water_template',
    patterns: [
      /\b(no|not coming|stopped)\b.*\b(water|supply)\b/i,
      /\bwater\b.*\b(problem|issue|shortage|cut|stopped)\b/i,
      /(నీరు|నీటి|సరఫరా).*(రావడం లేదు|లేదు|సమస్య)/,
      /(पानी|सप्लाई).*(नहीं आ|बंद|समस्या)/,
      /(પાણી|પુરવઠો).*(નથી|બંધ|સમસ્યા)/,
    ],
    baseSentence: {
      te: 'మా ప్రాంతంలో నీటి సరఫరా సమస్య ఉంది.',
      hi: 'हमारे क्षेत्र में पानी की आपूर्ति की समस्या है।',
      gu: 'અમારા વિસ્તારમાં પાણી પુરવઠાની સમસ્યા છે.',
      en: 'There is a water supply issue in our area.',
    },
    withLocationSentence: {
      te: (loc) => `${loc} వద్ద నీటి సరఫరా సమస్య ఉంది.`,
      hi: (loc) => `${loc} में पानी की आपूर्ति की समस्या है।`,
      gu: (loc) => `${loc} માં પાણી પુરવઠાની સમસ્યા છે.`,
      en: (loc) => `There is a water supply issue at ${loc}.`,
    },
  },
  {
    id: 'streetlight_template',
    patterns: [
      /\b(streetlight|street light|lamp|light)\b.*\b(broken|not working|off|dark|dead|issue|damaged)\b/i,
      /\b(broken|damaged|dead|faulty)\b.*\b(streetlight|street light|lamp|light)\b/i,
      /(వీధి దీపం|లైట్).*(పనిచేయడం లేదు|పాడైంది|వెలగడం లేదు)/,
      /(स्ट्रीट लाइट|बत्ती|लाइट).*(काम नहीं|खराब|बंद)/,
      /(સ્ટ્રીટ લાઇટ|દીવો|લાઇટ).*(બંધ|કામ નથી|ખરાબ)/,
    ],
    baseSentence: {
      te: 'మా ప్రాంతంలో వీధి దీపం పనిచేయడం లేదు.',
      hi: 'हमारे क्षेत्र में स्ट्रीट लाइट काम नहीं कर रही है।',
      gu: 'અમારા વિસ્તારમાં સ્ટ્રીટ લાઇટ કામ કરી રહી નથી.',
      en: 'The streetlight is not working in our area.',
    },
    withLocationSentence: {
      te: (loc) => `${loc} వద్ద వీధి దీపం పనిచేయడం లేదు.`,
      hi: (loc) => `${loc} के पास स्ट्रीट लाइट काम नहीं कर रही है।`,
      gu: (loc) => `${loc} પાસે સ્ટ્રીટ લાઇટ કામ કરી રહી નથી.`,
      en: (loc) => `The streetlight is not working near ${loc}.`,
    },
  },
  {
    id: 'pothole_template',
    patterns: [
      /\b(pothole|crater|damaged road|road broken|bad road)\b/i,
      /(గుంత|రోడ్డు|రహదారి).*(పాడై|గుంత|ప్రమాదం)/,
      /(गड्ढा|सड़क).*(टूट|खराब|बड़ा)/,
      /(ખાડો|રસ્તો).*(તૂટેલ|ખરાબ|મોટો)/,
    ],
    baseSentence: {
      te: 'మా ప్రాంతంలోని రహదారిపై పెద్ద గుంత ఉంది.',
      hi: 'हमारे क्षेत्र की सड़क पर एक बड़ा गड्ढा है।',
      gu: 'અમારા વિસ્તારના રસ્તા પર મોટો ખાડો છે.',
      en: 'There is a dangerous pothole on the road in our area.',
    },
    withLocationSentence: {
      te: (loc) => `${loc} వద్ద రహదారిపై పెద్ద గుంత ఉంది.`,
      hi: (loc) => `${loc} के पास सड़क पर एक बड़ा गड्ढा है।`,
      gu: (loc) => `${loc} પાસે રસ્તા પર મોટો ખાડો છે.`,
      en: (loc) => `There is a dangerous pothole on the road near ${loc}.`,
    },
  },
  {
    id: 'garbage_template',
    patterns: [
      /\b(garbage|trash|waste|rubbish|dustbin)\b/i,
      /(చెత్త|వ్యర్థాలు)/,
      /(कचरा|गंदगी)/,
      /(કચરો|ગંદકી)/,
    ],
    baseSentence: {
      te: 'మా ప్రాంతంలో చెత్త సేకరణ జరగలేదు.',
      hi: 'हमारे क्षेत्र में कचरा नहीं उठाया गया है।',
      gu: 'અમારા વિસ્તારમાં કચરો ઉપાડવામાં આવ્યો નથી.',
      en: 'Garbage has not been collected in our area.',
    },
    withLocationSentence: {
      te: (loc) => `${loc} వద్ద చెత్త సేకరణ జరగలేదు.`,
      hi: (loc) => `${loc} के पास कचरा नहीं उठाया गया है।`,
      gu: (loc) => `${loc} પાસે કચરો ઉપાડવામાં આવ્યો નથી.`,
      en: (loc) => `Garbage has not been collected near ${loc}.`,
    },
  },
  {
    id: 'drainage_template',
    patterns: [
      /\b(drain|drainage|sewer|sewage|gutter)\b/i,
      /(కాలువ|డ్రైనేజీ)/,
      /(नाली|गटर|सीवर)/,
      /(ગટર|ડ્રેનેજ)/,
    ],
    baseSentence: {
      te: 'మా ప్రాంతంలో కాలువ మూసుకుపోయి నీరు పొంగుతోంది.',
      hi: 'हमारे क्षेत्र में नाली जाम हो गई है और पानी बह रहा है।',
      gu: 'અમારા વિસ્તારમાં ગટર જામ થઈ ગઈ છે અને પાણી વહી રહ્યું છે.',
      en: 'The drain is blocked and overflowing in our area.',
    },
    withLocationSentence: {
      te: (loc) => `${loc} వద్ద కాలువ మూసుకుపోయి నీరు పొంగుతోంది.`,
      hi: (loc) => `${loc} के पास नाली जाम हो गई है और पानी बह रहा है।`,
      gu: (loc) => `${loc} પાસે ગટર જામ થઈ ગઈ છે અને પાણી વહી રહ્યું છે.`,
      en: (loc) => `The drain is blocked and overflowing near ${loc}.`,
    },
  },
  {
    id: 'status_check_template',
    patterns: [
      /\b(check|track|status|progress)\b.*\b(complaint|ticket|report|issue)\b/i,
      /(ఫిర్యాదు).*(స్థితి|తనిఖీ)/,
      /(शिकायत).*(स्थिति|जांच)/,
      /(ફરિયાદ).*(સ્થિતિ|તપાસ)/,
    ],
    baseSentence: {
      te: 'దయచేసి నా ఫిర్యాదు స్థితిని తనిఖీ చేయండి.',
      hi: 'कृपया मेरी शिकायत की स्थिति जांचें।',
      gu: 'કૃપા કરીને મારી ફરિયાદની સ્થિતિ તપાસો.',
      en: 'Please check the status of my complaint.',
    },
    withLocationSentence: {
      te: (loc) => `దయచేసి ${loc} సంబంధించిన నా ఫిర్యాదు స్థితిని తనిఖీ చేయండి.`,
      hi: (loc) => `कृपया ${loc} से जुड़ी मेरी शिकायत की स्थिति जांचें।`,
      gu: (loc) => `કૃપા કરીને ${loc} સંબંધિત મારી ફરિયાદની સ્થિતિ તપાસો.`,
      en: (loc) => `Please check the status of my complaint for ${loc}.`,
    },
  },
];

function extractLocationHintForTemplate(text: string, entities: PreservedEntity[]): string | null {
  const properNouns = entities.filter((e) => e.type === 'proper_noun').map((e) => e.value);
  const wardCodes = entities.filter((e) => e.type === 'ward_or_code').map((e) => e.value);

  if (properNouns.length > 0 && wardCodes.length > 0) {
    return `${properNouns[0]} ${wardCodes[0]}`;
  }
  if (properNouns.length > 0) return properNouns[0];
  if (wardCodes.length > 0) return wardCodes[0];

  const prepMatch = text.match(
    /\b(?:near|at|in|opposite|beside)\s+(?:the\s+)?([A-Za-z0-9][A-Za-z0-9\s-]{2,32})/i
  );
  if (prepMatch) {
    const candidate = prepMatch[1].replace(/\b(for|since)\b.*$/i, '').trim();
    if (
      candidate.length >= 3 &&
      !/^(our street|our area|my area|area|street|colony)$/i.test(candidate)
    ) {
      return candidate;
    }
  }
  return null;
}

/**
 * Offline, zero-API-key translation provider backed by:
 * 1) Verified demonstration phrasebook (exact/normalized match)
 * 2) Verified compositional civic templates (slot-preserving for locations/numbers)
 *
 * Preserves original text and reports honestly when neither verified phrasebook
 * nor verified civic template matches — never fabricating arbitrary translation.
 */
export class LocalDemoTranslationProvider implements TranslationProvider {
  readonly id = 'local_demo' as const;

  getSupportedLanguages(): LanguageConfig[] {
    return SUPPORTED_LANGUAGES;
  }

  getProviderStatus(): TranslationProviderStatus {
    return {
      id: 'local_demo',
      name: 'Local Verified Phrasebook & Civic Templates',
      configured: true,
      availableOffline: true,
      mode: 'local_phrasebook',
      detail:
        'Offline verified phrasebook and civic slot templates for Telugu, Hindi, Gujarati, and English. Preserves original text for out-of-scope custom prose.',
    };
  }

  async detectLanguage(text: string): Promise<string> {
    const phraseMatch = findVerifiedPhraseMatch(text);
    if (phraseMatch && phraseMatch.matchedLanguage !== 'unknown') {
      return phraseMatch.matchedLanguage;
    }
    return detectLanguageWithMix(text).primary;
  }

  async translate(
    text: string,
    sourceLanguage: string,
    targetLanguage: string
  ): Promise<TranslationResult> {
    const trimmed = text.trim();
    const mix = detectLanguageWithMix(trimmed);
    const detected = await this.detectLanguage(trimmed);
    const requestedSrc =
      sourceLanguage === 'auto' ? detected : normalizeLanguageCode(sourceLanguage);
    // Respect explicit user source language if text is code-mixed with that language;
    // otherwise auto-correct if the user typed in an entirely different script.
    const src =
      sourceLanguage === 'auto'
        ? detected
        : mix.scriptsDetected.includes(requestedSrc)
          ? requestedSrc
          : detected !== 'unknown'
            ? detected
            : requestedSrc;
    const tgt = normalizeLanguageCode(targetLanguage);

    if (!trimmed) {
      return {
        originalText: text,
        translatedText: '',
        sourceLanguage: src,
        targetLanguage: tgt,
        detectedLanguage: detected,
        provider: 'local_demo',
        translated: false,
        preservedEntities: [],
        missingEntities: [],
        requiresConfirmation: false,
        error: 'Cannot translate empty text.',
      };
    }

    if (src === tgt && src !== 'unknown') {
      const entityCheck = verifyPreservedEntities(trimmed, trimmed);
      return {
        originalText: trimmed,
        translatedText: trimmed,
        sourceLanguage: src,
        targetLanguage: tgt,
        detectedLanguage: detected,
        provider: 'local_demo',
        translated: false,
        exactMatch: false,
        preservedEntities: entityCheck.preserved,
        missingEntities: [],
        requiresConfirmation: true,
        error: 'Source and target languages are identical; choose two different languages.',
      };
    }

    const targetConfig = getLanguageConfig(tgt);
    if (!targetConfig) {
      return {
        originalText: trimmed,
        translatedText: trimmed,
        sourceLanguage: src,
        targetLanguage: tgt,
        detectedLanguage: detected,
        provider: 'local_demo',
        translated: false,
        preservedEntities: [],
        missingEntities: [],
        requiresConfirmation: true,
        confirmationReason: `Target language "${tgt}" is not supported.`,
        error: `Unsupported target language: ${tgt}`,
      };
    }

    // 1. Exact verified phrasebook lookup
    const match = findVerifiedPhraseMatch(trimmed, src !== 'unknown' ? src : undefined);
    if (match && match.entry.translations[tgt]) {
      const translatedText = match.entry.translations[tgt];
      const entityCheck = verifyPreservedEntities(trimmed, translatedText);
      return {
        originalText: trimmed,
        translatedText,
        sourceLanguage: src === 'unknown' ? match.matchedLanguage : src,
        targetLanguage: tgt,
        detectedLanguage: detected !== 'unknown' ? detected : match.matchedLanguage,
        provider: 'local_demo',
        translated: true,
        exactMatch: true,
        preservedEntities: entityCheck.preserved,
        missingEntities: entityCheck.missing,
        requiresConfirmation: entityCheck.requiresConfirmation,
        confirmationReason: entityCheck.confirmationReason,
        note: `Matched verified offline phrase "${match.entry.label}".`,
      };
    }

    // 2. Verified compositional civic template matching (with factual slot preservation)
    const entitySummary = verifyPreservedEntities(trimmed, trimmed);
    for (const template of CIVIC_TEMPLATES) {
      if (template.patterns.some((rx) => rx.test(trimmed))) {
        const locHint = extractLocationHintForTemplate(trimmed, entitySummary.preserved);
        const translatedText = locHint
          ? template.withLocationSentence[tgt](locHint)
          : template.baseSentence[tgt];
        const entityCheck = verifyPreservedEntities(trimmed, translatedText);

        return {
          originalText: trimmed,
          translatedText,
          sourceLanguage: src,
          targetLanguage: tgt,
          detectedLanguage: detected,
          provider: 'local_demo',
          translated: true,
          exactMatch: false,
          preservedEntities: entityCheck.preserved,
          missingEntities: entityCheck.missing,
          requiresConfirmation: true,
          confirmationReason:
            entityCheck.confirmationReason ??
            'Translated using verified local civic template. Please confirm exact location and details.',
          note: `Matched verified local civic template (${template.id})${
            locHint ? ` with preserved location "${locHint}"` : ''
          }.`,
        };
      }
    }

    // 3. Honest preservation when out-of-scope offline
    return {
      originalText: trimmed,
      translatedText: trimmed,
      sourceLanguage: src,
      targetLanguage: tgt,
      detectedLanguage: detected,
      provider: 'local_demo',
      translated: false,
      exactMatch: false,
      preservedEntities: entitySummary.preserved,
      missingEntities: [],
      requiresConfirmation: true,
      confirmationReason:
        'No verified local phrasebook or civic template matched this custom sentence. Original text preserved; edit manually or configure SARVAM_API_KEY on the backend for full open-domain translation.',
      error:
        'Unsupported offline phrase: LocalDemoTranslationProvider only translates verified phrases and civic templates offline and does not fabricate general machine translation.',
    };
  }
}
