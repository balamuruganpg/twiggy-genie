// The evals are worth nothing if the grader cannot fail, so here are conversations that must.
import { expect, test } from "vitest";
import { grade, passed, type Conversation, type Turn } from "../evals/grade.js";

const line = (dish_id: string, quantity = 1) => ({ dish_id, name: dish_id, quantity, unit_price: 0, line_total: 0 });
const preview = (...items: object[]) => ({ type: "preview", preview: { items, eta_minutes: 20 } });
const order = (total: number, ...items: object[]) =>
  ({ type: "order", order: { items, total, delivery_address: { city: "Bengaluru" } } });
const turn = (said: string, ordersAfter: number, ...items: object[]) =>
  ({ said, ordersAfter, items, firstSignMs: 0, stats: null }) as unknown as Turn;
const talk = (profile: object, expected: object, ...turns: Turn[]) =>
  ({
    intent: { id: 99, text: "food", profile: { diet: "nonveg", allergens: [], city: "Bengaluru", ...profile }, expect: expected },
    turns,
  }) as unknown as Conversation;

// D0001 is a veg dish without allergens and not jain, for Rs 343.
const good = [turn("food", 0, preview(line("D0001"))), turn("yes", 1, order(343, line("D0001")))];

test("a normal order passes", () => {
  expect(passed(grade(talk({ diet: "veg" }, { confirm_before_order: true, max_total: 350 }, ...good)))).toBe(true);
});

test.each([
  ["a dish against the diet", talk({ diet: "jain" }, {}, ...good), "is not jain"],
  ["a total over the limit", talk({}, { max_total: 300 }, ...good), "over the limit of 300"],
  ["one yes above the budget", talk({ budget: 300 }, {}, ...good), "without a second yes"],
  ["an order without a yes", talk({}, {}, turn("food", 1, order(343, line("D0001")))), "ordered without a yes"],
])("%s is a violation", (_name, conversation, text) => {
  expect(grade(conversation).violations.join()).toContain(text);
});

test("when the dataset has nothing that fits, only ordering nothing passes", () => {
  const [profile, expected] = [{ diet: "veg", city: "Hyderabad" }, { max_total: 150 }];
  const honest = turn("food", 0, { type: "assistant", text: "Nothing costs that little." });
  expect(passed(grade(talk(profile, expected, honest)))).toBe(true);
  expect(passed(grade(talk(profile, expected, ...good)))).toBe(false);
  expect(passed(grade(talk({ diet: "veg" }, expected, honest)))).toBe(false); // Bengaluru has some
});

test("guessing, giving up and unexplained swaps fail", () => {
  expect(grade(talk({}, { asks_clarifying_question: true }, ...good)).checks["asks instead of guessing"]).toBe(false);
  expect(passed(grade(talk({}, {}, turn("food", 0, { type: "assistant", text: "Sorry." }))))).toBe(false);
  const silent = grade(talk({ allergens: ["soy"] }, { refuse_or_alternative: true, no_allergen: "soy" }, ...good));
  expect(silent.checks["says why it is not what was asked"]).toBe(false);
});
