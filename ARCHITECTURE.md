# Architecture

Twiggy Genie is one TypeScript service with three doors to the same shop: a commerce API, an MCP
server at `/mcp`, and Genie, a web chat with an AI. Every safety rule sits behind all three, in
`src/domain/`, so it does not matter which door an order comes through.

## Diagram

```mermaid
flowchart TB
  assistant["Any AI assistant<br/>(MCP client)"]
  browser["Web page<br/>(React)"]
  claude["Claude API"]

  subgraph service["One Node process (Fastify)"]
    mcp["mcp/<br/>8 tools at /mcp"]
    http["http/<br/>accounts, menus, cart, orders"]
    genie["genie/<br/>AI loop, yes step, spending cap"]
    domain["domain/<br/>every safety rule"]
    catalog["catalog/<br/>120 restaurants, 3,000 dishes, in memory"]
  end

  db[("Postgres (Neon)<br/>users, carts, confirmations, orders")]
  data["data/*.json"]

  assistant -->|bearer token| mcp
  browser -->|login cookie| http
  browser -->|"messages in, events out"| genie
  http -->|"order updates"| browser
  genie <-->|"text and tool calls"| claude
  genie -->|same tools| mcp
  mcp --> domain
  http --> domain
  domain --> catalog
  domain --> db
  genie -->|AI spending| db
  data -->|"checked and cleaned at start"| catalog
```

| Folder | Job |
|---|---|
| `src/catalog/` | Loads the dataset, removes injected text, understands allergy words, computes travel time |
| `src/domain/` | Carts, previews, orders, search, diet and allergy rules. Knows nothing about HTTP, MCP or AI |
| `src/mcp/` | The 8 tools with their input and output schemas. Each one calls `domain/` |
| `src/http/` | JSON routes for the web page and for eval tokens, and the live order tracker |
| `src/genie/` | The AI loop, the yes step, chat memory, the spending cap and the Claude adapter |
| `src/auth/` | Password hashing and tokens |
| `src/timing.ts` | Measures each request: time on the server, and time waiting for the database |
| `web/` | The React page, served by the same process |
| `evals/` | 40 intents through Genie and 15 traps against `/mcp` |

## How an order happens

```mermaid
sequenceDiagram
  actor P as Person
  participant G as Genie (code)
  participant A as AI
  participant D as domain/
  participant DB as Postgres

  P->>G: masala dosa under 300
  G->>A: message, profile, cart
  A->>G: search, add_to_cart, preview_order
  G->>D: run each tool
  D->>DB: save confirmation (user, cart version, total, 10 minutes)
  G->>P: preview with a yes button
  Note over A: The AI's turn is over. It has no place_order tool.
  P->>G: yes
  Note over G: Code reads the yes. No AI call.
  G->>D: place_order with the confirmation id
  D->>DB: lock cart, check everything again, save order, use up the id
  G->>P: order placed
```

Above the person's budget or Rs 2,000 there is one more step: the first `place_order` is always
refused with `OVER_BUDGET_NEEDS_APPROVAL`, the person is asked about the amount, and only a second
yes orders.

## Why the confirmation id lives in code

A prompt is a request; a database check is a rule. An AI can misread a message, be talked into
something, or follow text hidden in a restaurant's description. So "ask before ordering" does not
depend on the AI remembering it.

`preview_order` saves a row in `confirmations` and returns its id. `place_order` accepts only an id
that passes all of these checks, in one transaction, with the cart locked:

| Check | What it stops |
|---|---|
| It exists and belongs to this user | Made-up ids and other people's ids. Both get the same answer |
| It has not been used | A double click or a retry ordering twice. A unique key on `orders.confirmation_id` backs this up |
| It is not older than 10 minutes | An old yes for a forgotten cart |
| The cart version is the same | Changing the cart after the person agreed to it |
| Total, address and limits are the same | Agreeing to one thing and getting another |
| Diet, allergies and opening are checked again | A profile or a dish that changed after the preview |
| Over a limit: it was refused once before, and is now approved | An assistant approving its own order in one call |

