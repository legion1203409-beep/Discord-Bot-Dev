/**
 * Staff Status Board — regulile, fără Discord și fără baza de date:
 * setările, categoriile, statusurile, timpul offline și ce se afișează.
 * Totul e calculat din ce a trimis Discord; un status pe care nu l-am primit
 * rămâne „necunoscut”, nu îl ghicim.
 */

export type PresenceStatus = "online" | "idle" | "dnd" | "offline" | "unknown";

export type StaffCategory = {
  id: string;
  name: string;
  icon: string;
  color: string;
  roleIds: string[];
  hidden: boolean;
};

export type StaffBoardConfig = {
  enabled: boolean;
  channelId: string;
  messageId: string;
  title: string;
  subtitle: string;
  categories: StaffCategory[];
  showAvatars: boolean;
  showActivity: boolean;
  showLastSeen: boolean;
  showOfflineTime: boolean;
  /** Staff-ul apare și pe pagina publică a serverului (codelinked.app/server). */
  showOnSite: boolean;
  refreshSeconds: number;
  /** Ce a intrat în bannerul încărcat; dacă se schimbă, bannerul se reîncarcă o dată. */
  bannerKey: string;
  lastError: string;
  lastPublishedAt: string;
};

export const STAFF_BOARD_LIMITS = {
  title: 60, subtitle: 120, categoryName: 32, icon: 16, categories: 10, rolesPerCategory: 15,
  refreshMin: 30, refreshMax: 300,
} as const;

export const DEFAULT_CATEGORIES: readonly StaffCategory[] = [
  { id: "owners", name: "Owneri", icon: "👑", color: "#F3C969", roleIds: [], hidden: false },
  { id: "admins", name: "Administratori", icon: "🛡️", color: "#E5484D", roleIds: [], hidden: false },
  { id: "mods", name: "Moderatori", icon: "⚔️", color: "#4FB6FF", roleIds: [], hidden: false },
  { id: "trial", name: "Trial Moderatori", icon: "🔨", color: "#2FCB8C", roleIds: [], hidden: false },
  { id: "helpers", name: "Helpers", icon: "🤝", color: "#B28CFF", roleIds: [], hidden: false },
  { id: "support", name: "Support", icon: "🎫", color: "#FF9F43", roleIds: [], hidden: false },
];

export const DEFAULT_STAFF_BOARD: StaffBoardConfig = {
  enabled: false, channelId: "", messageId: "",
  title: "Staff Hall", subtitle: "Echipa serverului",
  categories: DEFAULT_CATEGORIES.map((category) => ({ ...category, roleIds: [] })),
  showAvatars: true, showActivity: false, showLastSeen: true, showOfflineTime: true, showOnSite: true,
  refreshSeconds: 60, bannerKey: "", lastError: "", lastPublishedAt: "",
};

const SNOWFLAKE = /^\d{17,20}$/;
const HEX = /^#[0-9a-f]{6}$/i;
const str = (value: unknown, max: number, fallback: string) => (typeof value === "string" ? value.trim().slice(0, max) : fallback);
const bool = (value: unknown, fallback: boolean) => (typeof value === "boolean" ? value : fallback);

