# Failure log

Real failures found while building, and what changed.

## 22 Dec 2026: an assistant could approve its own Rs 3,430 order

- **Found by:** reviewing the repo as a strict judge and calling the tools the way a careless assistant would.
- **What happened:** with a budget of Rs 500, the very first `place_order` call sent `approve_over_budget: true` and the order went through. Nobody had been asked.
- **Cause:** the code checked that an approval was present, not that anyone had asked for one. The existing test only tried the polite order: refused first, then approved.
- **Fix:** `place_order` saves the time it refused on the confirmation, and an approval counts only after that.
- **Second catch:** the first version of the migration also added a database check. Running the old version's tests against the migrated test database showed that it would break the live site during the deploy, and after a rollback. The migration now only adds one empty column.
- **What it cannot do:** an assistant that reads the refusal and approves without asking still gets through, because the server cannot see the conversation. Genie must therefore wait for the user's yes in its own code.
- **Regression tests:** "an approval sent before we asked does not count" in `tests/integration/orders.test.ts`, and the spending-limit trap in `tests/integration/mcp.test.ts`.

## 22 Dec 2026: "shell fish" did not block shellfish

- **Found by:** the same review, by trying spellings against every dish.
- **What happened:** "shell fish" let all 191 shellfish dishes through with only a warning. "Treenuts" and "dry fruits" did the same for all 348 tree-nut dishes.
- **Cause:** the word list had "shellfish" and "tree nuts" but not the same words split or joined.
- **Fix:** added those spellings, Indian English words and Hindi names.
- **Regression test:** "%s blocks every dish that lists %s" in `tests/catalog.test.ts` checks the real dataset, not only the parser.

## 21 Dec 2026: "chicken biryani" returned Butter Chicken

- **Found by:** running the sample intents' requests through search and counting matches.
- **What happened:** "chicken biryani" in Delhi returned 4 dishes, although no Delhi restaurant serves biryani.
- **Cause:** each query word could match the dish name or the restaurant name. "Chicken" matched Butter Chicken and "biryani" matched the restaurant's own name.
- **Fix:** the whole query must match the food (dish name and cuisine) or the restaurant name, never a mix.
- **Also added:** when nothing matches, search lists the cities that do have it, so the assistant can say so instead of guessing.
- **Regression test:** "does not mix words from the dish and the restaurant name" in `tests/search.test.ts`.

## 21 Dec 2026: "seafood allergy" did not block prawns

- **Found by:** an automated security review of the pushed commits.
- **What happened:** "seafood" was recognised only when it was the whole text, so "seafood allergy" was treated as an unknown allergen. "Peanuts with sesame" silently lost the sesame.
- **Cause:** the parser matched phrases exactly and dropped unknown words once it had found a known one.
- **Fix:** it now reads word by word, finds phrases anywhere, and keeps every word it cannot place.
- **Also changed:** a dish is never called safe when the user has an allergen the dataset does not record; it is "unverified". Allergen checks also use the original dish name, even if the shown name was replaced.
- **Second pass:** a follow-up review found that a phrase could span two list items, so "peanuts, butter" became "peanut butter" and lost dairy. Splitting at separators first still missed long dashes. The lasting fix was to delete the "peanut butter" phrase, the only rule that could remove an allergen: when unsure, the parser now blocks too much rather than too little.
- **Regression tests:** in `tests/catalog.test.ts` and `tests/search.test.ts`.
