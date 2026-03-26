# Calendar Assistant

An AI-powered calendar tool that connects to your Google Calendar and Gmail, surfaces proactive weekly insights on login, and lets you manage your schedule through natural language — including creating, deleting, and emailing directly from chat.

---

## What it does

- **Proactive weekly brief** — on sign-in, the agent analyzes your calendar and surfaces 3 specific insights before you type anything
- **Natural language scheduling** — create events, block focus time, and set up recurring meetings by describing them in plain English
- **Event deletion** — delete events via chat ("cancel my 3pm Friday") or by clicking any event on the calendar
- **Send emails** — the agent checks your free slots, drafts a scheduling email, and sends it via Gmail in one flow
- **Meeting pattern analysis** — understand where your time goes, which days are most fragmented, and how to reclaim focus hours

---

## Tech stack

| Layer | Choice |
|---|---|
| Frontend | React + TypeScript (Vite) |
| Backend | Node.js + Express + TypeScript |
| Auth | Google OAuth 2.0 (`express-session`) |
| Calendar | Google Calendar API (`googleapis`) |
| Email | Gmail API (`googleapis`) |
| AI | Claude Opus 4.6 (`@anthropic-ai/sdk`) |
| Streaming | Server-Sent Events (SSE) over HTTP |

---

## Prerequisites

- Node.js 18+
- A [Google Cloud project](https://console.cloud.google.com) with the Calendar API and Gmail API enabled
- An [Anthropic API key](https://console.anthropic.com)

---

## Setup

### 1. Clone the repo

```bash
git clone <your-repo-url>
cd tenex_project
```

### 2. Configure Google OAuth

1. Go to [Google Cloud Console](https://console.cloud.google.com) → **APIs & Services** → **Credentials**
2. Click **Create Credentials** → **OAuth 2.0 Client ID** → **Web application**
3. Under **Authorized redirect URIs**, add:
   ```
   http://localhost:3001/api/auth/callback
   ```
4. Copy the **Client ID** and **Client Secret**
5. Go to **APIs & Services** → **Enabled APIs** and enable both:
   - **Google Calendar API**
   - **Gmail API**

### 3. Configure the backend environment

```bash
cp backend/.env.example backend/.env
```

Open `backend/.env` and fill in your values:

```env
GOOGLE_CLIENT_ID=your_client_id_here
GOOGLE_CLIENT_SECRET=your_client_secret_here
GOOGLE_REDIRECT_URI=http://localhost:3001/api/auth/callback
ANTHROPIC_API_KEY=your_anthropic_api_key_here
SESSION_SECRET=any_long_random_string
FRONTEND_URL=http://localhost:5173
PORT=3001
```

### 4. Install dependencies

```bash
# Backend
cd backend && npm install

# Frontend
cd ../frontend && npm install
```

---

## Running the app

Open two terminals:

**Terminal 1 — backend**
```bash
cd backend
npm run dev
```
Server starts on `http://localhost:3001`

**Terminal 2 — frontend**
```bash
cd frontend
npm run dev
```
App opens at `http://localhost:5173`

Sign in with your Google account. The app requests calendar read/write access and Gmail send access.

> **Note:** If you previously signed in, sign out and back in once to grant the updated permissions (calendar events + Gmail send).

---

## Project structure

```
tenex_project/
├── backend/
│   ├── src/
│   │   ├── index.ts              # Express app, middleware, route registration
│   │   ├── lib/
│   │   │   ├── googleClient.ts   # OAuth2 client factory + token refresh logic
│   │   │   └── calendarUtils.ts  # fetchEvents, computeStats, findFreeSlots
│   │   ├── routes/
│   │   │   ├── auth.ts           # Google OAuth flow (login, callback, status, logout)
│   │   │   ├── calendar.ts       # GET + DELETE /api/calendar/events
│   │   │   ├── chat.ts           # POST /api/chat/message — SSE streaming agent loop
│   │   │   └── brief.ts          # GET /api/brief — proactive weekly analysis
│   │   └── types/
│   │       └── session.d.ts      # express-session type augmentation
│   ├── .env.example
│   ├── package.json
│   └── tsconfig.json
│
└── frontend/
    ├── src/
    │   ├── App.tsx               # Root: auth state, brief fetch, calendar/chat layout
    │   ├── App.css               # All styles
    │   ├── types.ts              # Shared TypeScript types
    │   └── components/
    │       ├── LoginPage.tsx     # Google sign-in screen
    │       ├── CalendarView.tsx  # Week grid with click-to-delete event popup
    │       └── ChatInterface.tsx # SSE streaming chat with tool status indicators
    ├── package.json
    ├── tsconfig.json
    └── vite.config.ts            # Dev server + proxy to backend
```

---

## How the agent works

The chat backend runs a tool-use loop with Claude Opus 4.6. Each user message triggers an agentic loop (capped at 8 iterations) where Claude can call any combination of:

| Tool | What it does |
|---|---|
| `get_calendar_events` | Fetches raw events for a date range |
| `analyze_meeting_patterns` | Computes stats: total hours, busiest day/time, most frequent meetings |
| `find_free_slots` | Returns available gaps during work hours for a given duration |
| `create_calendar_event` | Creates a new event (supports recurrence via RRULE) |
| `delete_calendar_event` | Deletes an event by ID |
| `send_email` | Sends an email via Gmail (to, subject, body, optional CC) |

Responses stream back to the frontend via SSE. The frontend reads the stream with `fetch` + `ReadableStream` — no WebSocket dependency.

The weekly brief (`/api/brief`) is a separate one-shot call: it fetches the current week's events, computes stats server-side, and asks Claude for a 3-bullet narrative. This runs immediately on login with no user prompt.

---

## Example prompts to try

```
Block every Monday and Wednesday 8–10am as focus time
```
```
How much time am I spending in meetings this week?
```
```
Cancel my 3pm meeting on Friday
```
```
Email sarah@example.com to schedule a 30-minute catch-up — check my free slots first
```
```
Which days are my most fragmented? How would you recommend I fix that?
```
```
Add a team standup Mon/Wed/Fri at 9:30am
```

---

## Key design decisions

**SSE over WebSockets** — streaming responses from a stateless POST endpoint is simpler to deploy and debug than a persistent WebSocket connection. The trade-off is that SSE is unidirectional, but that's all we need.

**Server-side tool execution** — all Google API calls happen on the backend. The AI model receives structured results, never raw credentials or tokens.

**Token refresh** — the `googleClient.ts` library listens for the googleapis `tokens` event and automatically persists refreshed tokens back to the session. Access tokens expire after 1 hour; this handles it transparently.

**Proactive brief** — the brief blocks login by ~2 seconds. This is intentional: the pause signals that real computation is happening and gives the insight more weight than an instant response would.

**Click-to-delete** — events are clickable on the calendar, opening a popup with details and a delete button. Combined with chat-based deletion, both power users and casual users have a natural path.

---

## Production considerations

- **Sessions** are stored in-memory and won't survive a server restart. For production, swap `express-session` for a Redis-backed store (`connect-redis`)
- **`SESSION_SECRET`** must be a long, random, secret string in production — not a placeholder
- **`secure: true`** on cookies requires HTTPS — set `NODE_ENV=production` to enable it automatically
- **CORS** `FRONTEND_URL` must match your deployed frontend origin exactly
