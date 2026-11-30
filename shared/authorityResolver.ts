import type {
  AuthorityResolution,
  CivicAuthorityInfo,
  ComplaintCategory,
  GpsCoordinates,
  RoadOwnership,
} from './types.js';

/**
 * Verified official civic authority directory for Vadodara & Gujarat.
 * Zero invented contractor names, officer names, or unverified email addresses.
 */
export const VERIFIED_AUTHORITY_DIRECTORY: Record<string, CivicAuthorityInfo> = {
  vmc: {
    id: 'vmc',
    name: 'Vadodara Municipal Corporation (VMC)',
    shortName: 'VMC Vadodara',
    type: 'municipal_corporation',
    typeLabel: 'Municipal Corporation',
    jurisdictionScope:
      'Vadodara city urban wards including Waghodia Road (Ajwa-Waghodia city stretch), Alkapuri, Karelibaug, Manjalpur, Gotri, Akota, Fatehgunj, Sama, Harni, Raopura, Makarpura, and Tarsali.',
    officialPortalUrl: 'https://register.dial24hrs.in/RegisterComplaint.aspx',
    officialDirectoryUrl: 'https://vmc.gov.in/ViewContacts.aspx',
    statusTrackingUrl: 'https://register.dial24hrs.in/RegisterComplaint.aspx',
    officialEmail: 'notification@vmc.gov.in',
    whatsappNumber: '+91 99131 66666',
    helplineNumber: '1800-233-0265',
    portalRequiredFields: [
      'Ward selection',
      'Area selection',
      'Department',
      'Complaint category',
      'Complaint type',
      'Complaint description',
      'Up to five photographs (max 5)',
    ],
    maxPhotos: 5,
    portalAssignmentNote:
      'VMC portal states complaints are assigned based on complaint category, complaint code and ward.',
    officialSourceNote:
      'Official portal: register.dial24hrs.in/RegisterComplaint.aspx · Contacts: vmc.gov.in/ViewContacts.aspx',
    verifiedSource: true,
  },

  gujarat_rnb: {
    id: 'gujarat_rnb',
    name: 'Gujarat Roads and Buildings (R&B) Department',
    shortName: 'Gujarat R&B (GujMarg)',
    type: 'state_rnb',
    typeLabel: 'Gujarat Roads and Buildings Department',
    jurisdictionScope:
      'State Highways, Major District Roads (MDR), and inter-taluka/non-municipal R&B maintained roads across Gujarat including outside VMC limits.',
    mobileAppName: 'GujMarg (Gujarat R&B)',
    mobileAppUrl: 'https://play.google.com/store/apps/details?id=com.satra.gujmarg',
    portalRequiredFields: [
      'Road location / GPS coordinates',
      'Issue category (pothole / damaged road surface)',
      'Exact street / highway landmark & description',
      'Photographs of damaged stretch',
    ],
    officialSourceNote:
      'Official Gujarat R&B Grievance App: play.google.com/store/apps/details?id=com.satra.gujmarg (no unauthenticated public web form API; submit via GujMarg or formal evidence package).',
    verifiedSource: true,
  },

  waghodia_gram_panchayat: {
    id: 'waghodia_gram_panchayat',
    name: 'Gram Panchayat (Waghodia Taluka / Village Jurisdiction)',
    shortName: 'Gram Panchayat (Waghodia)',
    type: 'gram_panchayat',
    typeLabel: 'Gram Panchayat',
    jurisdictionScope:
      'Internal village streets, local drainage, street lighting, and sanitation within Gram Panchayat limits of Waghodia or rural Vadodara talukas (distinct from VMC urban Waghodia Road).',
    portalRequiredFields: [
      'Village & Taluka name (e.g., Waghodia Taluka, Dist. Vadodara)',
      'Faliya / Street / Ward number & nearby landmark',
      'Written or printed grievance summary & photographs',
      'Applicant contact details (optional)',
    ],
    officialSourceNote:
      'No verified open direct API available. Prepare the signed PDF & evidence package for local Gram Panchayat office submission; escalate via District Panchayat or SWAGAT if unresolved.',
    verifiedSource: false,
  },

  vadodara_district_panchayat: {
    id: 'vadodara_district_panchayat',
    name: 'Vadodara District Panchayat (Jilla Panchayat)',
    shortName: 'District Panchayat Vadodara',
    type: 'district_panchayat',
    typeLabel: 'District Panchayat',
    jurisdictionScope:
      'Rural district & taluka roads, rural water supply, and Taluka/Gram Panchayat coordination across Vadodara district outside Vadodara Municipal Corporation boundaries.',
    portalRequiredFields: [
      'Taluka & Village / Jurisdiction',
      'Exact road/street & landmark + PIN',
      'Issue description & evidence photographs',
    ],
    officialSourceNote:
      'No verified open direct complaint API configured. Submit compiled PDF/evidence package to District Panchayat office or escalate via SWAGAT only if unresolved locally.',
    verifiedSource: false,
  },

  local_municipality: {
    id: 'local_municipality',
    name: 'Local Municipality (Nagarpalika)',
    shortName: 'Municipality (Nagarpalika)',
    type: 'municipality',
    typeLabel: 'Municipality',
    jurisdictionScope:
      'Urban municipality (Nagarpalika) towns in the district (e.g., Karjan, Dabhoi, Savli, Padra) outside the Municipal Corporation limit.',
    portalRequiredFields: [
      'Municipality / Town name & Ward number',
      'Street / Area & landmark',
      'Issue category & photographs',
    ],
    officialSourceNote:
      'Confirm the specific Nagarpalika office or local helpline before filing; attach the generated PDF & evidence package.',
    verifiedSource: false,
  },

  nhai: {
    id: 'nhai',
    name: 'National Highways Authority of India (NHAI)',
    shortName: 'NHAI',
    type: 'nhai',
    typeLabel: 'NHAI',
    jurisdictionScope:
      'National Highways (e.g., NH-48 / Golden Quadrilateral bypasses and expressway corridors passing near Vadodara).',
    helplineNumber: '1033',
    portalRequiredFields: [
      'Highway number & km/chainage or GPS coordinates',
      'Direction of travel & nearest toll plaza / landmark',
      'Photographs of road hazard',
    ],
    officialSourceNote:
      'Verify that the stretch is an NHAI-maintained National Highway corridor (Helpline 1033) rather than an internal city road.',
    verifiedSource: false,
  },

  gujarat_swagat: {
    id: 'gujarat_swagat',
    name: 'Gujarat SWAGAT (State Grievance Escalation)',
    shortName: 'Gujarat SWAGAT',
    type: 'escalation_swagat',
    typeLabel: 'State Grievance Redressal (Escalation)',
    jurisdictionScope:
      'State-level grievance escalation when an initial complaint filed with the local body (VMC, Panchayat, or R&B) remains unresolved.',
    officialPortalUrl: 'https://swagat.gujarat.gov.in',
    statusTrackingUrl: 'https://swagat.gujarat.gov.in',
    portalRequiredFields: [
      'Prior complaint acknowledgement / reference number',
      'Department & District jurisdiction',
      'Detailed chronology & supporting PDF/photographs',
    ],
    officialSourceNote:
      'Escalation destination (swagat.gujarat.gov.in) — use only when escalating unresolved complaints, not as the default first target for an initial pothole.',
    isEscalationOnly: true,
    verifiedSource: true,
  },
};

