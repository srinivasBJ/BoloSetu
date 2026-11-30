# BoloSetu

**Speak in your language. Hear it in theirs.**

A standalone, local-first multilingual speech interpreter and guided civic issue reporting web application built upon the **Whistral** open-source Apache-2.0 repository.

BoloSetu pairs an editorial `#FDFCF2` cream and `#DCDAED` periwinkle-lavender interface with Sarvam AI's speech, translation, and voice APIs — plus deterministic local fallbacks — so citizens, frontline desks, and municipal outreach workers can communicate across languages and prepare verifiable civic issue dossiers without losing audio or fabricating municipal submissions.

---

## 1. Product Overview

BoloSetu brings together two core capabilities backed by a unified multilingual voice architecture and live backend diagnostics:

1. **Voice Bridge (Shared One-Tap Interpreter)** — A single chronological conversation workspace with automatic language identification, immutable preservation of original spoken audio and transcripts, inline transcript/language correction for code-mixed speech, and independent multi-language **`"Listen in"`** playback variants stored in IndexedDB.
2. **Guided Civic Issue Reporting (Vadodara & Gujarat Directory)** — A four-stage workflow (**1. Describe Issue → 2. Complete Details → 3. Add Evidence → 4. Review & Send**) supporting recordings longer than 30 seconds via asynchronous Batch STT, code-mixed speech (`saaras:v4` `codemix`), durable IndexedDB v2 audio/draft recovery, jurisdiction-aware Vadodara/Gujarat authority resolution, evidence packaging (**PDF**, **ZIP**, **RFC822 `.eml`**), guided official portal handoff, and an 8-state citizen complaint tracker.
3. **Interactive Provider Diagnostics & Unified Voice Engine** — Settings provides real backend probes (`POST /api/diagnostics/probe`) across Realtime WebSocket handshakes, stateless REST/Batch STT, translation, Bulbul TTS voice testing across all four languages, conversational routing, and microphone device testing.

---

## 2. Problem Statement

Field deployments across multilingual cities face four recurring breakdowns:

- **Turn Friction & Overwritten Speech:** Traditional "Person A / Person B" split translators interrupt face-to-face dialogue and discard or overwrite original speaker recordings when switching languages.
- **30-Second Speech Cutoff Failures:** Synchronous STT REST APIs reject recordings over 30 seconds, causing citizens describing detailed neighborhood problems to lose both spoken audio and partial transcripts.
- **Blind PIN-Only Municipal Routing:** Guessing civic authorities from postal PIN codes alone conflates urban municipal roads (e.g., *Waghodia Road* under Vadodara Municipal Corporation) with peri-urban or rural taluka villages (*Waghodia Taluka* Gram/District Panchayat or State R&B roads).
- **Misleading Provider Statuses:** Passive UI labels like *"Configured but disconnected"* without interactive probes leave operators unable to separate missing credentials, user consent toggles, stateless HTTP endpoints, and genuine network or auth errors.

---

## 3. Voice Bridge Functionality

- **Default Mode:** Strictly opens in **Two-Way Interpreter** mode (auto-routing into Civic Help only when explicitly enabled).
- **One Shared Conversation & Single Microphone Control:** Eliminates manual speaker toggles — configure a language pair (e.g., `Telugu ↔ Hindi`) and press **Tap to Speak**.
- **Automatic Direction Detection:** Combines Sarvam Saaras v4 Language Identification (LID) and Indic script/code-mix heuristics (`resolveAutoDirectionForPair`) to route speech cleanly to the other participant's language.
- **Per-Message `"Listen in"` Selector:** Switch any turn independently between:
  - `Original audio` (plays the immutable captured microphone recording)
  - `Original spoken language`
  - `Hindi`, `Telugu`, `Gujarati`, `English`
- **Source-Pure Variant Persistence:** Switching `"Listen in"` always translates directly from `record.originalTranscript` — never chained from an earlier translation — and persists every generated text + TTS audio clip separately in IndexedDB (`ConversationRecord.variants`).
- **Inline Code-Mix & Confidence Repair:** Users can edit transcripts or override the detected language right on the card when ambient noise or heavy code-mixing lowers recognition confidence.

