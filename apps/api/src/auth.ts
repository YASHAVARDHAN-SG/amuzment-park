import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import type { RequestHandler } from "express";
import type { AuthClaims, UserRole } from "./types.js";

const jwtSecret = getJwtSecret();
export type AdminMfaStage = "enroll" | "verify";

function getJwtSecret(): string {
  const secret = process.env.JWT_SECRET;
  if (!secret || secret.length < 32) {
    throw new Error("JWT_SECRET must be set to at least 32 characters");
  }
  return secret;
}

export async function hashPassword(password: string): Promise<string> {
  return bcrypt.hash(password, 12);
}

export async function verifyPassword(password: string, passwordHash: string): Promise<boolean> {
  return bcrypt.compare(password, passwordHash);
}

export function createToken(claims: AuthClaims): string {
  return jwt.sign(claims, jwtSecret, { expiresIn: "8h" });
}

export function createAdminSessionToken(claims: AuthClaims): string {
  return jwt.sign({ ...claims, authMethod: "google_totp" }, jwtSecret, { expiresIn: "1h" });
}

export function createAdminMfaToken(claims: AuthClaims, stage: AdminMfaStage): string {
  return jwt.sign(
    { ...claims, tokenUse: "admin-mfa", mfaStage: stage },
    jwtSecret,
    { expiresIn: "5m" }
  );
}

export function verifyAdminMfaToken(token: string, stage: AdminMfaStage): AuthClaims | null {
  try {
    const payload = jwt.verify(token, jwtSecret);
    if (
      typeof payload === "string" ||
      payload.tokenUse !== "admin-mfa" ||
      payload.mfaStage !== stage ||
      payload.role !== "admin" ||
      typeof payload.sub !== "string" ||
      typeof payload.email !== "string"
    ) {
      return null;
    }
    return { sub: payload.sub, email: payload.email, role: "admin" };
  } catch (error) {
    if (error instanceof jwt.JsonWebTokenError) return null;
    throw error;
  }
}

export const requireAuth: RequestHandler = (req, res, next) => {
  const authorization = req.header("authorization");
  const token = authorization?.startsWith("Bearer ") ? authorization.slice(7) : undefined;
  if (!token) {
    res.status(401).json({ error: "Sign in to continue." });
    return;
  }

  try {
    const payload = jwt.verify(token, jwtSecret);
    if (
      typeof payload === "string" ||
      typeof payload.sub !== "string" ||
      typeof payload.email !== "string" ||
      !isUserRole(payload.role) ||
      payload.tokenUse !== undefined ||
      (payload.role === "admin" && payload.authMethod !== "google_totp") ||
      (payload.role !== "admin" && payload.authMethod !== undefined)
    ) {
      res.status(401).json({ error: "Your session is invalid. Please sign in again." });
      return;
    }

    req.auth = { sub: payload.sub, email: payload.email, role: payload.role };
    next();
  } catch (error) {
    if (error instanceof jwt.JsonWebTokenError) {
      res.status(401).json({ error: "Your session has expired. Please sign in again." });
      return;
    }
    next(error);
  }
};

export function requireRole(...roles: UserRole[]): RequestHandler {
  return (req, res, next) => {
    if (!req.auth || !roles.includes(req.auth.role)) {
      res.status(403).json({ error: "You don't have permission to perform this action." });
      return;
    }
    next();
  };
}

function isUserRole(role: unknown): role is UserRole {
  return role === "visitor" || role === "operator" || role === "admin";
}
