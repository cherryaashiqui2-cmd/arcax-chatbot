# ARCAX AI Chatbot v1.0

A free AI chatbot by **ARCAX TECHNOLOGIES**. It runs entirely on Cloudflare's free tier.

- **Frontend:** React 19, Vite and TypeScript. Markdown rendering via `react-markdown` + `remark-gfm`.
- **Backend:** one Cloudflare Pages Function (`functions/api/chat.ts`). It validates input, rate-limits, adds the system prompt and streams the reply.
- **AI:** Cloudflare Workers AI binding (no API key). The default model is `@cf/google/gemma-4-26b-a4b-it`. Any OpenAI-compatible provider (Groq, OpenRouter, Gemini…) can be used instead through env vars.
- **Storage:** conversations are kept **only in the user's browser** (localStorage). The server stores nothing.

## Features
New chat · multiple conversations · history sidebar · rename and delete · streaming replies with a typing indicator · Stop button · copy response · Markdown with code blocks and copy-code buttons · Retry on errors · clear messages when the AI is unavailable or rate-limited · dark, light or system theme · "Delete all" in Settings · Enter to send and Shift+Enter for a new line · mobile drawer layout · reduced-motion support.

## Project layout
```
functions/api/chat.ts   POST /api/chat (Pages Function: the only backend)
shared/chat-core.ts     validation, SSE→text stream, rate limiter (pure; unit-tested)
src/App.tsx             the whole UI
src/store.ts            localStorage persistence + streaming client
src/Markdown.tsx        markdown renderer, copy buttons
src/index.css           design system (dark/light), responsive layout
public/_headers         security headers (CSP, frame denial, nosniff)
tests/core.test.ts      unit tests (npm test)
wrangler.toml           Cloudflare Pages config + Workers AI binding
```

## Develop
```bash
npm install
npm run dev        # UI only, http://localhost:5173 (no /api: chat shows an error)
npm test           # unit tests
npm run preview    # full stack via wrangler; Workers AI needs `npx wrangler login` first
```

## Deploy (Cloudflare Pages, free)
**Option A: Git-based auto-deploy (recommended).**
1. Push this folder to a GitHub repo.
2. Cloudflare dashboard → Workers & Pages → Create → Pages → Connect to Git → pick the repo.
3. Build command `npm run build`, output directory `dist`. If the repo root isn't this folder, set *Root directory* to it.
4. `wrangler.toml` supplies the `AI` binding. If the dashboard ignores it, add it under Settings → Bindings → Workers AI with the name `AI`.
5. Every push to `main` redeploys automatically. Your URL is `https://<project>.pages.dev`.

**Option B: CLI.** `npx wrangler login`, then `npm run deploy`.

### Switching to another free provider (optional)
Set these in Pages → Settings → Variables and Secrets:
- `AI_BASE_URL`, for example `https://api.groq.com/openai/v1`
- `AI_OPENAI_MODEL`, for example `llama-3.3-70b-versatile`
- `AI_API_KEY` as an **encrypted secret** (`npx wrangler pages secret put AI_API_KEY`). Never commit it.

When both `AI_BASE_URL` and `AI_API_KEY` are set, that provider is used instead of Workers AI.

## Free-tier limits (checked Dec 2026)
- **Workers AI:** 10,000 neurons/day free, reset at 00:00 UTC. When it runs out, users see "Today's free AI usage limit has been reached." With this model, that's very roughly a few hundred short replies a day. Some newer models require the paid plan, which is why this one was chosen.
- **Pages Functions:** 100,000 requests/day (shared with Workers), 10 ms CPU per request (waiting on the AI doesn't count). Static assets are unlimited.
- **Builds:** 500/month.

## Security & privacy
- There are no keys in the code or the frontend. The provider key (if any) is a server-side secret. `.dev.vars` and `.env*` are git-ignored.
- `/api/chat` accepts only POST and rejects cross-origin browser calls. Input is validated: roles, max 8,000 chars per message, a 24,000-char context budget, and 300 KB per request.
- **Rate limit:** 15 requests/min per IP. This is *best-effort and per-isolate*. For hard limits, add Cloudflare's Rate Limiting binding or a WAF rule.
- Model output is rendered as escaped Markdown (no raw HTML), and links open with `noopener`. A strict CSP is applied.
- **Data:** chats live in the visitor's browser only. They are lost if browser data is cleared and are not synced between devices. Message text is sent to the AI provider (Cloudflare by default) to generate replies. No accounts, cookies or analytics.
