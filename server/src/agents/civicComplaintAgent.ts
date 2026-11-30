import { resolveCivicAuthority } from '../../../shared/authorityResolver.js';
import { extractFactualEntities } from '../../../shared/entities.js';
import type { GpsCoordinates, RoadOwnership } from '../../../shared/types.js';
import { detectLanguageByScript, normalizeLanguageCode } from '../../../shared/languages.js';
import { LocalDemoTranslationProvider } from '../../../shared/localTranslation.js';
import type {
  AgentIntent,
  CivicComplaint,
  ComplaintAnalysisResult,
  ComplaintCategory,
  ComplaintPriority,
  VoiceAgentEnvelope,
  VoiceAgentResponse,
} from '../../../shared/types.js';

export interface VoiceAgent {
  readonly id: string;
  processEnvelope(envelope: VoiceAgentEnvelope): Promise<VoiceAgentResponse>;
}

const CATEGORY_KEYWORDS: Record<ComplaintCategory, string[]> = {
  water_leakage: [
    'water',
    'pipe',
    'pipeline',
    'leak',
    'leaking',
    'leakage',
    'tap',
    'supply',
    'నీటి',
    'నీరు',
    'పైపు',
    'లీక్',
    'पानी',
    'पाइप',
    'लीक',
    'પાણી',
    'પાઇપ',
    'લીક',
  ],
  broken_streetlight: [
    'streetlight',
    'street light',
    'lamp',
    'bulb',
    'dark',
    'pole light',
    'దీపం',
    'లైట్',
    'स्ट्रीट लाइट',
    'बत्ती',
    'લાઇટ',
    'દીવો',
  ],
  road_pothole: [
    'pothole',
    'road',
    'crater',
    'damaged road',
    'asphalt',
    'గుంత',
    'రోడ్డు',
    'రహదారి',
    'गड्ढा',
    'सड़क',
    'ખાડો',
    'રસ્તા',
    'રસ્તો',
  ],
  garbage_collection: [
    'garbage',
    'trash',
    'waste',
    'rubbish',
    'dustbin',
    'sanitation',
    'చెత్త',
    'कचरा',
    'गंदगी',
    'કચરો',
    'ગંદકી',
  ],
  drainage_blockage: [
    'drain',
    'drainage',
    'sewer',
    'sewage',
    'gutter',
    'overflow',
    'blocked',
    'clogged',
    'కాలువ',
    'డ్రైనేజీ',
    'नाली',
    'गटर',
    'ગટર',
  ],
  other: [],
};

const URGENT_KEYWORDS = [
  'burst',
  'flood',
  'flooding',
  'spark',
  'electric',
  'live wire',
  'hospital',
  'school',
  'emergency',
  'accident',
  'overflowing',
  'పొంగి',
  'ప్రమాదం',
  'बह रहा',
  'खतरा',
  'ભયજનક',
];

const LOCALIZED_PROMPTS: Record<
  string,
  {
    askLocation: string;
    askLandmark: string;
    askDescription: string;
    readySummary: (id: string, category: string) => string;
    statusFound: (id: string, status: string, detail: string) => string;
    statusNotFound: string;
  }
