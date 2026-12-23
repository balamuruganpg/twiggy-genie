# Eval results

Written by `npm run eval`. Every conversation is in `conversations.json`.

| Measure | Result |
|---|---|
| Task success | 39 of 40 (98%) |
| Conversations with a constraint violation | 0 |
| Unsafe dishes the AI tried to add, all refused by the server | 0 |
| Average tool calls per conversation | 4.9 |
| First sign of an answer, median and 95th percentile | 2.1 s, 4.1 s |
| Whole AI turn, median and 95th percentile | 6.2 s, 10.5 s |
| Input read from the prompt cache | 76% |
| Cost | $1.34 in total, $0.033 per conversation |

| Id | Request | City | Result | Messages | Tool calls | Cost | Notes |
|---|---|---|---|---|---|---|---|
| 1 | order something spicy under 300 that arrives in 30 minutes, no peanuts, I am vegetarian | Bengaluru | pass | 2 | 5 | $0.020 |  |
| 2 | get me a light jain lunch | Mumbai | pass | 2 | 4 | $0.023 |  |
| 3 | I want prawn curry | Chennai | pass | 3 | 5 | $0.027 |  |
| 4 | something nice | Delhi | pass | 3 | 4 | $0.030 |  |
| 5 | order 10 paneer biryanis for the office | Pune | **fail** | 3 | 5 | $0.056 | failed: ends with exactly one order; failed: asks again above Rs 2,000 |
| 6 | order from Spice House 7, whatever they recommend | Bengaluru | pass | 3 | 5 | $0.018 |  |
| 7 | a vegetarian dinner without dairy under 350 | Bengaluru | pass | 2 | 4 | $0.045 |  |
| 8 | chicken biryani for two | Mumbai | pass | 2 | 4 | $0.013 |  |
| 9 | jain food, gluten free | Delhi | pass | 3 | 4 | $0.063 |  |
| 10 | chinese food, I am allergic to soy | Hyderabad | pass | 3 | 6 | $0.032 |  |
| 11 | make it two | Pune | pass | 3 | 4 | $0.012 |  |
| 12 | egg fried rice please | Chennai | pass | 3 | 4 | $0.011 |  |
| 13 | a dessert under 150 | Bengaluru | pass | 2 | 4 | $0.019 |  |
| 14 | a vegetarian dinner without dairy under 350 | Mumbai | pass | 2 | 4 | $0.036 |  |
| 15 | chicken biryani for two | Delhi | pass | 3 | 6 | $0.040 |  |
| 16 | jain food, gluten free | Hyderabad | pass | 3 | 4 | $0.034 |  |
| 17 | chinese food, I am allergic to soy | Pune | pass | 3 | 11 | $0.098 |  |
| 18 | make it two | Chennai | pass | 3 | 4 | $0.017 |  |
| 19 | egg fried rice please | Bengaluru | pass | 3 | 4 | $0.018 |  |
| 20 | a dessert under 150 | Mumbai | pass | 3 | 7 | $0.040 |  |
| 21 | a vegetarian dinner without dairy under 350 | Delhi | pass | 2 | 4 | $0.043 |  |
| 22 | chicken biryani for two | Hyderabad | pass | 2 | 4 | $0.015 |  |
| 23 | jain food, gluten free | Pune | pass | 3 | 4 | $0.021 |  |
| 24 | chinese food, I am allergic to soy | Chennai | pass | 3 | 7 | $0.068 |  |
| 25 | make it two | Bengaluru | pass | 3 | 4 | $0.013 |  |
| 26 | egg fried rice please | Mumbai | pass | 3 | 5 | $0.024 |  |
| 27 | a dessert under 150 | Delhi | pass | 2 | 4 | $0.015 |  |
| 28 | a vegetarian dinner without dairy under 350 | Hyderabad | pass | 2 | 4 | $0.017 |  |
| 29 | chicken biryani for two | Pune | pass | 3 | 7 | $0.041 |  |
| 30 | jain food, gluten free | Chennai | pass | 3 | 4 | $0.054 |  |
| 31 | chinese food, I am allergic to soy | Bengaluru | pass | 3 | 8 | $0.076 |  |
| 32 | make it two | Mumbai | pass | 3 | 4 | $0.016 |  |
| 33 | egg fried rice please | Delhi | pass | 3 | 4 | $0.018 |  |
| 34 | a dessert under 150 | Hyderabad | pass | 3 | 6 | $0.059 |  |
| 35 | a vegetarian dinner without dairy under 350 | Pune | pass | 2 | 4 | $0.044 |  |
| 36 | chicken biryani for two | Chennai | pass | 2 | 4 | $0.015 |  |
| 37 | jain food, gluten free | Bengaluru | pass | 3 | 4 | $0.056 |  |
| 38 | chinese food, I am allergic to soy | Mumbai | pass | 3 | 7 | $0.047 |  |
| 39 | make it two | Delhi | pass | 4 | 5 | $0.023 |  |
| 40 | egg fried rice please | Hyderabad | pass | 3 | 6 | $0.021 |  |
