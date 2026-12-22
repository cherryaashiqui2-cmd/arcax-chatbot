# XPLNR AI by Cognitive Tools: personalised AI teacher & work assistant

A free AI chatbot by **Cognitive Tools** (formerly ARCAX TECHNOLOGIES), founded by P. Uday Charan. It runs entirely on Cloudflare's free tier, as one Cloudflare Worker.

- **Frontend:** React 19, Vite and TypeScript. Markdown rendering via `react-markdown` + `remark-gfm`.
- **Backend:** one Cloudflare Worker endpoint (`worker/index.ts`). It validates input, rate-limits, adds the system prompt and streams the reply.
- **Study mode:** explanations come as a summary card, labelled paragraphs, numbered sections, a Mermaid flowchart (rendered as a diagram), a recap and a short quiz (see `SYSTEM_PROMPT` in `shared/chat-core.ts`).
- **Attachments:** pictures are downscaled to 1024 px JPEG in the browser and answered by the Workers AI vision model (Gemma 4); PDF and text files are read to text in the browser (pdf.js) and sent with the question (max 15,000 characters). Pictures are not saved in history.
- **AI:** Groq (`openai/gpt-oss-120b`) first once its key is set, with automatic fallback to the Cloudflare Workers AI binding (no API key). The default model is `@cf/google/gemma-4-26b-a4b-it`. Any OpenAI-compatible provider (Groq, OpenRouter, Gemini…) can be used instead through env vars.
- **Accounts:** username + password login (no email). Each account is its own SQLite-backed Durable Object (`UserStore` in `worker/accounts.ts`) holding only that user's password hash, sessions and chats, so chats are private and follow the user to any device. Cloudflare creates it on deploy (see `wrangler.toml`); nothing to set up.

## Features
**3D learning world:** Live Tutor lessons happen inside a three.js world (`src/World.tsx`, lazy-loaded): 19 environments (classroom, ancient, medieval, industrial, modern, future, space, ocean, forest, desert, mountains, city, lab, inside the body, Mars, inside a cell, volcano, ancient Rome, the Taj Mahal) with a physical sky, PBR lighting, fog and generated terrain, 360° look-around, the robot and a student avatar standing in it. Walk with WASD/arrow keys (Shift to run) or the on-screen joystick on phones; Sit at a desk in the classroom. Floating particles (dust, ash, spores…), soft shadows, and quality that steps down by itself on slow devices. Classmates turn to face whoever is talking. The tutor starts a topic with a ```scene block (validated in `src/scene.ts`); new trips play a cut-scene: a time machine for history and the future (year counter) or a travel machine for places, with Skip. Off switch in Settings; off by default for reduced motion or low-memory devices.

**Personal platform:** onboarding profile (name, category, class/board or profession, goals, language, style), editable in *My Profile* and sent to the AI as context · Home dashboard · Learning Centre for students (notes, important questions, MCQ quizzes, flashcards, formula sheets, mock exams, study schedules, chapter revision) and Work tools for others (writing, reports, research, plans, brainstorming, tasks, meetings) · interactive quizzes and flashcards · Progress page (accuracy, subjects, weak areas fed back to the AI, streak) · 3D robot (three.js, lazy-loaded) that thinks and talks with live captions in the Live Tutor, and draws labelled diagrams (```drawing SVG blocks, sanitised to plain shapes and text) on the board with a pen, its back turned · voice typing · the robot speaks in a sweet child voice ("XPLNR" is spoken as "Explainer") with pauses and emotional pitch/pace changes. It uses a natural neural voice generated on the user's device in a Web Worker (`src/tts.worker.ts`, voices listed in `src/voices.ts`): Kokoro-82M for English, Hindi, Spanish, French and Portuguese (one ~90 MB model), and a Piper voice for Telugu, Tamil, Marathi, Gujarati, Kannada, Bengali, Urdu, German, Russian, Chinese and Arabic (~63-76 MB each). A language's model downloads from Hugging Face the first time it speaks and is cached by the browser; the text never leaves the device. Until it is ready, on unsupported browsers and for languages without one (Malayalam, Punjabi, Odia, Japanese, Indonesian), the device voice is used. It can be turned off in Settings · forgot password via a one-time recovery code.

