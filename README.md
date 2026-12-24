# Twiggy Genie — AI-Native Food Ordering & MCP Platform

Twiggy Genie is a full-stack food delivery commerce platform, remote **Streamable HTTP MCP server**, and **Genie** conversational ordering agent built for 6 Indian cities (Bengaluru, Mumbai, Delhi, Hyderabad, Chennai, Pune) with 120 restaurants and 3,000 dishes.

## Quick Start

### 1. Start the Backend + MCP Server
```bash
cd server
npm install
npm run dev
```
The server runs on `http://localhost:3001`:
- **Commerce API**: `http://localhost:3001/api/...`
- **MCP Endpoint**: `http://localhost:3001/mcp` (Streamable HTTP, Bearer token auth)

### 2. Start the Genie Web App
```bash
cd web
npm install
npm run dev
```
Open `http://localhost:5173`.

## Getting a Test / MCP Bearer Token

Use the evaluation token endpoint to create a fresh user with a specific profile:

```bash
curl -X POST http://localhost:3001/api/eval/token \
  -H "Content-Type: application/json" \
  -d '{"diet": "veg", "allergens": ["peanut"], "city": "Bengaluru", "budget": 500}'
```
Response:
```json
{
  "token": "<jwt-bearer-token>",
  "userId": "U-..."
}
```
Pass `Authorization: Bearer <token>` to `/mcp` in Claude Desktop, Cursor, or MCP Inspector.

## Running Tests & Evals

```bash
cd server
npm test      # Unit & guardrail tests (Vitest)
npm run eval  # End-to-end evals on 30 sample intents
```

### Eval Results (`npm run eval`)
| Metric | Result |
| --- | --- |
| Total Intents Run | 30 |
| Task Success | 30 / 30 (100.0%) |
| Constraint Violations (Diet / Allergen / Budget) | 0 |
| Average Tool Calls per Intent | 4.37 |
| Average Latency | 0.2 ms (deterministic fallback) |
| Estimated Cost | \$0.00 (fallback) / ~\$0.0004 per intent (Gemini 2.0 Flash) |

## Architecture & Guardrails
See [ARCHITECTURE.md](./ARCHITECTURE.md) for the full system design, confirmation ID flow, and code-level guardrails.
