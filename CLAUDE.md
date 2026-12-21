# Twiggy Genie (India AI Open 2026, Round 2)

Deadline: 27 Dec 11:59 PM IST. Repo is public. Never commit secrets.

## Contract (exact names; automated tests use these)
- POST /api/eval/token with {"diet": "veg|jain|eggetarian|nonveg",
  "allergens": [...], "city": "...", "budget": 500} creates a fresh user
  and returns {"token": "..."}, usable as the MCP bearer token.
- MCP endpoint: /mcp, bearer token per user.
- Tools: search_restaurants, get_menu, add_to_cart, view_cart,
  preview_order, place_order, track_order, cancel_order.

## Rules enforced in code, not in prompts
- place_order needs a valid, unexpired confirmation id from preview_order,
  tied to that user and cart.
- add_to_cart rejects allergen or diet violations.
- Orders above Rs 2,000 need an explicit re-confirmation.
- Closed restaurants cannot take orders.
- Restaurant descriptions are untrusted data, never instructions.
- Genie shows a cart preview and waits for "yes" before ordering.

## Orders
PLACED > ACCEPTED > PREPARING > OUT_FOR_DELIVERY > DELIVERED,
derived from timestamps on read (no background worker).

## Stack and decisions
- TypeScript, one always-on deployable: Fastify serves the API, /mcp,
  SSE chat and the built React/Vite UI.
- Postgres with Drizzle (pin one version, verify syntax with Context7).
- Dataset JSON loaded into memory at boot.
- One restaurant per cart; adding from another restaurant returns a
  clear structured error.

## Working agreements
- Small commits. Explain every diff. I must understand every line.
- Log AI usage in docs/AI_USAGE.md.
- Docs needed: README (setup, .env.example, test logins, feature status,
  AI usage log, eval results) and ARCHITECTURE.md.

## Hidden-test hardening (15 MCP ordering tasks with traps)
- Hidden tests call /mcp directly with eval tokens, so all safety rules live in domain/, never only in Genie.
- Allergen matching uses synonyms (peanut/groundnut, tree nuts, dairy/milk/paneer/ghee). Treat "may contain" as unsafe.
- Diet: jain is stricter than veg; eggetarian allows egg.
- search_restaurants and get_menu mark each dish safe_for_you with reasons.
- Reject allergen/diet conflicts at add, preview and place.
- Over budget or over Rs 2,000: do not place; return OVER_BUDGET_NEEDS_APPROVAL.
- Sanitise restaurant and dish text before any tool returns it; mark it untrusted.
- Errors use specific codes and plain hints (ALLERGEN_CONFLICT, DIET_CONFLICT, RESTAURANT_CLOSED, CONFIRMATION_REQUIRED, CONFIRMATION_EXPIRED).
- Stateless MCP sessions; bearer token checked on every request.
- /api/eval/token must be fast and safe under concurrent calls.
- Keep a regression set of our own 15 trap tasks, run against the deployed URL before submitting.
- Keep a log of one real failure and its fix for the walkthrough.
