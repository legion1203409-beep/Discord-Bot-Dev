/** Logica pentru „De unde vin membrii”. */
export type InviteSource = {
  code: string | null; label: string | null; inviterId?: string | null; inviterName: string | null; active: boolean;
  joined: number; here: number; mature: number; kept: number; wrote: number; messages: number;
};

export const sourceName = (row: InviteSource) => row.label ?? row.code ?? "Link necunoscut";

/** „8 din 10 · 80%”; „prea devreme” cât timp nu are pe cine număra. */
export function shareText(part: number, total: number, empty = "—"): string {
  return total > 0 ? `${part} din ${total} · ${Math.round((part / total) * 100)}%` : empty;
}

const MIN_PEOPLE = 5;
/** Sursa cu cei mai mulți oameni care scriu, ca procent. Sub 5 intrări procentul nu spune nimic. */
export function bestSource(rows: readonly InviteSource[]): InviteSource | null {
  const enough = rows.filter((row) => row.code && row.joined >= MIN_PEOPLE && row.wrote > 0);
  if (enough.length < 2) return null;
  return [...enough].sort((a, b) => b.wrote / b.joined - a.wrote / a.joined || b.wrote - a.wrote)[0]!;
}

export type InvitePerson = {
  userId: string; name: string | null; code: string | null; label: string | null; inviterName: string | null;
  joinedAt: string; leftAt: string | null; messages: number;
};

export type Inviter = Pick<InviteSource, "joined" | "here" | "mature" | "kept" | "wrote" | "messages"> & { key: string; name: string; links: number };

/** Toate linkurile aceluiași om, adunate. Fără cele pe care Discord nu le-a confirmat. */
export function byInviter(rows: readonly InviteSource[]): Inviter[] {
  const out = new Map<string, Inviter>();
  for (const row of rows) {
    if (!row.code || !row.joined) continue;
    const key = row.inviterId ?? row.inviterName ?? "?";
    const item = out.get(key) ?? { key, name: row.inviterName ?? "Necunoscut", links: 0, joined: 0, here: 0, mature: 0, kept: 0, wrote: 0, messages: 0 };
    item.links += 1;
    for (const field of ["joined", "here", "mature", "kept", "wrote", "messages"] as const) item[field] += row[field];
    out.set(key, item);
  }
  return [...out.values()].sort((a, b) => b.wrote - a.wrote || b.here - a.here || b.joined - a.joined);
}
