# BoloSetu — System Architecture & Pipelines

## 1. Unified Multilingual Voice Provider Architecture

BoloSetu routes Voice Bridge playback, Civic Issue Reporting speech previews (`Listen (Gujarati)` / `Listen (English)`), and Settings audition checks through one unified contract:

* **Central Multilingual Registry (`shared/voiceRegistry.ts`)**: Maps `te-IN`, `hi-IN`, `gu-IN`, and `en-IN` across two selectable voice profiles:
  * **`reference_v3` (BoloSetu Classic)**: Sarvam `bulbul:v3` @ `0.92×` pace (`22050 Hz`, preprocessing enabled) using `kavitha` (`te-IN`), `priya` (`hi-IN`), `pooja` (`gu-IN`), and `aditya` (`en-IN`). Preserves the conversational clarity observed in the reference repository cleanly via Sarvam's documented API without copying unlicensed assets.
  * **`sarvam_v4_flash` (Bulbul v4 Flash Personas)**: Low-latency `bulbul:v4-flash` language-locked personas (`pooja_te_conversation`, `kavya_hi_conversational`, `pooja_gu_conversational`, `simran_en_customer`).
* **Server Interface (`server/src/providers/voiceProvider.ts`)**: `UnifiedVoiceProvider` delegates synthesis to `SarvamTtsProvider`, rejecting cross-language persona mismatches (never speaking Hindi/Telugu/Gujarati with an English persona) and caching session audio clips smoothly on the client (`client/src/services/tts.ts`).

## 2. Voice Bridge Pipeline (Part A)

BoloSetu runs a single shared conversation workspace designed around **one Tap to Speak control**:

1. **Browser Audio Capture (`client/src/hooks/useAudioRecorder.ts`)**:
   - Captures mono audio at native sample rate and resamples phase-continuously via `/public/pcm-worklet-processor.js` into 16 kHz `linear16` frames.
   - Simultaneously records compressed browser audio (`MediaRecorder`) and returns a resolved `Promise<RecordedAudio | null>` from `stopRecording()` so WebSocket finalization always persists a non-zero `audioBlob`.
2. **Realtime Speech Proxy (`server/src/providers/sarvamRealtimeSttProxy.ts`)**:
   - Proxies `/ws/speech` over WebSocket to Sarvam Saaras v4 (`/speech-to-text-realtime/ws`) with `language_code=auto` and configurable `mode=transcribe|codemix`.
   - Emits `transcript.partial` and `transcript.final` (including `detectedLanguage` and `languageProbability`) without exposing `SARVAM_API_KEY`.
3. **Direction & Immutable Variant Engine (`client/src/services/voiceBridgeWorkflow.ts`)**:
   - `resolveAutoDirectionForPair()` infers spoken vs paired target language dynamically (`langA <-> langB`) using ASR LID + script heuristics (`detectLanguageWithMix`), eliminating manual Person A / Person B toggling.
   - `translateOriginalToVariant()` powers per-card **`Listen in`** switching (`original_audio`, `original_language`, `hi`, `te`, `gu`, `en`), translating strictly from `record.originalTranscript` and persisting every text + Bulbul TTS audio variant independently in `ConversationRecord.variants` (IndexedDB + JSON export/import backup).
   - Voice Bridge defaults strictly to `bridgeOrchestratorMode: 'interpreter'`.

## 3. Shared Speech Engine, Batch STT & Guided Civic Workflow