Study mode, ✏️ Live Tutor (whiteboard with handwritten notes and hand-drawn diagrams that draw themselves live, plus a plain-text explanation), 22 reply languages, read-aloud (voices come from the device), photo and file attachments (pictures, PDF, text and code files).

New chat · multiple conversations · history sidebar · rename and delete · streaming replies with a typing indicator · Stop button · copy response · Markdown with code blocks and copy-code buttons · Retry on errors · clear messages when the AI is unavailable or rate-limited · dark, light or system theme · "Delete all" in Settings · Enter to send and Shift+Enter for a new line · mobile drawer layout · reduced-motion support.

### Voice credits

All voices were picked for licences that allow commercial use. Credit is required for some of them:

- Kokoro-82M by hexgrad (Apache-2.0): English, Hindi, Spanish, French and Portuguese.
- Piper voices from rhasspy/piper-voices on Hugging Face:
  - Telugu `te_IN-padmavathi` (CC BY 4.0).
  - Tamil, Marathi, Gujarati, Kannada and Bengali `*-google`, from Google's crowd-sourced speech datasets (CC BY-SA 4.0).
  - Urdu `ur_PK-aegis_female` (MIT).
  - German `de_DE-kerstin` (CC0).
  - Russian `ru_RU-denis` (CC0).
  - Chinese `zh_CN-chaowen` (CC0).
  - Arabic `ar_JO-clartts`, from the ClArTTS corpus (CC BY 4.0).
