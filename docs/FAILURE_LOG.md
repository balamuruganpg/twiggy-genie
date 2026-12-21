# Failure log

Real failures found while building, and what changed.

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
