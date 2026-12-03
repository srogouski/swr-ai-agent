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

Open `mcp.servers.json` and update the server URLs to point to your MCP server environment.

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

## AWS Deployment (ECS Fargate)

The app can be deployed to AWS ECS Fargate behind an internal load balancer.

**App URL:** `<your-app-url>`

### Deploying

Use the `deploy2.ps1` script to build, push, and redeploy:

```powershell
./deploy2.ps1   # set AWS_ACCOUNT_ID and TARGET_GROUP_ARN env vars first
```

The script will:
1. Build the Docker image
2. Push it to Amazon ECR
3. Force ECS to redeploy with the new image
4. Automatically update the ALB target group with the new task IP

> **Note:** You must be logged into AWS CLI with appropriate permissions to run this script.

### Environment Variables

Add these environment variables to your ECS Task Definition under **Environment variables**:

| Variable | Description |
|---|---|
| `OPENAI_API_KEY` | OpenAI API key |
| `OPENAI_MODEL` | OpenAI model (e.g. `gpt-4.1-mini`) |
| `SESSION_SECRET` | 32+ character random string — must match your `.env` value |
| `AWS_REGION` | AWS region (e.g. `us-east-1`) |
| `DYNAMODB_TABLE` | DynamoDB table name for session storage |
| `MCP_SERVER_URL` | URL of the running MCP server |
| `MCP_TRANSPORT` | MCP transport type (e.g. `http`) |

> **Important:** If `SESSION_SECRET` differs between local and deployed environments, sessions will not be portable between the two.

### Infrastructure Overview

| Resource | Value |
|---|---|
| ECS Cluster | `<your-ecs-cluster>` |
| ECS Service | `<your-ecs-service>` |
| ECR Repository | `mcp-web` |
| Load Balancer | `<your-alb>` (Internal ALB) |
| Target Group | `<your-target-group>` |
| VPC | `<your-vpc-id>` |
| DNS | `<your-app-url>` |

For full deployment setup instructions, see `FARGATE-MIGRATION-README.md`.

### Key files

| File | Purpose |
|---|---|
| `src/lib/auth-session.ts` | JWT encrypt/decrypt using `jose`, system context builder |
| `app/api/auth/login/route.ts` | Validates credentials, sets HttpOnly cookie |
| `app/api/auth/me/route.ts` | Restores session from cookie on page load |
| `app/api/auth/logout/route.ts` | Clears session cookie |
| `components/AuthContext.tsx` | React state management for auth |
| `components/AuthGate.tsx` | Blocks chat UI until authenticated |
| `components/LoginScreen.tsx` | Login form |
| `deploy.ps1` | Deployment script for ECS Fargate |
| `FARGATE-MIGRATION-README.md` | Full Fargate setup and migration guide |
| `CHANGELOG.md` | Task definition revision history |

---

## Troubleshooting

**Agent says "No server selected" or can't connect**
- Make sure the MCP server is running in its environment
- Check that `mcp.servers.json` has the correct URL for your environment

**`npm install` fails**
- Make sure you are using Node.js v18 or higher: `node --version`

**Charts not rendering**
- Charts render automatically when the agent returns labeled numeric data
- Ask the agent to "show counts in a pie chart" or "display as a bar chart"

**App not loading on VPN**
- Make sure you are connected to the network or VPN that can reach the load balancer
- The app is only accessible from within the VPN — it will not load on a regular internet connection

**502 Bad Gateway after deployment**
- The ECS task restarted and got a new private IP
- Run `deploy.ps1` which will automatically update the target group, or manually update it in EC2 → Target Groups → `<your-target-group>`