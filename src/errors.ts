export type ErrorCode =
  | "INVALID_INPUT"
  | "NOT_FOUND"
  | "UNAUTHENTICATED"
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
  | "CANCEL_NOT_ALLOWED";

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