/** Setările salvate, aduse la o formă sigură; orice câmp lipsă sau stricat primește valoarea implicită. */
export function normalizeStaffBoardConfig(raw: unknown): StaffBoardConfig {
  const input = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  const base = DEFAULT_STAFF_BOARD;
  const seen = new Set<string>();
  const categories = Array.isArray(input.categories)
    ? input.categories.slice(0, STAFF_BOARD_LIMITS.categories).flatMap((item, index): StaffCategory[] => {
        if (!item || typeof item !== "object") return [];
        const value = item as Record<string, unknown>;
        let id = str(value.id, 24, "").replace(/[^a-z0-9-]/gi, "").toLowerCase() || `cat-${index + 1}`;
        while (seen.has(id)) id = `${id}-${index + 1}`;
        seen.add(id);
        const roleIds = Array.isArray(value.roleIds)
          ? [...new Set(value.roleIds.filter((roleId): roleId is string => typeof roleId === "string" && SNOWFLAKE.test(roleId)))].slice(0, STAFF_BOARD_LIMITS.rolesPerCategory)
          : [];
        return [{
          id,
          name: str(value.name, STAFF_BOARD_LIMITS.categoryName, "") || "Staff",
          icon: str(value.icon, STAFF_BOARD_LIMITS.icon, "") || "✦",
          color: typeof value.color === "string" && HEX.test(value.color) ? value.color.toUpperCase() : "#E2B467",
          roleIds,
          hidden: bool(value.hidden, false),
        }];
      })
    : base.categories.map((category) => ({ ...category, roleIds: [] }));
  const refresh = Number(input.refreshSeconds);
  return {
    enabled: bool(input.enabled, base.enabled),
    channelId: typeof input.channelId === "string" && SNOWFLAKE.test(input.channelId) ? input.channelId : "",
    messageId: typeof input.messageId === "string" && SNOWFLAKE.test(input.messageId) ? input.messageId : "",
    title: str(input.title, STAFF_BOARD_LIMITS.title, base.title) || base.title,
    subtitle: str(input.subtitle, STAFF_BOARD_LIMITS.subtitle, base.subtitle),
    categories,
    showAvatars: bool(input.showAvatars, base.showAvatars),
    showActivity: bool(input.showActivity, base.showActivity),
    showLastSeen: bool(input.showLastSeen, base.showLastSeen),
    showOfflineTime: bool(input.showOfflineTime, base.showOfflineTime),
    showOnSite: bool(input.showOnSite, base.showOnSite),
    refreshSeconds: Number.isFinite(refresh)
      ? Math.min(STAFF_BOARD_LIMITS.refreshMax, Math.max(STAFF_BOARD_LIMITS.refreshMin, Math.round(refresh)))
      : base.refreshSeconds,
    bannerKey: str(input.bannerKey, 200, ""),
    lastError: str(input.lastError, 400, ""),
    lastPublishedAt: str(input.lastPublishedAt, 40, ""),
  };
}

/** Rolurile care pun un membru pe panou, din toate categoriile vizibile. */
export function staffRoleIds(config: StaffBoardConfig): Set<string> {
  return new Set(config.categories.filter((category) => !category.hidden).flatMap((category) => category.roleIds));
}

/**
 * Categoria unui membru: prima, în ordinea panoului, care conține unul dintre rolurile lui.
 * Cine are și Owner și Moderator apare o singură dată, la Owneri.
 */
export function classifyMember(memberRoleIds: Iterable<string>, config: StaffBoardConfig): { categoryId: string; roleId: string } | null {
  const has = new Set(memberRoleIds);
  for (const category of config.categories) {
    if (category.hidden) continue;
    const roleId = category.roleIds.find((id) => has.has(id));
    if (roleId) return { categoryId: category.id, roleId };
  }
  return null;
}

/** Ce s-a păstrat despre un membru între evenimente și între reporniri. */
export type StaffPresenceRow = {
  guildId: string;
  userId: string;
  displayName: string;
  roleId: string;
  roleCategory: string;
  status: PresenceStatus;
  lastOnlineAt: Date | null;
  lastOfflineAt: Date | null;
  lastSeenAt: Date | null;
  lastActivity: string;
  updatedAt: Date;
};

const present = (status: PresenceStatus) => status === "online" || status === "idle" || status === "dnd";

/**
 * Statusul nou primit de la Discord, aplicat peste ce știam:
 * - online/idle/DND: e văzut acum (lastOnlineAt, lastSeenAt);
 * - trecerea văzută de la prezent la offline: lastOfflineAt = acum;
 * - offline fără să-l fi văzut prezent înainte: nu inventăm când a plecat;
 * - necunoscut: nu schimbăm timpii.
 */
