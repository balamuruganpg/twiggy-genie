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

## API

Everything below needs a login cookie or a bearer token, except the first two rows.

| Request | What it does |
|---|---|
| `POST /api/auth/signup`, `/login`, `/logout` | Accounts |
| `POST /api/eval/token` | New test user and token |
| `GET`, `PATCH /api/me` | Read or change the profile |
| `POST /api/me/mcp-token` | Token for an MCP client |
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
| M3 MCP server | Not started |
| M4 Genie agent | Not started |
| M6 Evals | Not started |

## AI usage

See [docs/AI_USAGE.md](docs/AI_USAGE.md).
