# SWR AI Agent

A general-purpose AI agent. Built with Next.js and the Vercel AI SDK, it connects to a FastMCP server to provide a chat interface for working with the tools that server exposes.

---

## Prerequisites

Before setting up, make sure you have the following installed:

- [Node.js](https://nodejs.org/) v18 or higher
- [npm](https://www.npmjs.com/) (comes with Node.js)
- Git
- Access to a running MCP server (separate environment)

---

## Project Structure

```
swr-ai-agent/
├── app/                      # Next.js frontend (UI + API routes)
│   ├── api/
│   │   ├── auth/
│   │   │   ├── login/        # POST  — validates credentials, sets session cookie
│   │   │   ├── me/           # GET   — returns current user from session cookie
│   │   │   └── logout/       # POST  — clears session cookie
│   │   ├── chat/             # Chat API route (SSE streaming)
│   │   └── servers/          # Server list API route
│   └── page.tsx              # Main chat UI
├── components/
│   ├── AuthContext.tsx        # React auth state — session restore, login, logout
│   ├── AuthGate.tsx           # Blocks chat until authenticated, UserBadge for header
│   └── LoginScreen.tsx        # Login form
├── src/lib/
│   ├── auth-session.ts        # Session encrypt/decrypt (jose JWT), system context builder
│   ├── server-registry.ts     # MCP server config loader
│   └── session-store.ts       # Chat session persistence
├── public/                   # Static assets (logo, etc.)
├── .env.example              # Environment variable template
├── mcp.servers.example.json  # MCP server config template
└── package.json
```

---

## 1. Clone the Repository

```bash
git clone https://github.com/srogouski/swr-ai-agent.git
cd swr-ai-agent
```

---

## 2. Install Dependencies

```bash
npm install
```

---

## 3. Configure Environment Variables

Copy the example file and fill in the values:

```bash
# Windows
Copy-Item .env.example .env

# Mac/Linux
cp .env.example .env
```

Open `.env` and set:

```
OPENAI_API_KEY=your_openai_api_key_here
OPENAI_MODEL=gpt-4.1-mini
SESSION_SECRET=your_session_secret_here
AUTH_PLACEHOLDER_USERNAME=your_username
AUTH_PLACEHOLDER_PASSWORD=your_password
```

`AUTH_PLACEHOLDER_USERNAME` and `AUTH_PLACEHOLDER_PASSWORD` are the temporary login credentials used until the final authentication plan is determined (see [Authentication](#authentication)).

Generate a `SESSION_SECRET` with:
```bash
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

> **Note:** Never commit your `.env` file — it contains secrets and is excluded by `.gitignore`.

---

## 4. Configure MCP Servers

Copy the example server config:

```bash
# Windows
Copy-Item mcp.servers.example.json mcp.servers.json

# Mac/Linux
cp mcp.servers.example.json mcp.servers.json
```

The example file lists public MCP servers that need no login, so the app works right away for testing:

| Server | What it provides |
|---|---|
| `deepwiki` | Questions about public GitHub repos |
| `gitmcp` | Docs and code search for any GitHub repo |
| `msdocs` | Microsoft Learn documentation |
| `context7` | Up-to-date library documentation |
| `cloudflare-docs` | Cloudflare documentation |
| `musicbrainz`, `musicbrainz-pipeworx` | Artists, bands, albums and tracks |
| `strasmore` | US stock, options, SEC filing and economic data (queried with SQL) |

These are run by third parties, so availability and data quality are not guaranteed. Do not use them for anything sensitive.

To connect your own server, edit `mcp.servers.json` and add an entry. Add `headers` if the server needs a token:

```json
"my-server": {
  "transport": "http",
  "url": "https://example.com/mcp",
  "headers": { "Authorization": "Bearer YOUR_TOKEN" }
}
```

> **Note:** `mcp.servers.json` is gitignored because it can contain tokens. Never put real tokens in `mcp.servers.example.json`, which is committed.

---

## 5. Start the Web App

Make sure your MCP server is running in its own environment, then:

```bash
npm run dev:web
```

Open your browser and go to: `http://localhost:3000`

---

## 6. Using the App

1. Navigate to `http://localhost:3000` — the login screen will appear
2. Enter your username and password
3. Once authenticated, select a server from the dropdown (e.g. `default-mcp-server`)
4. Type a prompt in the chat box and press **Send** or **Enter**
5. The agent will use the available tools to answer your request, scoped to your account
6. Use **New Session** to reset the conversation
7. Use **Print / Export Session** to export the full conversation
8. Each agent response has **Copy** and **Print** buttons for individual export
9. Click **Sign Out** in the header to end your session

---

## Available npm Scripts

| Script | Description |
|--------|-------------|
| `npm run dev:web` | Start Next.js development server |
| `npm run build:web` | Build Next.js for production |
| `npm run start:web` | Run built Next.js app |
| `npm run dev` | Run CLI client |
| `npm run servers` | List configured MCP servers |
| `npm run build` | Build CLI + web |
| `npm run check` | Run TypeScript type check |

---

## Authentication

### How it works

> **Status:** The authentication and authorization approach for the SWR AI Agent is still to be determined. Until then, login uses a single placeholder credential pair from `AUTH_PLACEHOLDER_USERNAME` / `AUTH_PLACEHOLDER_PASSWORD`, implemented in `src/lib/auth-provider.ts`. Replace that file's `authenticate()` function when the plan is chosen.

Whatever method is chosen, the intended design is:

- Credentials are validated server-side and are never stored in the browser.
- On success, the user's identity is encrypted into a secure HttpOnly session cookie (8 hour expiry).
- Every agent prompt includes the signed-in user's identity.

**Session security:**
- Credentials are validated server-to-server (the browser never calls the authentication provider directly)
- The session JWT is stored in an HttpOnly cookie — JavaScript cannot read it
- `SESSION_SECRET` encrypts the cookie — must be set in both `.env` and the ECS Task Definition environment variables
- Sessions expire after 8 hours

---

