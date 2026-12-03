# SWR AI Agent: Copilot Instructions

Use this file as the primary repository context when generating code, reviewing changes, or answering questions.

## Mission

SWR AI Agent is a general-purpose Next.js web client and API layer that:
- Authenticates users (placeholder credentials in `src/lib/auth-provider.ts`; final plan TBD)
- Stores an encrypted HttpOnly session cookie
- Connects to one or more MCP servers
- Streams chat responses with tool calls via SSE
- Persists chat sessions and named sessions (local file in dev, DynamoDB in production)

## Tech Stack

- Next.js 16 App Router
- React 19 + TypeScript (strict mode)
- Vercel AI SDK (`ai`, `@ai-sdk/openai`, `@ai-sdk/mcp`)
- jose for JWT session encryption
- AWS DynamoDB (production session storage)

## Architecture Overview

### UI Layer

- `app/layout.tsx`: wraps app with `AuthProvider` and `AuthGate`
- `app/page.tsx`: main chat UI, model selector, chart rendering, stream handling, named session UX
- `components/AuthContext.tsx`: auth state machine, login/logout, session restore
- `components/AuthGate.tsx`: blocks chat until authenticated
- `components/LoginScreen.tsx`: login form

### API Layer

- `app/api/auth/login/route.ts`: validates credentials via the placeholder auth provider and sets `swr_session` cookie
- `app/api/auth/me/route.ts`: restores authenticated user from cookie
- `app/api/auth/logout/route.ts`: clears cookie
- `app/api/servers/route.ts`: returns configured server list (adds synthetic `__all__` when multiple)
- `app/api/chat/route.ts`: core chat endpoint, multi-server MCP tool loading, streaming tokens/status/results
- `app/api/chat/restore/route.ts`: copies a named session into a live chat session so follow-ups keep context
- `app/api/sessions/route.ts`: CRUD for named sessions

### Shared Libraries

- `src/lib/auth-session.ts`: encrypt/decrypt cookie payload and build user system context
- `src/lib/server-registry.ts`: load MCP servers from `mcp.servers.json`, env fallback, validate config
- `src/lib/session-store.ts`: chat session read/write and conversation prompt assembly

### CLI

- `src/index.ts`: CLI for listing servers and running a single prompt against MCP tools

## Data and State Rules

### Authentication and Scope

- Session cookie name: `swr_session`
- Cookie contains encrypted user payload (HS256 JWT via `SESSION_SECRET`)
- Authentication and authorization plan is TBD; `organizationId` and related session fields are placeholders

### Session Persistence

- Unnamed chat sessions:
  - Dev: `.data/sessions/*.json`
  - Prod: DynamoDB with 7-day TTL
- Named sessions:
  - Dev: `.data/named-sessions/<userId>/*.json`
  - Prod: DynamoDB item type `named-session`, no TTL (persistent)

### Server Selection

- If multiple servers are configured, default selection is synthetic `__all__`
- In `__all__` mode, tools are merged from all connected servers
- Tool name collisions are disambiguated as `serverName__toolName`

## Chat Pipeline (app/api/chat/route.ts)

1. Parse request: message, optional sessionId/serverName/model
2. Restore authenticated user from cookie and build user context
3. Get or create session, append user message
4. Resolve requested MCP server(s), connect clients in parallel
5. Load tools from each server and merge tool manifest
6. Fetch resource/prompt context (with 5-minute in-memory caches)
7. Call `streamText` with OpenAI model and merged tools
8. Emit SSE events (`status`, `token`, `result`, `error`)
9. Save assistant response and close clients

## Coding Conventions

- Keep TypeScript strict-safe and avoid `any` unless integration boundaries require it
- Preserve existing API contracts and SSE event shapes unless a migration is intentional
- Avoid introducing new global state when request-scoped state is sufficient
- Keep local dev and production storage parity when changing session behavior
- Keep auth behavior backward compatible (cookie name, payload fields, expiry)

## High-Risk Areas (Read Before Editing)

- `app/api/chat/route.ts`: tool orchestration, SSE event protocol, system prompt rules
- `app/page.tsx`: streaming UX and chart/export logic
- `app/api/sessions/route.ts`: user scoping and CRUD semantics
- `src/lib/auth-session.ts`: cookie encryption and session compatibility

## Required Checks After Changes

1. `npm run check`
2. Verify login -> chat -> logout flow
3. Verify server list and `__all__` behavior
4. Verify streaming response renders and stop-stream behavior
5. Verify named session save/load/restore path

## Environment Variables

Core variables used by this app:
- `OPENAI_API_KEY`
- `OPENAI_MODEL`
- `SESSION_SECRET`
- `MCP_SERVER_URL`
- `MCP_TRANSPORT`
- `MCP_HEADERS_JSON` (optional)
- `AWS_REGION`
- `DYNAMODB_TABLE`
- `AUTH_PLACEHOLDER_USERNAME`
- `AUTH_PLACEHOLDER_PASSWORD`

## Change Guidance for Copilot

When proposing edits:
- Prefer minimal, targeted changes over broad refactors
- Keep behavior stable unless explicitly asked to change behavior
- If changing route contracts, update both UI caller and route implementation
- If adding new session/user fields, keep serialization compatibility with existing records
- Include brief comments only where logic is non-obvious
