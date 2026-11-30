# BoloSetu

"Speak in your language. Hear it in theirs."

BoloSetu is an open-source multilingual voice interpreter and civic issue reporting web application for India, built for Telugu, Hindi, Gujarati, and English. It pairs real-time spoken translation with guided municipal complaint preparation, local audio preservation, and exportable evidence packages.

Live application: https://bolosetu-production.up.railway.app

## Screenshots

| Voice Bridge (Desktop) | Civic Issue Reporting | Voice Bridge (Mobile) |
| :---: | :---: | :---: |
| ![Voice Bridge Desktop](submission/screenshots/bolosetu-voicebridge-desktop.png) | ![Civic Issue Reporting](submission/screenshots/bolosetu-civic-desktop.png) | ![Voice Bridge Mobile](submission/screenshots/bolosetu-voicebridge-mobile.png) |

## Features

**Voice Bridge:**
- Real-time multilingual speech recognition (`saaras:v4` WebSocket streaming and short REST fallback).
- Translation between Telugu, Hindi, Gujarati, and English, with a limited local verified phrasebook when offline.
- Target-language speech generation (`bulbul:v3` / `bulbul:v4-flash`) with matching browser voice fallback.
- Original microphone audio preservation alongside source transcripts.
- Multiple translated playback and text variants per turn, re-translated directly from the preserved original utterance.

**Civic Issue Reporting:**
- Voice-based and text-based complaint preparation across four guided stages.
- Long-recording transcription (`>30s`) routed automatically through asynchronous batch STT rather than synchronous REST.
- Code-mixed speech support (`saaras:v4` `codemix` mode) where supported by the upstream recognizer.
- Location, GPS coordinate (with explicit consent), and multi-photo evidence attachment.
- Jurisdiction-aware authority resolution for Vadodara Municipal Corporation (VMC), nearby Gujarat municipal/panchayat bodies, R&B, and NHAI, with explicit disambiguation for ambiguous places.
- Downloadable complaint PDF, full `.zip` evidence package, and RFC822 `.eml` email draft with embedded photo attachments.
- Guided official complaint portal handoff and manual acknowledgement/status tracking.

**Privacy and storage:**
- Local IndexedDB storage for conversations, captured audio, civic drafts, and pending sync items.
- Full JSON conversation and complaint backup export and deduplicated restoration.
- User-controlled selective deletion (audio blobs only, individual records, or full local wipe).
- Explicit per-feature cloud-processing consent toggles before sending speech or text to external services.

## Supported Technology

- React and TypeScript.
- Node.js and Express.
- WebSocket.
- Sarvam AI speech and language services.
- IndexedDB.
- Docker.

## Run Locally

```bash
git clone https://github.com/srinivasBJ/BoloSetu.git
cd BoloSetu
npm ci
cp .env.example .env
```

Add your `SARVAM_API_KEY` inside the local `.env` file on the backend before starting if you want live cloud speech recognition, translation, and text-to-speech. Never commit `.env` to Git (leave `SARVAM_API_KEY` blank to run strictly in local offline/phrasebook mode).

Start the full-stack container locally:

```bash
docker compose up --build
```

Local application:

http://localhost:3000

## Documentation

- [Architecture & Pipelines](docs/architecture.md)
- [Submission & Engineering Checklist](docs/submission-checklist.md)
- [Live Demo Script](submission/demo-script.md)
- [BoloSetu Pitch Deck (PDF)](submission/BoloSetu-Pitch-Deck.pdf)

## Privacy and Limitations

- Cloud speech recognition, translation, text-to-speech, and optional conversational routing use external Sarvam AI APIs when enabled by user consent.
- Conversation history, audio recordings, and complaint drafts stay in the local browser's IndexedDB and are not automatically synchronized across devices.
- Official municipal complaint submission requires user confirmation and manual completion through the relevant authority portal or communication channel; local sync and follow-up helpers do not auto-file tickets with government servers.
- Licensed under Apache-2.0; see [LICENSE](LICENSE) and [NOTICE](NOTICE).