export interface VmcPortalDepartmentHint {
  department: string;
  complaintCategory: string;
  complaintType: string;
}

export function getVmcPortalFieldHints(category: ComplaintCategory): VmcPortalDepartmentHint {
  switch (category) {
    case 'road_pothole':
      return {
        department: 'Road Engineering / Civil Works',
        complaintCategory: 'Roads / Footpath',
        complaintType: 'Pothole / Road Surface Damage',
      };
    case 'water_leakage':
      return {
        department: 'Water Works',
        complaintCategory: 'Water Supply',
        complaintType: 'Pipeline Leakage / Burst Pipe',
      };
    case 'broken_streetlight':
      return {
        department: 'Street Light',
        complaintCategory: 'Street Lighting',
        complaintType: 'Non-working Street Light / Pole Issue',
      };
    case 'garbage_collection':
      return {
        department: 'Solid Waste Management / Sanitation',
        complaintCategory: 'Cleanliness & Solid Waste',
        complaintType: 'Garbage Accumulation / Uncollected Waste',
      };
    case 'drainage_blockage':
      return {
        department: 'Drainage',
        complaintCategory: 'Sewerage & Storm Water Drain',
        complaintType: 'Blocked / Overflowing Drain',
      };
    default:
      return {
        department: 'General Civic Engineering / Ward Office',
        complaintCategory: 'Other Civic Grievance',
        complaintType: 'Civic Maintenance Request',
      };
  }
}

