import bcrypt from "bcryptjs";
import { SignJWT, jwtVerify } from "jose";
import crypto from "node:crypto";
import { cookies } from "next/headers";
import { NextRequest } from "next/server";
import { prisma } from "./db";
import { DomainError } from "./errors";

export const SESSION_COOKIE_NAME = "twiggy_session";
const BCRYPT_ROUNDS = 10;

export function isValidAdminKey(provided: string | null | undefined): boolean {
  const configured = process.env.ADMIN_API_KEY?.trim();
  if (!configured || !provided) return false;
  const a = Buffer.from(configured);
  const b = Buffer.from(provided.trim());
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

/**
 * Authorizes strictly server-side / merchant / admin callers via timing-safe
 * ADMIN_API_KEY verification. Never trusts customer JWTs, cookies, or role headers.
 */
export async function requireAdminOrMerchantRequest(
  request: NextRequest | Request
): Promise<{ actor: "admin" }> {
  const adminKeyHeader = request.headers.get("x-admin-key");
  const token = await extractBearerOrCookieToken(request);

  if (isValidAdminKey(adminKeyHeader)) {
    return { actor: "admin" };
  }

  if (token && isValidAdminKey(token)) {
    return { actor: "admin" };
  }

  if (token || adminKeyHeader) {
    throw new DomainError(
      "FORBIDDEN",
      "Only authorized merchant or admin credentials can update order status",
      403
    );
  }

  throw new DomainError(
    "UNAUTHORIZED",
    "Admin or merchant authorization is required to update order status",
    401
  );
}

export interface JwtClaims {
  sub: string;
  email: string;
  isEvalUser: boolean;
}

export function getJwtSecret(): Uint8Array {
  const secret =
    process.env.JWT_SECRET ??
    (process.env.NODE_ENV !== "production"
      ? "dev-twiggy-genie-jwt-secret-change-in-production-32chars"
      : "");
  if (!secret || secret.length < 16) {
    throw new Error("JWT_SECRET environment variable must be configured");
  }
  return new TextEncoder().encode(secret);
}

export async function hashPassword(plainText: string): Promise<string> {
  return bcrypt.hash(plainText, BCRYPT_ROUNDS);
}

export async function verifyPassword(
  plainText: string,
  hash: string
): Promise<boolean> {
  return bcrypt.compare(plainText, hash);
}

export async function signAccessToken(
  claims: JwtClaims,
  expiresIn = "24h"
): Promise<string> {
  return new SignJWT({
    email: claims.email,
    isEvalUser: claims.isEvalUser,
  })
    .setProtectedHeader({ alg: "HS256" })
    .setSubject(claims.sub)
    .setIssuedAt()
    .setExpirationTime(expiresIn)
    .sign(getJwtSecret());
}

export async function verifyAccessToken(token: string): Promise<JwtClaims> {
  try {
    const { payload } = await jwtVerify(token, getJwtSecret(), {
      algorithms: ["HS256"],
    });
    if (!payload.sub || typeof payload.sub !== "string") {
      throw new DomainError("UNAUTHORIZED", "Token missing subject", 401);
    }
    return {
      sub: payload.sub,
      email: typeof payload.email === "string" ? payload.email : "",
      isEvalUser: Boolean(payload.isEvalUser),
    };
  } catch (error) {
    if (error instanceof DomainError) throw error;
    throw new DomainError("UNAUTHORIZED", "Invalid or expired token", 401);
  }
}

export async function extractBearerOrCookieToken(
  request: NextRequest | Request
): Promise<string | null> {
  const authHeader = request.headers.get("authorization");
  if (authHeader && authHeader.toLowerCase().startsWith("bearer ")) {
    const token = authHeader.slice(7).trim();
    if (token.length > 0) return token;
  }

  try {
    const cookieStore = await cookies();
    const cookieToken = cookieStore.get(SESSION_COOKIE_NAME)?.value;
    if (cookieToken) return cookieToken;
  } catch {
    // Request may be outside Next.js request async storage
  }
  return null;
}

export async function loadAuthenticatedUserById(userId: string) {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    include: {
      profile: true,
      preferences: true,
      addresses: {
        orderBy: [{ isDefault: "desc" }, { createdAt: "desc" }],
      },
    },
  });
  if (!user) {
    throw new DomainError("UNAUTHORIZED", "Authenticated user not found", 401);
  }
  return user;
}

export type AuthenticatedUser = Awaited<
  ReturnType<typeof loadAuthenticatedUserById>
>;

export async function requireAuthenticatedUser(
  request: NextRequest | Request
): Promise<AuthenticatedUser> {
  const token = await extractBearerOrCookieToken(request);
  if (!token) {
    throw new DomainError("UNAUTHORIZED", "Authentication token required", 401);
  }
  const claims = await verifyAccessToken(token);
  return loadAuthenticatedUserById(claims.sub);
}

export async function getOptionalAuthenticatedUser(
  request: NextRequest | Request
): Promise<AuthenticatedUser | null> {
  const token = await extractBearerOrCookieToken(request);
  if (!token) return null;
  const claims = await verifyAccessToken(token);
  return loadAuthenticatedUserById(claims.sub);
}

export function formatUserResponse(user: AuthenticatedUser) {
  const defaultAddress =
    user.addresses.find((a) => a.isDefault) ?? user.addresses[0] ?? null;

  return {
    id: user.id,
    email: user.email,
    isEvalUser: user.isEvalUser,
    fullName: user.profile?.fullName ?? "",
    city: user.profile?.defaultCity ?? "Bengaluru",
    diet: user.preferences?.diet ?? "veg",
    allergens: user.preferences?.allergens ?? [],
    budget: user.preferences?.budgetLimit ?? null,
    budgetLimit: user.preferences?.budgetLimit ?? null,
    maxSpiceLevel: user.preferences?.maxSpiceLevel ?? null,
    deliveryAddress: defaultAddress?.addressLine ?? "",
    addresses: user.addresses.map((a) => ({
      id: a.id,
      label: a.label,
      addressLine: a.addressLine,
      city: a.city,
      postalCode: a.postalCode,
      lat: a.lat,
      lng: a.lng,
      isDefault: a.isDefault,
    })),
    createdAt: user.createdAt,
    updatedAt: user.updatedAt,
  };
}
