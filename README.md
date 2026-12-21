# Twiggy Genie

Order food from any AI assistant over MCP, or from Genie, Twiggy's own web chat.
One TypeScript service: commerce API, MCP server at `/mcp`, and the Genie web app.

## Setup

Needs Node 22.9 or newer and a Postgres database (we use [Neon](https://neon.com)).

1. `npm install`
2. Copy `.env.example` to `.env.local` and fill in the connection strings
   (or run `neon link`, which writes that file for you)
3. `npm run db:migrate`
4. `npm run db:seed`
5. `npm run dev`, then open `http://localhost:3000/health`

Checks: `npm run typecheck` and `npm run test:unit`.
`npm test` also runs the integration tests. They need a separate Neon branch, with its two
`TEST_` connection strings in `.env.test.local`, and refuse to run against the app's database.

## Test logins

| Email | Password | Profile |
|---|---|---|
| `demo@twiggy.example` | `twiggy-demo-2026` | veg, peanut allergy, Rs 500 budget, Bengaluru |

This is a public, throwaway account with a shared cart. `npm run db:seed` resets it.
The log-in page is not built yet, but the log-in API works (see below).

## Getting a test token

```bash
curl -X POST http://localhost:3000/api/eval/token \
  -H "Content-Type: application/json" \
  -d '{"diet": "veg", "allergens": ["peanut"], "city": "Bengaluru", "budget": 500}'
```

This creates a new user with that profile and returns `{"token": "..."}`. Send it as
`Authorization: Bearer <token>`. `allergens` and `budget` (rupees per order) are optional.

## Connecting an MCP client

The server is at `/mcp` (Streamable HTTP, stateless). Every request needs a bearer token: an
eval token from above, or one from `POST /api/me/mcp-token` for your own account. For Claude Code:

```bash
claude mcp add --transport http twiggy http://localhost:3000/mcp --header "Authorization: Bearer <token>"
```

| Tool | What it does |
|---|---|
| `search_restaurants` | Find restaurants and dishes, each marked safe or not for this user |
| `get_menu` | One full menu |
| `add_to_cart` | Add a dish, or set its quantity (`mode: "set"`; 0 removes it) |
| `view_cart` | Items, total, delivery estimate |
| `preview_order` | Check everything and get a confirmation id |
| `place_order` | Order; needs the confirmation id, and approval above the budget or Rs 2,000 |
| `track_order` | Status of one order, or the latest |
| `cancel_order` | Cancel before the restaurant starts preparing |

A refused call returns `isError: true` with the same error format as the API.

## API

Everything below needs a login cookie or a bearer token, except the first two rows.

| Request | What it does |
|---|---|
| `POST /api/auth/signup`, `/login`, `/logout` | Accounts |
| `POST /api/eval/token` | New test user and token |
| `GET`, `PATCH /api/me` | Read the profile, or change it (log-in only) |
| `POST`, `DELETE /api/me/mcp-token` | Create or cancel the token for an MCP client (log-in only) |
| `GET /api/restaurants` | Search: `query`, `city`, `cuisine`, `veg`, `min_price`, `max_price`, `min_rating`, `max_eta_minutes`, `min_spice`, `max_spice`, `limit` |
| `GET /api/restaurants/:id/menu` | Full menu, marked safe or not for this user |
| `GET /api/cart`, `POST /api/cart/items` | Read or change the cart |
| `POST /api/orders/preview` | Total, ETA and a confirmation id (10 minutes) |
| `POST /api/orders` | Place the order; needs the confirmation id |
| `GET /api/orders`, `GET /api/orders/:id`, `POST /api/orders/:id/cancel` | List, track, cancel |

Errors look like `{"error": {"code", "message", "hint", "details"}}`.

## Feature status

| Feature | Status |
|---|---|
| Database schema, migration, demo user | Done |
| Catalog, search filters, ETA, diet and allergen rules | Done |
| M1 Sign-up, log-in, profile | API done, pages not started |
| M2 Commerce API and order-status simulator | Done |
| M3 MCP server | Done |
| M4 Genie agent | Not started |
| M6 Evals | Not started |

## AI usage

See [docs/AI_USAGE.md](docs/AI_USAGE.md).
