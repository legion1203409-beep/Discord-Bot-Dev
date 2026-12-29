/**
 * Mesajele mari ale botului (tichete, verificare, regulament), toate la fel:
 * sala 3D sus, titlul și textul, rânduri cu butonul lor, bucăți despărțite de
 * linii. Folosesc componentele noi ale Discordului (container și secțiuni),
 * deci mesajul nu mai are embed.
 */
import { MessageFlags, type APIContainerComponent, type ActionRowBuilder, type ButtonBuilder, type Message, type StringSelectMenuBuilder } from "discord.js";
import type { CardFile } from "./cards";

type Raw = Record<string, unknown>;
const text = (content: string): Raw => ({ type: 10, content });
const line = (): Raw => ({ type: 14, divider: true, spacing: 1 });
export const clip = (value: string, max: number) => (value.length > max ? `${value.slice(0, max - 1).trimEnd()}…` : value);
/** Discord ține cel mult 4000 de caractere de text într-un mesaj. */
const MAX_TEXT = 3_950;

export type PanelView = {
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
  /** Rândul mic de la final. */
  foot?: string;
  /** Ce descrie imaginea, pentru cine nu o vede. */
  alt?: string;
};

export function panelView(view: PanelView) {
  const inner: Raw[] = [], foot = view.foot ? `-# ${view.foot}` : "";
  let left = MAX_TEXT - foot.length;
  const take = (value: string, max: number) => { const out = clip(value.trim(), Math.max(1, Math.min(max, left))); left -= out.length; return out; };
  if (view.image) inner.push({ type: 12, items: [{ media: { url: view.image }, description: clip(view.alt || view.title || "Regat", 200) }] });
  const intro = [view.title.trim() ? `## ${take(view.title, 200)}` : "", view.body.trim() ? take(view.body, view.rows?.length ? 2_000 : MAX_TEXT) : ""].filter(Boolean).join("\n");
  if (intro) inner.push(view.thumbnail ? { type: 9, components: [text(intro)], accessory: { type: 11, media: { url: view.thumbnail } } } : text(intro));
  if (view.rows?.length) inner.push(line());
  // Rândurile împart între ele ce loc a rămas, ca ultimul să nu rămână gol.
  const share = view.rows?.length ? Math.min(300, Math.floor((left - 340) / view.rows.length)) : 0;
  for (const row of view.rows ?? []) inner.push({ type: 9, components: [text(take([`### ${row.title}`, row.text.replace(/\s*\n\s*/g, " ")].filter((part) => part.trim()).join("\n"), share))], accessory: row.button.toJSON() });
  for (const block of view.blocks ?? []) if (block.trim() && left > 60) inner.push(line(), text(take(block, left - 10)));
  if (view.actions) inner.push(line(), view.actions.toJSON() as unknown as Raw);
  if (foot) inner.push(text(foot));
  // Textul din container ar suna rolurile scrise în el, cum un embed nu făcea.
  return { flags: MessageFlags.IsComponentsV2 as const, allowedMentions: { parse: [] as never[] }, components: [{ type: 17, accent_color: view.color, components: inner }] as unknown as APIContainerComponent[] };
}
export type PanelPayload = ReturnType<typeof panelView> & { files: CardFile[] };

/** Un mesaj vechi, cu embed, trece pe forma nouă doar dacă textul și embed-ul lui sunt golite. */
export const asEdit = <T extends object>(payload: T) => ({ ...payload, content: null, embeds: [] as never[], attachments: [] as never[] });

type Node = Raw & { customId?: unknown; custom_id?: unknown; url?: unknown; media?: { url?: string }; items?: unknown[]; components?: unknown[]; accessory?: unknown };
/** Toate piesele unui mesaj, oricât de adânc ar fi în container. */
export function panelNodes(components: readonly unknown[] | undefined): Node[] {
  return (components ?? []).flatMap((item) => {
    const node = item as Node;
    return [node, ...panelNodes(node.items), ...panelNodes(node.components), ...(node.accessory ? panelNodes([node.accessory]) : [])];
  });
}
/** Id-urile butoanelor și meniurilor unui mesaj. */
export const componentIds = (components: readonly unknown[] | undefined): string[] =>
  panelNodes(components).flatMap((node) => { const id = node.customId ?? node.custom_id; return typeof id === "string" ? [id] : []; });

/** Numele sub care pleacă sala animată; după el se recunoaște și în mesajul de pe Discord. */
export const HALL_FILE = "hall.gif";
/** Amprenta unui panou: textele, butoanele (și unde duc), culoarea și pozele lui. La fel = arată la fel, deci nu mai trebuie editat. */
export function panelPrint(components: readonly unknown[] | undefined): string {
  const raw = (components ?? []).map((item) => (typeof (item as { toJSON?: unknown }).toJSON === "function" ? (item as { toJSON(): unknown }).toJSON() : item));
  return panelNodes(raw).flatMap((node) => {
    const url = node.media?.url?.split("?")[0], picture = url?.endsWith(`/${HALL_FILE}`) ? HALL_FILE : url;
    return [node.accent_color, node.content, node.label, node.style, node.url, (node.emoji as { name?: string } | undefined)?.name, picture];
  }).filter((part) => part !== undefined && part !== null).map((part) => String(part).replace(/\ufe0f/g, "").replace(/\s+/g, " ").trim()).join("|");
}

/** Discord nu lasă un mesaj vechi, cu embed, să treacă pe componentele noi. */
export const refusesNewForm = (error: unknown, message: Pick<Message, "flags">) =>
  (error as { code?: unknown }).code === 50035 && !message.flags?.has?.(MessageFlags.IsComponentsV2);

/** Pune forma nouă peste un panou care există. Dacă Discord nu vrea, îl înlocuiește cu unul nou în același canal. */
export async function editPanel(message: Message, payload: PanelPayload): Promise<string> {
  try {
    await message.edit(asEdit(payload));
    return message.id;
  } catch (error) {
    const { channel } = message;
    if (!refusesNewForm(error, message) || !channel || !("send" in channel)) throw error;
    const sent = await channel.send(payload);
    await message.delete().catch(() => undefined);
    return sent.id;
  }
}