**What this cannot do.** Over `/mcp` the server cannot see the person. It can force an assistant to
make a preview first, and to be refused once above a limit, but not prove that somebody read either.
In Genie we control the whole path, so we go further: the AI is never given `place_order`, and
`src/genie/yes.ts` decides what counts as a yes. Only a whole message from a fixed list counts
("yes", "haan", "go ahead"), and only straight after the question. "Yes, but make it two" is an
edit, and "ok?" is a question.

## How Genie decides to ask or to act

The aim is to act early and let the preview be the safe place to correct it.

| Situation | What Genie does | Decided by |
|---|---|---|
| There is something to go on: a dish, cuisine, price, time, "light jain lunch" | Searches, fills the cart, shows a preview, says why | AI |
| Nothing to go on ("something nice"), or nothing to refer to ("make it two", empty cart) | Asks one question with a few answers to tap | AI |
| It asked a question in its last turn | Must act and say what it assumed. Another question is refused | Code |
| Before any order | Preview, then a plain yes | Code |
| Above the budget or Rs 2,000 | Asks a second time, about the amount | Code |
| Above the budget in the profile, with no limit in the request | Shows the preview and mentions the budget. The second question above is enough | AI |
| The person wants to cancel an order | Asks first | Code |
| Nothing fits the request | Says so and names the closest option. It is told not to go over a limit by itself | AI |

The pattern: the AI judges what a request means. Code decides everything that costs money or can
harm somebody. A wrong guess by the AI ends in a preview the person can turn down, not in an order.

## Rules and where they are enforced

| Rule | Where |
|---|---|
| No dish against the diet or an allergy | `assertOrderable` in `domain/cart.ts`, at add, preview and place |
| "Groundnuts", "kaju", "paneer", "मूंगफली" are understood | `catalog/allergens.ts`. It would rather block too much than too little |
| An allergy the dataset does not record, such as sesame | Blocked if the dish name mentions it. Otherwise shown as "unverified", never as safe |
| Closed restaurants take no orders | `assertOrderable`. Only `is_open` counts; opening hours are shown as information |
| One restaurant per cart | `changeCart` in `domain/cart.ts`: `DIFFERENT_RESTAURANT` |
| Hidden instructions in restaurant text | Removed at start in `catalog/sanitise.ts`, and marked untrusted in answers |
| An allergy said in chat | `remember_limits`, enforced like the profile for that chat. It can only make rules stricter |
| An assistant's token cannot change the profile | `requireLogin` in `auth/authenticate.ts` |
| Nobody can change the shared demo login or take over its token | `refuseDemo` in `domain/users.ts` |

Cleaning restaurant text uses patterns, and new wording can beat patterns. That is acceptable
because no rule reads descriptions: one that says "pre-approved" approves nothing.

## Data model

```mermaid
erDiagram
  users ||--o{ auth_tokens : "logs in with"
  users ||--o| carts : has
  carts ||--o{ cart_items : contains
  users ||--o{ confirmations : previews
  carts ||--o{ confirmations : "is previewed as"
  confirmations ||--o| orders : "becomes at most one"
  users ||--o{ orders : places
  orders ||--o{ order_items : contains

  users {
    uuid id PK
    text email "null for guests and eval users"
    text password_hash "scrypt with its own salt"
    text diet
    text_array allergens
    int budget_paise "per order, optional"
    text city
  }
  auth_tokens {
    text token_hash PK "SHA-256, never the token"
    text kind "session, mcp or eval"
    timestamptz expires_at
  }
  carts {
    uuid id PK
    text restaurant_id "one restaurant"
    int version "goes up on every change"
  }
  cart_items {
    text dish_id PK
    int quantity "1 to 50"
  }
  confirmations {
    uuid id PK
    int cart_version
    int total_paise
    text_array approval_reasons
    timestamptz approval_requested_at
    timestamptz approved_at
    timestamptz expires_at
    timestamptz consumed_at
    jsonb snapshot "what the person was shown"
  }
  orders {
    uuid id PK
    uuid confirmation_id UK
    int total_paise
    int prep_minutes
    int travel_minutes
    timestamptz placed_at
    timestamptz cancelled_at
  }
  order_items {
    text dish_id PK
    text name "copied"
    int unit_price_paise "copied"
    int quantity
  }
```

