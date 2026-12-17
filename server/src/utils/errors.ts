export type ErrorCode =
  | "VALIDATION_ERROR"
  | "UNAUTHORIZED"
  | "NOT_FOUND"
  | "RATE_LIMIT_EXCEEDED"
  | "SSRF_BLOCKED"
  | "INVALID_STORE_URL"
  | "NON_SHOPIFY_STORE"
  | "SHOPIFY_AUTH_FAILED"
  | "SHOPIFY_NETWORK_ERROR"
  | "BUDGET_EXCEEDED"
  | "CONFLICT"
  | "INTERNAL_ERROR";

export class AppError extends Error {
  public readonly code: ErrorCode;
  public readonly statusCode: number;
  public readonly details?: unknown;

  constructor(
    message: string,
    code: ErrorCode = "INTERNAL_ERROR",
    statusCode = 500,
    details?: unknown
  ) {
    super(message);
    this.name = "AppError";
    this.code = code;
    this.statusCode = statusCode;
    this.details = details;
  }
}
