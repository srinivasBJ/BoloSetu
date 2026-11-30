# BoloSetu — 5-Slide Pitch Deck Content

---

## Slide 1: Problem & Solution

**Headline:** Speak in Your Language. Hear It in Theirs — Without Turn Friction, 30s Dropouts, or Naive Civic Routing

**The Problem:**
- Clunky dual-panel ("Person A / Person B") translators interrupt natural conversation and overwrite original speaker audio.
- Synchronous speech REST APIs fail past 30 seconds, causing citizens describing detailed civic problems to lose audio and partial text.
- Blind PIN-only routing conflates *Waghodia Road* (Vadodara Municipal Corporation) with *Waghodia Taluka* villages, while passive *"Configured but disconnected"* UI badges obscure real connection state.

**The Solution — BoloSetu:**
- Built as a standalone web application upon the upstream **Whistral** Apache-2.0 repository (`LICENSE` + `NOTICE` preserved).
- Combines a **One-Tap Shared Voice Bridge** (auto-LID, immutable audio, `"Listen in"` across HI/TE/GU/EN), **Durable Speech & Guided Civic Reporting** (`>30s` Batch STT + 4 stages + PDF/ZIP/RFC822 `.eml`), **Unified Voices** (`bulbul:v3 @ 0.92×` + `bulbul:v4-flash`), and **Interactive Provider Diagnostics**.

---

## Slide 2: Users & Verified Vadodara Directory

**Primary Users:**
1. **Everyday Speakers & Frontline Counters:** Telugu, Hindi, Gujarati, and English speakers share one conversation timeline and one microphone button with inline code-mix repair.
2. **Residents Reporting Local Civic Issues:** Voice/text intake in **Auto-detect + Natural Mixed Speech (`saaras:v4` `codemix`)**, 1-question-at-a-time completion, camera/photo captions, and printable/portable evidence packets.

**Verified Jurisdiction Sources (Zero Invented Contacts):**
- **Vadodara Municipal Corporation (VMC):** Official portal `register.dial24hrs.in/RegisterComplaint.aspx`, contacts `vmc.gov.in/ViewContacts.aspx`, WhatsApp `+91 99131 66666`, Helpline `1800-233-0265`, Email `notification@vmc.gov.in` (up to 5 photos).
- **Rural & Highway Boundaries:** Separates Municipalities (Nagarpalika), Gram/District Panchayats, Gujarat R&B (`com.satra.gujmarg`), and NHAI (`1033`); isolates `Gujarat SWAGAT` as an escalation-only option.

---

## Slide 3: Unified Speech, Durable Recovery & Evidence Pipeline

- **Shared Speech Engine (`shared/speechPolicy.ts`, `client/src/services/sharedSpeechEngine.ts`):** Realtime 16 kHz PCM WebSocket (`/ws/speech`) streams unbounded speech (`>30s`); fallback enforces a hard 30s REST firewall (`DURATION_EXCEEDS_REST_LIMIT`) and routes longer clips to `SarvamBatchSpeechProvider` (`/api/speech/batch` → S3/Azure presigned PUT → poll).
- **Pre-STT IndexedDB Persistence (`bolsetu-db` v2):** Saves audio blobs, partial text, and pending Batch jobs in `civic_audio_sessions` before STT calls so reloads and offline drops never wipe evidence.
- **Unified Voice Registry (`shared/voiceRegistry.ts` & `UnifiedVoiceProvider`):** Preserves **BoloSetu Classic** (`bulbul:v3 @ 0.92×`: `kavitha`/`priya`/`pooja`/`aditya`) alongside **Bulbul v4 Flash** personas, strictly rejecting English voices on Indic speech.
- **Client-Side Packagers:** High-DPI Complaint PDF, PK ZIP bundle, RFC822 `.eml` with Base64 photos, and `Read Back My Complaint`.

---

## Slide 4: Safeguards, Smart Diagnostics & Lifecycle Integrity

- **Source-Pure Variants:** `"Listen in"` translations always translate from `record.originalTranscript` while keeping raw mic audio playable independently.
- **Explicit Safety & PIN Guards:** Safety priority requires citizen confirmation (never auto-inferred by keywords); PIN input uses after-interaction 6-digit validation; ambiguous *"Waghodia, Vadodara"* requires explicit confirmation.
- **Interactive Provider Probes (`POST /api/diagnostics/probe`):** Replaces passive badges with live WS handshake (`session.begin`), stateless REST/Batch checks (*"Last connection test passed"*), 4-language TTS checks, and microphone device selector/level tester with zero client secret exposure.
- **8-State Civic Lifecycle + Follow-up:** Tracks `draft` → `ready_to_submit` → `portal_opened` → `submitted_user_confirmed` → `acknowledgement_recorded` → `under_review` → `resolved` → `reopened` plus follow-up template generation.

---

## Slide 5: Verification Status, Boundaries & Pilot Path

- **Verified End-to-End:** TypeScript checks (`0` errors), Vite/TSC build, **16 Vitest files / 74 unit & mocked API tests**, Express/WS smoke test, **Gitleaks history audit** (`0` leaks in BoloSetu code or history credentials), healthy Docker runtime (`http://localhost:3000`), live Sarvam Batch (`39.0s` WAV + Hindi/Telugu/Gujarati code-mix), and headless Chrome Desktop/Mobile E2E (`0` errors, `0` mobile overflow).
- **Honest Operational Boundaries:**
  - **Citizen-Executed Official Portals:** VMC portal/WhatsApp filing requires human completion (captcha & official confirmation) — BoloSetu prepares dossiers and logs `portal_opened` separately from manual acknowledgement IDs.
  - **Physical Street Acoustics:** Live browser E2E used synthesized speech and simulated Chrome audio devices; real hardware microphone testing outdoors follows field pilot onboarding.
