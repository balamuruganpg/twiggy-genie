import type { FastifyInstance, FastifyReply } from "fastify";
import { requestToken, requireLogin, requireUser, SESSION_COOKIE } from "../auth/authenticate.js";
import { revokeMcpTokens, revokeToken } from "../auth/tokens.js";
import type { Context } from "../domain/context.js";
import {
  createEvalUser,
  createMcpToken,
  evalProfileInput,
  getAccount,
  logIn,
  logInInput,
  profilePatchInput,
  SESSION_DAYS,
  signUp,
  signUpInput,
  updateAccount,
} from "../domain/users.js";
import { parse } from "../errors.js";
import { presentAccount } from "../present.js";


const perMinute = (max: number) => ({ config: { rateLimit: { max, timeWindow: "1 minute" } } });

export function accountRoutes(app: FastifyInstance, ctx: Context, secureCookies: boolean): void {
  const cookie = { path: "/", httpOnly: true, sameSite: "lax", secure: secureCookies } as const;
  const startSession = (reply: FastifyReply, token: string) =>
    reply
      .setCookie(SESSION_COOKIE, token, { ...cookie, maxAge: SESSION_DAYS * 86_400 })
      .send({ ok: true });

  app.post("/api/auth/signup", perMinute(10), async (request, reply) => {
    const token = await signUp(ctx, parse(signUpInput, request.body));
    return startSession(reply.code(201), token);
  });

  app.post("/api/auth/login", perMinute(10), async (request, reply) =>
    startSession(reply, await logIn(ctx, parse(logInInput, request.body))),
  );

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

  app.post("/api/me/mcp-token", perMinute(10), async (request) => {
    const userId = await requireLogin(ctx.db, requestToken(request));
    return { token: await createMcpToken(ctx, userId) };
  });

  app.delete("/api/me/mcp-token", async (request) => {
    await revokeMcpTokens(ctx.db, await requireLogin(ctx.db, requestToken(request)));
    return { ok: true };
  });

  // Part of the test contract: open to anyone, and creates only an empty new user.
  app.post("/api/eval/token", perMinute(300), async (request) => ({
    token: await createEvalUser(ctx, parse(evalProfileInput, request.body)),
  }));
}
