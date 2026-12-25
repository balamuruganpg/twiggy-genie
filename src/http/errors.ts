import type { FastifyInstance } from "fastify";
import { describeUnexpected, DomainError, errorBody, unexpectedError, type ErrorCode } from "../errors.js";

const STATUS: Partial<Record<ErrorCode, number>> = {
  INVALID_INPUT: 400,
  UNAUTHENTICATED: 401,
  INVALID_LOGIN: 401,
  LOGIN_REQUIRED: 403,
  DEMO_ACCOUNT: 403,
  NOT_FOUND: 404,
  RATE_LIMITED: 429,
  INTERNAL: 500,
};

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

export function handleErrors(app: FastifyInstance): void {
  app.setErrorHandler((error, request, reply) => {
    let known = toDomainError(error);
    if (!known) {
      const { method, routeOptions } = request;
      request.log.error({ method, route: routeOptions.url, problem: describeUnexpected(error) });
      known = unexpectedError();
    }
    return reply.code(STATUS[known.code] ?? 409).send(errorBody(known));
  });
  app.setNotFoundHandler((_request, reply) =>
    reply
      .code(404)
      .send(errorBody(new DomainError("NOT_FOUND", "No such address.", "Check the URL."))),
  );
}