---

## 4. Supported Languages

| Language | BCP-47 / Sarvam Code | Script | Default Classic (`reference_v3`) | Flash Persona (`sarvam_v4_flash`) |
| :--- | :--- | :--- | :--- | :--- |
| **Telugu** (తెలుగు) | `te-IN` | Telugu | `kavitha` (`bulbul:v3` @ `0.92×`) | `pooja_te_conversation` |
| **Hindi** (हिन्दी) | `hi-IN` | Devanagari | `priya` (`bulbul:v3` @ `0.92×`) | `kavya_hi_conversational` |
| **Gujarati** (ગુજરાતી) | `gu-IN` | Gujarati | `pooja` (`bulbul:v3` @ `0.92×`) | `pooja_gu_conversational` |
| **English** (India/Global) | `en-IN` | Latin | `aditya` (`bulbul:v3` @ `0.92×`) | `simran_en_customer` |
| **Auto / Natural Mixed** | `auto` / `unknown` | Code-mix / Native | Dynamic match by detected language | Dynamic match by detected language |

Strict server-side validation blocks English TTS personas from being substituted for Telugu, Hindi, or Gujarati speech (`server/src/providers/voiceProvider.ts`).

---

## 5. Civic Issue Reporting

- **Four Guided Stages:**
  1. **Describe Issue:** Shared speech engine + 6 language modes defaulting to **`Auto-detect + Natural Mixed Speech`** (`saaras:v4` `codemix`), preserving raw spoken text alongside editable transcripts.
  2. **Complete Details:** One-question-at-a-time assistant (`CivicGuidedDetailsAssistant`) checks `Safety Priority` (explicit citizen confirmation — never auto-inferred from keywords alone), `Street & Landmark`, validated `6-digit PIN`, `Ward / Taluka`, `District / State`, and `Category`, with optional **`Read Question Aloud`** TTS prompts, **`Speak Answer`** dictation, and local-only duplicate draft detection (`findLocalDuplicateDrafts`).
  3. **Add Evidence:** Category-specific photo checklist (`getEvidenceChecklistForCategory`), multi-photo upload plus mobile camera capture (`capture="environment"`), editable per-photo captions, `evidence_notes`, explicit-permission GPS + manual coordinate adjustment, and local playback of preserved voice audio.
  4. **Review & Send:** Explicit confirmation gate, **`Read Back My Complaint`** spoken summary in the user's preferred language, high-DPI **Complaint PDF**, **Evidence Package (`.zip`)**, **RFC822 `.eml` email draft with embedded photo attachments**, honest `mailto:` limitation notice, WhatsApp handoff, guided VMC portal field mapping (`Ward`, `Area`, `Department`, `Category`, `Type`, up to 5 photos), **Complaint Follow-up Assistant**, and **8-state lifecycle tracking** (`draft` → `ready_to_submit` → `portal_opened` → `submitted_user_confirmed` → `acknowledgement_recorded` → `under_review` → `resolved` → `reopened`).
- **Jurisdiction-Aware Authority Directory (`shared/authorityResolver.ts`):** Routes explicitly across **Vadodara Municipal Corporation (VMC)** (`register.dial24hrs.in/RegisterComplaint.aspx`, `vmc.gov.in/ViewContacts.aspx`, WhatsApp `+91 99131 66666`, Helpline `1800-233-0265`, Email `notification@vmc.gov.in`), Municipalities (*Nagarpalika*), Gram/District Panchayats, **Gujarat R&B (`GujMarg`)**, and **NHAI (`1033`)**, isolating **Gujarat SWAGAT** as an escalation-only option. Ambiguous inputs such as *"Waghodia, Vadodara"* require explicit disambiguation between VMC *Waghodia Road* and *Waghodia Taluka*.

---

## 6. Sarvam AI Architecture

All Sarvam credentials stay strictly on the Express/WebSocket backend (`process.env.SARVAM_API_KEY`). Browser clients never hold, request, or log API keys or `Api-Subscription-Key` headers.

