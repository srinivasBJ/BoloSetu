# BoloSetu — Submission & Engineering Verification Checklist

## Brand Identity & Unified Voice Architecture
- [x] Official standalone **BoloSetu** (`Speak in your language. Hear it in theirs.`) web repository organized with `LICENSE` (Apache-2.0) and `NOTICE` preserving upstream Whistral attribution while removing legacy macOS Xcode/Swift/Cask files cleanly.
- [x] Studied reference voice implementation and implemented `shared/voiceRegistry.ts` + `server/src/providers/voiceProvider.ts` (`UnifiedVoiceProvider`) supporting **BoloSetu Classic (`bulbul:v3`, Priya/Kavitha/Pooja/Aditya @ 0.92×)** alongside **Sarvam Bulbul v4 Flash (`bulbul:v4-flash`)**.
- [x] Verified language-authentic synthesis across `te-IN`, `hi-IN`, `gu-IN`, and `en-IN` (explicitly rejecting English persona substitution for Indic languages).

## Part A — Shared Voice Bridge
- [x] Person A / Person B pre-speech toggle removed; single shared interface with paired languages (`bridgeLangA <-> bridgeLangB`).
- [x] One shared microphone control with live 16 kHz PCM WebSocket streaming (`saaras:v4` `auto` LID + `transcribe`/`codemix`).
- [x] `stopRecording()` awaits `MediaRecorder.onstop` so original `audioBlob` is preserved on every realtime turn.
- [x] Per-turn **`Listen in`** selector (`Original audio`, `Original spoken language`, `Hindi`, `Telugu`, `Gujarati`, `English`) always translates from `originalTranscript`, generates/plays target audio cleanly, and persists variants independently in IndexedDB & backup JSON.
- [x] Voice Bridge strictly defaults to **`Two-Way Interpreter`** (`bridgeOrchestratorMode: 'interpreter'`).
- [x] Low-confidence / code-mixed inline transcript and intended-language correction control implemented.

## Parts B–H — Civic Issue Reporting & Vadodara Integration
- [x] Renamed workflow to **Civic Issue Reporting** with voice/text intake, corrected transcript, English & Gujarati versions, category, severity, incident date/time, street, landmark, area, ward, city, taluka, PIN, explicit-permission GPS, map link, optional contact, and multi-photo preview & removal.
- [x] Jurisdiction-aware `shared/authorityResolver.ts` + `POST /api/civic/resolve-authority` verified across VMC urban wards, Nagarpalika, Gram Panchayat, District Panchayat, Gujarat R&B (`GujMarg`), and NHAI (`1033`).
- [x] Ambiguous *"Waghodia, Vadodara"* disambiguates *Waghodia Road* (VMC) vs *Waghodia Taluka* (Gram/District Panchayat / R&B); refuses blind PIN-only routing; zero invented officers/contractors/emails; zero MLA routing; Gujarat SWAGAT isolated as escalation option only.
- [x] Explicit user confirmation gate before generating **Complaint PDF**, **Evidence Package (.zip)**, **RFC822 `.eml` with photo attachments**, copyable texts, WhatsApp handoff (`+91 99131 66666`), honest `mailto:`, and guided official VMC portal checklist (`https://register.dial24hrs.in/RegisterComplaint.aspx`, `https://vmc.gov.in/ViewContacts.aspx`).
- [x] 8-state complaint lifecycle tracker (`draft` → `ready_to_submit` → `portal_opened` → `submitted_user_confirmed` → `acknowledgement_recorded` → `under_review` → `resolved` → `reopened`) with manual acknowledgement ID persistence.

## Civic Reliability, >30s Batch Speech, Durable Recovery & Smart Settings
- [x] Consolidated Voice Bridge and Civic Help onto `client/src/services/sharedSpeechEngine.ts` + `shared/speechPolicy.ts` (`<=30s` REST vs `>30s` Batch STT `/api/speech/batch`).
- [x] Enforced 30s synchronous REST firewall on both client and server (`DURATION_EXCEEDS_REST_LIMIT`) before external fetch calls; implemented `SarvamBatchSpeechProvider` (`/speech-to-text/job/v1`) with S3/Azure presigned upload + polling + `clientRequestId` deduplication.
- [x] Added 6 Civic speech modes defaulting to **`auto_codemix`** (`saaras:v4` `mode=codemix`, `language_code=auto/unknown`); verified Hindi-English, Telugu-English, and Gujarati-English code-mixed speech live.
- [x] Implemented durable IndexedDB v2 `civic_audio_sessions` saving full audio + partials BEFORE STT, preserving recordings on reload/offline/auth failures, and enabling non-destructive retry.
- [x] Upgraded Civic Help to 4 guided stages (`Describe Issue` → `Complete Details` → `Add Evidence` → `Review & Send`), one-question-at-a-time voice/text Q&A (explicit safety priority, 6-digit PIN validation), category evidence checklists, camera/photo captions, manual GPS adjustment, local duplicate draft warning, **`Read Back My Complaint`**, and **Complaint Follow-up Assistant**.
- [x] Upgraded Settings Diagnostics (`POST /api/diagnostics/probe` + `ProviderDiagnosticsDashboard.tsx`) with live `[Run All Diagnostics]`, `[Check Connection]`, `[Reconnect WS]`, Hindi/Telugu/Gujarati/English voice tests, honest stateless HTTP wording (`"Last connection test passed"`), and input microphone device selector + live level test.

## Build, Tests, Docker & Deliverables
- [x] `npm run typecheck` (client + server) passes with 0 errors.
- [x] `npx vitest run` (16 files, 74 tests) passes cleanly.
- [x] `npm run build` & `npm run test:smoke` pass cleanly.
- [x] Containerized runtime verified via `docker compose up -d --build` at `http://localhost:3000` without leaking `SARVAM_API_KEY`.
- [x] Live Sarvam Batch `39s` + code-mix tests and headless Chrome Desktop (`1366x900`) + Mobile (`390x844`) E2E passed with `0` console/page errors and `0` horizontal overflow (synthesized audio / fake media device used for browser automation; physical street microphone testing remains manual).
- [x] Pitch deck located at `submission/BoloSetu-Pitch-Deck.pdf`.
- [x] Standalone BoloSetu snapshot committed preserving Apache-2.0 `LICENSE` and `NOTICE` upstream attribution (`backup/pre-cleanup-e0c7a8a` archived locally).
