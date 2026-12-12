/** Codurile de activare, cum vin de la server, și eticheta fiecăruia. */
export type LicenseCode = {
  code: string; note: string; createdBy: string; createdAt: string;
  guildId: string | null; guildName: string | null; usedBy: string | null; usedAt: string | null;
};
export type LicenseGuild = {
  id: string; name: string; icon: string | null; memberCount: number | null;
  main: boolean; active: boolean; code: string | null; joinedAt: string | null;
};

export function codeStatus(code: LicenseCode): { label: string; tone: "good" | "gold" } {
  return code.guildId ? { label: "Folosit", tone: "good" } : { label: "Nefolosit", tone: "gold" };
}
