import React, { useState } from 'react';
import {
  CheckmarkCircle02Icon,
  ClipboardIcon,
  VolumeHighIcon,
} from '@hugeicons/core-free-icons';
import { getLanguageConfig } from '@shared/languages.js';
import type { CivicComplaint, VoiceProfileId } from '@shared/types.js';
import { Icon } from './ui/Icon.tsx';
import { buildComplaintFollowUpText } from '../services/civicDraftStateMachine.ts';
import type { ComplaintSummaryPackage } from '../services/submissionPackage.ts';
import { speakText } from '../services/tts.ts';
import type { UserPreferences } from '../types/storage.ts';

interface CivicFollowUpCardProps {
  draft: CivicComplaint;
  summaryPkg: ComplaintSummaryPackage;
  prefs: UserPreferences;
  isOffline: boolean;
  sarvamTtsConfigured: boolean;
  onStatusNote: (msg: string) => void;
}

export const CivicFollowUpCard: React.FC<CivicFollowUpCardProps> = ({
  draft,
  summaryPkg,
  prefs,
  isOffline,
  sarvamTtsConfigured,
  onStatusNote,
}) => {
  const [readBackBusy, setReadBackBusy] = useState<boolean>(false);
  const [readBackStatus, setReadBackStatus] = useState<string | null>(null);

  const handleReadBackComplaint = async () => {
    setReadBackBusy(true);
    setReadBackStatus('Preparing spoken summary...');
    try {
      const targetLang = prefs.preferredLanguage || draft.source_language || 'en';
      const cfg = getLanguageConfig(targetLang);
      const bcp47 = cfg?.bcp47 ?? 'en-IN';
      const summarySentence =
        targetLang === 'gu'
          ? `ફરિયાદ નંબર ${draft.complaint_id}. ${summaryPkg.authorityName}. ${
              draft.official_language_description || draft.translated_description || draft.description
            }. સ્થળ: ${draft.street || ''} ${draft.area || ''} ${draft.ward || ''} ${draft.pincode || ''}.`
          : `Complaint ${draft.complaint_id} prepared for ${summaryPkg.authorityName}. Issue category: ${draft.category.replace(
              /_/g,
              ' '
            )}. Location: ${draft.street || ''} ${draft.area || ''} ${draft.ward || ''} ${
              draft.pincode ? `PIN ${draft.pincode}` : ''
            }. Description: ${draft.translated_description || draft.description}.`;

      const res = await speakText(summarySentence, bcp47, {
        allowCloudTts: prefs.allowCloudTts,
        sarvamTtsConfigured,
        isOffline,
        preferredProvider: prefs.ttsProvider,
        voiceProfile: (prefs.voiceProfile ?? 'reference_v3') as VoiceProfileId,
        speaker: prefs.voiceSpeaker,
        pace: prefs.voicePace ?? 0.92,
      });
      setReadBackStatus(res.message);
      onStatusNote(res.message);
    } finally {
      setReadBackBusy(false);
    }
  };

  const showFollowUp =
    draft.lifecycle_status === 'portal_opened' ||
    draft.lifecycle_status === 'submitted_user_confirmed' ||
    draft.lifecycle_status === 'acknowledgement_recorded' ||
    draft.lifecycle_status === 'under_review' ||
    draft.lifecycle_status === 'reopened';

  const followUpText = showFollowUp ? buildComplaintFollowUpText(draft) : '';

  return (
    <div className="space-y-4">
      {/* Explicit Pre-Submission Summary + Read Back My Complaint */}
      <div className="csss-frame p-4 sm:p-5 space-y-3 text-xs">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-bold text-ink">
              Pre-Submission Review Summary &amp; Spoken Confirmation
            </h3>
            <p className="text-[11px] text-ink-muted">
              Verify every fact below before downloading your package or opening the official portal.
            </p>
          </div>
          <button
            type="button"
            disabled={readBackBusy}
            onClick={handleReadBackComplaint}
            className="csss-pill inline-flex items-center gap-1.5 bg-ink px-4 py-2 font-semibold text-cream hover:opacity-90 disabled:opacity-50"
          >
            <Icon icon={VolumeHighIcon} className="h-3.5 w-3.5" />
            {readBackBusy ? 'Reading aloud...' : 'Read Back My Complaint'}
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5 text-[11px]">
          <div className="rounded-xl border border-ink/25 bg-paper p-2.5">
            <div className="font-mono text-[10px] uppercase text-ink-subtle">Recipient Authority</div>
            <div className="font-semibold text-ink">{summaryPkg.authorityName}</div>
            {summaryPkg.officialEmail && (
              <div className="font-mono text-[10px] text-ink-muted">{summaryPkg.officialEmail}</div>
            )}
          </div>
          <div className="rounded-xl border border-ink/25 bg-paper p-2.5">
            <div className="font-mono text-[10px] uppercase text-ink-subtle">Subject &amp; Priority</div>
            <div className="font-semibold text-ink line-clamp-2">{summaryPkg.subject}</div>
            <div className="font-mono text-[10px] text-ink-muted">
              Priority: {draft.priority.toUpperCase()}{' '}
              {draft.safety_confirmed_by_user ? '(Safety confirmed)' : '(Safety unconfirmed)'}
            </div>
          </div>
          <div className="rounded-xl border border-ink/25 bg-paper p-2.5">
            <div className="font-mono text-[10px] uppercase text-ink-subtle">Address &amp; PIN</div>
            <div className="font-semibold text-ink">
              {[draft.street, draft.area, draft.ward, draft.city].filter(Boolean).join(', ') ||
                draft.location}
            </div>
            <div className="font-mono text-[10px] text-ink-muted">
              PIN: {draft.pincode || 'Not entered'} · {draft.gps ? 'GPS attached' : 'No GPS pin'}
            </div>
          </div>
          <div className="rounded-xl border border-ink/25 bg-paper p-2.5">
            <div className="font-mono text-[10px] uppercase text-ink-subtle">Evidence &amp; Submission</div>
            <div className="font-semibold text-ink">
              {(draft.photos?.length ?? 0)} Photo{(draft.photos?.length ?? 0) === 1 ? '' : 's'}{' '}
              {draft.audio_duration_sec ? `· ${draft.audio_duration_sec.toFixed(0)}s Local Audio` : ''}
            </div>
            <div className="font-mono text-[10px] text-[#991B1B]">
              Manual official submission required
            </div>
          </div>
        </div>

        {readBackStatus && (
          <div role="status" aria-live="polite" className="flex items-center gap-1.5 text-[11px] text-[#0B534B]">
            <Icon icon={CheckmarkCircle02Icon} className="h-3.5 w-3.5 shrink-0 text-accent-teal" />
            <span>{readBackStatus}</span>
          </div>
        )}
      </div>

      {/* Complaint Follow-up Assistant */}
      {showFollowUp && (
        <div className="csss-frame p-4 sm:p-5 space-y-3 text-xs border-accent-royal">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-bold text-ink">Complaint Follow-up Assistant</h3>
              <p className="text-[11px] text-ink-muted">
                Prepare a polite status inquiry referencing your docket/acknowledgement number or local ID.
              </p>
            </div>
            <button
              type="button"
              onClick={async () => {
                try {
                  await navigator.clipboard.writeText(followUpText);
                  onStatusNote('Copied complaint follow-up draft to clipboard.');
                } catch {
                  onStatusNote('Select and copy the follow-up message manually.');
                }
              }}
              className="csss-pill inline-flex items-center gap-1.5 bg-surface px-3.5 py-1.5 font-semibold text-ink hover:bg-lavender"
            >
              <Icon icon={ClipboardIcon} className="h-3.5 w-3.5" />
              Copy Follow-up Message
            </button>
          </div>
          <pre className="rounded-xl border border-ink/25 bg-paper p-3 whitespace-pre-wrap break-words [overflow-wrap:anywhere] max-w-full min-w-0 font-sans text-xs text-ink">
            {followUpText}
          </pre>
        </div>
      )}
    </div>
  );
};
