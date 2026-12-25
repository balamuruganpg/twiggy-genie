import type { FastifyInstance, FastifyReply } from "fastify";
import { requestToken, requireLogin, requireUser, SESSION_COOKIE } from "../auth/authenticate.js";
import { hasMcpToken, revokeMcpTokens, revokeToken } from "../auth/tokens.js";
import type { Context } from "../domain/context.js";
import {
  createEvalUser,
  createGuest,
  createMcpToken,
  evalProfileInput,
  getAccount,
  GUEST_DAYS,
  guestInput,
  logIn,
  logInInput,
  profilePatchInput,
  SESSION_DAYS,
  signUp,
  signUpInput,
  updateAccount,
} from "../domain/users.js";
import { DomainError, parse } from "../errors.js";
import { presentAccount } from "../present.js";

const GUESTS_PER_HOUR = 100;
const perMinute = (max: number) => ({ config: { rateLimit: { max, timeWindow: "1 minute" } } });

export function accountRoutes(app: FastifyInstance, ctx: Context, secureCookies: boolean): void {
  const cookie = { path: "/", httpOnly: true, sameSite: "lax", secure: secureCookies } as const;
  const startSession = (reply: FastifyReply, token: string, days = SESSION_DAYS) =>
    reply
      .setCookie(SESSION_COOKIE, token, { ...cookie, maxAge: days * 86_400 })
      .send({ ok: true });

  app.post("/api/auth/signup", perMinute(10), async (request, reply) => {
    const token = await signUp(ctx, parse(signUpInput, request.body));
    return startSession(reply.code(201), token);
  });

  app.post("/api/auth/login", perMinute(10), async (request, reply) =>
    startSession(reply, await logIn(ctx, parse(logInInput, request.body))),
  );

  // Two limits: one per visitor, and one for everybody, because one person can use many addresses.
  const allGuests = app.createRateLimit({
    max: GUESTS_PER_HOUR,
    timeWindow: "1 hour",
    keyGenerator: () => "all guests",
  });
  const perVisitor = { config: { rateLimit: { max: 5, timeWindow: "10 minutes" } } };
  app.post("/api/auth/guest", perVisitor, async (request, reply) => {
    const profile = parse(guestInput, request.body);
    const limit = await allGuests(request);
    if (!limit.isAllowed && limit.isExceeded) {
      throw new DomainError(
        "RATE_LIMITED",
        "Too many people are trying Twiggy right now.",
        "Sign up with an email instead, or try again in an hour.",
      );
    }
    return startSession(reply.code(201), await createGuest(ctx, profile), GUEST_DAYS);
  });

  app.post("/api/auth/logout", async (request, reply) => {
    const token = requestToken(request);
    if (token) await revokeToken(ctx.db, token);
    return reply.clearCookie(SESSION_COOKIE, cookie).send({ ok: true });
  });

  app.get("/api/me", async (request) => {
    const userId = await requireUser(ctx.db, requestToken(request));
    return presentAccount(await getAccount(ctx, userId));
  });

  app.patch("/api/me", async (request) => {
    const userId = await requireLogin(ctx.db, requestToken(request));
    const changes = parse(profilePatchInput, request.body);
    return presentAccount(await updateAccount(ctx, userId, changes));
  });

  app.get("/api/me/mcp-token", async (request) => ({
    active: await hasMcpToken(ctx.db, await requireLogin(ctx.db, requestToken(request))),
  }));

  app.post("/api/me/mcp-token", perMinute(10), async (request) => {
    const userId = await requireLogin(ctx.db, requestToken(request));
    return { token: await createMcpToken(ctx, userId) };
  });

  // Takes no token or user: it can only ever revoke the caller's own.
  app.delete("/api/me/mcp-token", async (request) => {
    await revokeMcpTokens(ctx.db, await requireLogin(ctx.db, requestToken(request)));
    return { ok: true };
  });

  // Part of the test contract: open to anyone, and creates only an empty new user.
  app.post("/api/eval/token", perMinute(300), async (request) => ({
    token: await createEvalUser(ctx, parse(evalProfileInput, request.body)),
  }));
}
