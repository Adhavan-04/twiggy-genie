# Architecture

```
React app ──HTTP + SSE──► Express ──► services ──► Prisma ──► SQLite / Turso
                            │ /api/chat      ▲
                            ▼                │
                          Genie ──MCP──► /mcp ◄──MCP── Claude, Cursor, Inspector
                            │
                            └──► LLM (OpenAI-compatible API)
```

## One place for rules
REST, MCP and Genie all call the same functions in `server/src/services`. Diet and allergen
checks (`lib/rules.ts`) run when a dish is added, again at preview, and again at placing,
so a profile change between steps is caught.

## Why the confirmation id lives in code
A prompt saying "ask before ordering" can be ignored or overridden by injected text.
`place_order` instead needs an id that:
- was created by `preview_order` for this user,
- is under 5 minutes old and unused (claimed atomically),
- matches a hash of the cart, prices and address as previewed.

Above ₹2,000 the first `place_order` is always refused, even with the flag already set.

## Who says "yes"
Genie's model is never given `place_order`. The server stores the pending id and places the
order itself only if the very next message is a plain yes. Any other message cancels it.

Outside assistants call `place_order` themselves. The server guarantees a fresh, matching
preview, but whether a human approved is up to the client; the tool is marked
`destructiveHint` so clients prompt for approval.

## Ask or act
- Code: a bare reference ("make it two") with an empty cart gets a question, with no model call.
- Prompt: ask one question only when no food, cuisine, diet style or restaurant is indicated; otherwise choose defaults, since the preview step lets the user correct them.

## Prompt injection
Restaurant descriptions are stored but never returned by any tool or put in a prompt.
Dish and restaurant names are cleaned and length-limited. No tool can change the address.

## Limits from the request
"under ₹300", "no peanuts", "in 30 minutes" are parsed in code and attached to tool calls,
overwriting whatever the model sent.

## Data and auth
Passwords use bcrypt. Tokens are random, stored as SHA-256 hashes, and expire in 30 days.
Tools take no user id: each MCP server instance is bound to the token's user.
Order items copy name and price, so history does not change if the menu does.

## Trade-offs
- Stateless MCP (one server per request): simple and restart-safe, no server push over MCP.
- Prisma with `engineType = "client"` and the libSQL adapter: same code for a local file or Turso.
- `prisma/init.sql` mirrors `schema.prisma` by hand; change both together.

## Data model

```mermaid
erDiagram
  User ||--o{ Token : has
  User ||--o{ CartItem : has
  User ||--o{ Confirmation : previews
  User ||--o{ Order : places
  User ||--o| Conversation : has
  Restaurant ||--o{ Dish : serves
  Dish ||--o{ CartItem : "is in"
  Order ||--|{ OrderItem : contains
  Confirmation ||--o| Order : authorises
```

| Table | Key fields |
|---|---|
| User | email, passwordHash, address, city, diet, allergens, budget |
| Token | hash of the bearer token, userId, expiresAt |
| Restaurant | city, cuisine, location, openHours, isOpen |
| Dish | restaurantId, vegType, jainFriendly, allergens, price, prepMinutes |
| CartItem | userId + dishId, quantity |
| Confirmation | userId, cartHash, total, expiresAt, usedAt |
| Order / OrderItem | status, total, address, confirmationId (unique); copied names and prices |
| Conversation | chat history, pending confirmation, limits for the request |

Only Dish to Restaurant and OrderItem to Order are database foreign keys. The other links are by id and enforced in the service code.
