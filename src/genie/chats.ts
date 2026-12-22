import { DomainError } from "../errors.js";
import type { ExtraLimits } from "../domain/context.js";
import type { presentCart, presentOrder, presentPreview } from "../present.js";
import type { Step } from "./model.js";

export type Cart = ReturnType<typeof presentCart>;

/** What the person sees, in order. The web page draws one element for each. */
export type Item =
  | { type: "user"; text: string }
  | { type: "assistant"; text: string }
  | { type: "tool"; name: string; label: string; ok: boolean; input: unknown; result: unknown }
  | { type: "question"; question: string; options: string[] }
  | { type: "preview"; preview: ReturnType<typeof presentPreview>; question: string }
  | { type: "approval"; confirmation_id: string; question: string }
  | { type: "cancel"; order_id: string; question: string }
  | { type: "order"; order: ReturnType<typeof presentOrder> }
  | { type: "notice"; reason: "paused" | "problem" | "info"; text: string };

/** A preview that is waiting for a yes. */
interface PendingOrder {
  type: "order";
  confirmationId: string;
  total: number;
  /** The server refused once because of the amount, and we asked a second time. */
  askedAboutAmount: boolean;
  /** Nothing was said since, so a typed "yes" can only mean this. */
  isLatest: boolean;
}

/** What a yes would do now. Only one thing at a time, so its meaning is never in doubt. */
export type Pending = PendingOrder | { type: "cancel"; orderId: string; isLatest: boolean };

export interface Chat {
  history: Step[]; // for the AI
  items: Item[]; // for the person
  pending: Pending | null;
  limits: ExtraLimits;
  notes: string[]; // what happened without the AI; it reads them next time
  askedLastTurn: boolean;
  busy: boolean;
  usedAt: number;
}

const MAX_CHATS = 500;
const IDLE_MS = 2 * 60 * 60 * 1000;

/**
 * Chats live in memory, one per login. A restart loses them, which is safe: the
 * cart is in Postgres, and without a pending preview nothing can be ordered.
 */
export function createChats() {
  const chats = new Map<string, Chat>();
  return {
    get(key: string): Chat {
      const now = Date.now();
      let chat = chats.get(key);
      if (!chat || (!chat.busy && now - chat.usedAt > IDLE_MS)) {
        chat = {
          history: [], items: [], pending: null, limits: { allergens: [] }, notes: [],
          askedLastTurn: false, busy: false, usedAt: now,
        };
      }
      chat.usedAt = now;
      chats.delete(key); // adding it again keeps the least used chat first
      chats.set(key, chat);
      for (const [oldKey, old] of chats) {
        if (chats.size <= MAX_CHATS) break;
        if (!old.busy) chats.delete(oldKey);
      }
      return chat;
    },
    remove(key: string): void {
      chats.delete(key);
    },
  };
}

/** Starts a turn, or refuses while another one runs. The turn itself ends the claim. */
export function claim(chat: Chat): void {
  if (chat.busy) {
    throw new DomainError("GENIE_BUSY", "Genie is still answering.", "Wait for the answer first.");
  }
  chat.busy = true;
}

export type Chats = ReturnType<typeof createChats>;
