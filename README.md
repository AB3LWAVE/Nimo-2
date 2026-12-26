# NIMO 2.0 — Modular, Multi-Provider AI Assistant

**NIMO 2.0** is an all-in-one modular AI workspace built for programming, learning, planning, creation, and everyday productivity. It combines a unified multi-provider backend adapter gateway (**Google Gemini**, **OpenAI**, **NVIDIA NIM**, **Groq**, **Ollama**, **OpenAI-compatible**, and **Custom** endpoints) with **Firebase AI Logic Hybrid Inference** (`firebase/ai`), **Firebase Authentication**, and **Cloud Firestore**.

---

## Core Modules

NIMO 2.0 features a collapsible 7-section workspace (`Dashboard`, `Chat`, `Learn`, `Code`, `Plan`, `Create`, and `Settings`):

1. **Dashboard**
   - Workspace overview with quick-launch cards for all 5 AI modules, active provider & tested connection status, recent conversations, and recently used tools.

2. **Chat**
   - Multi-turn AI conversations persisted to Firestore (`chatThreads/{threadId}/messages`) with local IndexedDB caching.
   - Live mid-conversation provider and model switching, streaming responses, intelligent fallback confirmation, image attachments, copy/regenerate actions, microphone dictation, audio playback, and Live Voice.

3. **Learn**
   - **Language Learning**: Interactive conversational tutor (`executeAiJson`), vocabulary decks (`vocabItems`), listening comprehension, speech playback speed control, Live Voice Tutor (`/ws/live`), and acoustic pronunciation drill.
   - **General Learning & Quiz**: Subject presets (Mathematics, Physics, Chemistry, Biology, Computer Science, Languages, History), study notes and step-by-step explanations (`studyNotes`), adaptive quizzes (`mcq` / `short` / `mixed`), AI short-answer grading, and Quiz History (`quizAttempts`).

4. **Code**
   - Dedicated programming workspace supporting JavaScript, TypeScript, Python, HTML, CSS, Java, C++, Go, Rust, and SQL.
   - Actions: Generate, Explain, Debug, Refactor & Optimize, Algorithms & Data Structures, and Practice Exercises, plus in-browser JavaScript/HTML sandbox execution and Firestore snippet persistence (`codeSnippets`).

5. **Plan**
   - Structured planner supporting Study Schedules, Task Breakdowns, Project Roadmaps, Learning Paths, and Goal & Deadline Organizers.
   - Generates editable checklists with target deadlines, notes, and completion toggles saved locally and synced to Firestore (`createDrafts`).

6. **Create**
   - Content & ideation workspace for Drafting & Rewriting, Brainstorming, Project Documentation, Presentations, and Structured Reports with 1-click templates and Firestore persistence (`createDrafts`).

7. **Settings**
   - Five configuration tabs: **General**, **API Management** (provider CRUD via server secret bindings, endpoint validation, connection testing, model discovery, default & per-module assignment), **Local AI & Offline** (Ollama detection + Chrome Gemini Nano), **AI Preferences** (response length, temperature, streaming, fallback policy), and **Privacy & Data**.

---

## Architecture & Tech Stack

- **Frontend**: React 19, TypeScript, Tailwind CSS v4, Vite 8 (`npm run build` compiles to `dist/`).
- **Backend (`server.ts` & `server/providers.ts`)**: Express + `ws` running on Node.js (`>=20.19.0`) via `tsx server.ts`:
  - Unified `ProviderAdapter` interface (`generateResponse`, `streamResponse`, `listModels`, `testConnection`) with capability detection, timeouts, and classified errors (`invalid_key`, `rate_limited`, `unsupported_model`, `ssrf_blocked`, `network_error`).
  - Server-side secret resolution from allowlisted environment variables (`GEMINI_API_KEY`, `OPENAI_API_KEY`, `NVIDIA_NIM_API_KEY`, `GROQ_API_KEY`, `OPENAI_COMPATIBLE_API_KEY`, `CUSTOM_API_KEY`, `NIMO_PROVIDER_*_KEY`) — private keys are never exposed in browser code or logs.
  - SSRF protection on custom endpoints (HTTPS-only, loopback/private/metadata IP and DNS blocking; Ollama restricted to `127.0.0.1:11434` / `localhost:11434` or server-configured `OLLAMA_BASE_URL`).
  - Security headers (`X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy`, `Cross-Origin-Opener-Policy`), IP sliding-window rate limiting on `/api/*`, and WebSocket heartbeat management.
