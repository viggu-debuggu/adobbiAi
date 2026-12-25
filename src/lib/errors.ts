import { NextResponse } from "next/server";
import { ZodError } from "zod";
import { apiError } from "./http";

export class DomainError extends Error {
  readonly code: string;
  readonly status: number;
  readonly details?: unknown;

  constructor(code: string, message: string, status = 400, details?: unknown) {
    super(message);
    this.name = "DomainError";
    this.code = code;
    this.status = status;
    this.details = details;
  }
}

export function handleRouteError(error: unknown): NextResponse {
  if (error instanceof DomainError) {
    return apiError(error.code, error.message, error.status, error.details);
  }
  if (error instanceof ZodError) {
    return apiError("VALIDATION_ERROR", "Invalid request payload", 400, {
      issues: error.issues,
    });
  }
  if (error instanceof SyntaxError) {
    return apiError("INVALID_JSON", "Malformed JSON request body", 400);
  }
  const rawMessage = error instanceof Error ? error.message : "";
  if (
    error instanceof Error &&
    (error.name === "PrismaClientInitializationError" ||
      /Can't reach database server|ECONNREFUSED/i.test(rawMessage))
  ) {
    return apiError(
      "DATABASE_UNAVAILABLE",
      "Database service is offline. Please start Docker Desktop (PostgreSQL on port 5434) and try again.",
      503
    );
  }
  const message =
    error instanceof Error ? error.message : "Internal server error";
  return apiError("INTERNAL_ERROR", message, 500);
}
