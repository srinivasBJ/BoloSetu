import React, { useState } from 'react';
import {
  Alert02Icon,
  CheckmarkCircle02Icon,
  InformationCircleIcon,
  Mic01Icon,
  VolumeHighIcon,
} from '@hugeicons/core-free-icons';
import type {
  CivicComplaint,
  ComplaintCategory,
  RecordingDurableState,
  VoiceProfileId,
} from '@shared/types.js';
import { Icon } from './ui/Icon.tsx';
import {
  findLocalDuplicateDrafts,
  getNextMissingCivicQuestion,
  isCompleteIndianPincode,
} from '../services/civicDraftStateMachine.ts';
import { getBrowserSpeechRecognitionCtor } from '../services/speechRecognition.ts';
import { speakText } from '../services/tts.ts';
import type { UserPreferences } from '../types/storage.ts';

interface StageItem {
  id: string;
  anchor: string;
  num: string;
  title: string;
  done: boolean;
  active: boolean;
}

interface CivicGuidedDetailsAssistantProps {
  draft: CivicComplaint | null;
  transcript: string;
  durableState: RecordingDurableState;
  savedComplaints: CivicComplaint[];
  prefs: UserPreferences;
  isOffline: boolean;
  sarvamTtsConfigured: boolean;
  onPatchDraft: (patch: Partial<CivicComplaint>) => void;
  onOpenExistingDraft: (complaint: CivicComplaint) => void;
  onRequestGps: () => void;
}

