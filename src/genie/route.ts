import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { z } from "zod";
import { requestToken, requireUser } from "../auth/authenticate.js";
import { hash } from "../auth/tokens.js";
import type { Context } from "../domain/context.js";
import { parse } from "../errors.js";
import { claim, type Chats } from "./chats.js";
import { pendingView, type Action, type Genie, type GenieEvent } from "./genie.js";

const messageInput = z.strictObject({ text: z.string().trim().min(1).max(1000) });
const confirmInput = z.strictObject({
  confirmation_id: z.string().max(100),
  approve_amount: z.boolean().default(false),
});

const perMinute = (max: number) => ({ config: { rateLimit: { max, timeWindow: "1 minute" } } });

export function genieRoutes(
  app: FastifyInstance,
  ctx: Context,
  genie: Genie,
  chats: Chats,
  messagesPerDay: number,
): void {
  // Counted per address and not per user, because anyone can become a new guest.
  const dailyShare = app.createRateLimit({ max: messagesPerDay, timeWindow: "1 day" });

  /** One chat per login, so two devices of one user do not mix. */
  async function open(request: FastifyRequest) {
    const token = requestToken(request);
    const userId = await requireUser(ctx.db, token);
    return { userId, key: hash(token!), chat: chats.get(hash(token!)) };
  }

  /** Sends events as they happen. If the browser leaves, the turn still finishes. */
  async function stream(request: FastifyRequest, reply: FastifyReply, action: Action) {
    const { userId, chat } = await open(request);
    claim(chat); // refuses with a normal error, so it comes before the stream starts
    reply.hijack();
    const { raw } = reply;
    raw.writeHead(200, {
      "content-type": "text/event-stream; charset=utf-8",
      "cache-control": "no-cache, no-transform",
      "x-accel-buffering": "no", // asks proxies not to hold the text back
    });
    const emit = (event: GenieEvent) => {
      if (!raw.destroyed) raw.write(`data: ${JSON.stringify(event)}\n\n`);
    };
    await genie.run(chat, userId, action, emit, async () => {
      const share = await dailyShare(request);
      return share.isAllowed || !share.isExceeded;
    });
    raw.end();
  }

  app.get("/api/genie", async (request) => {
    const { chat } = await open(request);
    return { items: chat.items, pending: pendingView(chat), busy: chat.busy };
  });

  app.delete("/api/genie", async (request) => {
    chats.remove((await open(request)).key);
    return { ok: true };
  });

  app.post("/api/genie/messages", perMinute(15), async (request, reply) => {
    const { text } = parse(messageInput, request.body);
    return stream(request, reply, { type: "message", text });
  });

  app.post("/api/genie/preview", perMinute(30), async (request, reply) =>
    stream(request, reply, { type: "preview" }),
  );

  app.post("/api/genie/confirm", perMinute(30), async (request, reply) => {
    const { confirmation_id: confirmationId, approve_amount: approveAmount } = parse(confirmInput, request.body);
    return stream(request, reply, { type: "confirm", confirmationId, approveAmount });
  });
}