export interface AuthorityResolutionInput {
  description?: string;
  street?: string;
  landmark?: string;
  area?: string;
  ward?: string;
  city?: string;
  taluka?: string;
  pincode?: string;
  gps?: GpsCoordinates | null;
  roadOwnership?: RoadOwnership;
  category?: ComplaintCategory;
  manualSelectedAuthorityId?: string;
}

const VMC_CITY_LOCALITIES = [
  'waghodia road',
  'ajwa road',
  'ajwa-waghodia',
  'pani gate',
  'panigate',
  'alkapuri',
  'karelibaug',
  'manjalpur',
  'gotri',
  'akota',
  'fatehgunj',
  'sayajigunj',
  'raopura',
  'tarsali',
  'harni',
  'sama',
  'vasna',
  'atladara',
  'makarpura',
  'gorwa',
  'subhanpura',
  'nizampura',
  'ellora park',
  'sevasi',
  'bapod',
  'kisanwadi',
  'manek park',
  'race course',
];

const KNOWN_MUNICIPALITY_TOWNS = ['karjan', 'dabhoi', 'savli', 'padra', 'sinor'];

function isGpsInsideVadodaraUrbanCore(gps?: GpsCoordinates | null): boolean | null {
  if (!gps) return null;
  const { latitude, longitude } = gps;
  if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) return null;
  // Approximate bounding box for Vadodara Municipal Corporation limits (~22.24–22.37N, 73.12–73.26E)
  return latitude >= 22.24 && latitude <= 22.37 && longitude >= 73.12 && longitude <= 73.26;
}

function isGpsInRuralWaghodiaZone(gps?: GpsCoordinates | null): boolean {
  if (!gps) return false;
  // Waghodia town/taluka centers ~22.30N, 73.39E (distinctly east of VMC limit 73.26E)
  return (
    gps.latitude >= 22.2 &&
    gps.latitude <= 22.42 &&
    gps.longitude > 73.29 &&
    gps.longitude <= 73.55
  );
}

/**
 * Resolves the responsible authority using exact address, ward, local body,
 * road ownership, GPS coordinates, and administrative hierarchy.
 * Never routes solely on PIN code and never defaults ordinary potholes to SWAGAT or MLAs.
 */
