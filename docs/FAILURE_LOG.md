# Failure log

Real failures found while building, and what changed.

## 21 Dec 2026: "chicken biryani" returned Butter Chicken

- **Found by:** running the sample intents' requests through search and counting matches.
- **What happened:** "chicken biryani" in Delhi returned 4 dishes, although no Delhi restaurant serves biryani.
- **Cause:** each query word could match the dish name or the restaurant name. "Chicken" matched Butter Chicken and "biryani" matched the restaurant's own name.
- **Fix:** the whole query must match the food (dish name and cuisine) or the restaurant name, never a mix.
- **Also added:** when nothing matches, search lists the cities that do have it, so the assistant can say so instead of guessing.
- **Regression test:** "does not mix words from the dish and the restaurant name" in `tests/search.test.ts`.
