/**
 * Cine e logat pe Cronica Cenușii: un jeton semnat (HMAC), cu un cont Discord
 * (ID, nume, poză). Merge în antetul Authorization, nu în cookie, ca să
 * funcționeze și de pe alt domeniu (GitHub Pages) fără cookie-uri terțe.
 * Nu dă acces la nimic din panou.
 */
import { createHmac, timingSafeEqual } from "node:crypto";
import type { Request } from "express";

const TTL_MS = 14 * 24 * 60 * 60 * 1_000;

export type CronicaIdentity = { userId: string; name: string; username: string; avatar: string | null };

function secret(): string {
  const configured = process.env.SESSION_SECRET?.trim();
  if (!configured) throw new Error("SESSION_SECRET is required for Cronica sign-in");
  return `${configured}:cronica-user`;
}
const sign = (payload: string) => createHmac("sha256", secret()).update(payload).digest("base64url");

export function createCronicaToken(identity: CronicaIdentity, now = Date.now()): string {
  const payload = Buffer.from(JSON.stringify({ kind: "cronica", ...identity, exp: now + TTL_MS }), "utf8").toString("base64url");
  return `${payload}.${sign(payload)}`;
}

export function parseCronicaToken(token: string | null | undefined, now = Date.now()): CronicaIdentity | null {
  if (!token) return null;
  const [payload, signature, extra] = token.split(".");
  if (!payload || !signature || extra !== undefined) return null;
  const left = Buffer.from(signature);
  const right = Buffer.from(sign(payload));
  if (left.length !== right.length || !timingSafeEqual(left, right)) return null;
  try {
    const value = JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as Record<string, unknown>;
    if (value.kind !== "cronica" || typeof value.exp !== "number" || value.exp <= now) return null;
    if (typeof value.userId !== "string" || !/^\d{5,25}$/.test(value.userId)) return null;
    return {
      userId: value.userId,
      name: typeof value.name === "string" ? value.name.slice(0, 80) : value.userId,
      username: typeof value.username === "string" ? value.username.slice(0, 80) : "",
      avatar: typeof value.avatar === "string" && /^[A-Za-z0-9_]{1,64}$/.test(value.avatar) ? value.avatar : null,
    };
  } catch {
    return null;
  }
}

export function cronicaIdentityFromRequest(req: Pick<Request, "headers">): CronicaIdentity | null {
  const header = req.headers.authorization;
  const match = typeof header === "string" ? /^Bearer\s+(\S+)$/i.exec(header) : null;
  return match ? parseCronicaToken(match[1]) : null;
}

/** Adresa de întoarcere trebuie să fie de la un site de-al nostru: altfel jetonul ar putea ajunge în altă parte. */
export function allowedReturnUrl(value: unknown): string | null {
  if (typeof value !== "string" || value.length > 300) return null;
  const configured = process.env.CRONICA_ORIGINS?.split(",").map((item) => item.trim()).filter(Boolean);
  const origins = new Set(["https://legion1203409-beep.github.io", "https://codelinked.app", ...(configured ?? [])]);
  const devDomain = process.env.NODE_ENV === "development" ? process.env.REPLIT_DEV_DOMAIN?.trim() : undefined;
  if (devDomain) {
    try {
      origins.add(new URL(`https://${devDomain}`).origin);
    } catch {
      // Ignore malformed development host configuration.
    }
  }
  try {
    const url = new URL(value);
    if (!origins.has(url.origin)) return null;
    if (url.protocol !== "https:" && url.hostname !== "localhost") return null;
    url.hash = ""; url.search = "";
    return url.toString();
  } catch {
    return null;
  }
}

/** Avatarul public al contului, ca link Discord sau nimic. */
export function avatarUrl(identity: Pick<CronicaIdentity, "userId" | "avatar">): string | null {
  return identity.avatar ? `https://cdn.discordapp.com/avatars/${identity.userId}/${identity.avatar}.png?size=64` : null;
}
