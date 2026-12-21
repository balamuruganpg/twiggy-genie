import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { DomainError, type ErrorCode } from "../errors.js";

const STATUS: Partial<Record<ErrorCode, number>> = {
  INVALID_INPUT: 400,
  UNAUTHENTICATED: 401,
  INVALID_LOGIN: 401,
  NOT_FOUND: 404,
  RATE_LIMITED: 429,
  INTERNAL: 500,
};

export function errorBody(error: DomainError) {
  const { code, message, hint, details } = error;
  return { error: { code, message, hint, details } };
}

/** Validates input, and names every wrong field in one readable error. */
export function parse<T extends z.ZodType>(schema: T, input: unknown): z.output<T> {
  const result = schema.safeParse(input ?? {});
  if (result.success) return result.data;
  const problems = result.error.issues.map((issue) =>
    issue.path.length > 0 ? `${issue.path.join(".")}: ${issue.message}` : issue.message,
  );
  throw new DomainError("INVALID_INPUT", problems.join("; "), "Fix these fields and try again.");
}

function toDomainError(error: unknown): DomainError | null {
  if (error instanceof DomainError) return error;
  const { statusCode, message } = error as { statusCode?: number; message?: string };
  if (statusCode === 429) {
    return new DomainError("RATE_LIMITED", message ?? "Too many requests.", "Wait, then retry.");
  }
  // Fastify's own complaints about the request, such as broken JSON.
  if (statusCode !== undefined && statusCode >= 400 && statusCode < 500) {
    return new DomainError("INVALID_INPUT", message ?? "Bad request.", "Check the request format.");
  }
  return null;
}

/** Safe to log. A failed query's own message lists its values, so only its cause is used. */
export function describeUnexpected(error: unknown): string {
  const cause = error instanceof Error && error.cause instanceof Error ? error.cause : error;
  return cause instanceof Error ? `${cause.name}: ${cause.message}` : "Unknown error";
}

export function handleErrors(app: FastifyInstance): void {
  app.setErrorHandler((error, request, reply) => {
    let known = toDomainError(error);
    if (!known) {
      const { method, routeOptions } = request;
      request.log.error({ method, route: routeOptions.url, problem: describeUnexpected(error) });
      known = new DomainError("INTERNAL", "Something went wrong on our side.", "Try again shortly.");
    }
    return reply.code(STATUS[known.code] ?? 409).send(errorBody(known));
  });
  app.setNotFoundHandler((_request, reply) =>
    reply
      .code(404)
      .send(errorBody(new DomainError("NOT_FOUND", "No such address.", "Check the URL."))),
  );
}