- Text to phonemes: espeak-ng (GPL-3.0) inside piper_phonemize (MIT), compiled to WebAssembly by diffusion-studio/piper-wasm (source: https://github.com/diffusion-studio/piper-wasm). It is shipped unmodified as a separate program that the app runs; its source is at that link.

No commercially licensed Piper voice exists for Hindi (all of them are non-commercial), so Hindi uses Kokoro's `hf_alpha`.

## Project layout
```
worker/index.ts         API: /api/signup, /api/login, /api/logout, /api/me, /api/conversations[/:id], /api/account, /api/chat
worker/accounts.ts      UserStore Durable Object: one private database per account
worker/auth-core.ts     password hashing, username rules, chat validation (unit-tested)
src/Login.tsx           log in / create account screen
shared/chat-core.ts     validation, SSE→text stream, rate limiter (pure; unit-tested)
src/App.tsx             the whole UI
src/store.ts            account chat sync, settings in localStorage, streaming client
src/Markdown.tsx        markdown renderer, copy buttons
src/index.css           design system (dark/light), responsive layout
public/_headers         security headers (CSP, frame denial, nosniff)
tests/core.test.ts      unit tests (npm test)
wrangler.toml           Cloudflare Worker config: static assets + Workers AI binding
```

## Develop
```bash
npm install
npm run dev        # UI only, http://localhost:5173 (no /api: chat shows an error)
npm test           # unit tests
npm run preview    # full stack via wrangler; Workers AI needs `npx wrangler login` first
```

## Deploy (Cloudflare Workers, free)
**Option A: Git-based auto-deploy (recommended).**
1. Cloudflare dashboard → Compute → Workers & Pages → Create application → From Git repository → Connect GitHub → pick this repo.
2. Build command `npm run build`, deploy command `npx wrangler deploy`. If the repo root isn't this folder, set the root directory to it.
3. `wrangler.toml` supplies the `AI` binding and the static-asset settings.
4. Every push to `main` redeploys automatically. Your URL is `https://arcax-chatbot.<your-subdomain>.workers.dev`.

**Option B: CLI.** `npx wrangler login`, then `npm run deploy`.

### Free AI providers (worker/providers.ts)
Each request tries these in order and uses the first that answers. A provider without its key is skipped:

| # | Provider and model | Secret | Pictures |
|---|---|---|---|
| 1 | Groq `openai/gpt-oss-120b` | `AI_API_KEY` | no |
| 2 | Groq `openai/gpt-oss-20b` (separate daily limit) | `AI_API_KEY` | no |
| 3 | OpenRouter `openrouter/free`, only providers that don't keep prompts (`data_collection: deny`) | `OPENROUTER_API_KEY` | yes |
| 4 | Workers AI Gemma 4, then Llama 3.3 70B, Llama 4 Scout and Mistral Small 3.1 (no key) | none | Gemma, Scout, Mistral |

When a provider answers 429 or "quota exceeded", the `ProviderLimits` Durable Object records it as used up until its reset time (`retry-after` and rate-limit headers, otherwise the next 00:00 UTC for daily limits, or one minute). Requests skip it until then. Workers AI's models share one allowance, so they are blocked together. If every provider is busy, the server answers 503 and the app tries once more after 1.5 s before showing the error.

To add a key: Cloudflare dashboard → Workers & Pages → arcax-chatbot → Settings → Variables and Secrets → Add → type **Secret** → name and value → Deploy. Never put keys in `wrangler.toml` or the code.

Checked and left out (Dec 2026):
- GitHub Models: retired 30 July 2026.
- Mistral: the free plan has no API use.
- Hugging Face: no free credits for free accounts.
- NVIDIA: trial credits for prototyping only.
- Cerebras: needs a card, and its credits expire.
- Cohere: trial keys are for testing only.
- Ollama Cloud: the free plan pays per token.
- Google Gemini: free-tier prompts are used to improve Google products and may be read by human reviewers, and its terms forbid apps likely to be used by under-18s.
- Groq's Qwen 3.8 27B: a "preview" model for evaluation only.

**Study tools:** *Save for review* on any flashcards → the 🔁 Review page (sidebar, or Progress on phones) brings each card back with spaced repetition (Leitner boxes: 1, 3, 7, 16, 35, 90 days; a missed card comes back the same day), stored in the user's account (`shared/decks.ts`, up to 50 decks of 40 cards). The same page has a 25/5-minute focus timer. **Fact check:** for plain "what/who/where is X" and "tell me about X" questions, the server fetches the opening of X's English Wikipedia article (cached a day, at most 1.2 s) and gives it to the AI as a reference, so facts are less likely to be made up.

### Friends and private chat (3D World)
- **Public class chat:** stays the fixed safe phrases and emoji (students may be children).
- **Friend requests:** sent from a classmate's name or by username. Typed private chat works only once both sides have accepted.
- **Message filter (`worker/friends-core.ts`):** refuses phone numbers and long numbers, emails, links, social-media handles and "where do you live", plus rude words in English, Hindi and Telugu, including spaced-out, repeated-letter and l33t spellings. It is a word list, not a full moderation service.
- **Storage:** each person's own account store keeps the newest 200 messages per friend.
- **Invites:** friends can invite each other to their class server; an invite lasts 15 minutes.
- **Block:** ends the friendship and stops messages.
- **Report:** also blocks, and saves the reason plus the last 20 messages for review.
- **Live:** while the 3D World is open, each person keeps one WebSocket to their own account store (`/api/live`), so messages, requests, invites, the green online dot and "typing…" arrive instantly (a 60 s check is the fallback). Typing signals are never stored.

**Reading reports:**
1. Add a Secret `ADMIN_TOKEN` (any long random text, 16+ characters), the same way as the AI keys.
2. Open `https://<your site>/admin.html` and paste the token (or use `curl -H "Authorization: Bearer <ADMIN_TOKEN>" https://<your site>/api/admin/reports`).

### Reliability & speed
- **Installable and offline-ready:** a service worker (`public/sw.js`) keeps the app files and 3D models on the device, so repeat visits open instantly. Without internet the app opens and says it is offline (it retries when the connection is back). Chats and the API are never cached by it.
- **Caching:** hashed app files are cached for a year; 3D models for a day, then refreshed in the background.
- **Error reports:** unexpected errors in students' browsers (message and code location only, at most 5 per page load, no chat text) are printed to the Worker log: `npx wrangler tail` or the Cloudflare dashboard → Workers → arcax-chatbot → Logs. Nothing is stored.
- **Backups:** each account is a Durable Object with SQLite storage, which Cloudflare keeps restorable to any point in the last 30 days (Point-in-Time Recovery).

## Free-tier limits (checked Dec 2026)
- **Groq:** the published free limits are per model: `openai/gpt-oss-120b` and `openai/gpt-oss-20b` each allow 10 requests a minute, 100 a day and 200K tokens a day. See your own at console.groq.com/settings/limits.
- **OpenRouter:** free models allow 20 requests a minute and 50 a day per account (1,000 a day once $10 of credit has ever been bought).
- **Workers AI:** 10,000 neurons/day free, shared by all its models, reset at 00:00 UTC. When it runs out, users see "Today's free AI usage limit has been reached." With this model, that's very roughly a few hundred short replies a day. Some newer models require the paid plan, which is why this one was chosen.
- **Workers:** 100,000 requests/day, 10 ms CPU per request (waiting on the AI doesn't count). Static asset requests are free and unlimited.

## Security & privacy
- There are no keys in the code or the frontend. The provider key (if any) is a server-side secret. `.dev.vars` and `.env*` are git-ignored.
- `/api/chat` accepts only POST and rejects cross-origin browser calls. Input is validated: roles, max 8,000 chars per message, a 24,000-char context budget, and 300 KB per request.
- **Rate limit:** 15 requests/min per IP. This is *best-effort and per-isolate*. For hard limits, add Cloudflare's Rate Limiting binding or a WAF rule.
- Model output is rendered as escaped Markdown (no raw HTML), and links open with `noopener`. A strict CSP is applied.
- **Accounts:** passwords are stored only as PBKDF2-SHA256 hashes (100,000 rounds, per-account salt). Sessions are random 256-bit tokens in an `HttpOnly; Secure; SameSite=Strict` cookie, stored server-side as SHA-256 hashes and valid 30 days. Five wrong passwords lock the account for 15 minutes. Login/sign-up: 10 tries/min per IP, 20 new accounts/hour per IP. Every API except login/sign-up requires a valid session, including `/api/chat`.
- **Data:** each user's chats (text and attached file text; pictures are not saved) are stored in their own account storage on Cloudflare. Up to 300 chats per account, 1 MB each. Users can delete chats, all chats, or the whole account in Settings. No email, cookies other than the login session, or analytics. **Forgot password:** a one-time 20-character recovery code is shown at sign-up (and can be regenerated in Settings); it's stored only as a SHA-256 hash, rotated after use, and a reset logs out all devices. There's no email reset. Wrong codes count toward the lockout. **Profile and quiz scores** (up to 2,000 results) are stored in the same account storage; users can clear the profile, reset progress, or delete the account. Message text is sent to the AI provider (Groq, OpenRouter or Cloudflare) to generate replies. For "what is X" questions only the topic words (e.g. "photosynthesis") are sent to Wikipedia, never the rest of the chat or anything about the user. Saved flashcard decks are kept in the same account storage and deleted with it.
- The site is cross-origin isolated (`COOP: same-origin`, `COEP: credentialless`) so the voice can use several CPU cores, and sends no referrer (Hugging Face refuses model downloads referred by workers.dev sites); the CSP allows `wasm-unsafe-eval` and connections to Hugging Face only for the voice model download.
- Settings (theme, language, voice) are kept per account in the browser's localStorage.
