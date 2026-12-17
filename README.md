# HealthUp Training Coach

> **Live app:** https://YOUR-VERCEL-URL
> **API health check:** https://YOUR-RENDER-URL/health
> **Demo login:** `demo@healthup.dev` / `Demo!Pass123` (open the **Coach** tab and press Send)
> **Demo video:** YOUR-DRIVE-LINK
>
> Please use Chrome with default privacy settings (the auth cookies are cross-site). The API runs on a free tier that sleeps when idle, so the first request can take up to a minute.

HealthUp is a gym and habit tracker (workouts, habits, streaks, a heatmap). This repo adds an **AI Training Coach**: an agent that reads your goal and your training history, checks whether a lift has stalled, and proposes a weekly training plan that you approve before anything is saved.

It is a real agent, not a chatbot: the model decides which tools to call, in which order, over several steps, and its actions are limited, logged and approved by the user.

- **Backend:** Node, Express 5, MongoDB (Mongoose), Zod, JWT cookie auth, Socket.IO
- **Agent:** Vercel AI SDK + Gemini function calling, tools served over MCP
- **Frontend:** Vite + React + TypeScript (`client/`)

## Features

- **Goal planner.** Set a goal (fat loss, muscle gain, strength, recomposition), a target date, days per week, equipment and experience.
- **Training Coach agent.** Calls `get_goal`, `get_history` and `detect_plateau`, then `propose_plan` with a weekly split that fits your goal.
- **Live timeline.** Every step, tool call and result streams to the UI over SSE, with a Stop button that cancels the model call.
- **Human approval.** The agent can only *propose*. Saving needs your click, and the saved plan becomes your active plan.
- **Countdown dashboard.** Days left until the goal date, today's session from the active plan, and a GitHub-style consistency heatmap of the last 12 weeks.
- **Workout logging.** Log a workout for today or an earlier day, with the previous session's sets shown next to each exercise.
- **MCP server.** The same tools are available to any MCP client (`npm run mcp`).
- **Guardrails and logging.** Every model and tool call is logged to MongoDB with timing and tokens.
- **The base app:** secure auth with rotating refresh tokens, workouts with "previous session" sets, habit streaks and a heatmap, Epley 1RM prediction, and Socket.IO sync across devices.

## Architecture

```mermaid
flowchart LR
  subgraph Browser["Browser (Vercel)"]
    UI["React app<br/>Dashboard / Goal / Coach"]
  end

  subgraph API["Express API (Render)"]
    Router["POST /api/agent/run<br/>JWT cookie auth, zod prompt check"]
    Agent["runAgent<br/>Vercel AI SDK, max 6 steps"]
    MCPC["MCP client<br/>(in-memory transport)"]
    MCPS["MCP server, one per request<br/>userId fixed from the JWT"]
    Tools["Tools<br/>get_goal, get_history,<br/>detect_plateau, propose_plan"]
    Pending["Pending plans<br/>(memory, 30 min)"]
    Approve["POST /api/agent/approve"]
  end

  Gemini["Gemini API"]
  DB[("MongoDB Atlas<br/>workouts, goals, plans, agent_logs")]
  Ext["External MCP client<br/>(npm run mcp, stdio)"]

  UI -- "fetch + SSE stream" --> Router
  Router --> Agent
  Agent <-- "function calling" --> Gemini
  Agent --> MCPC --> MCPS --> Tools
  Tools --> DB
  Tools -- "propose_plan" --> Pending
  Agent -- "step, tool call, result, text, plan" --> UI
  UI -- "Approve (planId)" --> Approve
  Approve -- "takes the plan once" --> Pending
  Approve -- "saves as active plan" --> DB
  Ext -.-> MCPS
```

**One run, step by step**

1. The browser sends `POST /api/agent/run` with the prompt. `userauth` verifies the access-token cookie and puts the user on `req.user`.
2. `runAgent` builds an MCP server for *this* user and connects an MCP client to it in memory.
3. Gemini sees the tools the MCP server advertises. It calls them one step at a time (at most 6 steps). Each call goes model -> MCP client -> MCP server -> tool -> MongoDB.
4. Every step is written to the SSE stream, so the UI shows the timeline as it happens.
5. `propose_plan` validates the plan with Zod and puts it in a pending store. It does **not** write to the database.
6. The user clicks Approve. `POST /api/agent/approve` takes that plan out of the store (once, only for that user), saves it and marks it as the active plan.
7. If the model does not finish within 60 seconds (`AGENT_TIMEOUT_MS`), the run ends with an error event and the Gemini call is cancelled.