export function resolveCivicAuthority(input: AuthorityResolutionInput): AuthorityResolution {
  const combined = [
    input.description ?? '',
    input.street ?? '',
    input.landmark ?? '',
    input.area ?? '',
    input.ward ?? '',
    input.city ?? '',
    input.taluka ?? '',
  ]
    .join(' ')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();

  const warnings: string[] = [];
  const reasons: string[] = [];

  const escalationOption = VERIFIED_AUTHORITY_DIRECTORY.gujarat_swagat;

  // Manual override if user already explicitly confirmed an authority from candidates
  if (input.manualSelectedAuthorityId && VERIFIED_AUTHORITY_DIRECTORY[input.manualSelectedAuthorityId]) {
    const chosen = VERIFIED_AUTHORITY_DIRECTORY[input.manualSelectedAuthorityId];
    return {
      primaryAuthority: chosen,
      candidateAuthorities: [
        chosen,
        VERIFIED_AUTHORITY_DIRECTORY.vmc,
        VERIFIED_AUTHORITY_DIRECTORY.gujarat_rnb,
        VERIFIED_AUTHORITY_DIRECTORY.waghodia_gram_panchayat,
        VERIFIED_AUTHORITY_DIRECTORY.vadodara_district_panchayat,
      ].filter((item, idx, arr) => arr.findIndex((x) => x.id === item.id) === idx),
      escalationOption,
      confidence: 'high',
      needsConfirmation: false,
      confirmedByUser: true,
      selectedAuthorityId: chosen.id,
      reasons: [
        `User explicitly selected and confirmed ${chosen.name} (${chosen.typeLabel}).`,
        chosen.officialSourceNote,
      ],
      warnings: chosen.isEscalationOnly
        ? ['Gujarat SWAGAT is an escalation option after local filing rather than first-line maintenance.']
        : [],
    };
  }

  const hasPinOnly =
    Boolean(input.pincode?.trim()) &&
    !input.street?.trim() &&
    !input.area?.trim() &&
    !input.ward?.trim() &&
    !input.landmark?.trim();

  if (input.pincode?.trim()) {
    warnings.push(
      `PIN code (${input.pincode.trim()}) is used only as supporting metadata; authority selection relies on exact street, ward, jurisdiction, GPS, and road ownership.`
    );
  }

  // 1. Explicit Road Ownership rules (NHAI / Gujarat R&B)
  const mentionsHighway =
    /\b(?:nh[-\s]?\d+|national\s*highway|expressway)\b/i.test(combined) ||
    input.roadOwnership === 'national_highway_nhai';

  if (mentionsHighway) {
    reasons.push('Road ownership or highway corridor matches National Highway (NHAI).');
    return {
      primaryAuthority: VERIFIED_AUTHORITY_DIRECTORY.nhai,
      candidateAuthorities: [
        VERIFIED_AUTHORITY_DIRECTORY.nhai,
        VERIFIED_AUTHORITY_DIRECTORY.gujarat_rnb,
        VERIFIED_AUTHORITY_DIRECTORY.vmc,
      ],
      escalationOption,
      confidence: input.roadOwnership === 'national_highway_nhai' ? 'high' : 'medium',
      needsConfirmation: input.roadOwnership !== 'national_highway_nhai',
      ambiguityQuestion:
        input.roadOwnership !== 'national_highway_nhai'
          ? 'Please confirm this stretch is maintained by NHAI rather than Gujarat R&B or Vadodara Municipal Corporation.'
          : undefined,
      reasons,
      warnings,
    };
  }

  const mentionsStateHighway =
    /\b(?:sh[-\s]?\d+|state\s*highway|major\s*district\s*road|r&b|roads\s*&?\s*buildings)\b/i.test(
      combined
    ) || input.roadOwnership === 'state_highway_rnb';

  if (mentionsStateHighway) {
    reasons.push(
      'Road ownership points to a State Highway or Major District Road under Gujarat Roads and Buildings (R&B) Department.'
    );
    return {
      primaryAuthority: VERIFIED_AUTHORITY_DIRECTORY.gujarat_rnb,
      candidateAuthorities: [
        VERIFIED_AUTHORITY_DIRECTORY.gujarat_rnb,
        VERIFIED_AUTHORITY_DIRECTORY.vadodara_district_panchayat,
        VERIFIED_AUTHORITY_DIRECTORY.vmc,
      ],
      escalationOption,
      confidence: input.roadOwnership === 'state_highway_rnb' ? 'high' : 'medium',
      needsConfirmation: input.roadOwnership !== 'state_highway_rnb',
      ambiguityQuestion:
        input.roadOwnership !== 'state_highway_rnb'
          ? 'Confirm whether this road falls under Gujarat R&B (GujMarg) rather than VMC or District Panchayat.'
          : undefined,
      reasons,
      warnings,
    };
  }

  // 2. Critical Waghodia Road (VMC urban) vs Waghodia village/taluka disambiguation
  const mentionsWaghodia = /\bwaghodia\b|\bvaghodiya\b/i.test(combined);
  const mentionsWaghodiaRoad = /\bwaghodia\s+road\b|\bvaghodiya\s+road\b|\bajwa[-\s]+waghodia\b/i.test(
    combined
  );
  const mentionsTalukaOrVillage =
    /\b(?:taluka|village|gam|gram\s*panchayat|panchayat|faliya|taluko)\b/i.test(combined) ||
    input.roadOwnership === 'rural_panchayat_road';
  const mentionsUrbanWardOrVmc =
    /\b(?:vmc|vadodara municipal|ward\s*(?:no\.?\s*)?\d+)\b/i.test(combined) ||
    input.roadOwnership === 'municipal_street';

  const gpsInVmc = isGpsInsideVadodaraUrbanCore(input.gps);
  const gpsInRuralWaghodia = isGpsInRuralWaghodiaZone(input.gps);

  if (mentionsWaghodia && !mentionsWaghodiaRoad && !mentionsUrbanWardOrVmc) {
    // Disambiguate: "Street 3, Waghodia, Vadodara" could be Waghodia Taluka (Gram/District Panchayat/R&B) OR Waghodia Road in Vadodara city
    if (gpsInRuralWaghodia || mentionsTalukaOrVillage) {
      reasons.push(
        'Location indicates Waghodia village / taluka jurisdiction (outside Vadodara Municipal Corporation boundaries).'
      );
      reasons.push(
        'Note: Waghodia taluka (Gram/District Panchayat or Gujarat R&B for connecting roads) is administratively distinct from Waghodia Road inside Vadodara city (VMC).'
      );
      warnings.push(
        'Confirm whether the specific street is under Waghodia Gram Panchayat, Vadodara District Panchayat, or an R&B connecting road (GujMarg).'
      );
      return {
        primaryAuthority: VERIFIED_AUTHORITY_DIRECTORY.waghodia_gram_panchayat,
        candidateAuthorities: [
          VERIFIED_AUTHORITY_DIRECTORY.waghodia_gram_panchayat,
          VERIFIED_AUTHORITY_DIRECTORY.vadodara_district_panchayat,
          VERIFIED_AUTHORITY_DIRECTORY.gujarat_rnb,
          VERIFIED_AUTHORITY_DIRECTORY.vmc,
        ],
        escalationOption,
        confidence: 'medium',
        needsConfirmation: true,
        ambiguityQuestion:
          'Waghodia taluka/village and Waghodia Road (Vadodara city) are separate jurisdictions. Please confirm the exact governing body for this spot:',
        reasons,
        warnings,
      };
    }

    if (gpsInVmc) {
      reasons.push(
        'GPS coordinates fall within Vadodara Municipal Corporation urban boundary; confirm VMC Ward/Area if near Waghodia Road.'
      );
      return {
        primaryAuthority: VERIFIED_AUTHORITY_DIRECTORY.vmc,
        candidateAuthorities: [
          VERIFIED_AUTHORITY_DIRECTORY.vmc,
          VERIFIED_AUTHORITY_DIRECTORY.waghodia_gram_panchayat,
          VERIFIED_AUTHORITY_DIRECTORY.gujarat_rnb,
        ],
        escalationOption,
        confidence: 'medium',
        needsConfirmation: true,
        ambiguityQuestion:
          'Confirm whether this location is on Waghodia Road inside VMC city limits or in Waghodia taluka outside the city:',
        reasons,
        warnings,
      };
    }

    // Ambiguous text like "Near Street 3, Waghodia, Vadodara" without "Road", "Ward", or GPS
    reasons.push(
      '"Waghodia, Vadodara" is ambiguous: "Waghodia Road" inside Vadodara city falls under VMC, whereas "Waghodia" town/taluka is governed by Gram Panchayat / District Panchayat (with state roads under Gujarat R&B).'
    );
    warnings.push(
      'Waghodia Road (VMC) and Waghodia taluka are NOT the same administrative jurisdiction. Explicit confirmation is required before portal submission.'
    );
    return {
      primaryAuthority: VERIFIED_AUTHORITY_DIRECTORY.waghodia_gram_panchayat,
      candidateAuthorities: [
        VERIFIED_AUTHORITY_DIRECTORY.waghodia_gram_panchayat,
        VERIFIED_AUTHORITY_DIRECTORY.vadodara_district_panchayat,
        VERIFIED_AUTHORITY_DIRECTORY.vmc,
        VERIFIED_AUTHORITY_DIRECTORY.gujarat_rnb,
      ],
      escalationOption,
      confidence: 'ambiguous',
      needsConfirmation: true,
      ambiguityQuestion:
        'Do you mean Waghodia village / taluka (Gram Panchayat / District Panchayat / Gujarat R&B) OR Waghodia Road inside Vadodara city (VMC)? Please select the correct authority:',
      reasons,
      warnings,
    };
  }

  // 3. Verified VMC Urban Jurisdiction
  const matchedVmcLocality = VMC_CITY_LOCALITIES.find((loc) => combined.includes(loc));
  const mentionsVadodaraCity =
    /\bvadodara\b/i.test(combined) && !mentionsTalukaOrVillage && !KNOWN_MUNICIPALITY_TOWNS.some((t) => combined.includes(t));

  if (
    mentionsWaghodiaRoad ||
    matchedVmcLocality ||
    mentionsUrbanWardOrVmc ||
    (mentionsVadodaraCity && (gpsInVmc === true || Boolean(input.ward?.trim())))
  ) {
    if (matchedVmcLocality) {
      reasons.push(`Matched verified VMC city locality ("${matchedVmcLocality}").`);
    }
    if (mentionsUrbanWardOrVmc) {
      reasons.push('Matched explicit VMC ward or municipal street indicator.');
    }
    if (gpsInVmc === true) {
      reasons.push('Captured GPS coordinates lie within Vadodara Municipal Corporation urban area.');
    }
    reasons.push(
      'Verified VMC portal assigns issues using complaint category, complaint code, and ward.'
    );

    const isHighConfidence = Boolean(matchedVmcLocality || mentionsWaghodiaRoad || input.ward?.trim());
    return {
      primaryAuthority: VERIFIED_AUTHORITY_DIRECTORY.vmc,
      candidateAuthorities: [
        VERIFIED_AUTHORITY_DIRECTORY.vmc,
        VERIFIED_AUTHORITY_DIRECTORY.gujarat_rnb,
        VERIFIED_AUTHORITY_DIRECTORY.vadodara_district_panchayat,
      ],
      escalationOption,
      confidence: isHighConfidence ? 'high' : 'medium',
      needsConfirmation: !isHighConfidence,
      ambiguityQuestion: !isHighConfidence
        ? 'Confirm that this street is inside Vadodara Municipal Corporation (VMC) limits and specify the VMC Ward if known.'
        : undefined,
      reasons,
      warnings,
    };
  }

  // 4. Other District Municipalities (Nagarpalika) or Taluka / Gram Panchayat
  const matchedTown = KNOWN_MUNICIPALITY_TOWNS.find((t) => combined.includes(t));
  if (matchedTown || input.roadOwnership === 'municipality_town_road') {
    reasons.push(
      matchedTown
        ? `Location references municipality town "${matchedTown}", outside VMC limits.`
        : 'Road ownership specified as Municipality (Nagarpalika) road.'
    );
    return {
      primaryAuthority: VERIFIED_AUTHORITY_DIRECTORY.local_municipality,
      candidateAuthorities: [
        VERIFIED_AUTHORITY_DIRECTORY.local_municipality,
        VERIFIED_AUTHORITY_DIRECTORY.vadodara_district_panchayat,
        VERIFIED_AUTHORITY_DIRECTORY.gujarat_rnb,
      ],
      escalationOption,
      confidence: 'medium',
      needsConfirmation: true,
      ambiguityQuestion:
        'Please confirm the exact Municipality (Nagarpalika) or switch to Gujarat R&B / District Panchayat if outside town limits:',
      reasons,
      warnings,
    };
  }

  if (mentionsTalukaOrVillage) {
    reasons.push('Address references a Gram Panchayat / village / taluka jurisdiction.');
    return {
      primaryAuthority: VERIFIED_AUTHORITY_DIRECTORY.waghodia_gram_panchayat,
      candidateAuthorities: [
        VERIFIED_AUTHORITY_DIRECTORY.waghodia_gram_panchayat,
        VERIFIED_AUTHORITY_DIRECTORY.vadodara_district_panchayat,
        VERIFIED_AUTHORITY_DIRECTORY.gujarat_rnb,
      ],
      escalationOption,
      confidence: 'medium',
      needsConfirmation: true,
      ambiguityQuestion:
        'Confirm whether the issue belongs to the local Gram Panchayat, District Panchayat, or an inter-village road under Gujarat R&B (GujMarg):',
      reasons,
      warnings,
    };
  }

  // 5. Vadodara generic fallback -> offer candidates without falsely claiming certainty (especially if PIN-only!)
  if (hasPinOnly) {
    warnings.push(
      'Only a PIN code was provided. PIN boundaries span multiple local bodies (Municipal Corporation, Municipality, Gram Panchayat), so address & authority confirmation is required.'
    );
  }

  reasons.push(
    mentionsVadodaraCity
      ? 'Vadodara district was mentioned without a confirmed city ward or urban locality; choose between VMC (city limits), District/Gram Panchayat (rural/taluka), or Gujarat R&B.'
      : 'Exact municipal ward, street, or rural panchayat could not be established automatically.'
  );

  return {
    primaryAuthority: null,
    candidateAuthorities: [
      VERIFIED_AUTHORITY_DIRECTORY.vmc,
      VERIFIED_AUTHORITY_DIRECTORY.gujarat_rnb,
      VERIFIED_AUTHORITY_DIRECTORY.waghodia_gram_panchayat,
      VERIFIED_AUTHORITY_DIRECTORY.vadodara_district_panchayat,
      VERIFIED_AUTHORITY_DIRECTORY.local_municipality,
      VERIFIED_AUTHORITY_DIRECTORY.nhai,
    ],
    escalationOption,
    confidence: 'unresolved',
    needsConfirmation: true,
    ambiguityQuestion:
      'Could not establish the responsible authority with certainty from the current details. Please select the correct local body or road authority below:',
    reasons,
    warnings,
  };
}
