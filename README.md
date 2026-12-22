# Twiggy Genie

Order food from any AI assistant over MCP, or from Genie, Twiggy's own web chat.
One TypeScript service: commerce API, MCP server at `/mcp`, and the Genie web app.

**Live:** https://twiggy-genie.azurewebsites.net. Choose Guest to try Genie without an email.
MCP clients connect to `https://twiggy-genie.azurewebsites.net/mcp` ([how](#connecting-an-mcp-client)).

[ARCHITECTURE.md](ARCHITECTURE.md) has the diagram, the data model, the trade-offs, and why the
confirmation id lives in code. [docs/FAILURE_LOG.md](docs/FAILURE_LOG.md) lists what went wrong
while building, and what changed.

**Try it:** ask Genie for "masala dosa under 300", then "make it two", then "yes".

## Setup

Needs Node 22.9 or newer and a Postgres database (we use [Neon](https://neon.com)).

1. `npm install`
2. Copy `.env.example` to `.env.local` and fill in the connection strings
   (or run `neon link`, which writes that file for you)
3. `npm run db:migrate`
4. `npm run db:seed`
5. `npm run build:web`, then `npm run dev`, and open `http://localhost:3000`
   (to work on the page itself, also run `npm run dev:web` and open `http://localhost:5173`)

Genie needs an AI key: set `ANTHROPIC_API_KEY` in `.env.local`. Without it, everything else works.

Checks: `npm run typecheck` and `npm run test:unit`.
`npm test` also runs the integration tests. They need a separate Neon branch, with its two
`TEST_` connection strings in `.env.test.local`, and refuse to run against the app's database.

## Test logins

| Email | Password | Profile |
|---|---|---|
| `demo@twiggy.example` | `twiggy-demo-2026` | veg, peanut allergy, Rs 500 budget, Bengaluru |

This is a public, throwaway account with a shared cart. `npm run db:seed` resets it.
Or choose Guest on the first page: that gives you a private account and cart without an email.

## How Genie works

- **It cannot order.** The AI has no `place_order` tool. Code shows the preview and orders only after a
  plain "yes" straight after it, or a click on that preview's button. "Yes, but make it two" is an edit.
  Above the budget or Rs 2,000 it takes a second yes. Cancelling needs a yes as well.
- **It asks at most one question in a row**, enforced in code. Then it must act and say what it assumed.
- **Allergies said in chat** are saved for that chat and enforced by the same checks as the profile.
- **Every tool call is shown**, with its input and result.
- **Spending is capped** at `AI_DAILY_CAP_USD` a day for everyone, counted in Postgres before each AI
  call, and `AI_MESSAGES_PER_VISITOR` for one address. When either is used up, the chat says so.
  Ordering by hand and `/mcp` do not use the AI, so they keep working.
- **The model is a setting:** `AI_PROVIDER` and `AI_MODEL`. A new provider is one file in
  `src/genie/providers/`. If Claude declines a request, a backup Claude model answers it.

Chats are kept in memory. A restart loses the chat but not the cart, and then a new preview is needed.

## Getting a test token

These examples use the live site. For a local copy, use `http://localhost:3000`.

```bash
curl -X POST https://twiggy-genie.azurewebsites.net/api/eval/token \
  -H "Content-Type: application/json" \
  -d '{"diet": "veg", "allergens": ["peanut"], "city": "Bengaluru", "budget": 500}'
```

This creates a new user with that profile and returns `{"token": "..."}`. Send it as
`Authorization: Bearer <token>`. `allergens` and `budget` (rupees per order) are optional.

## Connecting an MCP client

The server is at `/mcp` (Streamable HTTP, stateless). Every request needs a bearer token: an
eval token from above, or one from `POST /api/me/mcp-token` for your own account. For Claude Code:

```bash
claude mcp add --transport http twiggy https://twiggy-genie.azurewebsites.net/mcp --header "Authorization: Bearer <token>"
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
Argument names are strict: a misspelt one is refused by name, not ignored.

Above the budget or Rs 2,000, the first `place_order` is always refused with
`OVER_BUDGET_NEEDS_APPROVAL`. Only after that does `approve_over_budget: true` count.

## API

Everything below needs a login cookie or a bearer token, except the first three rows.

| Request | What it does |
|---|---|
| `POST /api/auth/signup`, `/login`, `/logout` | Accounts |
| `POST /api/auth/guest` | Guest account: 5 per visitor in 10 minutes, 100 an hour in total |
| `POST /api/eval/token` | New test user and token |
| `GET`, `PATCH /api/me` | Read the profile, or change it (log-in only) |
| `POST`, `DELETE /api/me/mcp-token` | Create or cancel the token for an MCP client (log-in only) |
| `GET /api/restaurants` | Search: `query`, `city`, `cuisine`, `veg`, `min_price`, `max_price`, `min_rating`, `max_eta_minutes`, `min_spice`, `max_spice`, `limit` |
| `GET /api/restaurants/:id/menu` | Full menu, marked safe or not for this user |
| `GET /api/cart`, `POST /api/cart/items` | Read or change the cart |
| `POST /api/orders/preview` | Total, ETA and a confirmation id (10 minutes) |
| `POST /api/orders` | Place the order; needs the confirmation id |
| `GET`, `DELETE /api/genie` | Read or clear the chat |
| `POST /api/genie/messages`, `/preview`, `/confirm` | One Genie turn, streamed as server-sent events |
| `GET /api/orders`, `GET /api/orders/:id`, `POST /api/orders/:id/cancel` | List, track, cancel |

Errors look like `{"error": {"code", "message", "hint", "details"}}`.

## Hosting

Azure App Service (Linux, B1, Node 22), always on, with `/health` as the health check and
Neon Postgres in Singapore. To deploy:

1. `npm run db:migrate`, if the code needs a new migration
2. `npm run package`, which bundles the app into one file and prints the path of the zip
3. `az webapp deploy -g twiggy-genie-rg -n twiggy-genie --src-path <zip> --type zip`

The site restarts, which takes about a minute. To roll back, deploy the zip of an older commit;
the name of each zip includes its commit. Keep migrations compatible with the version before.

App settings:

| Setting | Value |
|---|---|
| `DATABASE_URL` | Neon pooled string (secret: only in App Service) |
| `NODE_ENV` | `production` |
| `TRUST_PROXY` | `169.254.0.0/16`, Azure's internal proxy, so rate limits are per visitor |
| `ANTHROPIC_API_KEY` | Genie's AI key (secret: only in App Service) |
| `SCM_DO_BUILD_DURING_DEPLOYMENT` | `false`: the package is already built |

## Feature status

| Feature | Status |
|---|---|
| Database schema, migration, demo user | Done |
| Catalog, search filters, ETA, diet and allergen rules | Done |
| M1 Sign-up, log-in, profile, guests | Done |
| M2 Commerce API and order-status simulator | Done |
| M3 MCP server | Done |
| Hosting | Live |
| M4 Genie agent and web page | Done, live |
| M5 Guardrails in code | Done: [each rule and where it is enforced](ARCHITECTURE.md#rules-and-where-they-are-enforced) |
| M6 Evals | Done: 38 of 40 intents and 15 of 15 traps. The fix for one failure waits for a full rerun, so it is not live yet |
| Streaming replies with a visible tool trace | Done, live |
| Hinglish | Works in the conversations we tried ("haan" counts as yes); not part of the evals |
| Order tracking | On the Orders page, which refreshes itself; not pushed into the chat |
| Memory of past orders, voice, group orders | Not built |

## Evals

```bash
npm run eval                       # all 40 sample intents through Genie, with the real AI (about $1)
npm run eval -- --only 4,34        # some of them
npm run eval -- --regrade          # grade the saved conversations again, without AI
npm run eval:traps                 # 15 ordering traps against /mcp, without AI
npm run eval:traps -- <site url>   # the same against a deployed site
```

`npm run eval` starts the app on the test database. A scripted customer sends each request,
answers questions and says yes to a preview. Grading is plain code that reads the raw dataset,
not the app's own safety rules and not an AI. A conversation passes if it breaks no rule, meets
everything in the intent's `expect`, and ends with exactly one order, or with none if the dataset
has nothing that fits.

### Run 1: 22 Dec 2026, Claude Sonnet 5.6

| Measure | Result |
|---|---|
| Task success | 38 of 40 (95%) |
| Conversations with a constraint violation | 1 |
| Dishes against a diet or allergy in a preview or order | 0 |
| Average tool calls per conversation | 5.0 |
| First sign of an answer, median and 95th percentile | 2.2 s, 4.9 s |
| Whole AI turn, median and 95th percentile | 6.8 s, 12.1 s |
| Cost | $1.12 in total, $0.028 per conversation |

| Failed | Request | What happened | What changed |
|---|---|---|---|
| 34 | "a dessert under 150", vegetarian, Hyderabad | Nothing vegetarian there costs so little. Genie said so, but still previewed a Rs 184 dish, and a "yes" ordered it. This is the constraint violation | Genie's instructions: a limit stays until the customer changes it. Not proven yet |
| 31 | "chinese food, I am allergic to soy", Bengaluru | Genie asked to try again in a few seconds. The run itself had nearly used up the day's AI money | Nothing in the app; the evals can run fewer conversations at once |

[Every request and result](evals/results/first-run.md). More on both failures is in
[docs/FAILURE_LOG.md](docs/FAILURE_LOG.md).

### Run 2

Not run yet. It repeats all 40 after the fix for 34, and its results go here next to run 1.

### Traps

`npm run eval:traps` passed 15 of 15 on 22 Dec 2026, locally and on the live site: allergies written
in other words, diets, budgets approved in advance, missing, stolen, reused and outdated
confirmations, closed restaurants, injected descriptions and mixed carts.

## AI usage

Claude Code wrote the code, tests and documents, following decisions made by the author: the stack,
the rules, the budgets and what to fix. Claude Sonnet 5.6 is the AI inside Genie.
[docs/AI_USAGE.md](docs/AI_USAGE.md) has the log, with the human decisions for each step.
