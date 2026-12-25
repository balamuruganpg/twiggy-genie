// Every request to our own server. The types come from the server's code, so the
// page stops compiling if an answer changes shape.
import type { CITIES, Diet } from "../../src/constants.js";
import type { Cart, Item } from "../../src/genie/chats.js";
import type { GenieEvent, PendingView } from "../../src/genie/genie.js";
import type { presentAccount, presentMenu, presentOrder, presentSearch } from "../../src/present.js";
import { inRupees } from "./rupees.js";

export type { Cart, Diet, GenieEvent, Item, PendingView };
export type City = (typeof CITIES)[number];
export type Account = ReturnType<typeof presentAccount>;
export type Menu = ReturnType<typeof presentMenu>;
export type Dish = Menu["dishes"][number];
export type Order = ReturnType<typeof presentOrder>;
export type Search = ReturnType<typeof presentSearch>;

export class ApiError extends Error {
  readonly hint: string;
  constructor(readonly code: string, message: string, hint: string) {
    super(inRupees(message));
    this.hint = inRupees(hint);
  }
}

async function request(method: string, path: string, body?: unknown): Promise<Response> {
  const response = await fetch(`/api${path}`, {
    method,
    headers: body === undefined ? {} : { "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  }).catch(() => {
    throw new ApiError("OFFLINE", "Twiggy could not be reached.", "Check your connection and try again.");
  });
  if (response.ok) return response;
  const problem = await response.json().catch(() => null);
  const { code = "INTERNAL", message = "Something went wrong.", hint = "Try again shortly." } = problem?.error ?? {};
  const wait = /^Rate limit exceeded, retry in (.+)$/.exec(message)?.[1]; // "41 seconds"
  if (wait) throw new ApiError(code, "That was a lot in a short time.", `Try again in ${wait}.`);
  throw new ApiError(code, message, hint);
}

export async function api<T>(method: string, path: string, body?: unknown): Promise<T> {
  return (await request(method, path, body)).json() as Promise<T>;
}

/** What Genie says and does, with every amount written as ₹. */
const readGenie = <T>(json: string) =>
  JSON.parse(json, (_key, value: unknown) => (typeof value === "string" ? inRupees(value) : value)) as T;

export const savedChat = async () =>
  readGenie<{ items: Item[]; pending: PendingView; busy: boolean }>(await (await request("GET", "/genie")).text());

/** Reads the events of one Genie turn as they arrive. */
export async function genieTurn(path: string, body: unknown, onEvent: (event: GenieEvent) => void) {
  const response = await request("POST", `/genie/${path}`, body);
  const reader = response.body!.pipeThrough(new TextDecoderStream()).getReader();
  let buffer = "";
  for (;;) {
    const { done, value } = await reader.read();
    if (done) return;
    buffer += value;
    const parts = buffer.split("\n\n");
    buffer = parts.pop()!; // the last part may still be incomplete
    for (const part of parts) if (part.startsWith("data: ")) onEvent(readGenie<GenieEvent>(part.slice(6)));
  }
}

export const clock = (iso: string) =>
  new Date(iso).toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit" }).replace(/\s/g, "\u00a0"); // "12:08 pm" stays on one line
/** The time, and for another day also the date. */
export const moment = (iso: string) => {
  const at = new Date(iso);
  if (at.toDateString() === new Date().toDateString()) return `at ${clock(iso)}`;
  return `on ${at.toLocaleDateString("en-IN", { day: "numeric", month: "short" })} at ${clock(iso)}`;
};
export const errorText = (error: unknown) => (error instanceof Error ? error.message : "Something went wrong.");
