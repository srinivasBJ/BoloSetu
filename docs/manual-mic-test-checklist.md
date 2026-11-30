# Manual Real-Microphone & Device Audio Verification Checklist

This checklist verifies physical microphone capture, live streaming ASR, translation, and target-language speech playback on a live browser + server session with real human voice.

## Prerequisites
- Running app on `http://localhost:3000` (or `https://` on mobile)
- Optional live Sarvam session: `.env` with `SARVAM_API_KEY` set (without it, test Local/Manual + Browser fallback paths honestly)
- Two participants sharing one laptop/phone (or one tester alternating Person A / Person B)

## Checklist Steps

### 1. Permission & Hardware Diagnostics
- [ ] Open `http://localhost:3000` -> Voice Bridge loads immediately.
- [ ] Click **Settings** -> click **Check Mic Permission**, verify status shows active microphone device name or actionable guidance when denied.
- [ ] On denial test: deny mic permission in browser URL bar -> reload/tap Speak -> confirm clear recovery instructions display instead of crashing.

### 2. Person A Speaking Telugu -> Person B Hearing Hindi
- [ ] Select **Person A: Telugu (te-IN)** and **Person B: Hindi (hi-IN)**.
- [ ] Click **Enable Live Sarvam Voice** (if `SARVAM_API_KEY` is configured).
- [ ] Tap the large **Tap to Speak — Person A** button.
- [ ] Confirm RMS meter moves live in response to real voice (`Streaming 16 kHz PCM (... frames)` increments continuously while speaking).
- [ ] Speak Telugu: *"గాంధీ నగర్ వార్డ్ 12 లో నీటి పైపు లీక్ అవుతోంది"* (or similar sentence).
- [ ] Confirm **partial transcript** renders dynamically in Telugu script while speaking.
- [ ] Pause naturally or click **End Turn** -> confirm **final Telugu transcript** appears, triggers Hindi translation automatically (preserving `12` / `Gandhi Nagar`), and plays Hindi speech without playing an English voice.

### 3. Person B Replying in Hindi -> Person A Hearing Telugu
- [ ] Verify active speaker automatically switched to **Person B (Hindi)**.
- [ ] Tap **Tap to Speak — Person B** and speak Hindi: *"ठीक है, हम एक घंटे में टीम भेज रहे हैं।"*
- [ ] Confirm Hindi transcript -> Telugu translation -> Telugu speech playback.
- [ ] Confirm Play / Pause / Stop / Replay / Edit / Retry controls all function cleanly.

### 4. Auto-detect & Code-Mixed Speech
- [ ] Switch **Person A** to **Auto-detect**.
- [ ] Speak Gujarati or Telugu -> verify upstream `detectedLanguage` (`gu-IN` / `te-IN`) displays cleanly and translates accurately into target language.
- [ ] Switch **Saaras v4 Output Mode** in Settings to **codemix** and test mixed sentence (e.g. *"Ward 12 water pipe leak అవుతోంది"*).

### 5. Offline, Privacy & Reload Persistence
- [ ] Toggle **Save Raw Audio Locally in IndexedDB** OFF in Settings -> speak/submit a turn -> confirm transcript is saved in History with **no saved audio blob**.
- [ ] Toggle **Offline Test** ON -> confirm mic still captures locally and verified demo phrases work offline while cloud services show honest unavailable notices.
- [ ] Refresh browser -> confirm History persists transcripts across reload; click **Clear Conversation** -> confirm active thread clears cleanly without crashing TTS playback.
