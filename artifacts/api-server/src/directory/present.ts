/** Cum arată un server din director spre afară: pe site (public) și în panou. */
import { inviteUrl } from "../promo/parse";
import type { DirServer } from "./store";

export interface PublicDirServer {
  id: number;
  name: string;
  iconUrl: string | null;
  description: string;
  excerpt: string;
  category: string | null;
  tags: string[];
  website: string | null;
  memberCount: number | null;
  onlineCount: number | null;
  inviteUrl: string;
  publishedAt: string;
  featured: boolean;
  /** Aprobat de staff înainte să apară. */
  verified: true;
}

const excerpt = (text: string) => {
  const flat = text.replace(/\s+/g, " ").trim();
  return flat.length <= 180 ? flat : `${flat.slice(0, 179).trimEnd()}…`;
};

export function toPublicServer(server: DirServer): PublicDirServer {
  return {
    id: server.id, name: server.name, iconUrl: server.iconUrl, description: server.description, excerpt: excerpt(server.description),
    category: server.categorySlug, tags: server.tags, website: server.website, memberCount: server.memberCount, onlineCount: server.onlineCount,
    inviteUrl: inviteUrl(server.inviteCode), publishedAt: server.publishedAt ?? server.submittedAt, featured: server.featured, verified: true,
  };
}

export interface AdminDirServer extends Omit<PublicDirServer, "verified" | "publishedAt" | "inviteUrl"> {
  guildId: string;
  inviteUrl: string;
  status: DirServer["status"];
  rejectReason: string | null;
  inviteStatus: DirServer["inviteStatus"];
  submittedAt: string;
  publishedAt: string | null;
  reviewedAt: string | null;
}

export function toAdminServer(server: DirServer): AdminDirServer {
  const { verified: _verified, ...rest } = toPublicServer(server);
  return {
    ...rest, guildId: server.guildId, status: server.status, rejectReason: server.rejectReason, inviteStatus: server.inviteStatus,
    submittedAt: server.submittedAt, publishedAt: server.publishedAt, reviewedAt: server.reviewedAt,
  };
}
