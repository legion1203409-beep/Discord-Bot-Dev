/**
 * Staff Hall în site: tipurile care vin de la server și ce se poate face cu
 * categoriile (ordine, adăugare, ștergere) înainte de salvare.
 */
export type PresenceStatus = "online" | "idle" | "dnd" | "offline" | "unknown";

export type StaffCategory = { id: string; name: string; icon: string; color: string; roleIds: string[]; hidden: boolean };

export type StaffBoardConfig = {
  enabled: boolean; channelId: string; messageId: string; title: string; subtitle: string; categories: StaffCategory[];
  showAvatars: boolean; showActivity: boolean; showLastSeen: boolean; showOfflineTime: boolean; showOnSite: boolean;
  refreshSeconds: number; bannerKey: string; lastError: string; lastPublishedAt: string;
};

export type StaffBoardDraft = Pick<StaffBoardConfig,
  "enabled" | "channelId" | "title" | "subtitle" | "categories" | "showAvatars" | "showActivity" | "showLastSeen" | "showOfflineTime" | "showOnSite" | "refreshSeconds">;

export type BoardMember = { userId: string; name: string; avatarUrl: string | null; status: PresenceStatus; icon: string; role: string; line: string; detail: string; short: string };
export type BoardCategory = { id: string; name: string; icon: string; color: string; online: number; members: BoardMember[] };
export type BoardView = {
  title: string; subtitle: string; availability: string; categories: BoardCategory[];
  totals: { online: number; idle: number; dnd: number; offline: number; unknown: number; present: number; all: number };
};
export type StaffBoardPreview = { view: BoardView; mode: "avatars" | "list"; guildName: string; links: Array<{ label: string; emoji: string; url: string }> };

export type StaffBoardInfo = {
  config: StaffBoardConfig; presenceIntent: boolean; membersIntent: boolean; botOnline: boolean;
  totals: BoardView["totals"] | null; lastUpdateAt: string | null; messageUrl: string | null;
  suggestion: StaffCategory[] | null; panelUpdate?: string | null; action?: string;
};

export const STAFF_LIMITS = { title: 60, subtitle: 120, categoryName: 32, icon: 16, categories: 10, rolesPerCategory: 15, refreshMin: 30, refreshMax: 300 } as const;

export function draftOf(config: StaffBoardConfig): StaffBoardDraft {
  const { enabled, channelId, title, subtitle, categories, showAvatars, showActivity, showLastSeen, showOfflineTime, refreshSeconds } = config;
  const showOnSite = config.showOnSite !== false;
  return { enabled, channelId, title, subtitle, categories: categories.map((c) => ({ ...c, roleIds: [...c.roleIds] })), showAvatars, showActivity, showLastSeen, showOfflineTime, showOnSite, refreshSeconds };
}

export function moveCategory(categories: StaffCategory[], index: number, delta: -1 | 1): StaffCategory[] {
  const target = index + delta;
  if (target < 0 || target >= categories.length) return categories;
  const next = [...categories];
  [next[index], next[target]] = [next[target]!, next[index]!];
  return next;
}

const PALETTE = ["#E2B467", "#4FB6FF", "#2FCB8C", "#B28CFF", "#FF9F43", "#E5484D", "#F3C969"];

export function newCategory(existing: StaffCategory[]): StaffCategory {
  let n = existing.length + 1;
  while (existing.some((c) => c.id === `cat-${n}`)) n += 1;
  return { id: `cat-${n}`, name: "Categorie nouă", icon: "✦", color: PALETTE[existing.length % PALETTE.length]!, roleIds: [], hidden: false };
}

/** Ce oprește salvarea, în cuvinte; null dacă e totul în regulă. */
export function draftProblem(draft: StaffBoardDraft): string | null {
  if (!draft.title.trim()) return "Titlul panoului nu poate fi gol.";
  if (!draft.categories.length) return "Păstrează cel puțin o categorie.";
  const empty = draft.categories.find((c) => !c.name.trim());
  if (empty) return "Fiecare categorie are nevoie de un nume.";
  if (draft.categories.some((c) => !/^#[0-9a-f]{6}$/i.test(c.color))) return "O culoare nu e de forma #RRGGBB.";
  if (draft.enabled && !draft.channelId) return "Alege canalul panoului.";
  if (draft.enabled && !draft.categories.some((c) => !c.hidden && c.roleIds.length)) return "Alege cel puțin un rol de staff.";
  if (draft.refreshSeconds < STAFF_LIMITS.refreshMin || draft.refreshSeconds > STAFF_LIMITS.refreshMax) return `Refresh-ul e între ${STAFF_LIMITS.refreshMin} și ${STAFF_LIMITS.refreshMax} de secunde.`;
  return null;
}

/** Un rol stă într-o singură categorie: alegându-l aici, dispare din celelalte. */
export function assignRoles(categories: StaffCategory[], index: number, roleIds: string[]): StaffCategory[] {
  const chosen = new Set(roleIds);
  return categories.map((category, i) => (i === index ? { ...category, roleIds } : { ...category, roleIds: category.roleIds.filter((id) => !chosen.has(id)) }));
}

export const STATUS_COLOR: Record<PresenceStatus, string> = { online: "#23A55A", idle: "#F0B232", dnd: "#F23F43", offline: "#80848E", unknown: "#5C5E66" };
