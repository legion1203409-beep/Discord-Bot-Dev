/**
 * Mesajul Discord al Staff Status Board, construit cu componentele noi (Components V2):
 * un antet cu bannerul, totalurile și butoanele spre tichete și regulament, apoi câte un
 * bloc colorat pentru fiecare categorie, cu avatarul și butonul de contact al fiecăruia. Când staff-ul e prea mare
 * pentru limitele Discord (40 de componente, 4000 de caractere), avatarele dispar
 * și membrii apar ca listă; la nevoie, lista se scurtează cu „și încă N”.
 */
import { CRIMSON } from "./brand";
import { MessageFlags } from "discord.js";
import type { BoardCategory, BoardMember, BoardView } from "./staff-board-core";

export const STAFF_BOARD_MARKER = "Status sincronizat live";
/** Bannerul 3D cu STAFF stă pe site: un fișier atașat s-ar pierde la prima editare, că Discord nu-l mai întoarce în lista de atașamente. */
export const STAFF_BOARD_BANNER = "https://codelinked.app/sali/staff-hall.gif?v=2";
export const STAFF_BOARD_FLAGS = MessageFlags.IsComponentsV2;

const MAX_COMPONENTS = 40;
const MAX_TEXT = 3900;

type Component = { type: number; [key: string]: unknown };
const text = (content: string): Component => ({ type: 10, content });
const color = (hex: string) => Number.parseInt(hex.replace("#", ""), 16);

/** Câte componente are mesajul (Discord le numără pe toate, inclusiv pe cele din interior). */
export function countComponents(list: readonly unknown[]): number {
  let total = 0;
  const walk = (value: unknown) => {
    if (Array.isArray(value)) { value.forEach(walk); return; }
    if (!value || typeof value !== "object") return;
    const node = value as Record<string, unknown>;
    if (typeof node.type === "number") total += 1;
    for (const key of ["components", "accessory"]) if (node[key]) walk(node[key]);
  };
  walk(list);
  return total;
}

export function textLength(list: readonly unknown[]): number {
  let total = 0;
  const walk = (value: unknown) => {
    if (Array.isArray(value)) { value.forEach(walk); return; }
    if (!value || typeof value !== "object") return;
    const node = value as Record<string, unknown>;
    if (node.type === 10 && typeof node.content === "string") total += node.content.length;
    for (const key of ["components", "accessory"]) if (node[key]) walk(node[key]);
  };
  walk(list);
  return total;
}