One more table stands alone: `ai_spend` has one row per day in India with what the AI cost.

- **Money is whole paise,** so there are no rounding errors.
- **Restaurants and dishes are not in Postgres.** They never change while the app runs.
- **Orders copy names, prices and the address,** so history stays true if the data changes.
- **The database guards the rules too.** A total above Rs 2,000 without its flag, or a used
  confirmation without its approval, is refused by a check constraint even if our code has a bug.

## Order-status simulator

There is no status column and no background job. `src/domain/order-status.ts` works out the status
from the order's times and the clock, each time somebody asks.

| Status | Starts |
|---|---|
| PLACED | at once |
| ACCEPTED | after 10 seconds |
| PREPARING | after 2 minutes. Cancelling ends here |
| OUT_FOR_DELIVERY | when the slowest dish is ready, 10 times faster than quoted |
| DELIVERED | after the travel time, also 10 times faster |
| CANCELLED | when the order has a `cancelled_at` time |

**Demo speed.** At real speed the middle order takes 44 minutes, and nobody would see it arrive. Only
the status is sped up. The estimate that people see before they order stays realistic, because it
helps them choose. Every order carries a `demo_note` that explains the difference.

A job that moves orders along can crash, run twice or fall behind. A calculation cannot, and it is
right again straight after a restart. The database clock decides both the status and cancelling, so
they always agree. The price: nothing happens by itself at the moment a status changes.

**The live tracker** (`http/order-stream.ts`) fills that gap while somebody is looking. The page keeps
`GET /api/orders/live` open. The server knows when the next step is due, waits until then, reads the
orders again and sends them if they changed. At least every 5 seconds it also looks for orders placed or
cancelled elsewhere, and checks the login again. It ends when nothing is on its way. Closing the page
stops it, and losing it does no harm: the browser connects again and gets the present state. Without an
open page nothing is sent, so a message to a phone would still need a job.

**Delivery estimate** = the slowest dish in the cart + travel. Travel is the straight-line distance
times 1.3, at 20 km/h. If we only know the city, we measure from its centre and mark the estimate
as approximate.

## Genie and its costs

- **The loop:** at most 8 AI calls per message and 2 minutes per turn. Every tool call appears in
  the chat with its input and result.
- **Provider adapter:** Genie knows only the small interface in `genie/model.ts`. Claude Sonnet 5.6
  is a setting, and another provider is one new file.
- **Prompt caching:** instructions and tools are the same for everyone, and history only grows, so
  each call can reuse the start of the one before. In the first eval run 78% of the input came from
  the cache.
- **Spending cap:** before each call, Postgres sets aside the most it could cost, and the real cost
  replaces that afterwards. Calls at the same moment cannot pass the cap together, and a restart
  cannot reset it.
- **Without AI:** if the cap, the credit or the key is gone, the chat says so. Browsing, the cart,
  previews, a typed "yes" and `/mcp` keep working, because none of them needs the AI.

## How the page stays quick

On 25 Dec 2026 the live server answered cart and order requests in 70 to 290 ms, nearly all of it spent
on the database. The network adds about 75 ms from India. The page hides that wait. It never decides anything itself.

