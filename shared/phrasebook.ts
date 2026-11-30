export interface VerifiedPhraseEntry {
  id: string;
  category:
    | 'civic_complaint'
    | 'bridge_dialogue'
    | 'agent_query'
    | 'confirmation'
    | 'greeting';
  label: string;
  translations: Record<string, string>;
  aliases?: string[];
}

/**
 * Curated, human-verified multilingual phrases for offline/no-key demonstration.
 * Strictly used for exact/normalized phrase matching — never fabricated general translation.
 */
export const VERIFIED_PHRASEBOOK: VerifiedPhraseEntry[] = [
  {
    id: 'greeting_hello',
    category: 'greeting',
    label: 'Hello, how can I help you?',
    translations: {
      te: 'నమస్కారం, నేను మీకు ఎలా సహాయం చేయగలను?',
      hi: 'नमस्ते, मैं आपकी क्या मदद कर सकता हूँ?',
      gu: 'નમસ્તે, હું તમને કેવી રીતે મદદ કરી શકું?',
      en: 'Hello, how can I help you?',
    },
    aliases: ['hello', 'hi', 'namaste', 'namaskaram', 'good morning', 'how can i help you'],
  },
  {
    id: 'greeting_intro',
    category: 'greeting',
    label: 'Hello, I need help',
    translations: {
      te: 'నమస్కారం, నాకు సహాయం కావాలి.',
      hi: 'नमस्ते, मुझे मदद चाहिए।',
      gu: 'નમસ્તે, મને મદદ જોઈએ છે.',
      en: 'Hello, I need help.',
    },
    aliases: ['hello i need help', 'i need help', 'please help me', 'mujhe madad chahiye'],
  },
  {
    id: 'greeting_thanks',
    category: 'greeting',
    label: 'Thank you very much',
    translations: {
      te: 'చాలా ధన్యవాదాలు.',
      hi: 'बहुत-बहुत धन्यवाद।',
      gu: 'ખૂબ ખૂબ આભાર.',
      en: 'Thank you very much.',
    },
    aliases: ['thank you', 'thanks', 'dhanyavaad', 'shukriya', 'dhanyavadalu'],
  },
  {
    id: 'water_pipe_leak',
    category: 'civic_complaint',
    label: 'Water pipe leakage in street',
    translations: {
      te: 'మా వీధిలో నీటి పైపు లీక్ అవుతోంది.',
      hi: 'हमारी गली में पानी का पाइप लीक हो रहा है।',
      gu: 'અમારી શેરીમાં પાણીની પાઇપ લીક થઈ રહી છે.',
      en: 'There is a water pipe leaking in our street.',
    },
    aliases: [
      'water pipe is leaking in our street',
      'water pipe leaking in our street',
      'water pipe leak in our street',
      'there is a water leak in our street',
      'hamari gali mein paani ka pipe leak ho raha hai',
      'maa veedhilo neeti pipe leak avutondi',
    ],
  },
  {
    id: 'water_pipe_leak_ward12',
    category: 'civic_complaint',
    label: 'Water leak near Gandhi Nagar Ward 12',
    translations: {
      te: 'గాంధీ నగర్ వార్డ్ 12 దగ్గర ప్రధాన నీటి పైపు లీక్ అవుతోంది.',
      hi: 'गांधी नगर वार्ड 12 के पास मुख्य पानी की पाइप लाइन लीक हो रही है।',
      gu: 'ગાંધી નગર વોર્ડ 12 પાસે મુખ્ય પાણીની પાઇપલાઇન લીક થઈ રહી છે.',
      en: 'The main water pipeline is leaking near Gandhi Nagar Ward 12.',
    },
    aliases: ['water leak near gandhi nagar ward 12'],
  },
  {
    id: 'no_water_supply',
    category: 'civic_complaint',
    label: 'No drinking water supply since yesterday',
    translations: {
      te: 'నిన్నటి నుండి మా ప్రాంతంలో తాగునీటి సరఫరా రావడం లేదు.',
      hi: 'कल से हमारे इलाके में पीने के पानी की सप्लाई नहीं आ रही है।',
      gu: 'ગઈકાલથી અમારા વિસ્તારમાં પીવાના પાણીનો પુરવઠો આવતો નથી.',
      en: 'There has been no drinking water supply in our area since yesterday.',
    },
    aliases: ['no water supply since yesterday', 'no drinking water in our area'],
  },
  {
    id: 'officer_ack_water',
    category: 'bridge_dialogue',
    label: 'Please share street name and landmark',
    translations: {
      te: 'దయచేసి వీధి పేరు మరియు దగ్గరలోని ల్యాండ్‌మార్క్ చెప్పండి.',
      hi: 'कृपया अपनी गली का नाम और पास का कोई लैंडमार्क बताएं।',
      gu: 'કૃપા કરીને તમારી શેરીનું નામ અને નજીકની ઓળખ જણાવો.',
      en: 'Please share the street name and a nearby landmark.',
    },
    aliases: ['please share your location', 'where is the problem', 'share street name and landmark'],
  },
  {
    id: 'resident_landmark_school',
    category: 'bridge_dialogue',
    label: 'Opposite Government High School',
    translations: {
      te: 'ఇది ప్రభుత్వ ఉన్నత పాఠశాల ఎదురుగా ఉంది.',
      hi: 'यह सरकारी हाई स्कूल के सामने है।',
      gu: 'તે સરકારી હાઈ સ્કૂલની સામે છે.',
      en: 'It is opposite the Government High School.',
    },
    aliases: ['opposite government high school', 'near government school'],
  },
  {
    id: 'broken_streetlight',
    category: 'civic_complaint',
    label: 'Streetlight not working for 3 days',
    translations: {
      te: 'మా కాలనీలో 3 రోజులుగా వీధి దీపం పనిచేయడం లేదు.',
      hi: 'हमारी कॉलोनी में 3 दिनों से स्ट्रीट लाइट काम नहीं कर रही है।',
      gu: 'અમારી કોલોનીમાં 3 દિવસથી સ્ટ્રીટ લાઇટ બંધ છે.',
      en: 'The streetlight in our colony has not been working for 3 days.',
    },
    aliases: [
      'streetlight is not working',
      'street light not working',
      'broken streetlight in our colony',
      'streetlight not working for 3 days',
    ],
  },
  {
    id: 'road_pothole',
    category: 'civic_complaint',
    label: 'Dangerous pothole on main road',
    translations: {
      te: 'బస్ స్టాప్ దగ్గర ప్రధాన రహదారిపై పెద్ద గుంత ఉంది.',
      hi: 'बस स्टॉप के पास मुख्य सड़क पर एक बड़ा गड्ढा है।',
      gu: 'બસ સ્ટોપ પાસે મુખ્ય રસ્તા પર મોટો ખાડો છે.',
      en: 'There is a dangerous pothole on the main road near the bus stop.',
    },
    aliases: ['big pothole on main road', 'pothole near bus stop', 'road is damaged'],
  },
  {
    id: 'garbage_collection',
    category: 'civic_complaint',
    label: 'Garbage not collected this week',
    translations: {
      te: 'ఈ వారం మా ప్రాంతంలో చెత్త సేకరణ జరగలేదు.',
      hi: 'इस सप्ताह हमारे इलाके में कचरा नहीं उठाया गया है।',
      gu: 'આ અઠવાડિયે અમારા વિસ્તારમાં કચરો એકત્રિત થયો નથી.',
      en: 'Garbage has not been collected in our area this week.',
    },
    aliases: ['garbage not collected', 'garbage problem in our area', 'trash pickup missed'],
  },
  {
    id: 'drainage_blockage',
    category: 'civic_complaint',
    label: 'Blocked drain overflowing onto road',
    translations: {
      te: 'వర్షపు నీటి కాలువ మూసుకుపోయి రోడ్డుపైకి పొంగిపొర్లుతోంది.',
      hi: 'नाली जाम हो गई है और गंदा पानी सड़क पर बह रहा है।',
      gu: 'ગટર જામ થઈ ગઈ છે અને પાણી રસ્તા પર વહી રહ્યું છે.',
      en: 'The drainage line is blocked and overflowing onto the road.',
    },
    aliases: ['drainage is blocked', 'drain is overflowing', 'sewer blocked'],
  },
  {
    id: 'check_water_status',
    category: 'agent_query',
    label: 'Check status of my water complaint',
    translations: {
      te: 'నా నీటి ఫిర్యాదు స్థితిని తనిఖీ చేయండి.',
      hi: 'मेरी पानी की शिकायत की स्थिति जांचें।',
      gu: 'મારી પાણીની ફરિયાદની સ્થિતિ તપાસો.',
      en: 'Check the status of my water complaint.',
    },
    aliases: ['check status of my complaint', 'what is the status of my water complaint'],
  },
  {
    id: 'officer_team_assigned',
    category: 'bridge_dialogue',
    label: 'Repair team scheduled tomorrow 10 AM',
    translations: {
      te: 'ధన్యవాదాలు. మరమ్మతు బృందం రేపు ఉదయం 10 గంటలకు వస్తుంది.',
      hi: 'धन्यवाद। मरम्मत टीम कल सुबह 10 बजे निरीक्षण के लिए आएगी।',
      gu: 'આભાર. સમારકામ ટીમ આવતીકાલે સવારે 10 વાગ્યે આવશે.',
      en: 'Thank you. The repair team is scheduled to inspect tomorrow at 10 AM.',
    },
    aliases: ['repair team will come tomorrow at 10 am', 'team scheduled tomorrow'],
  },
  {
    id: 'officer_wait_registering',
    category: 'bridge_dialogue',
    label: 'I am registering your complaint now',
    translations: {
      te: 'నేను ఇప్పుడు మీ ఫిర్యాదును నమోదు చేస్తున్నాను, దయచేసి వేచి ఉండండి.',
      hi: 'मैं अभी आपकी शिकायत दर्ज कर रहा हूँ, कृपया प्रतीक्षा करें।',
      gu: 'હું હમણાં જ તમારી ફરિયાદ નોંધી રહ્યો છું, કૃપા કરીને રાહ જુઓ.',
      en: 'I am registering your complaint right now, please wait.',
    },
    aliases: ['i am registering your complaint', 'please wait while i register'],
  },
  {
    id: 'confirm_details_yes',
    category: 'confirmation',
    label: 'Yes, these details are correct',
    translations: {
      te: 'అవును, ఈ వివరాలు సరైనవే.',
      hi: 'हाँ, यह विवरण सही हैं।',
      gu: 'હા, આ વિગતો સાચી છે.',
      en: 'Yes, these details are correct.',
    },
    aliases: ['yes that is correct', 'yes correct', 'confirm'],
  },
];

export function normalizePhrase(text: string): string {
  return text
    .trim()
    .toLowerCase()
    .replace(/[।.?!,"'‘’“”]+/g, '')
    .replace(/\s+/g, ' ');
}

export function findVerifiedPhraseMatch(
  text: string,
  sourceLanguage?: string
): { entry: VerifiedPhraseEntry; matchedLanguage: string } | null {
  const normalizedInput = normalizePhrase(text);
  if (!normalizedInput) return null;

  for (const entry of VERIFIED_PHRASEBOOK) {
    if (sourceLanguage && entry.translations[sourceLanguage]) {
      if (normalizePhrase(entry.translations[sourceLanguage]) === normalizedInput) {
        return { entry, matchedLanguage: sourceLanguage };
      }
    }
    for (const [lang, phrase] of Object.entries(entry.translations)) {
      if (normalizePhrase(phrase) === normalizedInput) {
        return { entry, matchedLanguage: lang };
      }
    }
    if (entry.aliases?.some((alias) => normalizePhrase(alias) === normalizedInput)) {
      return { entry, matchedLanguage: sourceLanguage ?? 'en' };
    }
  }
  return null;
}