const clean = (value: string) => value.replace(/[*_`~|>#\\]/g, "").trim() || "Membru";

function memberText(member: BoardMember): string {
  return `${member.icon} **${clean(member.name)}**\n-# ${member.short.replace(/[*_`~|>#\\]/g, "")}`;
}

function categoryTitle(category: BoardCategory): string {
  return `### ${category.icon}  ${category.name}`;
}

const linkButton = (label: string, emoji: string, url: string): Component => ({ type: 2, style: 5, label: label.slice(0, 80), emoji: { name: emoji }, url });

/** Câte un buton pentru fiecare: deschide profilul de Discord, de unde i se poate scrie direct. */
function contacts(members: readonly BoardMember[]): Component[] {
  const rows: Component[] = [];
  for (let i = 0; i < members.length; i += 5) {
    rows.push({ type: 1, components: members.slice(i, i + 5).map((member) => linkButton(clean(member.name).slice(0, 40), "💬", `https://discord.com/users/${member.userId}`)) });
  }
  return rows;
}

function header(view: BoardView, options: BoardMessageOptions): Component {
  const { totals } = view;
  const counts = [`🟢 **${totals.present}** online`, `⚫ **${totals.offline}** offline`];
  if (totals.unknown) counts.push(`❔ **${totals.unknown}** necunoscut`);
  const body = `## ${view.title}\n-# ${view.subtitle ? `${view.subtitle} · ` : ""}${clean(options.guildName)}\n${counts.join("   ")}\n*${view.availability}*`;
  const inner: Component[] = [];
  if (options.banner) inner.push({ type: 12, items: [{ media: { url: STAFF_BOARD_BANNER }, description: "Staff" }] });
  inner.push(text(body));
  if (options.links?.length) inner.push({ type: 1, components: options.links.slice(0, 5).map((link) => linkButton(link.label, link.emoji, link.url)) });
  return { type: 17, accent_color: CRIMSON, components: inner };
}

const footer = (updatedAt: Date) =>
  text(`-# ✦ ${STAFF_BOARD_MARKER} · actualizat la <t:${Math.floor(+updatedAt / 1000)}:T>`);

export type BoardMessageOptions = { guildName: string; banner?: boolean; updatedAt: Date; links?: readonly BoardLink[] };
export type BoardLink = { label: string; emoji: string; url: string };

function withAvatars(view: BoardView, options: BoardMessageOptions): Component[] {
  return [
    header(view, options),
    ...view.categories.map((category): Component => ({
      type: 17,
      accent_color: color(category.color),
      components: [
        text(categoryTitle(category)),
        ...category.members.map((member): Component => (member.avatarUrl
          ? { type: 9, components: [text(memberText(member))], accessory: { type: 11, media: { url: member.avatarUrl }, description: clean(member.name) } }
          : text(memberText(member)))),
        ...contacts(category.members),
      ],
    })),
    footer(options.updatedAt),
  ];
}

function asList(view: BoardView, options: BoardMessageOptions, perCategory: number, reachable = false): Component[] {
  return [
    header(view, options),
    ...view.categories.map((category): Component => {
      const shown = category.members.slice(0, perCategory);
      const rest = category.members.length - shown.length;
      const body = shown.map(memberText).join("\n") + (rest > 0 ? `\n-# … și încă ${rest}` : "");
      return { type: 17, accent_color: color(category.color), components: [text(categoryTitle(category)), text(body), ...(reachable ? contacts(shown) : [])] };
    }),
    footer(options.updatedAt),
  ];
}

const fits = (components: Component[]) => countComponents(components) <= MAX_COMPONENTS && textLength(components) <= MAX_TEXT;

/** Componentele mesajului; încearcă avatarele, apoi lista, apoi lista scurtată. */
export function buildBoardComponents(view: BoardView, options: BoardMessageOptions): { components: Component[]; mode: "avatars" | "list" } {
  const largest = Math.max(1, ...view.categories.map((c) => c.members.length));
  // Butoanele de contact rămân cât se poate; pozele cedează primele.
  if (view.categories.some((c) => c.members.some((m) => m.avatarUrl))) {
    const rich = withAvatars(view, options);
    if (fits(rich)) return { components: rich, mode: "avatars" };
  }
  const reachable = asList(view, options, largest, true);
  if (fits(reachable)) return { components: reachable, mode: "list" };
  for (let limit = largest; limit >= 1; limit = limit > 10 ? Math.floor(limit * 0.8) : limit - 1) {
    const list = asList(view, options, limit);
    if (fits(list)) return { components: list, mode: "list" };
  }
  return { components: asList(view, options, 1), mode: "list" };
}

/** Panoul oprit: același mesaj, ca la repornire să fie editat, nu dublat. */
export function buildDisabledComponents(title: string, updatedAt: Date): Component[] {
  return [
    { type: 17, accent_color: 0x4b4660, components: [text(`## 🏰 ${title}\n🔒 Panoul staff-ului e oprit momentan.`)] },
    footer(updatedAt),
  ];
}

/** Mesajul e panoul nostru? (după textul din subsol, pentru a nu crea un al doilea) */
export function isBoardMessage(components: unknown): boolean {
  try {
    return JSON.stringify(components).includes(STAFF_BOARD_MARKER);
  } catch {
    return false;
  }
}
