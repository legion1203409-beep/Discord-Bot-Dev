/** Partea fără bază de date din „Profilul meu”: tipurile și rolurile afișate. */
export type ProfileRole = { id: string; name: string; color: string | null };

export type MemberProfileView = {
  user: { id: string; name: string; username: string; avatar: string | null };
  guild: { id: string; name: string | null; icon: string | null };
  member: {
    inGuild: boolean;
    displayName: string;
    joinedAt: string | null;
    boostingSince: string | null;
    roles: ProfileRole[];
  };
  activity: {
    level: number;
    maxLevel: boolean;
    totalXp: number;
    progressXp: number;
    requiredXp: number;
    monthlyXp: number;
    monthlyPlace: number | null;
  };
  daily: { streak: number; bestStreak: number; canClaim: boolean; nextAt: string | null };
  invites: { verified: number };
};

export type GuildMemberSnapshot = {
  guildName: string | null;
  guildIcon: string | null;
  inGuild: boolean;
  displayName: string | null;
  joinedAt: Date | null;
  boostingSince: Date | null;
  roles: Array<{ id: string; name: string; color: number; position: number }>;
};

const MAX_ROLES = 24;

function hexColor(color: number): string | null {
  return color > 0 ? `#${color.toString(16).padStart(6, "0")}` : null;
}

/** Rolurile vizibile, de la cel mai înalt la cel mai mic, fără @everyone. */
export function profileRoles(guildId: string, roles: GuildMemberSnapshot["roles"]): ProfileRole[] {
  return roles
    .filter((role) => role.id !== guildId && role.name.trim())
    .sort((a, b) => b.position - a.position)
    .slice(0, MAX_ROLES)
    .map((role) => ({ id: role.id, name: role.name.slice(0, 80), color: hexColor(role.color) }));
}