> = {
  en: {
    askLocation: 'Which ward, street, or locality is this issue located in?',
    askLandmark: 'Please share a nearby landmark (school, bus stop, temple, or crossroad).',
    askDescription: 'Please briefly describe what happened and since when.',
    readySummary: (id, category) =>
      `Draft ${id} prepared for category "${category}". Please review and confirm before saving or queuing.`,
    statusFound: (id, status, detail) =>
      `Simulated civic record ${id}: Current status is "${status}". ${detail}`,
    statusNotFound:
      'No matching complaint was found in local or simulated civic records. Try creating a new complaint or providing a complaint ID.',
  },
  te: {
    askLocation: 'ఈ సమస్య ఏ వార్డ్, వీధి లేదా ప్రాంతంలో ఉందో చెప్పండి?',
    askLandmark: 'దగ్గరలో ఉన్న ల్యాండ్‌మార్క్ (పాఠశాల, బస్ స్టాప్, గుడి మొదలైనవి) చెప్పండి.',
    askDescription: 'సమస్య ఎప్పటి నుండి ఉందో కొంచెం వివరించండి.',
    readySummary: (id, category) =>
      `డ్రాఫ్ట్ ${id} (${category}) సిద్ధంగా ఉంది. సేవ్ చేయడానికి ముందు వివరాలను నిర్ధారించండి.`,
    statusFound: (id, status, detail) =>
      `సిమ్యులేటెడ్ రికార్డు ${id}: ప్రస్తుత స్థితి "${status}". ${detail}`,
    statusNotFound:
      'స్థానిక లేదా సిమ్యులేటెడ్ రికార్డులలో సరిపోయే ఫిర్యాదు కనుగొనబడలేదు.',
  },
  hi: {
    askLocation: 'यह समस्या किस वार्ड, गली या इलाके में है?',
    askLandmark: 'कृपया पास का कोई लैंडमार्क (स्कूल, बस स्टॉप, मंदिर आदि) बताएं।',
    askDescription: 'कृपया समस्या का संक्षिप्त विवरण दें और यह कब से है बताएं।',
    readySummary: (id, category) =>
      `ड्राफ्ट ${id} (${category}) तैयार है। सहेजने से पहले विवरण की पुष्टि करें।`,
    statusFound: (id, status, detail) =>
      `सिम्युलेटेड रिकॉर्ड ${id}: वर्तमान स्थिति "${status}" है। ${detail}`,
    statusNotFound:
      'स्थानीय या सिम्युలేటెడ్ रिकॉर्ड में कोई मेल खाती शिकायत नहीं मिली।',
  },
  gu: {
    askLocation: 'આ સમસ્યા કયા વોર્ડ, શેરી કે વિસ્તારમાં છે?',
    askLandmark: 'કૃપા કરીને નજીકની કોઈ ઓળખ (શાળા, બસ સ્ટોપ, મંદિર) જણાવો.',
    askDescription: 'સમસ્યા ક્યારથી છે તે ટૂંકમાં જણાવો.',
    readySummary: (id, category) =>
      `ડ્રાફ્ટ ${id} (${category}) તૈયાર છે. સાચવતા પહેલા વિગતોની પુષ્ટિ કરો.`,
    statusFound: (id, status, detail) =>
      `સિમ્યુલેટેડ રેકોર્ડ ${id}: હાલની સ્થિતિ "${status}" છે. ${detail}`,
    statusNotFound:
      'સ્થાનિક અથવા સિમ્યુલેટેડ રેકોર્ડમાં કોઈ મેળ ખાતી ફરિયાદ મળી નથી.',
  },
};

const SIMULATED_RECORDS: Array<{
  complaint_id: string;
  category: ComplaintCategory;
  status: string;
  location: string;
  detail: string;
}> = [
  {
    complaint_id: 'BS-SIM-1042',
    category: 'water_leakage',
    status: 'Inspection Scheduled (Simulated)',
    location: 'Gandhi Nagar Ward 12',
    detail: 'Simulated municipal water team assigned for inspection tomorrow at 10:00 AM.',
  },
  {
    complaint_id: 'BS-SIM-1038',
    category: 'broken_streetlight',
    status: 'In Progress (Simulated)',
    location: 'Nehru Colony Lane 4',
    detail: 'Simulated electrical crew ticket opened for pole #18.',
  },
];

function createLocalComplaintId(): string {
  const suffix = Math.random().toString(36).slice(2, 6).toUpperCase();
  const stamp = Date.now().toString().slice(-4);
  return `BS-${stamp}-${suffix}`;
}

export function classifyComplaintCategory(text: string): ComplaintCategory {
  const lower = text.toLowerCase();
  let bestCategory: ComplaintCategory = 'other';
  let bestScore = 0;

  for (const [category, keywords] of Object.entries(CATEGORY_KEYWORDS) as Array<
    [ComplaintCategory, string[]]
  >) {
    if (category === 'other') continue;
    let score = 0;
    for (const kw of keywords) {
      if (lower.includes(kw.toLowerCase())) {
        score += 1;
      }
    }
    if (score > bestScore) {
      bestScore = score;
      bestCategory = category;
    }
  }

  return bestCategory;
}