- **Firebase Services (Project `nimo-2`)**:
  - `firebase/app-check`, `firebase/ai` (Chrome Gemini Nano + Cloud fallback), `firebase/auth` (Google Sign-In), `firebase/analytics`, and `firebase/firestore` (`persistentLocalCache` + owner-isolated `firestore.rules`).

---

## Environment Variable Setup

Copy `.env.example` to `.env` for local development or configure secrets in **AI Studio Secrets**. Never commit `.env` or secret credentials, and never prefix private API keys with `VITE_`.

| Variable | Side | Required | Purpose |
| --- | --- | --- | --- |
| `GEMINI_API_KEY` | Server only | Optional | Google Gemini API key (used by Gemini provider adapter, Audio TTS/STT, Live Voice, and Pronunciation Audio). |
| `OPENAI_API_KEY` | Server only | Optional | OpenAI API key for OpenAI provider models. |
| `NVIDIA_NIM_API_KEY` | Server only | Optional | NVIDIA NIM API key for `integrate.api.nvidia.com`. |
| `GROQ_API_KEY` | Server only | Optional | Groq API key for `api.groq.com/openai/v1`. |
| `OPENAI_COMPATIBLE_API_KEY` | Server only | Optional | API key for custom OpenAI-compatible HTTPS endpoints. |
| `CUSTOM_API_KEY` | Server only | Optional | API key for custom provider configurations. |
| `OLLAMA_BASE_URL` | Server only | Optional | Override local Ollama server URL (defaults to `http://127.0.0.1:11434`). |
| `PORT` | Server only | Optional | HTTP & WebSocket listen port on `0.0.0.0` (defaults to `3000`). |
| `APP_URL` | Server / reference | Optional | Public deployed URL. |
| `VITE_RECAPTCHA_SITE_KEY` | Client (public) | Optional | Public Google reCAPTCHA v3 site key for Firebase App Check. |
| `VITE_RECAPTCHA_ENTERPRISE_KEY` | Client (public) | Optional | Public Google reCAPTCHA Enterprise site key for Firebase App Check. |
| `VITE_APPCHECK_DEBUG_TOKEN` | Client dev only | Optional | Pre-registered App Check debug UUID for local dev. |
| `VITE_HYBRID_CLOUD_MODEL` | Client (public) | Optional | Cloud fallback model used by `firebase/ai` (defaults to `gemini-3.5-flash-lite`). |

---

## Local Development, Build & Test Commands

Requires **Node.js `>=20.19.0`** and npm (`package-lock.json`).

```bash
# Install dependencies
npm install

# Start development server (Express + Vite middleware on http://localhost:3000)
npm run dev

# Run unit & server validation tests
npm test

# TypeScript typecheck
npm run lint

# Firestore security rules lint
npm run rules:lint

# Build production frontend bundle into dist/
npm run build

# Run production server locally (serves dist/ + /api/* + /ws/live)
NODE_ENV=production npm start
```

### Enable On-Device Gemini Nano Locally (Optional)

1. Open **Chrome Desktop 139+**.
2. Enable `chrome://flags/#optimization-guide-on-device-model` and `chrome://flags/#prompt-api-for-gemini-nano`, then relaunch Chrome.
3. Open **Hybrid Setup** in NIMO and click **Initialize On-Device Model** while online to trigger the user-activated local model download.

---

## Firebase Console Setup Checklist

Before production use on your Render domain (e.g. `https://<your-service>.onrender.com`), verify these settings in the Firebase & Google Cloud Consoles for project **`nimo-2`** (Web App **`1:455191159085:web:818c46f94d4853e3e673a4`**):

1. **Authentication -> Settings -> Authorized domains**: Add `<your-service>.onrender.com` so Google Sign-In popups succeed.
2. **App Check -> Apps -> `1:455191159085:web:818c46f94d4853e3e673a4`**: Ensure your production reCAPTCHA Enterprise (or v3) site key is registered and your Render hostname is allowlisted in Google Cloud reCAPTCHA Console.
3. **Google Cloud API Key Restrictions (if configured)**: Allow `https://<your-service>.onrender.com/*` as an HTTP referrer.
4. **APIs Enabled**: Confirm Firebase AI Logic (`firebaseai.googleapis.com`), Firebase App Check (`firebaseappcheck.googleapis.com`), and Cloud Firestore are enabled.
5. **Firestore Rules**: Keep `firestore.rules` deployed (`firebase deploy --only firestore:rules`).