## Setup

**Requirements:** Node 22+, a MongoDB database (Atlas free tier works) and a Gemini API key from [Google AI Studio](https://aistudio.google.com/apikey).

```bash
# backend
npm install
cp .env.example .env     # then fill in the values below
npm run seed             # demo user, a goal and 8 weeks of workouts (bench plateaus)
npm run dev              # http://localhost:7777/health

# frontend (second terminal)
cd client
npm install
cp .env.example .env     # VITE_API_URL=http://localhost:7777
npm run dev              # http://localhost:5173
```

Log in with the demo user: `demo@healthup.dev` / `Demo!Pass123`, open **Coach**, and press Send.

### Environment variables

| Variable | Where | Required | Meaning |
| --- | --- | --- | --- |
| `MONGODB_URI` | backend | yes | MongoDB connection string, including the database name |
| `JWT_ACCESS_SECRET` | backend | yes | Signs 1 hour access tokens (use a long random string) |
| `JWT_REFRESH_SECRET` | backend | yes | Signs 7 day refresh tokens (a different random string) |
| `CLIENT_URL` | backend | yes | The React app's origin, **no trailing slash**. Used for CORS with credentials and for Socket.IO |
| `GEMINI_API_KEY` | backend | for the coach | Without it `/api/agent/run` answers 503 |
| `GEMINI_MODEL` | backend | recommended | Pin a model that works for your key, for example `gemini-3.5-flash-lite`. The built-in default (`gemini-flash-latest`) did not answer for my key |
| `AGENT_TIMEOUT_MS` | backend | no | Overall deadline for one agent run. Default 60000 |
| `NODE_ENV` | backend | in production | `production` makes cookies `SameSite=None` and trusts the proxy |
| `PORT` | backend | no | Default 7777. Render sets it for you |
| `MCP_USER_EMAIL` | backend | for `npm run mcp` | The one user the standalone MCP server acts as |
| `VITE_API_URL` | client | yes | The backend's public URL, no trailing slash. Read at build time |

Generate secrets with: `node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"`

### Scripts

| Command | What it does |
| --- | --- |
| `npm run dev` / `npm start` | Run the API (nodemon / plain node) |
| `npm run seed` | Create or reset the demo user, goal and workouts |
| `npm test` | 24 Supertest and MCP tests with a mock model and an in-memory database (no Atlas, no Gemini) |
| `npm run gemini-check` | Makes one tiny real Gemini request with a 15 second timeout and prints OK or the exact error (never prints the key) |
| `npm run mcp` | Serve the tools over stdio for an external MCP client (needs `MCP_USER_EMAIL`) |

### Using the MCP server from another client

```json
{
  "mcpServers": {
    "healthup": {
      "command": "node",
      "args": ["src/mcp/stdio.js"],
      "cwd": "/path/to/healthup-backend",
      "env": { "MCP_USER_EMAIL": "demo@healthup.dev" }
    }
  }
}
```

The server acts as that one user, because stdio has no login.

## API

New routes (all need a logged-in user):

| Method | Path | What it does |
| --- | --- | --- |
| POST | `/api/agent/run` | `{ prompt }` (max 500 chars). Streams SSE events: `step_start`, `tool_call`, `tool_result`, `tool_error`, `text`, `plan_pending`, `error`, `done` |
| POST | `/api/agent/approve` | `{ planId }`. Saves the pending plan as the active plan |
| GET | `/api/agent/logs` | The user's recent model and tool calls |
| GET / PUT | `/api/goal` | Read or replace the user's goal |
| GET | `/api/plan/active` | The active plan |
| GET | `/api/plan/today?date=YYYY-MM-DD` | Today's session, or `session: null` on a rest day |
| GET | `/workouts/heatmap?from&to&tz` | Workouts per day (with at least one finished set) in the user's timezone, for the heatmap |
| POST | `/workouts` | Now also accepts `date` (`YYYY-MM-DD`) to log an earlier day |
| GET | `/health` | Health check (no auth, no database) |

Other routes: `/signup`, `/login`, `/logout`, `/refresh`, `/profile`, `/workouts` (+ `/active`, `/previous`, `/predict`), `/habits` (+ `/heatmap`, `/streaks`, `/:id/toggle`).

## Deployment

Backend on **Render**, database on **MongoDB Atlas**, frontend on **Vercel**.

**1. MongoDB Atlas**
- Create a database user with a strong password.
- Network Access: allow `0.0.0.0/0` (Render's free tier has no fixed IP).
- Copy the connection string and add the database name, for example `.../healthup?retryWrites=true&w=majority`.

**2. Render (Web Service)**
- New Web Service from this repo. Runtime Node, build command `npm install`, start command `npm start`, health check path `/health`.
- Environment: `NODE_ENV=production`, `MONGODB_URI`, `JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET`, `GEMINI_API_KEY`, `GEMINI_MODEL`, and `CLIENT_URL` (set in step 4).
- Note the service URL, for example `https://healthup-api.onrender.com`.
- The free tier sleeps after inactivity, so the first request after a pause is slow. Open `/health` before a demo.

**3. Vercel (frontend)**
- New Project from this repo, **Root Directory `client`**, framework Vite (build `npm run build`, output `dist`).
- Environment: `VITE_API_URL=https://<your-render-service>.onrender.com` (no trailing slash).
- `client/vercel.json` sends every path to `index.html`, so reloading a page does not 404.

**4. Connect them**
- On Render set `CLIENT_URL` to the final Vercel URL (no trailing slash) and redeploy. CORS and Socket.IO only allow that origin.
- If you change `VITE_API_URL`, redeploy the frontend, because Vite bakes it in at build time.
- Use the production Vercel URL, not a preview URL: preview URLs are different origins and CORS will reject them.

**5. Demo data**
- From your machine: `MONGODB_URI=<atlas uri> npm run seed`. It creates the public demo login listed at the top of this README.

**6. Check it**
- `https://<render>/health` returns `{"ok":true}`.
- Log in on the Vercel site. In DevTools > Application > Cookies, `accesstoken` and `refreshtoken` should be `HttpOnly`, `Secure`, `SameSite=None`.
- Send a Coach prompt: the timeline should fill in step by step, not all at once. If it appears all at once, something is buffering the stream.

The backend already sets what the deployment needs: `SameSite=None; Secure` cookies and `trust proxy` in production, CORS and Socket.IO limited to `CLIENT_URL` with credentials, and SSE headers (`Cache-Control: no-cache, no-transform`, `X-Accel-Buffering: no`, headers flushed immediately).

## Key decisions

| Decision | Alternative | Why / trade-off |
| --- | --- | --- |
| **Vercel AI SDK** for the loop | A hand-written loop over the Gemini API | The SDK handles function-calling formats, retries and streaming, and gives a hard step limit. A custom loop would show every line but is more code tied to one provider. |
| **MCP** for the tools | Pass the functions straight to the SDK | The tools are defined once and work both for the agent and for any MCP client, and the model sees what the server advertises. Cost: a server, a client and an adapter instead of one object. |
| **In-memory MCP transport, one server per request** | HTTP transport, one shared server | No port, no extra auth, nothing to time out. A per-request server has the user id built in, so the tool arguments never carry an identity. HTTP only matters if tools run elsewhere. |
| **SSE** for streaming | WebSocket | Data flows one way, and SSE is plain HTTP, so cookie auth, CORS and aborting just work. WebSocket is only better for two-way chat. The app already uses Socket.IO for device sync. |
| **`fetch` stream, not `EventSource`** | `EventSource` | `EventSource` cannot POST or be aborted with a signal. The Stop button needs both. |
| **Human approval** before saving | Let the agent save directly | An LLM should not change user data alone. Approve takes a `planId` so the user saves exactly what they saw. Cost: pending plans live in memory, so a restart loses them. |
| **Hard step limit (6) and a 60 second deadline** | Trust the model to stop | Bounds cost and prevents loops and hangs. A normal run needs 5 steps. |
| **Zod everywhere** | Trust the model's JSON | Model output, the goal and every tool result are untrusted. Zod bounds sets, reps, weights, days and text lengths. |
| **Layered prompt-injection defense** | Only a "don't obey the user" prompt | A prompt is not a security boundary. The real limits: tools take no user id, nothing the model can call writes data, the plan must match the goal, and a human approves. |
| **Logging to MongoDB** (`agent_logs`) | Langfuse or another tracing service | One collection gives per-call timing, tokens and errors with no new service or key, and it is shown in the app. Langfuse adds trace trees, prompt versions and dashboards, which pays off with a team or real traffic. |
| **Weekly split** as the plan | A dated calendar of every workout | Small enough for the model to produce reliably and for Zod to bound, and it survives a missed day. |
| **Maths in code, judgment in the model** | Let the model compute 1RM | Epley and the plateau rule are deterministic and testable. The model chooses what to check and writes the plan. |
| **httpOnly cookies** for both tokens | Access token in JS memory | Safer against XSS and matches the existing auth. Cross-site deployment needs `SameSite=None`, which has its own limits (below). |

## Known limitations

- **Cross-site cookies.** Vercel and Render are different sites, so the auth cookies are third-party cookies. Safari and some Chrome privacy settings block them. Putting the frontend and API on sub-domains of one domain (`app.example.com`, `api.example.com`) avoids it.
- **Pending plans are in memory.** A server restart (or a second server instance) loses unapproved plans. Redis, or a `pending` status in MongoDB, would fix it.
- **No conversation memory.** Each run starts fresh; the agent only knows what its tools return. In particular it cannot see the current active plan, and a saved plan cannot be edited: asking the Coach for a new plan is the only way to change it.
- **One plan format.** A weekly split that repeats until the goal date; no progression week by week.
- **Account deletion** does not yet remove a user's goal, plans and agent logs.
- **The MCP server's `propose_plan`** only stores the plan inside that process. There is no approval step outside the app.
- **Gemini quality and limits.** Plans are only as good as the model's answer; Zod guarantees the shape, not the training wisdom. Free-tier keys can be rate limited.
- **Not medical advice.** The app says so on every page.
- **Render free tier** sleeps when idle, so the first request is slow.
- **Tests use a mock model.** They prove the plumbing (limits, auth, MCP, approval, timeout) but not the quality of Gemini's output. The real Gemini flow was checked by hand against the running API; the UI was checked manually in the browser, not with automated tests.

## How I used AI

**AI in the product.** Gemini is the agent's model. It chooses tools and writes the plan. Everything it produces is validated with Zod, limited by the step cap and the timeout, and approved by the user before it is saved.

**AI in building it.** Claude Code (Anthropic's coding agent) wrote much of the agent, MCP layer, goal planner, tests and client in this repo from my instructions. I ran everything, read the key files (agent loop, tools, MCP connection, pending plans, approval route) and fixed what broke.

**A real bug in AI-written code that I had to fix.** The Coach hung on "thinking" and never answered. The AI-generated code defaulted to the `gemini-flash-latest` model, which never responded for my key, and `gemini-2.5-flash` returned a 404 for my account. The `/api/agent/run` route also had no overall deadline, so a hung model call waited forever. I diagnosed it with a small `gemini-check` script that makes one real Gemini request and prints the exact error. I then pinned a working model (`gemini-3.5-flash-lite`) through the `GEMINI_MODEL` environment variable and added a 60 second timeout, so a stuck model now ends with a clear error and the Retry button instead of hanging. A test covers the timeout.

**What I wrote and what I checked.** The base HealthUp backend (auth with rotating refresh tokens, workouts, habits, streaks, the Epley 1RM predictor) is my own earlier work; I restyled several of its helpers to match my coding style. [EDIT THIS LINE so it is exactly true: e.g. say that the Socket.IO sync was added with AI help if that is the case.] For the AI-written parts I reviewed the code, ran the 24 tests, and exercised the whole flow end to end with a real Gemini key (signup, login, token refresh, goal, coach, approve, today's session, stop).

## Project structure

```
src/
  agent/    agent loop, tool specs, zod schemas, pending plans, model setup
  mcp/      MCP server, in-process client adapter, stdio entry
  router/   auth, user, workouts, habits, agent, goal and plan routes
  models/   Mongoose models (user, workout, habit, goal, savedplan, agentlog)
  utils/    validation, errors, Epley/plateau maths, streaks, cookie options
  socket.js Socket.IO sync
scripts/    seed.js, gemini-check.js
tests/      Supertest, MCP and goal tests
client/     Vite + React + TypeScript app
NOTES.md    per-file notes and design decisions
```