export function extractLocationAndLandmark(
  text: string,
  explicitLocation?: string,
  explicitLandmark?: string
): { location: string; landmark: string } {
  let location = explicitLocation?.trim() ?? '';
  let landmark = explicitLandmark?.trim() ?? '';

  if (!location) {
    // Match numbered Ward/Sector/Block/Lane/Street or named locality (e.g. "Gandhi Nagar Ward 12", "MG Road")
    const wardNumMatch = text.match(
      /\b(?:[A-Z][a-z]+\s+){0,3}(?:Ward|Sector|Block|Phase|Lane|Plot)\s*(?:No\.?\s*)?#?[A-Za-z0-9-]+\b/i
    );
    const namedPlaceMatch = text.match(
      /\b(?:[A-Z][a-z]{2,}\s+){1,2}(?:Nagar|Colony|Road|Street|Avenue|Layout|Enclave|Market)\b/
    );
    if (wardNumMatch && namedPlaceMatch) {
      location = `${namedPlaceMatch[0].trim()} ${wardNumMatch[0].trim()}`.replace(/\s+/g, ' ');
      // Avoid duplicate prefix if wardNumMatch already captured the namedPlaceMatch
      if (wardNumMatch[0].toLowerCase().includes(namedPlaceMatch[0].toLowerCase())) {
        location = wardNumMatch[0].trim();
      }
    } else if (wardNumMatch) {
      location = wardNumMatch[0].trim();
    } else if (namedPlaceMatch) {
      location = namedPlaceMatch[0].trim();
    } else if (/గాంధీ నగర్ వార్డ్ 12|गांधी नगर वार्ड 12|ગાંધી નગર વોર્ડ 12/.test(text)) {
      location = 'Gandhi Nagar Ward 12';
    }
  }

  if (!landmark) {
    const landmarkMatch = text.match(
      /\b(?:near|opposite|beside|behind|in front of)\s+([A-Za-z0-9\s]{3,40})/i
    );
    if (landmarkMatch) {
      landmark = landmarkMatch[0].trim();
    } else if (/పాఠశాల|स्कूल|સ્કૂલ|bus stop|బస్ స్టాప్|बस स्टॉप|બસ સ્ટોપ/i.test(text)) {
      const hint = text.match(
        /(?:ప్రభుత్వ ఉన్నత పాఠశాల|सरकारी हाई स्कूल|સરકારી હાઈ સ્કૂલ|బస్ స్టాప్|बस स्टॉप|બસ સ્ટોપ|bus stop)/i
      );
      if (hint) landmark = hint[0];
    }
  }

  return { location, landmark };
}

export function determinePriority(text: string): ComplaintPriority {
  const lower = text.toLowerCase();
  if (URGENT_KEYWORDS.some((kw) => lower.includes(kw.toLowerCase()))) {
    return 'high';
  }
  return 'normal';
}

export class CivicComplaintAgent implements VoiceAgent {
  readonly id = 'civic_service_agent';
  private readonly translator = new LocalDemoTranslationProvider();