export function applyPresence(
  previous: StaffPresenceRow | null,
  next: { guildId: string; userId: string; displayName: string; roleId: string; roleCategory: string; status: PresenceStatus; activity: string },
  now: Date,
): StaffPresenceRow {
  const before = previous?.status ?? "unknown";
  const row: StaffPresenceRow = {
    guildId: next.guildId,
    userId: next.userId,
    displayName: next.displayName,
    roleId: next.roleId,
    roleCategory: next.roleCategory,
    status: next.status,
    lastOnlineAt: previous?.lastOnlineAt ?? null,
    lastOfflineAt: previous?.lastOfflineAt ?? null,
    lastSeenAt: previous?.lastSeenAt ?? null,
    lastActivity: previous?.lastActivity ?? "",
    updatedAt: now,
  };
  if (present(next.status)) {
    row.lastOnlineAt = now;
    row.lastSeenAt = now;
    row.lastOfflineAt = null;
    row.lastActivity = next.activity;
  } else if (next.status === "offline") {
    row.lastActivity = "";
    if (present(before)) row.lastOfflineAt = now;
    else if (before === "unknown" && previous === null) row.lastOfflineAt = null;
  }
  return row;
}

/** Schimbarea merită scrisă în baza de date? (nu la fiecare eveniment identic) */
export function presenceChanged(previous: StaffPresenceRow | null, next: StaffPresenceRow, seenEveryMs = 5 * 60_000): boolean {
  if (!previous) return true;
  if (previous.status !== next.status || previous.displayName !== next.displayName || previous.roleId !== next.roleId
    || previous.roleCategory !== next.roleCategory || previous.lastActivity !== next.lastActivity) return true;
  if (+(previous.lastOfflineAt ?? 0) !== +(next.lastOfflineAt ?? 0)) return true;
  return +(next.lastSeenAt ?? 0) - +(previous.lastSeenAt ?? 0) >= seenEveryMs;
}

/* ------------------------------------------------------------------ */
/* Timpul, în română                                                   */
/* ------------------------------------------------------------------ */

/** 1 minut, 5 minute, 20 de minute (regula românească pentru „de”). */
export function countRo(n: number, one: string, many: string): string {
  if (n === 1) return `1 ${one}`;
  const mod = n % 100;
  return mod === 0 || mod >= 20 ? `${n} de ${many}` : `${n} ${many}`;
}

/** „12 minute”, „2 ore”, „3 zile”, din milisecunde; sub un minut: null. */
export function durationRo(ms: number): string | null {
  const minutes = Math.floor(Math.max(0, ms) / 60_000);
  if (minutes < 1) return null;
  if (minutes < 60) return countRo(minutes, "minut", "minute");
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return countRo(hours, "oră", "ore");
  return countRo(Math.floor(hours / 24), "zi", "zile");
}

export function offlineLabel(lastOfflineAt: Date | null, now: Date): string {
  if (!lastOfflineAt) return "Offline";
  const span = durationRo(+now - +lastOfflineAt);
  return span ? `Offline de ${span}` : "Offline de mai puțin de un minut";
}

export function lastSeenLabel(lastSeenAt: Date | null, now: Date): string {
  if (!lastSeenAt) return "Activitate necunoscută";
  const span = durationRo(+now - +lastSeenAt);
  return span ? `Ultima activitate observată acum ${span}` : "Ultima activitate observată chiar acum";
}

/* ------------------------------------------------------------------ */
/* Ce apare pe panou                                                   */
/* ------------------------------------------------------------------ */

export const STATUS_ICON: Record<PresenceStatus, string> = { online: "🟢", idle: "🌙", dnd: "⛔", offline: "⚫", unknown: "❔" };
export const STATUS_LABEL: Record<PresenceStatus, string> = { online: "Online", idle: "Inactiv", dnd: "Nu deranja", offline: "Offline", unknown: "Status necunoscut" };
const STATUS_ORDER: Record<PresenceStatus, number> = { online: 0, idle: 1, dnd: 2, offline: 3, unknown: 4 };

export type BoardMemberInput = {
  userId: string;
  displayName: string;
  avatarUrl: string | null;
  roleIds: string[];
  roleNames: Record<string, string>;
  status: PresenceStatus;
  row: StaffPresenceRow | null;
};

export type BoardMember = {
  userId: string;
  name: string;
  avatarUrl: string | null;
  status: PresenceStatus;
  icon: string;
  role: string;
  /** „Moderator • Online” / „Moderator • Offline de 18 minute” */
  line: string;
  /** Ultima activitate sau activitatea curentă, după setări; gol dacă e ascunsă. */
  detail: string;
  /** Rândul scurt din mesajul de pe Discord: „Nu deranja, joacă Minecraft”. */
  short: string;
};