---

## Render Free Web Service Deployment

NIMO deploys as a **single Render Free Web Service** serving both the compiled Vite frontend (`dist/`) and the Express + WebSocket API (`server.ts`). A `render.yaml` Blueprint is included at the repository root.

### Render Service Settings

- **Service Type**: Web Service (`runtime: node`, `plan: free`)
- **Branch**: `main`
- **Build Command**: `npm ci --include=dev && npm run build`
- **Start Command**: `npm start` (executes `tsx server.ts`)
- **Health Check Path**: `/api/health`
- **API & WebSocket Routes**:
  - `GET /api/health` -> `{ ok: true, status: "healthy", assistant: "Nimo", serverAudioConfigured: boolean }`
  - `POST /api/chat`, `/api/hybrid/fallback`, `/api/audio/tts`, `/api/audio/transcribe`, `/api/learn/language`, `/api/learn/general`, `/api/coding/assist`
  - `WSS /ws/live` -> Gemini Live Voice audio bridge (client automatically selects `wss://` on HTTPS)

### Required & Recommended Render Environment Variables

- `NODE_ENV=production`
- `GEMINI_API_KEY=<your server-side Gemini API key>` *(kept secret on Render; needed for Audio TTS/STT, Live Voice, Pronunciation Audio, and Server Cloud Fallback)*
- `VITE_RECAPTCHA_ENTERPRISE_KEY` *(or `VITE_RECAPTCHA_SITE_KEY`, optional if using the configured public key)*
- `VITE_HYBRID_CLOUD_MODEL=gemini-3.5-flash-lite`

### Render Free Plan Limitations

- **Inactivity Sleep & Cold Starts**: Render Free services spin down after 15 minutes of inactivity; the first request after sleep typically experiences a ~30–60 second cold start (NIMO's Live Voice modal automatically displays a wake-up notice if connecting takes over 4 seconds).
- **Ephemeral Filesystem**: Do not store persistent files on the server disk; all user persistence uses Cloud Firestore + browser IndexedDB.
- **WebSocket Interruptions**: Live Voice WebSocket sessions (`/ws/live`) close when Render restarts or sleeps an idle instance.

---

## Offline Capabilities & Known Limitations

- **What Works Offline (after online setup)**:
  - On supported Chrome Desktop builds where Gemini Nano was initialized and downloaded while online, new text prompts work without internet in **On-Device Only** or **Prefer On-Device** mode (validated via the 7-step **Offline Verification Test** inside **Hybrid Setup**).
  - Previously loaded Chat, Vocabulary, Study Notes, Quiz History, Drafts, and Code Snippets remain readable via Firestore's `persistentLocalCache`, and local edits queue for automatic sync when reconnected.
- **What Requires Internet Access**:
  - Initial Google Sign-In, account deletion, first-time Firestore cloud sync, Cloud inference (`ONLY_IN_CLOUD` / `PREFER_IN_CLOUD`), Server Audio TTS (`/api/audio/tts`), Server STT (`/api/audio/transcribe`), Pronunciation Audio analysis, and Live Voice (`/ws/live`).
- **Troubleshooting**:
  - **403 / App Check errors in local dev**: Check Chrome DevTools Console/IndexedDB (`firebase-app-check-database` -> `firebase-app-check-store` -> `debug-token`) and register the debug UUID under Firebase Console -> App Check -> Apps -> `1:455191159085:web:818c46f94d4853e3e673a4` -> Manage debug tokens.
  - **403 / Unauthorized Domain on Render**: Add your `*.onrender.com` hostname to Firebase Auth Authorized Domains and reCAPTCHA domain allowlist.
  - **Audio / Live Voice setup error**: Ensure `GEMINI_API_KEY` is configured in Render Environment Variables (not prefixed with `VITE_`).

---

## License

**NIMO AI** is distributed under the **Apache License 2.0**. See [`LICENSE`](./LICENSE) for full terms.

Copyright 2026 [My Full Name] *(replace with your legal name before final publication)*
