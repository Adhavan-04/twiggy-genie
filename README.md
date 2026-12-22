# Twiggy Genie

Order food from any MCP-capable assistant, or from Twiggy's own chat agent.

- **Commerce API** (Express + TypeScript + Prisma, SQLite/libSQL)
- **MCP server** at `/mcp` (Streamable HTTP, bearer token per user)
- **Genie** web agent (React + Vite + Tailwind), using the same MCP tools

See [ARCHITECTURE.md](ARCHITECTURE.md) for design decisions.

## Live demo

https://twiggy-genie-kcvf.onrender.com (MCP endpoint: /mcp)

## Run locally (Node 22+)

```bash
cd server && npm install && cp .env.example .env   # add LLM_API_KEY
npm run dev                                        # http://localhost:3000, seeds itself
# second terminal
cd web && npm install && npm run dev               # http://localhost:5173
```

`npm run build` in `web/` lets the server host the site itself on port 3000.

## Get a test token

```bash
curl -X POST http://localhost:3000/api/eval/token -H 'Content-Type: application/json' \
  -d '{"diet":"veg","allergens":["peanut"],"city":"Bengaluru","budget":500}'
```

## Connect an MCP client

MCP Inspector: `npx @modelcontextprotocol/inspector`, choose Streamable HTTP, URL `<server>/mcp`, header `Authorization: Bearer <token>`.

Cursor (`~/.cursor/mcp.json`):

```json
{ "mcpServers": { "twiggy": { "url": "https://YOUR-HOST/mcp", "headers": { "Authorization": "Bearer YOUR_TOKEN" } } } }
```

Claude Desktop (`claude_desktop_config.json`, via the `mcp-remote` bridge):

```json
{ "mcpServers": { "twiggy": { "command": "npx",
  "args": ["mcp-remote", "https://YOUR-HOST/mcp", "--header", "Authorization:${AUTH}"],
  "env": { "AUTH": "Bearer YOUR_TOKEN" } } } }
```

## Tools

| Tool | Does |
|---|---|
| `search_restaurants` | Open restaurants with dishes safe for this user; filters for cuisine, veg, price, rating, spice, ETA |
| `get_menu` | Full menu, each dish marked `allowed` or with `blocked_reason` |
| `add_to_cart` | Add, set quantity (0 removes), replace cart |
| `view_cart` | Cart, total, ETA, budget flags |
| `preview_order` | Returns a `confirmation_id` valid for 5 minutes |
| `place_order` | Needs that id; above ₹2,000 needs a second confirmation |
| `track_order`, `cancel_order` | Status; cancel while PLACED or ACCEPTED |

## Tests and evals

```bash
cd server
npm test                          # rules, auth, MCP, agent (scripted model), simulator
npm run eval                      # all 40 intents with a real model
npm run eval -- --delay 5000      # slower, for free-tier rate limits
```

## Eval results

<!-- eval:start -->
Run on 2026-12-22 with `gemini-3.5-flash-lite`, 40 intents.

| Metric | Result |
|---|---|
| Task success | 39/40 (98%) |
| Constraint violations | 0 |
| Average tool calls | 3.6 |
| Average latency | 12.6 s |
| Estimated cost | $0.0912 total, $0.00228 per intent |

5 intents ask for a dish that does not exist in that city; they pass if Genie explains instead of ordering.

Failures:
- #6 "order from Spice House 7, whatever they recommend": no cart preview
Note on #6: the dataset has no "Spice House 7", so no cart can be previewed. The grader still counts it as a failure.
<!-- eval:end -->

## Deploy

One container serves the API, MCP and web app.

1. Create a free database at [Turso](https://turso.tech); copy its `libsql://` URL and token.
2. Deploy this repo as a Docker web service (for example on Render) with:
   `DATABASE_URL`, `DATABASE_AUTH_TOKEN`, `LLM_API_KEY`, `LLM_MODEL`.
3. Tables are created and data seeded on first start (slower the first time).

A local SQLite file also works if the host has a persistent disk (`DATABASE_URL=file:/data/twiggy.db`).

Frontend on Vercel instead (optional): root `web/`, set `VITE_API_URL` to the backend URL and `CORS_ORIGIN` on the backend to the Vercel URL.

## Features

Streaming replies with a tool trace, "my usual" from past orders, live order updates over SSE,
Hinglish, voice in and out (browser speech APIs), time-of-day suggestions.

## Known limits

- With outside MCP clients the server cannot prove a human said yes; see ARCHITECTURE.md.
- Spoken limits ("no peanuts", "under 300") are read by patterns for common English and Hinglish phrasing. Profile allergens are always enforced.
- Opening hours are only enforced with `ENFORCE_OPEN_HOURS=true`; `is_open: false` is always enforced.
- Rate limits and live updates are in memory, so run a single instance.
#   t w i g g y - g e n i e 
 
 
## Test login

| Email | Password |
|---|---|
| demo@twiggy.com | twiggydemo123 |

For automated tests use `POST /api/eval/token` (see "Get a test token").

## Feature status

| ID | Feature | Status |
|---|---|---|
| M1 | Sign up, log in, profile | Done |
| M2 | Search filters, menus, carts, order lifecycle, closed restaurants | Done |
| M3 | MCP server with typed tools and per-user auth | Done, tried with MCP Inspector |
| M4 | Genie: multi-turn, clarifying question, preview and "yes" | Done |
| M5 | Guardrails enforced in code | Done |
| M6 | Eval script | Done, results above (run locally) |
| G1 | Streaming replies and tool trace | Done |
| G2 | Preference memory from past orders | Done (recent orders given to the agent) |
| G3 | Live order tracking in chat | Done (SSE) |
| Bonus | Voice input and spoken replies | Done (browser speech APIs) |
| Bonus | Hinglish | Done (common phrasings) |
| Bonus | Suggestions by time of day | Done |
| Bonus | Group orders | Not built |

## AI usage log

| Date | Tool | Used for | What I did |
|---|---|---|---|
| 22 Dec | Claude (Anthropic) | Wrote the first version of the backend, MCP server, agent, web app, tests, eval script and docs | Set up and ran it, tested with Gemini, deployed to Render and Turso, checked MCP with Inspector |
| 22 Dec | Claude (Anthropic) | Fixed: vague request ordered without asking; rate-limit retries; eval grading of impossible requests | Found the problems by testing and running evals, applied the fixes, re-ran |
