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
The log-in page is not built yet (see below).

## Feature status

| Feature | Status |
|---|---|
| Database schema, migration, demo user | Done |
| Catalog, search filters, ETA, diet and allergen rules | Done, not exposed yet |
| M1 Sign-up, log-in, profile | Not started |
| Carts, previews, orders and order-status simulator | Done, not exposed yet |
| M2 Commerce API routes | Not started |
| M3 MCP server | Not started |
| M4 Genie agent | Not started |
| M6 Evals | Not started |

## AI usage

See [docs/AI_USAGE.md](docs/AI_USAGE.md).
