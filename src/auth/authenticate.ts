import type { FastifyRequest } from "fastify";
import type { Db } from "../db/client.js";
import { DomainError } from "../errors.js";
import { findUserId } from "./tokens.js";

export const SESSION_COOKIE = "twiggy_session";

export function bearerToken(request: FastifyRequest): string | undefined {
  return /^Bearer +(\S+)$/i.exec(request.headers.authorization ?? "")?.[1];
}

/** The web app sends a cookie; scripts send a bearer token. A bearer token wins. */
export function requestToken(request: FastifyRequest): string | undefined {
  return request.headers.authorization ? bearerToken(request) : request.cookies[SESSION_COOKIE];
}

/** Checked against the database on every request, so log-out works at once. */
export async function requireUser(db: Db, token: string | undefined): Promise<string> {
  const userId = token ? await findUserId(db, token) : null;
  if (!userId) {
    throw new DomainError(
      "UNAUTHENTICATED",
      "A valid login or bearer token is required.",
      "Log in, or send the header: Authorization: Bearer <token>.",
    );
  }
  return userId;
}
