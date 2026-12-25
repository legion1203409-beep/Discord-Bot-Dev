/** Logica paginii „Garda Regatului”. Limitele și formele vin din api-server/src/bot/guard-core.ts. */
export const GUARD_LIMITS = [
  ["channelDelete", "Canale șterse"], ["roleDelete", "Roluri șterse"], ["ban", "Banuri"], ["kick", "Kick-uri"],
  ["webhook", "Webhook-uri create"], ["botAdd", "Boți adăugați"], ["adminGrant", "Puteri de administrare date"], ["channelCreate", "Canale create"],
] as const;
export const KIND_LABEL: Record<string, string> = {
  channelDelete: "a șters canalul", channelCreate: "a creat canalul", roleDelete: "a șters rolul", ban: "a banat", kick: "a dat afară",
  webhook: "a făcut webhook-ul", botAdd: "a adăugat botul", adminGrant: "a dat putere de administrare",
};
export const STATUS_LABEL: Record<string, string> = { open: "de hotărât", released: "a fost greșeală", banned: "banat" };

export type GuardSettings = {
  enabled: boolean; mode: "quarantine" | "alert"; actOnBots: boolean; alertChannelId: string | null; trustedUserIds: string[]; windowSeconds: number;
  limits: Record<string, number>; backups: boolean; twoPerson: { enabled: boolean; actions: string[] };
};
export type DiffItem = { id: string; name: string; type?: number; what: string[] };
export type Diff = { missingRoles: DiffItem[]; missingChannels: DiffItem[]; changedRoles: DiffItem[]; changedChannels: DiffItem[]; newRoles: DiffItem[]; newChannels: DiffItem[] };
export type GuardData = {
  isOwner: boolean; ready: boolean; setupJob: { running: boolean; done: number; total: number; failures: number } | null;
  health: { missing: string[]; above: string[] };
  incidents: Array<{ id: string; actorId: string; actorName: string; reason: string; outcome: string; status: string; summary: string | null; createdAt: string; events: Array<{ kind: string; at: number; name: string }> }>;
  quarantined: Array<{ userId: string; name: string; roles: string[]; createdAt: string }>;
  backups: Array<{ id: string; kind: string; createdAt: string; roles: number; channels: number }>;
  restore: { running: boolean; done: number; total: number; step: string; restored: string[]; failures: string[]; finishedAt: string | null } | null;
};

export function guardProblem(settings: GuardSettings | undefined): string | null {
  if (!settings) return null;
  if (settings.enabled && !settings.alertChannelId) return "Alege canalul de alertă înainte să pornești garda.";
  if (settings.twoPerson.enabled && !settings.twoPerson.actions.length) return "Regula celor doi: alege ban, kick sau amândouă.";
  return null;
}

/** Implicit bifăm doar ce lipsește; ce s-a schimbat poate fi o modificare voită. */
export const defaultPicks = (diff: Diff) => new Set([...diff.missingRoles.map((item) => `r${item.id}`), ...diff.missingChannels.map((item) => `c${item.id}`)]);
export function picksToBody(picks: ReadonlySet<string>): { roleIds: string[]; channelIds: string[] } {
  const all = [...picks];
  return { roleIds: all.filter((id) => id[0] === "r").map((id) => id.slice(1)), channelIds: all.filter((id) => id[0] === "c").map((id) => id.slice(1)) };
}
export const nothingToRestore = (diff: Diff) => ![diff.missingRoles, diff.missingChannels, diff.changedRoles, diff.changedChannels].some((list) => list.length);