```
Browser (React + AudioWorklet + MediaRecorder + IndexedDB v2)
  │
  ├── WSS /ws/speech ─────────▶ SarvamRealtimeSttProxy ──▶ wss://api.sarvam.ai/speech-to-text-realtime/ws
  ├── POST /api/speech/transcribe (<=30s) ──▶ SarvamSpeechProvider ──▶ /speech-to-text
  ├── POST /api/speech/batch (>30s) ──▶ SarvamBatchSpeechProvider ──▶ /speech-to-text/job/v1 (S3 / Azure + Poll)
  ├── POST /api/translate ──▶ TranslationService / SarvamTranslationProvider (mayura:v1 + Local Phrasebook)
  ├── POST /api/tts/speak ──▶ UnifiedVoiceProvider / SarvamTtsProvider (bulbul:v3 / bulbul:v4-flash)
  ├── POST /api/orchestrate ──▶ ConversationOrchestrator (sarvam-105b-conversations + deterministic rules)
  └── POST /api/diagnostics/probe ──▶ ProviderDiagnosticsRunner (WS handshake + HTTP checks)
```

---

## 7. Speech Recognition, Translation & TTS

- **Speech-to-Text (`saaras:v4`):** Supports `codemix` (natural Indian script + Latin English street/landmark preservation) and `transcribe` (native script) modes across `auto`/`unknown`, `te-IN`, `hi-IN`, `gu-IN`, and `en-IN`. Synchronous translation-to-English (`translate`) mode is blocked when preserving original utterances.
- **Translation (`mayura:v1` + Offline Phrasebook):** Cloud translation preserves proper nouns, landmarks, PINs, and numbers; when offline or unconsented, `LocalDemoTranslationProvider` serves verified civic/greeting phrases accurately while preserving original text for unknown sentences without guessing.
- **Unified Text-to-Speech (`shared/voiceRegistry.ts` & `UnifiedVoiceProvider`):** Exposes dual switchable voice profiles (**BoloSetu Classic `reference_v3`** at `0.92×` cadence and **Bulbul v4 Flash** personas) consistently across Voice Bridge, Civic Issue Reporting, and Settings diagnostics.

---

## 8. Realtime and Batch Transcription

Both Voice Bridge and Civic Issue Reporting use `client/src/services/sharedSpeechEngine.ts` and `shared/speechPolicy.ts`:

- **Primary Streaming (`RealtimeSttClient`):** Captures 16 kHz `linear16` mono PCM continuously via `/public/pcm-worklet-processor.js` over `/ws/speech` for unlimited session lengths (`>30s`), accumulating committed VAD segments incrementally without overwriting earlier sentences.
- **30-Second Synchronous REST Firewall (`MAX_SYNC_REST_DURATION_SEC = 30`):** Both client (`transcribeAudioWithSarvam`) and server (`POST /api/speech/transcribe`) strictly reject audio `>30s` with HTTP `400` (`DURATION_EXCEEDS_REST_LIMIT`, `retryableWithBatch: true`) **before** contacting Sarvam's REST endpoint.
- **Asynchronous Batch Fallback (`POST /api/speech/batch`):** Post-capture fallback audio `>30s` (or failed realtime sessions) routes to `SarvamBatchSpeechProvider` (`/speech-to-text/job/v1`), handling presigned PUT uploads (`AWS S3` or `Azure BlockBlob`), idempotent `clientRequestId` deduplication, status polling (`GET /api/speech/batch/:jobId`), and transcript JSON extraction.

---

## 9. Offline Storage & Privacy

- **Pre-STT Durable Audio Persistence (`IndexedDB` `bolsetu-db` v2):** Captured `MediaRecorder` blobs, partial transcripts, language modes, and pending Batch `jobId`s are written to `civic_audio_sessions` **before** cloud transcription starts, enabling non-destructive recovery across offline drops, API errors, and browser reloads.
- **Local Data Controls:** All conversations, independent language variants, civic drafts, photos, and sync queues remain in local browser IndexedDB (`client/src/services/indexedDb.ts`) with full JSON export/import and granular deletion controls in Settings.
- **Explicit Cloud Consent:** Live Sarvam STT, Translation, TTS, and Orchestrator calls require explicit opt-in toggles in Settings (or the Civic Step 1 quick opt-in banner), plus a built-in **Simulate Offline Mode** switch and Service Worker (`client/public/sw.js`) shell caching.

