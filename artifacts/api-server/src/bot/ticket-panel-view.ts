/**
 * Mesajul din care se deschide un tichet, același pentru toate panourile:
 * sala 3D sus, titlul și textul, câte un rând cu butonul lui pentru fiecare fel
 * de tichet, apoi cum merge. Folosește componentele noi ale Discordului
 * (container și secțiuni), deci mesajul nu mai are embed.
 */
import { ActionRowBuilder, ButtonBuilder, ButtonStyle, MessageFlags, type APIContainerComponent, type Message, type StringSelectMenuBuilder } from "discord.js";
import type { CardFile } from "./cards";

type Raw = Record<string, unknown>;
const text = (content: string): Raw => ({ type: 10, content });
const line = (): Raw => ({ type: 14, divider: true, spacing: 1 });
const clip = (value: string, max: number) => (value.length > max ? `${value.slice(0, max - 1).trimEnd()}…` : value);
/** Discord ține cel mult 4000 de caractere de text într-un mesaj. */
const MAX_TEXT = 3_900;

export const PRIVATE_NOTE = "-# 🔒 Tichetul îl vedeți doar tu și staff-ul.";

/* ------------------------------------------------------------------ */
/* Scenele: ce sală apare și ce scrie pe ea                              */
/* ------------------------------------------------------------------ */

export type TicketScene = "general" | "staff" | "partnership" | "help_report" | "appeal";

/** Culoarea sălii, titlul și rândul de pe imagine, apoi pașii de sub text. */
export const TICKET_SCENES: Record<TicketScene, { color: number; title: string; note: string; steps: readonly [string, string, string] }> = {
  general: { color: 0xe0563a, title: "Deschide un tichet", note: "Poarta e deschisă. Spune-ne ce te aduce", steps: ["📨 Apeși butonul și se deschide tichetul tău", "💬 Ne scrii ce ai nevoie", "✅ Vorbim acolo până se rezolvă"] },
  staff: { color: 0xffb43c, title: "Intră în staff", note: "Scutul e greu, dar nu-l ții singur", steps: ["📨 Apeși butonul și se deschide tichetul tău", "✍️ Răspunzi pe rând la întrebări", "👑 Staff-ul hotărăște și primești răspunsul"] },
  partnership: { color: 0x3f8cff, title: "Parteneriate", note: "Un regat e puternic. Două sunt de neoprit", steps: ["📨 Apeși butonul și se deschide tichetul tău", "🏰 Ne spui despre serverul tău", "📣 Verificăm totul, apoi apare anunțul"] },
  help_report: { color: 0x25c98a, title: "Ajutor și raportări", note: "Cât arde felinarul, nu ești singur", steps: ["📨 Apeși butonul și se deschide tichetul tău", "📸 Ne spui ce s-a întâmplat, cu poze dacă ai", "🤝 Cineva din staff te ajută acolo"] },
  appeal: { color: 0x9a5cff, title: "Contestații", note: "Balanța ascultă ambele părți", steps: ["📨 Apeși butonul și se deschide tichetul tău", "📜 Scrii ID-ul cazului și varianta ta", "⚖️ Staff-ul recitește cazul și îți răspunde"] },
};
/** Pașii, ca un citat cu bara lui în stânga. */
export const stepsBlock = (scene: TicketScene) => `### 📜 Cum merge\n${TICKET_SCENES[scene].steps.map((step) => `> ${step}`).join("\n")}`;

const plain = (value: string) => value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
/** Scena potrivită după nume, când categoria nu e legată de un formular. */
export function sceneFor(label: string): TicketScene {
  const name = plain(label);
  if (/contest|unban|debanare|apel\b/.test(name)) return "appeal";
  if (/parten|alian|colabor|pact/.test(name)) return "partnership";
  if (/staff|aplic|recrut|candidat|echipa/.test(name)) return "staff";
  if (/ajutor|raport|reclam|problem|suport|support|tehnic|intreb|sesiz/.test(name)) return "help_report";
  return "general";
}
/** Ce scrie pe butonul din dreptul unui fel de tichet. */
export function openLabel(label: string): string {
  const name = plain(label);
  if (/contest|unban|debanare|apel\b/.test(name)) return "Contestă";
  if (/parten|alian|colabor|pact/.test(name)) return "Propune";
  if (/staff|aplic|recrut|candidat|echipa/.test(name)) return "Aplică";
  if (/ajutor|suport|support/.test(name)) return "Cere ajutor";
  if (/problem|tehnic|eroare|bug/.test(name)) return "Spune-ne";
  if (/raport|reclam|sesiz/.test(name)) return "Raportează";
  if (/intreb/.test(name)) return "Întreabă";
  return "Deschide";
}
export const openButton = (id: string, label: string, style: ButtonStyle) => new ButtonBuilder().setCustomId(id).setLabel(clip(label, 80)).setStyle(style);

/* ------------------------------------------------------------------ */
/* Mesajul                                                              */
/* ------------------------------------------------------------------ */

export type TicketPanelView = {
  color: number;
  /** Sala 3D sau poza pusă de server; null = mesajul merge și fără ea. */
  image: string | null;
  /** Titlul mare de sub imagine; gol = textul are deja unul. */
  title: string; body: string;
  thumbnail?: string | null;
  /** Câte un rând pentru fiecare fel de tichet, cu butonul în dreapta. */
  rows?: Array<{ title: string; text: string; button: ButtonBuilder }>;
  /** Bucăți de text despărțite de linii: condiții, pași. */
  blocks?: string[];
  /** Butoanele mari sau meniul, jos. */
  actions?: ActionRowBuilder<ButtonBuilder> | ActionRowBuilder<StringSelectMenuBuilder>;
  /** Ce descrie imaginea, pentru cine nu o vede. */
  alt?: string;
};