1. **Shared Speech Engine & 30s Firewall (`shared/speechPolicy.ts`, `client/src/services/sharedSpeechEngine.ts`)**:
   - Voice Bridge and Civic Issue Reporting share the same `useAudioRecorder` (`AudioWorklet` 16 kHz PCM + `MediaRecorder` blob) and multi-segment VAD accumulator (`combineCommittedAndPartialSegments`) without 30-second forced cutoffs.
   - Civic Help defaults to **`auto_codemix`** (`saaras:v4`, `mode: 'codemix'`, `language_code: 'auto'/'unknown'`) with 6 language options (`Auto + Code-Mix`, `Auto Native`, `Telugu`, `Hindi`, `Gujarati`, `English`).
   - Recordings `<=30s` use synchronous REST fallback (`POST /api/speech/transcribe`); recordings **`>30s` are hard-blocked from REST** on both client and server (`DURATION_EXCEEDS_REST_LIMIT`) and routed via **`SarvamBatchSpeechProvider`** (`POST /api/speech/batch` → presigned AWS S3/Azure BlockBlob upload → start → poll `GET /api/speech/batch/:jobId` with idempotent `clientRequestId`).
2. **Durable IndexedDB Recovery & Guided Intake (`client/src/services/indexedDb.ts`, `client/src/services/civicDraftStateMachine.ts`)**:
   - `BoloSetu` (`bolsetu-db` v2 `civic_audio_sessions`) saves captured audio blobs and partial transcripts *before* STT runs so failures, offline states, or page reloads preserve playable audio and enable non-destructive **Retry Transcription** (plus automatic Batch job polling resume).
   - **4 Guided Stages**:
     - *Stage 1 (`Describe Issue`)*: Shared recorder, raw transcript preservation, editable transcript.
     - *Stage 2 (`Complete Details`)*: `CivicGuidedDetailsAssistant` surfaces one missing detail at a time (`Safety Priority` — never auto-inferred from keywords; `Street & Landmark`; `6-digit PIN` with after-interaction validation; `Ward / Taluka`; `GPS / Area`; `Category`), plus local-only duplicate draft checks (`findLocalDuplicateDrafts`) and District/State fields.
     - *Stage 3 (`Add Evidence`)*: Category evidence checklist, multi-photo upload + camera capture (`capture="environment"`), editable per-photo captions, `evidence_notes`, manual GPS lat/lon adjustment, and local voice audio playback reference.
     - *Stage 4 (`Review & Send`)*: `CivicFollowUpCard` (`Read Back My Complaint`, pre-submission summary strip, follow-up message builder), high-DPI PDF/ZIP/RFC822 `.eml`, WhatsApp/honest `mailto:`, guided VMC portal handoff, and 8-state manual lifecycle tracker.
3. **Interactive Provider Diagnostics (`server/src/providers/providerDiagnosticsRunner.ts`)**:
   - `POST /api/diagnostics/probe` verifies Realtime WS (`session.begin` handshake + code `1000` close), Batch/REST STT auth/sample, Mayura translation, Bulbul TTS across `hi-IN` / `te-IN` / `gu-IN` / `en-IN`, and Sarvam 105B Orchestrator without exposing `SARVAM_API_KEY`. Stateless HTTP endpoints report `"Last connection test passed"` with timestamps and clear remediation errors.

## 4. Verification Boundaries

- Automated unit & API tests (`npx vitest run`) cover shared speech policy, client/server `>30s` REST blocking, mocked Batch STT S3/Azure workflows, IndexedDB v2 recovery, guided Q&A/PIN validation, and diagnostic probe error handling.
- Live integration + headless Chrome E2E (`verify-civic-diagnostics-live.mjs`) tested real Sarvam REST (`11.6s`), `>30s` REST firewall (`39s`), Batch STT (`39.0s` WAV + Hindi/Telugu/Gujarati code-mix clips), interactive diagnostics, reload recovery (`bolsetu-db`), PIN validation, evidence upload, VMC handoff, and `390x844` mobile layout using synthesized Bulbul speech WAVs and Chrome's fake media stream device; live street/hardware microphone acoustic quality requires manual interactive verification.

## 5. Standalone Web Foundation & Attribution

This repository holds the standalone BoloSetu React/TypeScript/Express/Sarvam web application (`client/`, `server/`, `shared/`), originating from the Apache-2.0 **Whistral** repository (see [`LICENSE`](../LICENSE) and [`NOTICE`](../NOTICE)). Native macOS Swift/Xcode artifacts were removed during standalone cleanup.