export type BoardCategory = { id: string; name: string; icon: string; color: string; online: number; members: BoardMember[] };

export type BoardView = {
  title: string;
  subtitle: string;
  totals: { online: number; idle: number; dnd: number; offline: number; unknown: number; present: number; all: number };
  availability: string;
  categories: BoardCategory[];
};

export function buildBoardView(config: StaffBoardConfig, members: readonly BoardMemberInput[], now: Date): BoardView {
  const byCategory = new Map<string, BoardMember[]>();
  const totals = { online: 0, idle: 0, dnd: 0, offline: 0, unknown: 0, present: 0, all: 0 };
  for (const member of members) {
    const placed = classifyMember(member.roleIds, config);
    if (!placed) continue;
    const status = member.status;
    totals[status] += 1;
    totals.all += 1;
    if (present(status)) totals.present += 1;
    const role = member.roleNames[placed.roleId] ?? config.categories.find((c) => c.id === placed.categoryId)?.name ?? "Staff";
    let state: string = STATUS_LABEL[status];
    if (status === "offline" && config.showOfflineTime) state = offlineLabel(member.row?.lastOfflineAt ?? null, now);
    let detail = "";
    if (present(status) && config.showActivity && member.row?.lastActivity) detail = member.row.lastActivity;
    else if (status === "offline" && config.showLastSeen) detail = lastSeenLabel(member.row?.lastSeenAt ?? null, now);
    // Când știm de cât timp lipsește, ultima activitate ar spune același lucru încă o dată.
    const short = detail && !(status === "offline" && state !== STATUS_LABEL.offline) ? `${state}, ${detail[0].toLowerCase()}${detail.slice(1)}` : state;
    const list = byCategory.get(placed.categoryId) ?? [];
    list.push({ userId: member.userId, name: member.displayName, avatarUrl: config.showAvatars ? member.avatarUrl : null, status, icon: STATUS_ICON[status], role, line: `${role} • ${state}`, detail, short });
    byCategory.set(placed.categoryId, list);
  }
  const categories = config.categories
    .filter((category) => !category.hidden && (byCategory.get(category.id)?.length ?? 0) > 0)
    .map((category) => {
      const list = byCategory.get(category.id)!.sort((a, b) => STATUS_ORDER[a.status] - STATUS_ORDER[b.status] || a.name.localeCompare(b.name, "ro"));
      return { id: category.id, name: category.name, icon: category.icon, color: category.color, online: list.filter((m) => present(m.status)).length, members: list };
    });
  const availability = totals.online > 0
    ? "Echipa e disponibilă acum"
    : totals.present > 0 ? "Staff-ul e prezent, dar ocupat" : totals.unknown === totals.all && totals.all > 0 ? "Statusurile nu sunt disponibile" : "Nimeni din staff nu e online acum";
  return { title: config.title, subtitle: config.subtitle, totals, availability, categories };
}

/** Cheia unei afișări: dacă e aceeași ca data trecută, mesajul nu se mai editează. */
export function viewKey(view: BoardView): string {
  return JSON.stringify(view);
}

/** Ce rol pare din fiecare categorie, după nume — doar o propunere la prima configurare. */
const ROLE_HINTS: Record<string, RegExp> = {
  owners: /owner|fondator|founder|rege|king|proprietar/i,
  admins: /admin/i,
  mods: /^(?!.*trial).*(mod|moderator)/i,
  trial: /trial|stagiar|junior/i,
  helpers: /helper|ajutor/i,
  support: /support|suport/i,
};

export function suggestRoles(config: StaffBoardConfig, roles: ReadonlyArray<{ id: string; name: string; managed?: boolean }>): StaffBoardConfig {
  if (config.categories.some((category) => category.roleIds.length)) return config;
  const taken = new Set<string>();
  return {
    ...config,
    categories: config.categories.map((category) => {
      const hint = ROLE_HINTS[category.id];
      if (!hint) return category;
      const roleIds = roles.filter((role) => !role.managed && !taken.has(role.id) && hint.test(role.name)).slice(0, 3).map((role) => role.id);
      roleIds.forEach((id) => taken.add(id));
      return { ...category, roleIds };
    }),
  };
}
