import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { CivicComplaint } from '@shared/types.js';
import {
  submitSpeechBatchWithSarvam,
  transcribeAudioWithSarvam,
  transcribeSavedAudioDurationAware,
} from '../apiClient.ts';
import {
  buildComplaintFollowUpText,
  findLocalDuplicateDrafts,
  getEvidenceChecklistForCategory,
  getNextMissingCivicQuestion,
  isCompleteIndianPincode,
  isValidIndianPincode,
} from '../civicDraftStateMachine.ts';
import {
  clearAllOfflineData,
  deleteCivicAudioSession,
  getCivicAudioSession,
  listCivicAudioSessions,
  saveCivicAudioSession,
} from '../indexedDb.ts';
import {
  combineCommittedAndPartialSegments,
  transcribeSavedAudioWithExplicitRoute,
} from '../sharedSpeechEngine.ts';

describe('Civic Recovery, Client 30s Firewall, Durable IndexedDB & Guided Q&A (Tests A-I)', () => {
  beforeEach(async () => {
    await clearAllOfflineData();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('Test A & C: client 30s firewall blocks >30s REST before network call & routes to Batch STT', async () => {
    const fetchSpy = vi.fn(async (url: string) => {
      if (url === '/api/speech/batch') {
        return new Response(
          JSON.stringify({
            jobId: 'job-client-39',
            jobState: 'Completed',
            model: 'saaras:v4',
            mode: 'codemix',
            languageCode: 'unknown',
            transcript: 'Waghodia Road Ward 12 lo water pipe leak avuthundi.',
            detectedLanguage: 'te-IN',
            success: true,
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      if (url === '/api/speech/transcribe') {
        return new Response(
          JSON.stringify({
            transcript: 'Short 10s report in Vadodara',
            languageCode: 'en-IN',
            detectedLanguage: 'en-IN',
            provider: 'sarvam_saaras',
            routeUsed: 'rest',
            success: true,
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      return new Response('{}', { status: 404 });
    });
    vi.stubGlobal('fetch', fetchSpy);

    const blob = new Blob([new Uint8Array([1, 2, 3, 4])], { type: 'audio/webm;codecs=opus' });

    // Direct REST call MUST reject 39s before calling fetch
    const blocked39 = await transcribeAudioWithSarvam({
      blob,
      mimeType: 'audio/webm;codecs=opus',
      durationSec: 39,
      languageCode: 'unknown',
      mode: 'codemix',
      allowCloud: true,
      isOffline: false,
    });
    expect(blocked39.success).toBe(false);
    expect(blocked39.errorCode).toBe('DURATION_EXCEEDS_REST_LIMIT');
    expect(blocked39.retryableWithBatch).toBe(true);
    expect(fetchSpy).toHaveBeenCalledTimes(0);

    // Explicit REST retry on 39s also blocks before fetch
    const explicitRestBlocked = await transcribeSavedAudioWithExplicitRoute({
      blob,
      mimeType: 'audio/webm;codecs=opus',
      durationSec: 39,
      languageModeOrCode: 'auto_codemix',
      forceRoute: 'rest',
      allowCloudSpeech: true,
      isOffline: false,
    });
    expect(explicitRestBlocked.success).toBe(false);
    expect(explicitRestBlocked.errorCode).toBe('DURATION_EXCEEDS_REST_LIMIT');
    expect(fetchSpy).toHaveBeenCalledTimes(0);

    // Duration-aware router sends 39s to /api/speech/batch (never REST)
    const batchResult = await transcribeSavedAudioDurationAware({
      blob,
      mimeType: 'audio/webm;codecs=opus',
      durationSec: 39,
      languageCode: 'unknown',
      mode: 'codemix',
      allowCloud: true,
      isOffline: false,
    });
    expect(batchResult.success).toBe(true);
    expect(batchResult.routeUsed).toBe('batch');
    expect(batchResult.transcript).toContain('Waghodia Road Ward 12');
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    expect(fetchSpy.mock.calls[0]?.[0]).toBe('/api/speech/batch');

    // Duration-aware router sends 10s to /api/speech/transcribe
    const shortResult = await transcribeSavedAudioDurationAware({
      blob,
      mimeType: 'audio/webm;codecs=opus',
      durationSec: 10,
      languageCode: 'en-IN',
      mode: 'transcribe',
      allowCloud: true,
      isOffline: false,
    });
    expect(shortResult.success).toBe(true);
    expect(shortResult.routeUsed).toBe('rest');
    expect(fetchSpy.mock.calls[1]?.[0]).toBe('/api/speech/transcribe');
  });

  it('Tests G, H & I: preserves full audio, partial text & batchJobId across reload and offline retries', async () => {
    const audioBlob = new Blob([new Uint8Array(2048)], { type: 'audio/webm;codecs=opus' });
    await saveCivicAudioSession({
      sessionId: 'AUD-RELOAD-1',
      draftId: 'BS-881122',
      clientRequestId: 'REQ-881122',
      createdAt: '2026-11-30T10:00:00.000Z',
      updatedAt: '2026-11-30T10:00:39.000Z',
      durableState: 'FAILED_RETRYABLE',
      languageMode: 'auto_codemix',
      partialTranscript: 'Near Waghodia Road Ward 12...',
      rawTranscript: 'Near Waghodia Road Ward 12...',
      finalTranscript: '',
      speechProviderUsed: 'sarvam_realtime',
      audioBlob,
      audioMimeType: 'audio/webm;codecs=opus',
      audioDurationSec: 39.2,
      audioByteSize: 2048,
      batchJobId: 'job-pending-42',
      transcriptionError: 'Offline while waiting for Batch job status',
    });

    const restoredList = await listCivicAudioSessions();
    expect(restoredList).toHaveLength(1);
    const restored = await getCivicAudioSession('AUD-RELOAD-1');
    expect(restored?.audioDurationSec).toBeCloseTo(39.2, 1);
    expect(restored?.partialTranscript).toBe('Near Waghodia Road Ward 12...');
    expect(restored?.batchJobId).toBe('job-pending-42');
    expect(restored?.audioBlob?.size).toBe(2048);

    // Offline batch attempt rejects honestly without throwing or wiping audio
    const offlineBatch = await submitSpeechBatchWithSarvam({
      blob: audioBlob,
      mimeType: 'audio/webm;codecs=opus',
      languageCode: 'unknown',
      mode: 'codemix',
      allowCloud: true,
      isOffline: true,
    });
    expect(offlineBatch.success).toBe(false);
    expect(offlineBatch.errorCode).toBe('OFFLINE');
    expect(await getCivicAudioSession('AUD-RELOAD-1')).toBeTruthy();

    await deleteCivicAudioSession('AUD-RELOAD-1');
    expect(await listCivicAudioSessions()).toHaveLength(0);
  });

  it('Multi-segment VAD transcript accumulation preserves early sentences beyond 30s', () => {
    const merged = combineCommittedAndPartialSegments(
      [
        'There is a large pothole near Parul Hospital on Waghodia Road.',
        'It has been overflowing with drain water for four days.',
      ],
      'Ward number 12 PIN 390019.'
    );
    expect(merged).toContain('Parul Hospital on Waghodia Road.');
    expect(merged).toContain('overflowing with drain water');
    expect(merged).toContain('Ward number 12 PIN 390019.');

    const dedupTail = combineCommittedAndPartialSegments(
      ['First sentence done.'],
      'First sentence done.'
    );
    expect(dedupTail).toBe('First sentence done.');
  });

  it('Guided Q&A progresses 1 question at a time, validates 6-digit PINs, checks local duplicates & builds follow-up', () => {
    expect(isValidIndianPincode('')).toBe(true);
    expect(isValidIndianPincode('123')).toBe(false);
    expect(isValidIndianPincode('390019')).toBe(true);
    expect(isCompleteIndianPincode('123')).toBe(false);
    expect(isCompleteIndianPincode('390019')).toBe(true);

    const baseDraft: CivicComplaint = {
      complaint_id: 'BS-Q1',
      category: 'road_pothole',
      description: 'There is a dangerous pothole on Waghodia Road',
      source_language: 'en',
      translated_description: 'There is a dangerous pothole on Waghodia Road',
      location: '',
      landmark: '',
      priority: 'normal',
      safety_confirmed_by_user: false, // Keyword "dangerous" must NOT auto-confirm safety!
      status: 'draft',
      confirmed_by_user: false,
    };

    expect(getNextMissingCivicQuestion(baseDraft)?.field).toBe('safety');

    const withSafety: CivicComplaint = { ...baseDraft, safety_confirmed_by_user: true, priority: 'high' };
    expect(getNextMissingCivicQuestion(withSafety)?.field).toBe('street_landmark');

    const withStreet: CivicComplaint = { ...withSafety, street: 'Waghodia Road', landmark: 'Parul Hospital' };
    expect(getNextMissingCivicQuestion(withStreet)?.field).toBe('pincode');

    const withPin: CivicComplaint = { ...withStreet, pincode: '390019' };
    expect(getNextMissingCivicQuestion(withPin)?.field).toBe('ward');

    const withWard: CivicComplaint = { ...withPin, ward: 'Ward 12' };
    expect(getNextMissingCivicQuestion(withWard)?.field).toBe('map_location');

    const completeDraft: CivicComplaint = { ...withWard, area: 'Waghodia Road' };
    expect(getNextMissingCivicQuestion(completeDraft)).toBeNull();

    // Local-only duplicate check
    const existingOther: CivicComplaint = {
      ...completeDraft,
      complaint_id: 'BS-OLD-1',
      lifecycle_status: 'draft',
    };
    const resolvedOther: CivicComplaint = {
      ...completeDraft,
      complaint_id: 'BS-RESOLVED-2',
      lifecycle_status: 'resolved',
    };
    const dupes = findLocalDuplicateDrafts(completeDraft, [completeDraft, existingOther, resolvedOther]);
    expect(dupes).toHaveLength(1);
    expect(dupes[0].complaint_id).toBe('BS-OLD-1');

    expect(getEvidenceChecklistForCategory('road_pothole')).toHaveLength(2);

    const followUp = buildComplaintFollowUpText({
      ...completeDraft,
      official_acknowledgement_number: 'VMC-2026-9911',
      lifecycle_status: 'acknowledgement_recorded',
    });
    expect(followUp).toContain('VMC-2026-9911');
    expect(followUp).toContain('BS-Q1');
  });
});
