import { z } from "zod";

export type ErrorCode =
  | "INVALID_INPUT"
  | "NOT_FOUND"
  | "UNAUTHENTICATED"
  | "LOGIN_REQUIRED"
  | "DEMO_ACCOUNT"
  | "INVALID_LOGIN"
  | "EMAIL_TAKEN"
  | "RATE_LIMITED"
  | "INTERNAL"
  | "DIET_CONFLICT"
  | "ALLERGEN_CONFLICT"
  | "RESTAURANT_CLOSED"
  | "DIFFERENT_RESTAURANT"
  | "CART_EMPTY"
  | "OVER_MAX_TOTAL"
  | "OVER_BUDGET_NEEDS_APPROVAL"
  | "CONFIRMATION_REQUIRED"
  | "CONFIRMATION_EXPIRED"
  | "CONFIRMATION_STALE"
  | "CONFIRMATION_USED"
  | "CANCEL_NOT_ALLOWED"
  | "GENIE_BUSY";

/** A rule said no. `hint` tells the user or assistant what to do next. */
export class DomainError extends Error {
  constructor(
    readonly code: ErrorCode,
    message: string,
    readonly hint: string,
    readonly details: Record<string, unknown> = {},
  ) {
    super(message);
    this.name = "DomainError";
  }
}

export function errorBody(error: DomainError) {
  const { code, message, hint, details } = error;
  return { error: { code, message, hint, details } };
}

/** For text we store: Postgres cannot hold a null character and would fail with a 500. */
export const storedText = () =>
  z.string().refine((text) => !text.includes("\0"), "must not contain a null character");

/** Validates input, and names every wrong field in one readable error. */
export function parse<T extends z.ZodType>(schema: T, input: unknown): z.output<T> {
  const result = schema.safeParse(input ?? {});
  if (result.success) return result.data;
  const problems = result.error.issues.map((issue) =>
    issue.path.length > 0 ? `${issue.path.join(".")}: ${issue.message}` : issue.message,
  );
  // A misspelt name is easier to fix next to the right ones.
  const misnamed = result.error.issues.some((issue) => issue.code === "unrecognized_keys");
  const hint =
    misnamed && schema instanceof z.ZodObject
      ? `Allowed fields: ${Object.keys(schema.shape).join(", ") || "none"}.`
      : "Fix these fields and try again.";
  throw new DomainError("INVALID_INPUT", problems.join("; "), hint);
}

/** Safe to log. A failed query's own message lists its values, so only its cause is used. */
export function describeUnexpected(error: unknown): string {
  const cause = error instanceof Error && error.cause instanceof Error ? error.cause : error;
  return cause instanceof Error ? `${cause.name}: ${cause.message}` : "Unknown error";
}

export const unexpectedError = () =>
  new DomainError("INTERNAL", "Something went wrong on our side.", "Try again shortly.");
