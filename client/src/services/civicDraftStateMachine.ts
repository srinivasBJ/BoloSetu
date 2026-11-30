import type {
  CivicComplaint,
  ComplaintCategory,
  RecordingDurableState,
} from '@shared/types.js';

export const DURABLE_STATE_LABELS: Record<RecordingDurableState, string> = {
  IDLE: 'Idle — ready to record or type',
  REQUESTING_MICROPHONE: 'Requesting microphone permission...',
  RECORDING: 'Recording live audio...',
  AUDIO_CAPTURED: 'Audio captured — validating playable stream',
  SAVED_LOCALLY: 'Audio safely saved locally in IndexedDB',
  TRANSCRIBING: 'Transcribing speech...',
  TRANSCRIPTION_FINALIZING: 'Finalizing transcript & language details...',
  TRANSCRIPT_READY: 'Transcript ready — verify & continue',
  NEEDS_REVIEW: 'Needs transcript or language review',
  FAILED_RETRYABLE: 'Transcription failed — audio & partial text preserved for retry',
  COMPLETED: 'Draft completed & preserved locally',
};

export function isValidIndianPincode(pin?: string): boolean {
  if (!pin || !pin.trim()) return true; // optional until confirmed, or check non-empty
  return /^\d{6}$/.test(pin.trim());
}

export function isCompleteIndianPincode(pin?: string): boolean {
  return Boolean(pin && /^\d{6}$/.test(pin.trim()));
}

export interface GuidedCivicQuestion {
  field: 'safety' | 'street_landmark' | 'pincode' | 'ward' | 'map_location' | 'category';
  promptEn: string;
  placeholder: string;
  inputKind: 'safety_choice' | 'text' | 'pincode' | 'category' | 'map_confirm';
}

/**
 * Returns ONE focused missing-detail question at a time so Civic Help feels
 * like an interactive voice assistant without inventing missing facts.
 */
export function getNextMissingCivicQuestion(
  draft: CivicComplaint | null
): GuidedCivicQuestion | null {
  if (!draft) return null;

  if (!draft.safety_confirmed_by_user) {
    return {
      field: 'safety',
      promptEn:
        'Does this problem present immediate physical danger to road users, pedestrians, or commuters?',
      placeholder: 'Select Yes (Immediate Risk) or No / Moderate',
      inputKind: 'safety_choice',
    };
  }

  const hasStreet = Boolean(draft.street?.trim());
  const hasLandmark = Boolean(draft.landmark?.trim() && draft.landmark !== 'Not specified');
  if (!hasStreet && !hasLandmark) {
    return {
      field: 'street_landmark',
      promptEn: 'What is the street name and nearest recognizable landmark for this issue?',
      placeholder: 'e.g., Street 3, Waghodia Road near Parul Hospital',
      inputKind: 'text',
    };
  }

  if (!isCompleteIndianPincode(draft.pincode)) {
    return {
      field: 'pincode',
      promptEn: 'What is the six-digit PIN code for this location?',
      placeholder: '6 digits, e.g. 390019',
      inputKind: 'pincode',
    };
  }

  if (!draft.ward?.trim() && !draft.taluka?.trim()) {
    return {
      field: 'ward',
      promptEn: 'Do you know the municipal ward number (or Taluka if outside city limits)?',
      placeholder: 'e.g., Ward 12 or Waghodia Taluka',
      inputKind: 'text',
    };
  }

  if (!draft.gps && !draft.area?.trim()) {
    return {
      field: 'map_location',
      promptEn: 'Would you like to capture GPS coordinates or enter the area/locality for map placement?',
      placeholder: 'e.g., Waghodia Road',
      inputKind: 'map_confirm',
    };
  }

  if (draft.category === 'other') {
    return {
      field: 'category',
      promptEn: 'The issue category defaulted to "Other". Which specific category fits best?',
      placeholder: 'Select category',
      inputKind: 'category',
    };
  }

  return null;
}

