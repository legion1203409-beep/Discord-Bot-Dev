/**
 * Cum arată o postare spre afară: pentru site (public, fără nimic despre cine
 * a postat) și pentru panou (cu autorul și starea invitației).
 */
import { discordMessageUrl, inviteUrl, promoExcerpt } from "./parse";
import type { InviteStatus, PromoListing } from "./store";

export interface PublicPromoListing {
  id: number;
  title: string;
  excerpt: string;
  /** Doar la o postare deschisă singură; în listă lipsește. */
  description?: string;
  images: string[];
  server: { name: string; iconUrl: string | null; memberCount: number | null; onlineCount: number | null };
  /** Singurul link spre server: făcut din codul invitației, doar spre discord.gg. */
  inviteUrl: string | null;
  discordUrl: string;
  postedAt: string;
}

export function toPublicListing(listing: PromoListing, options: { full?: boolean } = {}): PublicPromoListing {
  return {
    id: listing.id,
    title: listing.title,
    excerpt: promoExcerpt(listing.description),
    ...(options.full ? { description: listing.description } : {}),
    images: listing.images,
    server: {
      name: listing.targetGuildName ?? listing.title,
      iconUrl: listing.targetGuildIcon,
      memberCount: listing.memberCount,
      onlineCount: listing.onlineCount,
    },
    inviteUrl: listing.inviteCode ? inviteUrl(listing.inviteCode) : null,
    discordUrl: discordMessageUrl(listing.guildId, listing.channelId, listing.messageId),
    postedAt: listing.postedAt.toISOString(),
  };
}

export interface AdminPromoListing extends PublicPromoListing {
  authorName: string;
  channelId: string;
  inviteStatus: InviteStatus;
  hidden: boolean;
  inviteCheckedAt: string | null;
}

export function toAdminListing(listing: PromoListing): AdminPromoListing {
  return {
    ...toPublicListing(listing),
    authorName: listing.authorName,
    channelId: listing.channelId,
    inviteStatus: listing.inviteStatus,
    hidden: listing.hidden,
    inviteCheckedAt: listing.inviteCheckedAt ? listing.inviteCheckedAt.toISOString() : null,
  };
}
