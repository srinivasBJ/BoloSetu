# BoloSetu — Demonstration Script (Under 3 Minutes)

1. **Launch cleanly**: Run `docker compose up -d --build` and open `http://localhost:3000`.
2. **0:00 – 0:25 | Shared Voice Bridge Interface (No Person A/B Toggle)**:
   - Point out the `BoloSetu` brand ("Speak in your language. Hear it in theirs."), default **`Two-Way Interpreter`** mode, `Telugu ↔ Hindi` pair selector, and the **single Tap to Speak** button anchored directly above the chronological conversation thread.
3. **0:25 – 1:10 | Auto-LID Live Speech & Reference Voice Experience (Telugu → Hindi → Telugu)**:
   - Speak a Telugu sentence (or enable Sarvam Live Voice & record): Sarvam `saaras:v4` detects Telugu automatically, translates into Hindi, plays clear conversational `Priya` Hindi speech (`bulbul:v3` @ `0.92×` cadence via `UnifiedVoiceProvider`), and retains **`Original recording`** (`audioBlob`).
   - Reply immediately in Hindi using the **exact same Tap to Speak button** (no manual speaker swap): BoloSetu detects Hindi automatically and replies with Telugu text & `Kavitha` Telugu audio.
4. **1:10 – 1:45 | Multi-Language `"Listen in"`, Settings Profile Switch & Original Audio Isolation**:
   - On the first Telugu turn's **`Listen in`** dropdown, switch from `Hindi` to **`English`** (`Aditya`) and then **`Gujarati`** (`Pooja`), showing both translate cleanly from the preserved Telugu original and save `HI · EN · GU` variants.
   - Switch to **`Original audio`** to prove the original Telugu recording remains intact and independently playable across page reloads.
   - Glance at **Settings → Voice Personality & Cadence** showing switchable profiles (**BoloSetu Classic Bulbul v3 @ 0.92×** vs **Sarvam Bulbul v4 Flash**) and **`Test Voice`**.
5. **1:45 – 2:30 | Civic Issue Reporting: >30s Safe Speech, Code-Mix, Guided Check & VMC Resolution**:
   - Open **Civic Help** (`Civic Issue Reporting`). Highlight the **4-stage guide** and **`Auto-detect + Natural Mixed Speech`** mode (`>30s` recordings route safely via Sarvam Batch STT and persist in IndexedDB before STT).
   - Complete *"There is a dangerous pothole near Street 3, Waghodia, Vadodara."* Answer one focused question at a time in the **Guided Detail Check** (confirming explicit Safety Priority), verify *"Waghodia, Vadodara"* ambiguity resolution → `Waghodia Road`, `Ward 12`, `PIN 390019`, GPS coordinates, attach photo + caption, click **Resolve Responsible Authority** → routes with high confidence to **Vadodara Municipal Corporation (VMC)**.
6. **2:30 – 2:55 | Read Back, Packages, Portal Handoff, Follow-up & Smart Diagnostics**:
   - Click **Confirm Details & Prepare Submission Package**. Use **Read Back My Complaint**, download **Complaint PDF**, **Evidence Package (.zip)**, and **`.eml` Draft with photo attachment**; open **Official Complaint Portal** (`portal_opened`), record acknowledgement ID, and showcase **Complaint Follow-up Assistant** + **Settings → Provider Connections & Diagnostics (`Run All Diagnostics` / `Test Hindi Voice`)**.
