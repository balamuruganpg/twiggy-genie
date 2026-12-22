import Anthropic from "@anthropic-ai/sdk";
import { ModelUnavailable, type ChatModel, type ModelReply, type ModelRequest, type Step } from "../model.js";

const MAX_OUTPUT_TOKENS = 2500; // includes thinking; real answers use a few hundred

// Dollars per million tokens, which is also millionths of a dollar per token.
interface Price { input: number; output: number; cacheRead: number; cacheWrite: number }
const SONNET_5: Price = { input: 2, output: 10, cacheRead: 0.2, cacheWrite: 2.5 };
const OPUS_4_8: Price = { input: 5, output: 25, cacheRead: 0.5, cacheWrite: 6.25 };

/** The dearest model that may answer when the first one declines. Haiku has no backup. */
const backupPrice = (model: string): Price | null =>
  model.includes("haiku") ? null : model.includes("sonnet") ? SONNET_5 : OPUS_4_8;

const PRICES: Record<string, Price> = {
  "claude-sonnet-5": SONNET_5,
  "claude-opus-4-8": OPUS_4_8,
  "claude-haiku-5-5": { input: 0.1, output: 0.5, cacheRead: 0.01, cacheWrite: 0.125 },
  "claude-sonnet-5-5": { input: 2, output: 10, cacheRead: 0.1, cacheWrite: 2.5 },
  "claude-sonnet-5-6": { input: 2, output: 10, cacheRead: 0.1, cacheWrite: 2.5 },
  "claude-opus-5-5": { input: 4, output: 20, cacheRead: 0.2, cacheWrite: 5 },
  "claude-opus-5-6": { input: 4, output: 20, cacheRead: 0.2, cacheWrite: 5 },
};

type Message = Anthropic.Beta.Messages.BetaMessage;
type MessageParam = Anthropic.Beta.Messages.BetaMessageParam;

export function toMessages(history: Step[]): MessageParam[] {
  return history.map((step): MessageParam => {
    if (step.role === "user") return { role: "user", content: step.text };
    if (step.role === "assistant") {
      // Its own answers go back unchanged, because they hold signed thinking blocks.
      return { role: "assistant", content: (step.raw as Message["content"]) ?? step.text };
    }
    return {
      role: "user",
      content: step.results.map((result) => ({
        type: "tool_result",
        tool_use_id: result.id,
        content: result.content,
        is_error: result.isError,
      })),
    };
  });
}

/** Adds up every attempt: a declined one and the backup model's are both billed. */
export function costOf(usage: Message["usage"], price: Price, backup: Price | null = null): number {
  const attempts = usage.iterations?.length ? usage.iterations : [usage];
  return attempts.reduce((sum, used) => {
    const known = "model" in used && used.model ? PRICES[used.model] : price;
    const rate = known ?? backup ?? price;
    return (
      sum +
      used.input_tokens * rate.input +
      used.output_tokens * rate.output +
      (used.cache_read_input_tokens ?? 0) * rate.cacheRead +
      (used.cache_creation_input_tokens ?? 0) * rate.cacheWrite
    );
  }, 0);
}

const STOPS: Record<string, ModelReply["stop"]> = {
  end_turn: "done",
  stop_sequence: "done",
  tool_use: "tools",
  refusal: "refused",
}; // anything else, such as max_tokens, counts as cut off

export function anthropicModel(apiKey: string, model: string): ChatModel {
  const price = PRICES[model];
  if (!price) {
    // Without a price the daily cap could not work.
    throw new Error(`AI_MODEL ${model} has no price. Known: ${Object.keys(PRICES).join(", ")}`);
  }
  const backup = backupPrice(model);
  const client = new Anthropic({ apiKey, timeout: 60_000, maxRetries: 1 });

  return {
    name: model,
    maxCostMicroUsd({ system, tools, history }) {
      // Real text needs fewer tokens than one for every two bytes, so this guesses high.
      const tokens = Buffer.byteLength(JSON.stringify([system, tools, history])) / 2;
      const most = (rate: Price) => tokens * rate.cacheWrite + MAX_OUTPUT_TOKENS * rate.output;
      return most(price) + (backup ? most(backup) : 0); // a declined answer is billed as well
    },
    async reply({ system, tools, history, onText, signal }: ModelRequest) {
      const stream = client.beta.messages.stream(
        {
          model,
          max_tokens: MAX_OUTPUT_TOKENS,
          output_config: { effort: "medium" },
          cache_control: { type: "ephemeral" }, // this chat so far: its next call rereads it cheaply
          // If the model declines a request, a backup model that Anthropic picks answers.
          ...(backup && { betas: ["server-side-fallback-2026-07-01"], fallbacks: "default" as const }),
          // Tools and instructions are the same in every chat, so new chats reuse them as well.
          system: [{ type: "text", text: system, cache_control: { type: "ephemeral" } }],
          tools: tools.map((tool) => ({
            name: tool.name,
            description: tool.description,
            input_schema: tool.inputSchema as Anthropic.Beta.Messages.BetaTool.InputSchema,
          })),
          messages: toMessages(history),
        },
        { signal },
      );
      stream.on("text", onText);
      const message = await stream.finalMessage().catch((error: unknown) => {
        if (error instanceof Anthropic.APIError && error.status !== undefined) {
          // An empty account can also arrive as a plain 400, so its text is checked too.
          const noCredit = error.type === "billing_error" || /credit balance/i.test(error.message);
          const needsOwner = noCredit || [401, 402, 403].includes(error.status);
          const reason = noCredit ? "no credit left" : (error.type ?? "");
          throw new ModelUnavailable(`${error.status} ${reason}`.trim(), needsOwner);
        }
        throw error;
      });
      return {
        text: message.content.map((block) => (block.type === "text" ? block.text : "")).join(""),
        calls: message.content.flatMap((block) =>
          block.type === "tool_use" ? [{ id: block.id, name: block.name, input: block.input }] : [],
        ),
        stop: STOPS[message.stop_reason ?? ""] ?? "cut_off",
        costMicroUsd: costOf(message.usage, price, backup),
        tokens: {
          input:
            message.usage.input_tokens +
            (message.usage.cache_read_input_tokens ?? 0) +
            (message.usage.cache_creation_input_tokens ?? 0),
          cached: message.usage.cache_read_input_tokens ?? 0,
          output: message.usage.output_tokens,
        },
        raw: message.content,
      };
    },
  };
}
