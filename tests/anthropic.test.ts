import { expect, test } from "vitest";
import { createModel } from "../src/genie/model.js";
import { anthropicModel, costOf, toMessages } from "../src/genie/providers/anthropic.js";

const price = { input: 2, output: 10, cacheRead: 0.1, cacheWrite: 2.5 };
const usage = (over: object) =>
  ({ input_tokens: 0, output_tokens: 0, cache_read_input_tokens: null, cache_creation_input_tokens: null, iterations: null, ...over }) as never;

test("cost counts new, cached and written tokens", () => {
  const used = { input_tokens: 100, output_tokens: 10, cache_read_input_tokens: 1000, cache_creation_input_tokens: 40 };
  expect(costOf(usage(used), price)).toBeCloseTo(100 * 2 + 10 * 10 + 1000 * 0.1 + 40 * 2.5);
});

test("a declined attempt and the backup model are both counted, each at its own price", () => {
  const attempt = { cache_read_input_tokens: 0, cache_creation_input_tokens: 0 };
  const iterations = [
    { ...attempt, type: "message", model: "claude-sonnet-5-6", input_tokens: 10, output_tokens: 0 },
    { ...attempt, type: "fallback_message", model: "claude-opus-5-6", input_tokens: 10, output_tokens: 5 },
  ];
  expect(costOf(usage({ iterations }), price)).toBeCloseTo(10 * 2 + 10 * 4 + 5 * 20);
});

test("the amount set aside covers a declined answer and the backup model", () => {
  const request = { system: "s".repeat(1000), tools: [], history: [] };
  const most = (model: string) => anthropicModel("test", model).maxCostMicroUsd(request);
  expect(most("claude-sonnet-5-6")).toBeGreaterThan(2 * 5000 * 10);
  expect(most("claude-opus-5-6")).toBeGreaterThan(5000 * 20 + 5000 * 25);
  expect(most("claude-haiku-5-5")).toBeLessThan(2 * 5000 * 0.5); // no backup
});

test("its own answers go back unchanged and tool results are matched by id", () => {
  const raw = [{ type: "thinking", thinking: "", signature: "abc" }, { type: "tool_use", id: "t1", name: "x", input: {} }];
  const messages = toMessages([
    { role: "user", text: "hi" },
    { role: "assistant", text: "", raw },
    { role: "tools", results: [{ id: "t1", content: "{}", isError: true }] },
  ]);
  expect(messages[1]!.content).toBe(raw);
  expect(messages[2]).toEqual({ role: "user", content: [{ type: "tool_result", tool_use_id: "t1", content: "{}", is_error: true }] });
});

test("the model comes from settings, and one without a known price is refused", () => {
  const config = { AI_PROVIDER: "anthropic", AI_MODEL: "claude-haiku-5-5", ANTHROPIC_API_KEY: "test" } as never;
  expect(createModel(config)?.name).toBe("claude-haiku-5-5");
  expect(createModel({ AI_PROVIDER: "anthropic", AI_MODEL: "claude-haiku-5-5" } as never)).toBeNull();
  expect(() => anthropicModel("test", "made-up")).toThrow(/no price/);
});
