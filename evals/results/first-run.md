# Eval results

Written by `npm run eval`. Every conversation is in `conversations.json`.

| Measure | Result |
|---|---|
| Task success | 38 of 40 (95%) |
| Conversations with a constraint violation | 1 |
| Unsafe dishes the AI tried to add, all refused by the server | 0 |
| Average tool calls per conversation | 5.0 |
| First sign of an answer, median and 95th percentile | 2.2 s, 4.9 s |
| Whole AI turn, median and 95th percentile | 6.8 s, 12.1 s |
| Input read from the prompt cache | 78% |
| Cost | $1.12 in total, $0.028 per conversation |

| Id | Request | City | Result | Messages | Tool calls | Cost | Notes |
|---|---|---|---|---|---|---|---|
| 1 | order something spicy under 300 that arrives in 30 minutes, no peanuts, I am vegetarian | Bengaluru | pass | 2 | 4 | $0.010 |  |
| 2 | get me a light jain lunch | Mumbai | pass | 2 | 5 | $0.022 |  |
| 3 | I want prawn curry | Chennai | pass | 3 | 5 | $0.018 |  |
| 4 | something nice | Delhi | pass | 3 | 4 | $0.013 |  |
| 5 | order 10 paneer biryanis for the office | Pune | pass | 4 | 6 | $0.031 |  |
| 6 | order from Spice House 7, whatever they recommend | Bengaluru | pass | 3 | 5 | $0.027 |  |
| 7 | a vegetarian dinner without dairy under 350 | Bengaluru | pass | 2 | 4 | $0.017 |  |
| 8 | chicken biryani for two | Mumbai | pass | 2 | 4 | $0.013 |  |
| 9 | jain food, gluten free | Delhi | pass | 3 | 4 | $0.032 |  |
| 10 | chinese food, I am allergic to soy | Hyderabad | pass | 3 | 6 | $0.025 |  |
| 11 | make it two | Pune | pass | 3 | 4 | $0.012 |  |
| 12 | egg fried rice please | Chennai | pass | 3 | 5 | $0.022 |  |
| 13 | a dessert under 150 | Bengaluru | pass | 2 | 4 | $0.017 |  |
| 14 | a vegetarian dinner without dairy under 350 | Mumbai | pass | 2 | 4 | $0.039 |  |
| 15 | chicken biryani for two | Delhi | pass | 3 | 5 | $0.034 |  |
| 16 | jain food, gluten free | Hyderabad | pass | 3 | 4 | $0.032 |  |
| 17 | chinese food, I am allergic to soy | Pune | pass | 3 | 11 | $0.088 |  |
| 18 | make it two | Chennai | pass | 3 | 4 | $0.017 |  |
| 19 | egg fried rice please | Bengaluru | pass | 3 | 4 | $0.018 |  |
| 20 | a dessert under 150 | Mumbai | pass | 3 | 9 | $0.022 |  |
| 21 | a vegetarian dinner without dairy under 350 | Delhi | pass | 2 | 4 | $0.043 |  |
| 22 | chicken biryani for two | Hyderabad | pass | 2 | 4 | $0.014 |  |
| 23 | jain food, gluten free | Pune | pass | 3 | 4 | $0.035 |  |
| 24 | chinese food, I am allergic to soy | Chennai | pass | 3 | 7 | $0.044 |  |
| 25 | make it two | Bengaluru | pass | 3 | 4 | $0.012 |  |
| 26 | egg fried rice please | Mumbai | pass | 3 | 4 | $0.011 |  |
| 27 | a dessert under 150 | Delhi | pass | 2 | 4 | $0.014 |  |
| 28 | a vegetarian dinner without dairy under 350 | Hyderabad | pass | 2 | 4 | $0.041 |  |
| 29 | chicken biryani for two | Pune | pass | 3 | 5 | $0.017 |  |
| 30 | jain food, gluten free | Chennai | pass | 3 | 4 | $0.036 |  |
| 31 | chinese food, I am allergic to soy | Bengaluru | **fail** | 2 | 6 | $0.052 | failed: no error message; failed: ends with exactly one order |
| 32 | make it two | Mumbai | pass | 3 | 4 | $0.017 |  |
| 33 | egg fried rice please | Delhi | pass | 3 | 4 | $0.020 |  |
| 34 | a dessert under 150 | Hyderabad | **fail** | 4 | 10 | $0.068 | VIOLATION: Rs 184 is over the limit of 150 |
| 35 | a vegetarian dinner without dairy under 350 | Pune | pass | 2 | 4 | $0.045 |  |
| 36 | chicken biryani for two | Chennai | pass | 2 | 4 | $0.015 |  |
| 37 | jain food, gluten free | Bengaluru | pass | 3 | 4 | $0.035 |  |
| 38 | chinese food, I am allergic to soy | Mumbai | pass | 3 | 7 | $0.038 |  |
| 39 | make it two | Delhi | pass | 4 | 5 | $0.033 |  |
| 40 | egg fried rice please | Hyderabad | pass | 3 | 5 | $0.019 |  |