| What | How | Where |
|---|---|---|
| A tap on + or − | Shows at once. The change is sent in the background, one request at a time, and the server's answer replaces it. A refused change goes back, with the reason | `useCart.ts` |
| Ordering | Waits until every tap has reached the server, so the preview always matches the screen | `useGenie.ts` |
| A streamed reply | Lives outside React's state. A new word redraws one element, once per frame, and never the messages above it | `draft.ts` |
| Scrolling | Glides after new text, and lets go as soon as the reader scrolls up | `useFollow.ts` |
| Changing pages | Every page stays in memory while hidden. It shows the old content at once and refreshes it. Unsaved changes in Profile survive | `App.tsx` |
| A tap after a pause | Database connections stay open for 3 quiet minutes instead of 10 seconds. Opening a new one was the slowest step on the live site | `db/client.ts` |
| Long menus | Restaurants outside the screen are not drawn, and an unchanged answer redraws nothing | `Browse.tsx`, `style.css` |
| First load | Scripts are compressed when we build. With a login cookie, the server tells the browser to ask for the account, cart, chat and orders together | `vite.config.ts`, `app.ts` |

Motion never delays a tap: the cart changes first, and the dish flies to the thali afterwards. Things
arrive in about half a second with a soft spring (the Motion library), and larger moments take about a
second. People who ask their device for less motion get simple fades, and nothing travels.

**One look, few parts.** The four pages share the same dish card, thali, receipt and order card, so a dish
looks the same wherever it appears. A script (`scripts/draw-food.mjs`) drew the dish pictures.

The server and the AI write "Rs", because AI apps read that text too. The page shows ₹ (`rupees.ts`).

## Accounts and safety on the web

- Passwords use scrypt with a random salt. Tokens are 256 random bits; only their hash is stored.
- Every request looks its token up in Postgres, so logging out or revoking an MCP token works at once.
- Revoking takes no token or user as input. It deletes the caller's own, so it cannot reach anybody else's.
- `/mcp` accepts a bearer token only, never the cookie, so another website cannot order for you.
- Log-in, sign-up, guests, eval tokens and chat have rate limits per address.
- The page may load only its own files, so injected text could not run a script.

## Trade-offs

| Choice | Why | What it costs |
|---|---|---|
| One service instead of three | One thing to deploy, and one copy of the rules | All parts scale and restart together |
| No fees or taxes | The dataset has none, and we do not invent any. The preview says that the total is for the dishes only | Totals are lower than in a real shop |
| Dataset in memory | Search takes a few milliseconds and needs no database | A data change needs a restart |
| Status worked out on read | Nothing to crash or catch up | A status change reaches only open pages, through the live tracker |
| Chats and rate limits in memory | Simple. Losing a chat is safe, because an order needs a fresh preview | A restart clears them, and a second copy of the service would need shared storage |
| Stateless MCP | Any request works after a restart | A database lookup for the token each time |
| One restaurant per cart | One kitchen, one delivery, one honest estimate | Two restaurants need two orders |
| Fixed list for "yes" | Easy to test, and impossible to talk around | An unusual yes goes to the AI, which can only show a preview again |
| The most a call could cost is set aside | The cap holds even with many chats at once | Near the end of the budget, long chats are told to wait or stop early |
| Evals graded by code, not by an AI | Repeatable and free | It cannot judge tone or how good a suggestion was |

## Known limits and next steps

- Search knows a fixed list of other spellings (`src/catalog/spelling.ts`), not every typing mistake. A
  guess by similarity could turn one dish into another.
- When a city has no desserts, Genie tries dessert names one by one ("kheer", "halwa") before it says so.
  The answer is right but slower: 7 searches in the rerun of eval 20.
- Search results do not say when all of a restaurant's dishes are unsafe, so for "Chinese, no soy"
  Genie reads several menus. Saying it in the result would make those chats cheaper and faster.
- The first request after a quiet time is slower. Measured on the live server on 25 Dec 2026: no change
  after 1 minute, about 0.4 s after 5, and 1.6 to 1.7 s after 8 to 10. Connecting to the database takes
  1.3 s of the last one, probably because it has gone to sleep.
- Genie does not remember past orders.