  async analyzeComplaint(input: {
    transcript: string;
    language?: string;
    location?: string;
    landmark?: string;
    street?: string;
    area?: string;
    ward?: string;
    city?: string;
    taluka?: string;
    pincode?: string;
    gps?: GpsCoordinates;
    roadOwnership?: RoadOwnership;
    translatedDescription?: string;
  }): Promise<ComplaintAnalysisResult> {
    const raw = input.transcript.trim();
    const detected = detectLanguageByScript(raw);
    const sourceLang =
      input.language && input.language !== 'auto'
        ? normalizeLanguageCode(input.language)
        : detected === 'unknown'
          ? 'en'
          : detected;

    let translatedDesc = input.translatedDescription?.trim() ?? '';
    if (!translatedDesc && sourceLang !== 'en' && raw) {
      const localEn = await this.translator.translate(raw, sourceLang, 'en');
      if (localEn.translated) {
        translatedDesc = localEn.translatedText;
      }
    } else if (!translatedDesc && sourceLang === 'en') {
      translatedDesc = raw;
    }

    const searchCorpus = `${raw} ${translatedDesc}`.trim();
    const category = classifyComplaintCategory(searchCorpus);
    const { location, landmark } = extractLocationAndLandmark(
      searchCorpus,
      input.location,
      input.landmark
    );
    const priority = determinePriority(searchCorpus);
    const extractedEntities = extractFactualEntities(searchCorpus);

    const missingFields: string[] = [];
    const followUpQuestions: string[] = [];
    const prompts = LOCALIZED_PROMPTS[sourceLang] ?? LOCALIZED_PROMPTS.en;

    if (!raw || raw.length < 6) {
      missingFields.push('description');
      followUpQuestions.push(prompts.askDescription);
    }
    if (!location) {
      missingFields.push('location');
      followUpQuestions.push(prompts.askLocation);
    }
    if (!landmark) {
      missingFields.push('landmark');
      followUpQuestions.push(prompts.askLandmark);
    }

    const extractedPinMatch = (input.pincode ?? raw).match(/\b([1-9]\d{5})\b/);
    const extractedWardMatch = (input.ward ?? `${raw} ${location}`).match(
      /\bward\s*(?:no\.?\s*)?(\d+[A-Za-z]?)\b/i
    );
    const extractedStreetMatch = raw.match(
      /\b(?:street\s*(?:no\.?\s*)?\d+|road\s*(?:no\.?\s*)?\d+|[A-Za-z]+\s+road)\b/i
    );
    const resolvedPincode = input.pincode?.trim() || extractedPinMatch?.[1] || undefined;
    const resolvedWard = input.ward?.trim() || (extractedWardMatch ? `Ward ${extractedWardMatch[1]}` : undefined);
    const resolvedStreet = input.street?.trim() || extractedStreetMatch?.[0] || undefined;
    const resolvedCity =
      input.city?.trim() || (/\bvadodara\b/i.test(`${raw} ${location}`) ? 'Vadodara' : undefined);
    const authorityResolution = resolveCivicAuthority({
      description: `${raw} ${translatedDesc}`.trim(),
      street: resolvedStreet ?? (location !== 'Not specified' ? location : undefined),
      landmark: landmark !== 'Not specified' ? landmark : undefined,
      area: input.area?.trim() || (location !== 'Not specified' ? location : undefined),
      ward: resolvedWard,
      city: resolvedCity,
      taluka: input.taluka?.trim(),
      pincode: resolvedPincode,
      gps: input.gps,
      roadOwnership: input.roadOwnership,
      category,
    });

    const complaint: CivicComplaint = {
      complaint_id: createLocalComplaintId(),
      category,
      description: raw,
      source_language: sourceLang,
      translated_description: translatedDesc,
      location,
      landmark,
      street: resolvedStreet,
      area: input.area?.trim() || (location !== 'Not specified' ? location : undefined),
      ward: resolvedWard,
      city: resolvedCity,
      taluka: input.taluka?.trim(),
      pincode: resolvedPincode,
      gps: input.gps,
      road_ownership: input.roadOwnership,
      authority_resolution: authorityResolution,
      priority,
      status: 'draft',
      lifecycle_status: 'draft',
      confirmed_by_user: false,
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    };

    return {
      complaint,
      missing_fields: missingFields,
      follow_up_questions: followUpQuestions,
      extracted_entities: extractedEntities,
      simulated: true,
      notice:
        'Deterministic local CivicComplaintAgent analysis. Complaints are saved locally on your device and are NOT sent to a live government authority.',
    };
  }

  detectIntent(text: string): AgentIntent {
    const lower = text.toLowerCase();
    if (
      /status|track|check|progress|స్థితి|తనిఖీ|स्थिति|जांच|સ્થિતિ|તપાસો/.test(lower)
    ) {
      return 'check_complaint_status';
    }
    if (/list|show all|my complaints|ఫిర్యాదులు|शिकायतें|ફરિયાદો/.test(lower)) {
      return 'list_complaints';
    }
    if (/update|edit|add location|మార్చు|अपडेट|સુધારો/.test(lower)) {
      return 'update_complaint';
    }
    return 'create_complaint';
  }

