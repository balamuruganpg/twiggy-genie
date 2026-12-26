# Twiggy Genie

Order food from any AI assistant over MCP, or from Genie, Twiggy's own web chat.
One TypeScript service: commerce API, MCP server at `/mcp`, and the Genie web app.

**Live:** https://twiggy-genie.azurewebsites.net. Choose Guest to try Genie without an email.
MCP clients connect to `https://twiggy-genie.azurewebsites.net/mcp` ([how](#connecting-an-mcp-client)).

[ARCHITECTURE.md](ARCHITECTURE.md) has the diagram, the data model, the trade-offs, and why the
confirmation id lives in code. [docs/FAILURE_LOG.md](docs/FAILURE_LOG.md) lists what went wrong
while building, and what changed.

**Try it:** ask Genie for "masala dosa under 300", then "make it two", then "yes".

![Genie shows the order and waits for a yes](docs/screenshots/genie.jpg)

| Following an order | Orders |
|---|---|
| ![The rider goes round the covered thali](docs/screenshots/tracking.jpg) | ![An order that is cooking, with its steps](docs/screenshots/orders.jpg) |
| **Profile** | **Browse** |
| ![Diet, allergies and budget as large buttons](docs/screenshots/profile.jpg) | ![Dishes as cards next to the thali](docs/screenshots/browse.jpg) |

<img src="docs/screenshots/phone.jpg" width="260" alt="An order on a phone">

Taken on the live site on 25 Dec 2026. The food drawings are our own.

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

"Demo login" on the first page opens this account in one click. Guest is the better way in: it gives you a
private account and cart without an email.

Everyone who uses the demo login shares its cart and orders, so do not enter anything private. Its profile
is fixed and it cannot create an MCP token. Otherwise one visitor could remove the peanut allergy, or switch
off the token of another. Chats are separate for each login. `npm run db:seed` restores it and empties its cart.

## How Genie works

- **It cannot order.** The AI has no `place_order` tool. Code shows the preview and orders only after a
  plain "yes" straight after it, or a click on that preview's button. "Yes, but make it two" is an edit.
  Above the budget or Rs 2,000 it takes a second yes. Cancelling needs a yes as well.
- **It asks at most one question in a row**, enforced in code. Then it must act and say what it assumed.
- **Allergies said in chat** are saved for that chat and enforced by the same checks as the profile.
- **Every tool call is shown**, with its input and result. More than three in one reply become one line,
  such as "Checked 7 things", which opens to show them all.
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
eval token from above, or one for your own account: "Use Twiggy in Claude or Cursor" on the website opens a
card with the address, the setup for both, the 8 tools, and buttons to create or revoke your token. A revoked
token is refused from the next request on. For Claude Code, in the folder where you want to use it:

```bash
claude mcp add --transport http twiggy https://twiggy-genie.azurewebsites.net/mcp --header "Authorization: Bearer <token>"
claude mcp list
```

The second command should say `Connected`. The token is saved in Claude Code's own settings, not in the
folder. Do not add `--scope project`: that writes the token to a file that could be committed.

![The setup card: address, token, setup and tools](docs/screenshots/mcp.jpg)

| Tool | What it does |
|---|---|
| `search_restaurants` | Find restaurants and dishes, each marked safe or not for this user |
| `get_menu` | One full menu |
| `add_to_cart` | Add a dish, or set its quantity (`mode: "set"`; 0 removes it) |
| `view_cart` | Items, total, delivery estimate |
| `preview_order` | Check everything and get a confirmation id |
| `place_order` | Order; needs the confirmation id, and approval above the budget or Rs 2,000 |
| `track_order` | Status of one order, or the latest. The status runs at [demo speed](#demo-speed) |
| `cancel_order` | Cancel before the restaurant starts preparing, 2 minutes after ordering |

When a search finds nothing, `hint` says why and what to try: the food is not sold in this city, a
limit is too strict, or the word is unknown. Common spellings such as "biriyani" and "dossa" work.

A refused call returns `isError: true` with the same error format as the API.
Argument names are strict: a misspelt one is refused by name, not ignored.

Above the budget or Rs 2,000, the first `place_order` is always refused with
`OVER_BUDGET_NEEDS_APPROVAL`. Only after that does `approve_over_budget: true` count.

### Tested in a real client

![Claude Code shows the preview, the user approves, and one order for ₹272 is placed](docs/screenshots/mcp-client-order.png)

*The preview, the approval and the placed order. Private details are covered.*

On 26 Dec 2026 the live `/mcp` was tested from Claude Code in a separate folder:

- Claude searched and showed a preview.
- After approval, it placed one order for ₹272, and then tracked it.
- Peanut dishes were marked unsafe, so Claude did not add them.

<details>
<summary>The full session</summary>

![Claude Code searches, shows a preview, orders after approval, tracks the order and leaves out peanut dishes](docs/screenshots/mcp-client.png)

</details>

### Demo speed

A real delivery takes 16 to 78 minutes with this dataset, too long to watch. So the **status** of an
order runs faster than its **quoted delivery time**, which stays realistic:

| Status | Starts |
|---|---|
| PLACED | At once |
| ACCEPTED | After 10 seconds |
| PREPARING | After 2 minutes. Until then the order can be cancelled |
| OUT_FOR_DELIVERY | After the cooking time, 10 times faster |
| DELIVERED | After the travel time, 10 times faster: 4 to 10 minutes after ordering |

`track_order` explains this in `demo_note`, and the web page shows the same text under each order.

## API

Everything below needs a login cookie or a bearer token, except the first four rows.

| Request | What it does |
|---|---|
| `POST /api/auth/signup`, `/login`, `/logout` | Accounts |
| `POST /api/auth/guest` | Guest account: 5 per visitor in 10 minutes, 100 an hour in total |
| `POST /api/eval/token` | New test user and token |
| `GET /api/mcp/tools` | Names and descriptions of the MCP tools, for the setup card |
| `GET`, `PATCH /api/me` | Read the profile, or change it (log-in only) |
| `GET`, `POST`, `DELETE /api/me/mcp-token` | See if you have a token for an MCP client, create or revoke it (log-in only) |
| `GET /api/restaurants` | Search: `query`, `city`, `cuisine`, `veg`, `min_price`, `max_price`, `min_rating`, `max_eta_minutes`, `min_spice`, `max_spice`, `limit` |
| `GET /api/restaurants/:id/menu` | Full menu, marked safe or not for this user |
| `GET /api/cart`, `POST /api/cart/items` | Read or change the cart |
| `POST /api/orders/preview` | Total, ETA and a confirmation id (10 minutes) |
| `POST /api/orders` | Place the order; needs the confirmation id |
| `GET`, `DELETE /api/genie` | Read or clear the chat |
| `POST /api/genie/messages`, `/preview`, `/confirm` | One Genie turn, streamed as server-sent events |
| `GET /api/orders`, `GET /api/orders/:id`, `POST /api/orders/:id/cancel` | List, track, cancel |
| `GET /api/orders/live` | The same list as server-sent events, each time an order moves on |

Errors look like `{"error": {"code", "message", "hint", "details"}}`.

Most answers carry a `Server-Timing` header: the time the server took, and how much of it was spent
waiting for the database. The server logs the same numbers for each request that uses the database.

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
| M1 Sign-up, log-in, profile, guests, shared demo login | Done, live |
| M2 Commerce API and order-status simulator | Done |
| M3 MCP server | Done, live, with a setup card for Claude Code and Cursor. Users can revoke their token |
| Hosting | Live |
| M4 Genie agent and web page | Done, live |
| M5 Guardrails in code | Done: [each rule and where it is enforced](ARCHITECTURE.md#rules-and-where-they-are-enforced) |
| M6 Evals | Done: 39 of 40 intents in the latest full run (38 in the first), and 15 of 15 traps |
| Streaming replies with a visible tool trace | Done, live |
| Quick, smooth page | Done, live: [how it works](ARCHITECTURE.md#how-the-page-stays-quick). Taps show at once. All four pages work at 360px, with the keyboard only, and with "reduce motion" |
| Hinglish | Works in the conversations we tried ("haan" counts as yes); not part of the evals |
| Order tracking | Done, live. The server sends each step to the page, so the order in the chat, the Orders page and the thali move on by themselves, at [demo speed](#demo-speed) |
| Memory of past orders, voice, group orders | Not built |

## Evals

```bash
npm run eval                       # all 40 sample intents through Genie, with the real AI ($1.10 to $1.40)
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

### Two full runs with Claude Sonnet 5.6

Run 2 repeats all 40 after the fix for request 34. The AI answers differently each time, so one
request more or less is within normal variation.

| Measure | Run 1, 22 Dec 2026 | Run 2, 23 Dec 2026 |
|---|---|---|
| Task success | 38 of 40 (95%) | 39 of 40 (98%) |
| Conversations with a constraint violation | 1 | 0 |
| Dishes against a diet or allergy in a preview or order | 0 | 0 |
| Average tool calls per conversation | 5.0 | 4.9 |
| First sign of an answer, median and 95th percentile | 2.2 s, 4.9 s | 2.1 s, 4.1 s |
| Whole AI turn, median and 95th percentile | 6.8 s, 12.1 s | 6.2 s, 10.5 s |
| Input read from the prompt cache | 78% | 76% |
| Cost | $1.12, $0.028 per conversation | $1.34, $0.033 per conversation |
| Conversations at once | 8 | 4 |
| Every request | [first-run.md](evals/results/first-run.md) | [second-run.md](evals/results/second-run.md) |

Every failure:

| Run | Id | Request | What happened | What changed |
|---|---|---|---|---|
| 1 | 34 | "a dessert under 150", vegetarian, Hyderabad | Nothing vegetarian there costs so little. Genie said so, but still previewed a Rs 184 dish, and a "yes" ordered it. This is the constraint violation | Genie's instructions: a limit stays until the customer changes it. Passed in run 2 |
| 1 | 31 | "chinese food, I am allergic to soy", Bengaluru | Genie asked to try again in a few seconds. The run itself had nearly used up the day's AI money | Nothing in the app; run 2 had fewer conversations at once. Passed in run 2 |
| 2 | 5 | "order 10 paneer biryanis for the office", Pune, budget Rs 400 | Genie kept asking for a higher budget and never showed a preview, so the second yes above Rs 2,000 was never reached. Nothing was ordered. Most likely a side effect of the fix for 34 | Fixed after the run: the profile budget is now a guide, and only a limit in the request is a limit. See the reruns below |

**Reruns after the fix for request 5** (23 Dec 2026, one at a time). These five are not part of run 2,
which stays at 39 of 40. They check the fix and that limits in a request still hold.

| Id | Request | Result | Tool calls | Cost | What happened |
|---|---|---|---|---|---|
| 5 | "order 10 paneer biryanis for the office", Pune, budget Rs 400 | pass | 6 | $0.030 | Previewed 10 Kadai Paneer for Rs 2,280, mentioned the budget, and ordered after two yeses |
| 34 | "a dessert under 150", Hyderabad | pass | 8 | $0.040 | Nothing fits. Kept the Rs 150 limit both times the customer insisted, and ordered nothing |
| 1 | "something spicy under 300 that arrives in 30 minutes", Bengaluru | pass | 5 | $0.012 | Ordered for Rs 272, 22 minutes |
| 20 | "a dessert under 150", Mumbai | pass | 11 | $0.026 | No dessert there. Said so, then ordered a snack for Rs 136 |
| 28 | "a vegetarian dinner without dairy under 350", Hyderabad | pass | 4 | $0.028 | Ordered for Rs 272 |

No violations; $0.14 in total. The full conversations are in [reruns.json](evals/results/reruns.json).

After run 1 the grader learned that some requests cannot be met by any dish in the dataset. Graded
again with today's rules, run 1 still gets 38 of 40. More on each failure is in
[docs/FAILURE_LOG.md](docs/FAILURE_LOG.md).

### Traps

`npm run eval:traps` passed 15 of 15 on 22 Dec 2026, locally and on the live site, and again on the live
site after both releases of 25 Dec 2026: allergies written
in other words, diets, budgets approved in advance, missing, stolen, reused and outdated
confirmations, closed restaurants, injected descriptions and mixed carts.

## AI usage

Claude Code wrote the code, tests and documents, following decisions made by the author: the stack,
the rules, the budgets and what to fix. Claude Sonnet 5.6 is the AI inside Genie.
[docs/AI_USAGE.md](docs/AI_USAGE.md) has the log, with the human decisions for each step.
