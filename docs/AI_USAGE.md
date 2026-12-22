# AI usage log

| Date | Tool | What it did | Human decisions |
|---|---|---|---|
| 21 Dec 2026 | Claude Code (Opus 5.5) | Read the brief and dataset; proposed the repo structure and Postgres schema over three revisions | Chose Fastify, Drizzle and one restaurant per cart; required sign-up and log-in, budget approval, search filters, a demo login and Neon; approved the plan |
| 21 Dec 2026 | Claude Code (Opus 5.5) | Wrote the scaffold, schema, migration, scrypt password hashing and demo seed | Pending review |
| 21 Dec 2026 | Claude Code (Opus 5.5) | Checked history for secrets, created the public repo and pushed | Asked for the checks and approved the commands |
| 21 Dec 2026 | Claude Code (Opus 5.5) | Wrote the catalog loader, text sanitiser, allergen matching, ETA, guardrails and search, with tests. Found and fixed its own search bug (see FAILURE_LOG.md) | Pending review |
| 21 Dec 2026 | Claude Code (Opus 5.5) and its security review plugin | Reviewed the catalog commits; fixed gaps in allergen parsing, safety labels and text sanitising | Pending review |
| 22 Dec 2026 | Claude Code (Opus 5.5), Neon CLI | Linked the Neon project, created the test branch, ran the migration and seed, added integration tests | Chose Neon and the Singapore region; asked for the setup |
| 22 Dec 2026 | Claude Code (Opus 5.5) | Wrote carts, previews, orders, cancelling and the status simulator, with tests on Neon. Checked the tests by breaking four safeguards on purpose; all four were caught | Pending review |
| 22 Dec 2026 | Claude Code (Opus 5.5) | Wrote sign-up, log-in, profiles, eval tokens and the commerce API routes, with tests; placed a real order through the built server | Pending review |
| 22 Dec 2026 | Claude Code (Opus 5.5) | Wrote the MCP server and its 8 tools, with tests; checked it with the official MCP Inspector and an older MCP client. Limited what an MCP token can do after an automated security review | Pending review |
| 22 Dec 2026 | Claude Code (Opus 5.6), Azure CLI | Reviewed the repo as a strict judge; deployed to Azure App Service and tested the live site | Asked for the review; chose Azure B1; approved the region, commands and cost |
| 22 Dec 2026 | Claude Code (Opus 5.6) | Fixed what the review found: self-approval above the limits, missed allergy words, ignored arguments, closed-restaurant labels, eval token formats, null characters, a vulnerable package and the shared rate limit, with tests | Chose which findings to fix; asked to see the diffs before pushing |
| 22 Dec 2026 | Claude Code (Opus 5.6), Azure CLI | Checked that the migration works with the live version and rewrote it when it did not; redeployed, repeated the live checks, tried to get around the log-in limit, and scripted the packaging | Asked for the migration check, the rollback package and the faked-address test; approved the redeploy |
| 22 Dec 2026 | Claude Code (Opus 5.6) | Planned and built Genie: the AI loop, the yes step, the provider adapter, the spending cap, guest accounts and the web page, with tests. Checked the page in Chrome with a scripted AI. Fixed three points from an automated security review: cancelling without a yes, one visitor using the whole AI budget, and the cost of the backup model | Approved the plan; chose Claude Sonnet 5.6, the $1 daily cap, a swappable provider, rate-limited guests and manual ordering when the cap is reached |