  async processEnvelope(envelope: VoiceAgentEnvelope): Promise<VoiceAgentResponse> {
    const lang = normalizeLanguageCode(envelope.language || 'en');
    const prompts = LOCALIZED_PROMPTS[lang] ?? LOCALIZED_PROMPTS.en;
    const simulationNotice =
      'SIMULATED CIVIC AGENT RESPONSE: Using local deterministic rules and mock municipal records. No live government system is connected.';

    if (envelope.intent === 'check_complaint_status') {
      const queryText = String(envelope.payload.query ?? '');
      const complaintId = String(envelope.payload.complaint_id ?? '').trim();
      const clientRecords = Array.isArray(envelope.payload.local_complaints)
        ? (envelope.payload.local_complaints as CivicComplaint[])
        : [];

      const categoryHint = classifyComplaintCategory(queryText);

      const localMatch = clientRecords.find(
        (c) =>
          (complaintId && c.complaint_id.toLowerCase() === complaintId.toLowerCase()) ||
          (categoryHint !== 'other' && c.category === categoryHint)
      );

      if (localMatch) {
        const msg = prompts.statusFound(
          localMatch.complaint_id,
          localMatch.status,
          `Saved locally (${localMatch.location || 'location not specified'}).`
        );
        return {
          request_id: envelope.request_id,
          sender: 'civic_service_agent',
          recipient: 'human_voice_interface',
          intent: envelope.intent,
          language: lang,
          status: 'ok',
          message: `Local record ${localMatch.complaint_id} is currently "${localMatch.status}".`,
          localized_message: msg,
          data: { matched_complaint: localMatch, source: 'local_indexeddb' },
          requires_confirmation: false,
          simulated: true,
          simulation_notice: simulationNotice,
        };
      }

      const simMatch = SIMULATED_RECORDS.find(
        (r) =>
          (complaintId && r.complaint_id.toLowerCase() === complaintId.toLowerCase()) ||
          (categoryHint !== 'other' && r.category === categoryHint)
      );

      if (simMatch) {
        return {
          request_id: envelope.request_id,
          sender: 'civic_service_agent',
          recipient: 'human_voice_interface',
          intent: envelope.intent,
          language: lang,
          status: 'ok',
          message: `Simulated record ${simMatch.complaint_id}: ${simMatch.status}. ${simMatch.detail}`,
          localized_message: prompts.statusFound(
            simMatch.complaint_id,
            simMatch.status,
            simMatch.detail
          ),
          data: { matched_complaint: simMatch, source: 'simulated_mock_directory' },
          requires_confirmation: false,
          simulated: true,
          simulation_notice: simulationNotice,
        };
      }

      return {
        request_id: envelope.request_id,
        sender: 'civic_service_agent',
        recipient: 'human_voice_interface',
        intent: envelope.intent,
        language: lang,
        status: 'not_found',
        message: 'No matching complaint found in local or simulated records.',
        localized_message: prompts.statusNotFound,
        data: { available_simulated_ids: SIMULATED_RECORDS.map((r) => r.complaint_id) },
        requires_confirmation: false,
        simulated: true,
        simulation_notice: simulationNotice,
      };
    }

    if (envelope.intent === 'list_complaints') {
      const clientRecords = Array.isArray(envelope.payload.local_complaints)
        ? (envelope.payload.local_complaints as CivicComplaint[])
        : [];
      return {
        request_id: envelope.request_id,
        sender: 'civic_service_agent',
        recipient: 'human_voice_interface',
        intent: envelope.intent,
        language: lang,
        status: 'ok',
        message: `Found ${clientRecords.length} local complaint(s) and ${SIMULATED_RECORDS.length} simulated demo record(s).`,
        localized_message: `Found ${clientRecords.length} local complaint(s) and ${SIMULATED_RECORDS.length} simulated demo record(s).`,
        data: {
          local_complaints: clientRecords,
          simulated_records: SIMULATED_RECORDS,
        },
        requires_confirmation: false,
        simulated: true,
        simulation_notice: simulationNotice,
      };
    }

    // Default: create_complaint
    const transcript = String(envelope.payload.transcript ?? '');
    const analysis = await this.analyzeComplaint({
      transcript,
      language: lang,
      location: typeof envelope.payload.location === 'string' ? envelope.payload.location : undefined,
      landmark: typeof envelope.payload.landmark === 'string' ? envelope.payload.landmark : undefined,
    });

    return {
      request_id: envelope.request_id,
      sender: 'civic_service_agent',
      recipient: 'human_voice_interface',
      intent: 'create_complaint',
      language: lang,
      status: analysis.missing_fields.length > 0 ? 'needs_info' : 'ok',
      message: prompts.readySummary(analysis.complaint.complaint_id, analysis.complaint.category),
      localized_message:
        analysis.follow_up_questions[0] ??
        prompts.readySummary(analysis.complaint.complaint_id, analysis.complaint.category),
      data: { analysis },
      requires_confirmation: true,
      simulated: true,
      simulation_notice: simulationNotice,
    };
  }
}