export const CivicStageTracker: React.FC<{
  draft: CivicComplaint | null;
  transcript: string;
  hasAudioSession: boolean;
}> = ({ draft, transcript, hasAudioSession }) => {
  const step1Done = Boolean(transcript.trim() || hasAudioSession || draft);
  const step2Done = Boolean(
    draft &&
      draft.description.trim() &&
      draft.safety_confirmed_by_user &&
      (draft.street?.trim() || draft.area?.trim() || draft.ward?.trim())
  );
  const step3Done = Boolean(draft && ((draft.photos?.length ?? 0) > 0 || draft.gps || draft.evidence_notes?.trim()));
  const step4Done = Boolean(draft?.confirmed_by_user);

  const stages: StageItem[] = [
    {
      id: 's1',
      anchor: '#civic-stage-1',
      num: '1',
      title: 'Describe Issue',
      done: step1Done,
      active: !step1Done,
    },
    {
      id: 's2',
      anchor: '#civic-stage-2',
      num: '2',
      title: 'Complete Details',
      done: step2Done,
      active: step1Done && !step2Done,
    },
    {
      id: 's3',
      anchor: '#civic-stage-3',
      num: '3',
      title: 'Add Evidence',
      done: step3Done,
      active: step2Done && !step3Done,
    },
    {
      id: 's4',
      anchor: '#civic-stage-4',
      num: '4',
      title: 'Review & Send',
      done: step4Done,
      active: step2Done && !step4Done,
    },
  ];

  return (
    <nav aria-label="Civic Reporting Stages" className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-3 border-t border-ink/15">
      {stages.map((st) => (
        <a
          key={st.id}
          href={st.anchor}
          className={`flex items-center gap-2 rounded-xl border-[1.5px] px-3 py-2 text-xs transition ${
            st.done
              ? 'border-accent-teal bg-[#E6F4F0] text-[#0B534B]'
              : st.active
                ? 'border-ink bg-lavender text-ink shadow-crisp-sm'
                : 'border-ink/30 bg-surface text-ink-muted hover:bg-paper'
          }`}
        >
          <span
            className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full font-mono text-[10px] font-bold ${
              st.done ? 'bg-accent-teal text-white' : 'border border-ink/50 bg-paper text-ink'
            }`}
          >
            {st.done ? '✓' : st.num}
          </span>
          <span className="font-semibold truncate">{st.title}</span>
        </a>
      ))}
    </nav>
  );
};

export const CivicGuidedDetailsAssistant: React.FC<CivicGuidedDetailsAssistantProps> = ({
  draft,
  savedComplaints,
  prefs,
  isOffline,
  sarvamTtsConfigured,
  onPatchDraft,
  onOpenExistingDraft,
  onRequestGps,
}) => {
  const [answerText, setAnswerText] = useState<string>('');
  const [dismissedDuplicates, setDismissedDuplicates] = useState<boolean>(false);
  const [listeningAnswer, setListeningAnswer] = useState<boolean>(false);
  const [questionStatus, setQuestionStatus] = useState<string | null>(null);
  const [skippedFields, setSkippedFields] = useState<Record<string, boolean>>({});

  if (!draft) return null;

  const duplicates = dismissedDuplicates
    ? []
    : findLocalDuplicateDrafts(draft, savedComplaints);

  const nextQuestionRaw = getNextMissingCivicQuestion(draft);
  const nextQuestion =
    nextQuestionRaw && !skippedFields[nextQuestionRaw.field] ? nextQuestionRaw : null;

  const handleReadQuestionAloud = async () => {
    if (!nextQuestion) return;
    setQuestionStatus('Speaking prompt...');
    const res = await speakText(nextQuestion.promptEn, 'en-IN', {
      allowCloudTts: prefs.allowCloudTts,
      sarvamTtsConfigured,
      isOffline,
      preferredProvider: prefs.ttsProvider,
      voiceProfile: (prefs.voiceProfile ?? 'reference_v3') as VoiceProfileId,
      speaker: prefs.voiceSpeaker,
      pace: prefs.voicePace ?? 0.92,
    });
    setQuestionStatus(res.message);
  };

  const handleSpeakShortAnswer = () => {
    const Ctor = getBrowserSpeechRecognitionCtor();
    if (!Ctor) {
      setQuestionStatus(
        'Quick browser voice dictation unavailable here — type your answer or record in Panel 1.'
      );
      return;
    }
    try {
      const rec = new Ctor();
      rec.lang = 'en-IN';
      rec.interimResults = false;
      setListeningAnswer(true);
      setQuestionStatus('Listening for short answer...');
      rec.onresult = (ev) => {
        const spoken = ev.results?.[0]?.[0]?.transcript?.trim() ?? '';
        if (spoken) {
          setAnswerText(spoken);
          setQuestionStatus('Captured spoken answer — review and click Apply.');
        }
        setListeningAnswer(false);
      };
      rec.onerror = () => {
        setListeningAnswer(false);
        setQuestionStatus('Could not capture browser dictation — please type your answer.');
      };
      rec.onend = () => setListeningAnswer(false);
      rec.start();
    } catch {
      setListeningAnswer(false);
    }
  };

  const applyAnswer = () => {
    if (!nextQuestion) return;
    const clean = answerText.trim();
    if (nextQuestion.field === 'pincode') {
      if (!isCompleteIndianPincode(clean)) {
        setQuestionStatus('PIN code must be exactly 6 digits (e.g., 390019).');
        return;
      }
      onPatchDraft({ pincode: clean });
    } else if (nextQuestion.field === 'street_landmark') {
      if (!clean) return;
      onPatchDraft({
        street: draft.street || clean,
        landmark: draft.landmark && draft.landmark !== 'Not specified' ? draft.landmark : clean,
      });
    } else if (nextQuestion.field === 'ward') {
      if (!clean) return;
      if (/taluka|gam|village/i.test(clean)) {
        onPatchDraft({ taluka: clean });
      } else {
        onPatchDraft({ ward: clean });
      }
    } else if (nextQuestion.field === 'map_location') {
      if (!clean) return;
      onPatchDraft({ area: clean });
    }
    setAnswerText('');
    setQuestionStatus(null);
  };

  return (
    <div className="space-y-3">
      {/* Local-Only Duplicate Draft Warning */}
      {duplicates.length > 0 && (
        <div
          role="region"
          aria-label="Possible Duplicate Local Drafts"
          className="rounded-xl border-[1.5px] border-amber-700 bg-amber-50 p-3.5 text-xs space-y-2"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 font-bold text-amber-950">
              <Icon icon={Alert02Icon} className="h-4 w-4 text-amber-700" />
              Similar Saved Local Draft Found ({duplicates.length})
            </div>
            <button
              type="button"
              onClick={() => setDismissedDuplicates(true)}
              className="font-mono text-[10px] underline text-amber-900"
            >
              Continue as Separate Issue
            </button>
          </div>
          <p className="text-[11px] text-amber-900">
            Checked only against drafts stored locally on this device (does <strong>not</strong> query municipal servers):
          </p>
          <div className="space-y-1.5">
            {duplicates.slice(0, 2).map((dup) => (
              <div
                key={dup.complaint_id}
                className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-700/40 bg-white px-2.5 py-1.5"
              >
                <span className="text-[11px] text-ink truncate max-w-[360px]">
                  <strong className="font-mono">{dup.complaint_id}</strong> —{' '}
                  {dup.street || dup.area || dup.location} ({dup.category.replace(/_/g, ' ')})
                </span>
                <button
                  type="button"
                  onClick={() => onOpenExistingDraft(dup)}
                  className="rounded-full border border-ink bg-lavender px-2.5 py-0.5 font-mono text-[10px] font-semibold text-ink hover:bg-paper"
                >
                  Open Existing Draft
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* One-Question-At-A-Time Guided Assistant */}
      {nextQuestion ? (
        <div className="rounded-xl border-[1.5px] border-ink bg-lavender/45 p-3.5 text-xs space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 font-mono text-[10px] font-bold uppercase tracking-wider text-accent-royal">
              <Icon icon={InformationCircleIcon} className="h-3.5 w-3.5" />
              Guided Detail Check (1 Question at a Time)
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleReadQuestionAloud}
                className="inline-flex items-center gap-1 rounded-full border border-ink/50 bg-paper px-2.5 py-0.5 font-mono text-[10px] font-semibold text-ink hover:bg-surface"
              >
                <Icon icon={VolumeHighIcon} className="h-3 w-3 text-accent-royal" />
                Read Question Aloud
              </button>
              <button
                type="button"
                onClick={() => setSkippedFields((prev) => ({ ...prev, [nextQuestion.field]: true }))}
                className="font-mono text-[10px] underline text-ink-muted hover:text-ink"
              >
                Skip for now
              </button>
            </div>
          </div>

          <p className="font-semibold text-ink text-xs">{nextQuestion.promptEn}</p>

          {nextQuestion.inputKind === 'safety_choice' && (
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() =>
                  onPatchDraft({
                    priority: draft.priority === 'urgent' ? 'normal' : draft.priority,
                    safety_confirmed_by_user: true,
                    safety_implications: 'User confirmed no immediate physical emergency risk.',
                  })
                }
                className="csss-pill bg-surface px-3 py-1.5 font-semibold text-ink hover:bg-paper"
              >
                No — Normal / Moderate Issue
              </button>
              <button
                type="button"
                onClick={() =>
                  onPatchDraft({
                    priority: 'high',
                    safety_confirmed_by_user: true,
                    safety_implications: 'User confirmed traffic / pedestrian safety hazard.',
                  })
                }
                className="csss-pill bg-amber-100 border-amber-700 px-3 py-1.5 font-semibold text-amber-950 hover:bg-amber-200"
              >
                Yes — Safety Hazard (High Priority)
              </button>
              <button
                type="button"
                onClick={() =>
                  onPatchDraft({
                    priority: 'urgent',
                    safety_confirmed_by_user: true,
                    safety_implications: 'User explicitly confirmed immediate physical danger.',
                  })
                }
                className="csss-pill bg-[#FDECEC] border-accent-saffron px-3 py-1.5 font-semibold text-[#991B1B] hover:opacity-90"
              >
                Urgent — Immediate Danger
              </button>
            </div>
          )}

          {(nextQuestion.inputKind === 'text' || nextQuestion.inputKind === 'pincode') && (
            <div className="flex flex-wrap gap-2 items-center">
              <input
                type="text"
                inputMode={nextQuestion.inputKind === 'pincode' ? 'numeric' : 'text'}
                value={answerText}
                onChange={(e) => setAnswerText(e.target.value)}
                placeholder={nextQuestion.placeholder}
                aria-label={nextQuestion.promptEn}
                className="flex-1 min-w-[180px] rounded-xl border border-ink/60 bg-surface px-3 py-1.5 text-xs text-ink focus:border-accent-royal focus:outline-none"
              />
              {nextQuestion.inputKind === 'text' && (
                <button
                  type="button"
                  onClick={handleSpeakShortAnswer}
                  disabled={listeningAnswer}
                  className="inline-flex items-center gap-1 rounded-full border border-ink/50 bg-paper px-2.5 py-1.5 font-mono text-[10px] font-semibold text-ink hover:bg-surface"
                >
                  <Icon icon={Mic01Icon} className="h-3 w-3 text-accent-saffron" />
                  {listeningAnswer ? 'Listening...' : 'Speak Answer'}
                </button>
              )}
              <button
                type="button"
                onClick={applyAnswer}
                className="csss-pill bg-accent-teal px-3.5 py-1.5 font-semibold text-white hover:bg-accent-tealHover"
              >
                Apply Answer
              </button>
            </div>
          )}

          {nextQuestion.inputKind === 'map_confirm' && (
            <div className="flex flex-wrap gap-2 items-center">
              <button
                type="button"
                onClick={onRequestGps}
                className="csss-pill bg-ink px-3.5 py-1.5 font-semibold text-cream hover:opacity-90"
              >
                Capture Browser GPS
              </button>
              <input
                type="text"
                value={answerText}
                onChange={(e) => setAnswerText(e.target.value)}
                placeholder={nextQuestion.placeholder}
                className="flex-1 min-w-[160px] rounded-xl border border-ink/60 bg-surface px-3 py-1.5 text-xs text-ink"
              />
              <button
                type="button"
                onClick={applyAnswer}
                className="csss-pill bg-accent-teal px-3.5 py-1.5 font-semibold text-white"
              >
                Save Area
              </button>
            </div>
          )}

          {nextQuestion.inputKind === 'category' && (
            <div className="flex flex-wrap gap-2">
              {(
                [
                  ['road_pothole', 'Road / Pothole'],
                  ['water_leakage', 'Water Leakage'],
                  ['broken_streetlight', 'Streetlight'],
                  ['garbage_collection', 'Garbage'],
                  ['drainage_blockage', 'Drainage'],
                ] as Array<[ComplaintCategory, string]>
              ).map(([val, label]) => (
                <button
                  key={val}
                  type="button"
                  onClick={() => onPatchDraft({ category: val })}
                  className="csss-pill bg-surface px-3 py-1 font-semibold text-ink hover:bg-paper"
                >
                  {label}
                </button>
              ))}
            </div>
          )}

          {questionStatus && (
            <p role="status" aria-live="polite" className="text-[11px] text-ink-muted">
              {questionStatus}
            </p>
          )}
        </div>
      ) : (
        <div className="flex items-center gap-2 rounded-xl border border-accent-teal/50 bg-[#E6F4F0] px-3 py-2 text-[11px] text-[#0B534B]">
          <Icon icon={CheckmarkCircle02Icon} className="h-4 w-4 shrink-0 text-accent-teal" />
          <span>
            Key safety, location &amp; PIN details checked — verify fields below and add evidence in Stage 3.
          </span>
        </div>
      )}
    </div>
  );
};
