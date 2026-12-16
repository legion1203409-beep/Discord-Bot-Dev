/**
 * Cine e logat pe pagina „Profilul meu” (/profil): un cookie semnat, separat de
 * sesiunea panoului și de cel al contestațiilor. Ține doar contul Discord
 * (ID, nume, poză) și servește numai rutelor /api/moderation/profile.
 */
import { createHmac, timingSafeEqual } from "node:crypto";
import type { Request, Response } from "express";

export const PROFILE_COOKIE = "regat_profile";
const PROFILE_COOKIE_PATH = "/api/moderation/profile";
const PROFILE_TTL_MS = 7 * 24 * 60 * 60 * 1_000;

export type ProfileIdentity = { userId: string; name: string; username: string; avatar: string | null };

function secret(): string {
  // O cheie a lui, ca un cookie de verificare sau de contestație să nu treacă drept acesta.
  return `${process.env.SESSION_SECRET?.trim() || "development-verification-secret"}:member-profile`;
}

function sign(payload: string): string {
  return createHmac("sha256", secret()).update(payload).digest("base64url");
}

export function createProfileToken(identity: ProfileIdentity, now = Date.now()): string {
  const payload = Buffer.from(JSON.stringify({ kind: "profile", ...identity, exp: now + PROFILE_TTL_MS }), "utf8").toString("base64url");
  return `${payload}.${sign(payload)}`;
}

export function parseProfileToken(token: string | null | undefined, now = Date.now()): ProfileIdentity | null {
  if (!token) return null;
  const [payload, signature] = token.split(".");
  if (!payload || !signature) return null;
  const left = Buffer.from(signature);
  const right = Buffer.from(sign(payload));
  if (left.length !== right.length || !timingSafeEqual(left, right)) return null;
  try {
    const value = JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as Record<string, unknown>;
    if (value.kind !== "profile" || typeof value.exp !== "number" || value.exp <= now) return null;
    if (typeof value.userId !== "string" || !/^\d{5,25}$/.test(value.userId)) return null;
    return {
      userId: value.userId,
      name: typeof value.name === "string" ? value.name : value.userId,
      username: typeof value.username === "string" ? value.username : "",
      avatar: typeof value.avatar === "string" ? value.avatar : null,
    };
  } catch {
    return null;
  }
}

function cookieOptions(expires?: Date) {
  return {
    httpOnly: true,
    sameSite: "lax" as const,
    secure: process.env.NODE_ENV === "production",
    path: PROFILE_COOKIE_PATH,
    ...(expires ? { expires, maxAge: PROFILE_TTL_MS } : {}),
  };
}

export function setProfileCookie(res: Response, identity: ProfileIdentity): void {
  res.cookie(PROFILE_COOKIE, createProfileToken(identity), cookieOptions(new Date(Date.now() + PROFILE_TTL_MS)));
}

export function clearProfileCookie(res: Response): void {
  res.clearCookie(PROFILE_COOKIE, cookieOptions());
}

export function profileIdentityFromRequest(req: Pick<Request, "headers">): ProfileIdentity | null {
  const header = req.headers.cookie;
  if (!header) return null;
  for (const part of header.split(";")) {
    const [key, ...value] = part.trim().split("=");
    if (key !== PROFILE_COOKIE) continue;
    try {
      return parseProfileToken(decodeURIComponent(value.join("=")));
    } catch {
      return null;
    }
  }
  return null;
}
