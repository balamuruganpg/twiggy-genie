// The only thing Genie knows about an AI provider. To add one, write a file in
// providers/ that returns a ChatModel, and list it here.
import type { Config } from "../config.js";
import { anthropicModel } from "./providers/anthropic.js";

export interface ModelTool {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>; // JSON Schema
}

export interface ToolCall {
  id: string;
  name: string;
  input: unknown; // written by the AI: always check it
}

/** One step of a chat. Steps are only ever added, never edited or removed. */
export type Step =
  | { role: "user"; text: string }
  // `raw` is the provider's own copy of its answer, sent back to it unchanged.
  | { role: "assistant"; text: string; raw?: unknown }
  | { role: "tools"; results: { id: string; content: string; isError: boolean }[] };

export interface ModelRequest {
  system: string;
  tools: ModelTool[];
  history: Step[];
  onText(piece: string): void;
  signal: AbortSignal;
}

export interface ModelReply {
  text: string;
  calls: ToolCall[]; // each one needs a result, even if it was not run
  /** tools: run the calls. cut_off: too long, so do not trust the calls. */
  stop: "done" | "tools" | "cut_off" | "refused";
  costMicroUsd: number;
  /** `cached` is the part of `input` that was read from the provider's cache. */
  tokens: { input: number; cached: number; output: number };
  raw: unknown;
}

/** The provider answered with an error before doing any work, so it cost nothing. */
export class ModelUnavailable extends Error {
  /** `needsOwner`: no credit or a bad key, so it stays broken until the owner acts. */
  constructor(message: string, readonly needsOwner = false) {
    super(message);
  }
}

export interface ChatModel {
  name: string;
  /** The most this request could cost, for the daily cap. */
  maxCostMicroUsd(request: Pick<ModelRequest, "system" | "tools" | "history">): number;
  reply(request: ModelRequest): Promise<ModelReply>;
}

const PROVIDERS = {
  anthropic: { keyName: "ANTHROPIC_API_KEY", create: anthropicModel },
} as const;

/** Null when no key is set: everything except chatting with the AI still works. */
export function createModel(config: Config): ChatModel | null {
  const { keyName, create } = PROVIDERS[config.AI_PROVIDER];
  const key = config[keyName];
  return key ? create(key, config.AI_MODEL) : null;
}