/**
 * Checks ONLY the user's locally saved complaints in IndexedDB for similar nearby drafts.
 * Explicitly never pretends to access municipal servers.
 */
export function findLocalDuplicateDrafts(
  current: CivicComplaint | null,
  savedComplaints: CivicComplaint[]
): CivicComplaint[] {
  if (!current || savedComplaints.length === 0) return [];
  const norm = (v?: string) => (v ?? '').trim().toLowerCase();
  const curStreet = norm(current.street);
  const curArea = norm(current.area || current.location);
  const curWard = norm(current.ward);

  if (!curStreet && !curArea && !curWard) return [];

  return savedComplaints.filter((other) => {
    if (other.complaint_id === current.complaint_id) return false;
    if (other.lifecycle_status === 'resolved') return false;
    if (other.category !== current.category) return false;

    const oStreet = norm(other.street);
    const oArea = norm(other.area || other.location);
    const oWard = norm(other.ward);

    const sameStreet = Boolean(curStreet && oStreet && (oStreet.includes(curStreet) || curStreet.includes(oStreet)));
    const sameArea = Boolean(curArea && oArea && (oArea.includes(curArea) || curArea.includes(oArea)));
    const sameWard = Boolean(curWard && oWard && curWard === oWard);
    return sameStreet || (sameArea && sameWard);
  });
}

export function getEvidenceChecklistForCategory(category: ComplaintCategory): string[] {
  switch (category) {
    case 'road_pothole':
      return [
        'Close-up photo showing pothole depth, broken asphalt, or waterlogging.',
        'Wider landscape shot showing nearby shop sign, street board, or traffic hazard.',
      ];
    case 'water_leakage':
      return [
        'Photo of leaking pipe joint/valve showing flowing water.',
        'Wider shot showing road stretch or pole/house number landmark.',
      ];
    case 'broken_streetlight':
      return [
        'Photo showing unlit lamp post and painted pole number if visible.',
        'Wider shot showing intersection or lane darkness context.',
      ];
    case 'garbage_collection':
      return [
        'Photo showing uncollected waste pile or overflowing bin.',
        'Wider view showing corner landmark / gate without private faces.',
      ];
    case 'drainage_blockage':
      return [
        'Photo showing overflowing manhole or blocked storm drain.',
        'Wider street context showing water stagnation footprint.',
      ];
    default:
      return [
        'Clear close-up photograph showing the issue clearly.',
        'Wider context shot showing surrounding street name or landmark.',
      ];
  }
}

export function buildComplaintFollowUpText(complaint: CivicComplaint): string {
  const ack = complaint.official_acknowledgement_number?.trim() || 'Pending official acknowledgement';
  const authName = complaint.authority_resolution?.primaryAuthority?.name ?? 'Concerned Authority';
  const loc =
    [complaint.street, complaint.area, complaint.ward, complaint.city, complaint.pincode]
      .filter(Boolean)
      .join(', ') || complaint.location;
  const submittedDate = complaint.official_acknowledgement_date || complaint.user_confirmed_submitted_at || complaint.created_at || new Date().toISOString();

  return [
    `Subject: Follow-up on Civic Complaint ${complaint.complaint_id}${complaint.official_acknowledgement_number ? ` (Ack: ${complaint.official_acknowledgement_number})` : ''}`,
    ``,
    `To: ${authName}`,
    `Acknowledgement / Docket Number: ${ack}`,
    `Local Reference ID: ${complaint.complaint_id}`,
    `Submitted / Logged Date: ${new Date(submittedDate).toLocaleDateString()}`,
    `Location: ${loc}`,
    `Issue Summary: ${complaint.translated_description || complaint.description}`,
    `Current Local Status: ${(complaint.lifecycle_status ?? 'draft').replace(/_/g, ' ')}`,
    ``,
    `Kindly share an inspection and repair status update for the above civic issue. Thank you.`,
  ].join('\n');
}
