import type { FastifyRequest } from "fastify";
import type { Db } from "../db/client.js";
import { DomainError } from "../errors.js";
import { findToken } from "./tokens.js";

export const SESSION_COOKIE = "twiggy_session";

export function bearerToken(request: FastifyRequest): string | undefined {
  return /^Bearer +(\S+)$/i.exec(request.headers.authorization ?? "")?.[1];
}

/** The web app sends a cookie; scripts send a bearer token. A bearer token wins. */
export function requestToken(request: FastifyRequest): string | undefined {
  return request.headers.authorization ? bearerToken(request) : request.cookies[SESSION_COOKIE];
}

/** Checked against the database on every request, so log-out works at once. */
async function requireToken(db: Db, token: string | undefined) {
  const found = token ? await findToken(db, token) : null;
  if (!found) {
    throw new DomainError(
      "UNAUTHENTICATED",
      "A valid login or bearer token is required.",
      "Log in, or send the header: Authorization: Bearer <token>.",
    );
  }
  return found;
}

export async function requireUser(db: Db, token: string | undefined): Promise<string> {
  return (await requireToken(db, token)).userId;
}

/**
 * For changing the profile or issuing tokens. A token given to an AI assistant
 * can order food, but must not edit the allergens that protect its owner.
 */
export async function requireLogin(db: Db, token: string | undefined): Promise<string> {
  const { userId, kind } = await requireToken(db, token);
  if (kind !== "session") {
    throw new DomainError(
      "LOGIN_REQUIRED",
      "This token cannot change the account.",
      "Log in to Twiggy to do this.",
    );
  }
  return userId;
}