---

## 10. Technical Architecture

- `shared/` — `types.ts`, `languages.ts`, `speechPolicy.ts`, `voiceRegistry.ts`, `authorityResolver.ts`, `localTranslation.ts`, `pcmResampler.ts`
- `client/src/` — React 18 + Vite + Tailwind app (`VoiceBridgePage.tsx`, `CivicHelpPage.tsx`, `SettingsPage.tsx`), `VoiceInputPanel.tsx`, `CivicGuidedDetailsAssistant.tsx`, `CivicFollowUpCard.tsx`, `ProviderDiagnosticsDashboard.tsx`, `useAudioRecorder.ts`, `sharedSpeechEngine.ts`, `civicDraftStateMachine.ts`, `submissionPackage.ts`, `indexedDb.ts`
- `server/src/` — Express + `ws` server (`app.ts`, `config.ts`, `index.ts`), providers (`sarvamSpeechProvider.ts`, `sarvamBatchSpeechProvider.ts`, `sarvamRealtimeSttProxy.ts`, `sarvamTranslationProvider.ts`, `sarvamTtsProvider.ts`, `voiceProvider.ts`, `sarvamChatProvider.ts`, `providerDiagnosticsRunner.ts`), agents & services (`civicComplaintAgent.ts`, `conversationOrchestrator.ts`, `translationService.ts`)
- Detailed system pipeline documentation: [`docs/architecture.md`](docs/architecture.md)

---

## 11. Screenshots

### Shared Voice Bridge (Desktop & Mobile)
| Desktop (`1366×900`) | Mobile (`390×844`) |
| :---: | :---: |
| ![Voice Bridge Desktop](submission/screenshots/bolosetu-voicebridge-desktop.png) | ![Voice Bridge Mobile](submission/screenshots/bolosetu-voicebridge-mobile.png) |

### Guided Civic Issue Reporting & Stage 4 Handoff
| 4-Stage Intake, Guided Q&A & Evidence | Verified VMC Package, Follow-up & 8-State Tracker | Mobile (`390×844`) |
| :---: | :---: | :---: |
| ![Civic Stage 1-3 Desktop](submission/screenshots/bolosetu-civic-desktop.png) | ![Civic Stage 4 Desktop](submission/screenshots/bolosetu-civic-stage4-desktop.png) | ![Civic Mobile](submission/screenshots/bolosetu-civic-mobile.png) |

### Interactive Provider Diagnostics & Voice Settings
| Provider Probes & Microphone Tester (`1366×900`) | Mobile (`390×844`) |
| :---: | :---: |
| ![Settings Diagnostics Desktop](submission/screenshots/bolosetu-settings-desktop.png) | ![Settings Mobile](submission/screenshots/bolosetu-settings-mobile.png) |

---

## 12. Docker Installation

```bash
cp .env.example .env
# Optional: set SARVAM_API_KEY in .env for live cloud speech, translation, and TTS
docker compose up -d --build
```

Verify the container and health endpoint:

```bash
docker compose ps
curl http://localhost:3000/api/health
```

Open **`http://localhost:3000`**. When `SARVAM_API_KEY` is blank, the container still runs cleanly using deterministic offline/phrasebook templates and browser fallback controls.

---

## 13. Local Development Instructions

**Prerequisites:** Node.js `>=20` and npm.

```bash
npm ci
cp .env.example .env
npm run dev
```

* Frontend Vite dev server: `http://localhost:5173`
* Express API & WebSocket server: `http://localhost:3000`

Production build & run:

```bash
npm run build
npm start
```

---

## 14. Environment Configuration

See [`.env.example`](.env.example). Every key is optional and stays strictly server-side:

| Variable | Default | Description |
| :--- | :--- | :--- |
| `PORT` | `3000` | HTTP & WebSocket server port |
| `SARVAM_API_KEY` | *(empty)* | Server-side Sarvam AI subscription key (never exposed to browser) |
| `SARVAM_STT_MODEL` | `saaras:v4` | Realtime, short REST (`<=30s`), and Batch (`>30s`) STT model |
| `SARVAM_TRANSLATE_MODEL` | `mayura:v1` | Text translation model (`mayura:v1` or `sarvam-translate:v1`) |
| `SARVAM_TTS_MODEL` | `bulbul:v4-flash` | Default TTS engine (`bulbul:v4-flash` or legacy `bulbul:v3`) |
| `SARVAM_CHAT_MODEL` | `sarvam-105b-conversations` | Optional orchestrator tool-calling model |

---

## 15. Testing Instructions

Run the complete verification suite:

```bash
npm run typecheck
npm run build
npm test
npm run test:smoke
```

Current automated coverage (`16` test files, `74` tests via Vitest + live Express/WS smoke test):
- Duration-aware STT policy & 30-second REST firewall (`shared/speechPolicy.test.ts`)
- Client & server `>30s` blocking, Batch STT S3/Azure workflows, idempotent deduplication, and backend diagnostic probes (`server/tests/speechBatchAndDiagnostics.test.ts`)
- IndexedDB v2 `civic_audio_sessions` persistence, guided Q&A progression, PIN validation, and local duplicate checks (`client/src/services/__tests__/civicRecoveryAndSpeech.test.ts`)
- Realtime WebSocket proxy framing & error handling (`server/tests/realtimeStt.test.ts`)
- TTS voice profile validation, authority resolution (`Waghodia Road` vs `Waghodia Taluka`), submission PDF/ZIP/`.eml` generation, and workflow state transitions

---

## 16. Current Limitations

- **Official Municipal Submission Is Human-Executed:** Official VMC (`register.dial24hrs.in/RegisterComplaint.aspx`), WhatsApp, and Gujarat portal workflows require user submission and portal captcha/verification. BoloSetu prepares verified dossiers, portal checklists, `.eml` drafts, and manual acknowledgement tracking — it never submits or claims submission on government servers automatically.
- **Offline Translation Scope:** While audio recording, IndexedDB history, complaint forms, PDF/ZIP/`.eml` packaging, and curated civic/greeting phrasebooks work completely offline, open-ended custom prose translation, live Saaras v4 transcription, and Sarvam Bulbul TTS require internet connectivity and valid backend credentials.
- **Physical Street Microphone Testing:** Automated browser tests verify capture, durable IndexedDB storage, Batch STT, and playback using Chrome's simulated media device (`--use-fake-device-for-media-stream`) and synthesized WAV speech; real outdoor physical microphone acoustic validation in noisy environments remains a manual field verification step (see [`docs/manual-mic-test-checklist.md`](docs/manual-mic-test-checklist.md)).
- **Jurisdiction Scope:** Detailed street/ward verification currently centers on Vadodara Urban (VMC) and surrounding Gujarat district/taluka/highway tiers.

---

## 17. Pitch Deck & Submission Documentation

- **5-Slide Pitch Deck PDF:** [`submission/BoloSetu-Pitch-Deck.pdf`](submission/BoloSetu-Pitch-Deck.pdf) *(slides overview: [`docs/pitch-deck.md`](docs/pitch-deck.md))*
- **3-Minute Demo Script:** [`submission/demo-script.md`](submission/demo-script.md)
- **System Architecture:** [`docs/architecture.md`](docs/architecture.md)
- **Engineering Verification Checklist:** [`docs/submission-checklist.md`](docs/submission-checklist.md)

---

## License & Attribution

BoloSetu is licensed under the **Apache License, Version 2.0** ([`LICENSE`](LICENSE)). As documented in [`NOTICE`](NOTICE), this standalone web repository originated from the open-source **Whistral** repository ([`ThriveEngineer/Whistral`](https://github.com/ThriveEngineer/Whistral), Apache-2.0); native macOS Swift/Xcode files were removed during standalone web cleanup while preserving required Apache-2.0 license terms and attribution.