export function ticketPanelView(view: TicketPanelView) {
  const inner: Raw[] = [];
  let left = MAX_TEXT;
  const take = (value: string, max: number) => { const out = clip(value.trim(), Math.max(1, Math.min(max, left))); left -= out.length; return out; };
  if (view.image) inner.push({ type: 12, items: [{ media: { url: view.image }, description: clip(view.alt || view.title || "Tichete", 200) }] });
  const intro = [view.title.trim() ? `## ${take(view.title, 200)}` : "", view.body.trim() ? take(view.body, 1_600) : ""].filter(Boolean).join("\n");
  if (intro) inner.push(view.thumbnail ? { type: 9, components: [text(intro)], accessory: { type: 11, media: { url: view.thumbnail } } } : text(intro));
  if (view.rows?.length) inner.push(line());
  // Rândurile împart între ele ce loc a rămas, ca ultimul să nu rămână gol.
  const share = view.rows?.length ? Math.min(300, Math.floor((left - 400) / view.rows.length)) : 0;
  for (const row of view.rows ?? []) inner.push({ type: 9, components: [text(take([`### ${row.title}`, row.text.replace(/\s*\n\s*/g, " ")].filter((part) => part.trim()).join("\n"), share))], accessory: row.button.toJSON() });
  for (const block of view.blocks ?? []) if (block.trim() && left > 120) inner.push(line(), text(take(block, left - 60)));
  if (view.actions) inner.push(line(), view.actions.toJSON() as unknown as Raw);
  inner.push(text(PRIVATE_NOTE));
  // Textul din container ar suna rolurile scrise în el, cum un embed nu făcea.
  return { flags: MessageFlags.IsComponentsV2 as const, allowedMentions: { parse: [] as never[] }, components: [{ type: 17, accent_color: view.color, components: inner }] as unknown as APIContainerComponent[] };
}

/** Un mesaj vechi, cu embed, trece pe forma nouă doar dacă textul și embed-ul lui sunt golite. */
export const asEdit = <T extends object>(payload: T) => ({ ...payload, content: null, embeds: [] as never[] });

type Node = { customId?: unknown; custom_id?: unknown; components?: readonly unknown[]; accessory?: unknown };
/** Toate butoanele și meniurile unui mesaj, oricât de adânc ar fi în container. */
export function componentIds(components: readonly unknown[] | undefined): string[] {
  return (components ?? []).flatMap((item) => {
    const node = item as Node, id = node.customId ?? node.custom_id;
    return [...(typeof id === "string" ? [id] : []), ...componentIds(node.components), ...(node.accessory ? componentIds([node.accessory]) : [])];
  });
}

/** Numele sub care pleacă sala animată; după el se recunoaște și în mesajul de pe Discord. */
export const HALL_FILE = "ticket-panel.gif";
/** Amprenta unui panou: textele, butoanele, culoarea și pozele lui. La fel = arată la fel, deci nu mai trebuie editat. */
export function panelPrint(components: readonly unknown[] | undefined): string {
  const walk = (item: unknown): unknown[] => {
    const node = (typeof (item as { toJSON?: unknown }).toJSON === "function" ? (item as { toJSON(): unknown }).toJSON() : item) as Raw & { media?: { url?: string }; items?: unknown[]; components?: unknown[] };
    const url = node.media?.url?.split("?")[0], picture = url?.endsWith(`/${HALL_FILE}`) ? HALL_FILE : url;
    return [node.accent_color, node.content, node.label, node.style, picture, ...[...(node.items ?? []), ...(node.components ?? []), ...(node.accessory ? [node.accessory] : [])].flatMap(walk)];
  };
  return (components ?? []).flatMap(walk).filter((part) => part !== undefined && part !== null).map((part) => String(part).replace(/\s+/g, " ").trim()).join("|");
}

type PanelWords = { title: string; panelDescription: string; requirementsText?: string };
/** Panoul unui singur fel de tichet. `form` = în tichet îl așteaptă întrebările, deci pașii sunt ai scenei. */
export function scenePanel(scene: TicketScene, words: PanelWords, options: {
  image: string | null; actions: NonNullable<TicketPanelView["actions"]>; form: boolean; color?: number; thumbnail?: string | null; alt?: string;
}) {
  const { image, actions, form, color, thumbnail, alt } = options;
  return ticketPanelView({
    color: color ?? TICKET_SCENES[scene].color, image, thumbnail, alt, title: words.title, body: words.panelDescription, actions,
    blocks: [[stepsBlock(form ? scene : "general"), words.requirementsText?.trim()].filter(Boolean).join("\n\n")],
  });
}

/**
 * Pune forma nouă peste un panou care există. Dacă Discord nu lasă un mesaj
 * vechi să treacă pe componentele noi, îl înlocuiește cu unul nou în același canal.
 */
export async function editPanel(message: Message, payload: ReturnType<typeof ticketPanelView> & { files: CardFile[] }): Promise<string> {
  try {
    await message.edit({ ...asEdit(payload), attachments: [] });
    return message.id;
  } catch (error) {
    const { channel } = message;
    if ((error as { code?: unknown }).code !== 50035 || message.flags?.has?.(MessageFlags.IsComponentsV2) || !channel || !("send" in channel)) throw error;
    const sent = await channel.send(payload);
    await message.delete().catch(() => undefined);
    return sent.id;
  }
}
