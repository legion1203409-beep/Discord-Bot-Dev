/**
 * Mesajele pe care botul le ține postate pe server (panouri, regulament, hartă):
 * care sunt și cum primesc textele și pozele salvate acum. Doar schimbă mesaje
 * care există; pe cele șterse sau mutate le postezi din pagina lor.
 */
import type { Client, Guild } from "discord.js";
import { logger } from "../lib/logger";
import { getConfigCached } from "./config-cache";
import { loadDailyXpConfig } from "./daily-xp";
import { publishDailyXpPanel } from "./daily-xp-panel";
import { loadInviteTrackingConfig, loadVerificationConfig } from "./db";
import { KeptPanelError, loadKept, publishKept, type KeptKind } from "./kept-panels";
import { MapPostError, postMap, postedMap } from "./kingdom-map";
import { MAIN_GUILD_ID } from "./license-core";
import { postedAlliances, updateAlliances } from "./posted-alliances";
import { loadRecruitmentPanel, publishRecruitmentPanel } from "./recruitment-panel";
import { RulebookError, loadRulebook, publishRulebook } from "./rulebook";
import { staffBoard } from "./staff-board";
import { findSuggestionsIntro, updateSuggestionsIntro } from "./suggestions";
import { loadSupportTicketsConfig, panelGroups, publishSupportTicketPanels, saveSupportTicketsConfig } from "./support-tickets";
import { ticketLobbies, updateTicketLobbies } from "./ticket-ui";
import { normalizeVerificationConfig, publishVerificationPanel } from "./verification";

/** `message` se arată omului așa cum e. */
export class PostedError extends Error {
  constructor(readonly status: number, message: string) { super(message); }
}

type Place = { channelId: string; messageId: string };
type Item = {
  id: string; title: string;
  /** Pagina din panou de unde se schimbă textul. */
  href: string;
  /** Harta e doar a proprietarului. */
  ownerOnly?: true;
  /** Mesajele știute; gol = nu e postat sau e oprit. */
  places: (guild: Guild) => Promise<Place[]>;
  /** Întoarce de unde continuă, dacă n-a terminat dintr-o dată. */
  update: (client: Client, guild: Guild, after: string) => Promise<string | null | void>;
  /** Își caută singur mesajele. */
  finds?: true;
};
const at = (on: boolean, channelId: string | null | undefined, messageId: string | null | undefined): Place[] => (on && channelId && messageId ? [{ channelId, messageId }] : []);
const need = (result: { ok: true } | { ok: false; error: string }) => { if (!result.ok) throw new PostedError(400, result.error); };

const kept = (id: KeptKind, title: string, href: string, channelOf: (config: Awaited<ReturnType<typeof getConfigCached>>) => string | null): Item => ({
  id, title, href,
  places: async (guild) => { const place = await loadKept(guild.id, id); return place && channelOf(await getConfigCached(guild.id)) === place.channelId ? [place] : []; },
  update: async (_client, guild) => { await publishKept(guild, id, await getConfigCached(guild.id)); },
});

const ITEMS: readonly Item[] = [
  {
    id: "rulebook", title: "Regulamentul", href: "/regulament",
    places: async (guild) => {
      const { posted, channelId } = await loadRulebook(guild.id);
      return (posted?.messageIds ?? []).map((messageId) => ({ channelId: channelId || posted!.channelId, messageId }));
    },
    update: async (client, guild) => { await publishRulebook(client, guild.id); },
  },
  {
    id: "verification", title: "Panoul de verificare", href: "/verificare",
    places: async (guild) => { const c = normalizeVerificationConfig(await loadVerificationConfig(guild.id)); return at(c.enabled, c.channelId, c.panelMessageId); },
    update: async (client, guild) => { await publishVerificationPanel(client, guild.id, normalizeVerificationConfig(await loadVerificationConfig(guild.id)), true); },
  },
  {
    id: "tickets", title: "Panourile de tichete", href: "/tichete/bot",
    places: async (guild) => {
      const config = await loadSupportTicketsConfig(guild.id);
      if (!config.enabled || (!config.panelMessageId && !config.extraPanels.length)) return [];
      // Un panou încă nepublicat rămâne cu mesajul gol, ca actualizarea să nu-l posteze ea.
      return panelGroups(config).map((group) => ({ channelId: group.channelId, messageId: group.own ? config.extraPanels.find((panel) => panel.channelId === group.channelId)?.messageId ?? "" : config.panelMessageId }));
    },
    update: async (client, guild) => {
      const config = await loadSupportTicketsConfig(guild.id), { error, ...panels } = await publishSupportTicketPanels(client, guild.id, config);
      await saveSupportTicketsConfig(guild.id, { ...config, ...panels });
      if (error) throw new PostedError(400, error);
    },
  },
  {
    id: "forms", title: "Formularele de tichete", href: "/tichete/aplicatii", finds: true,
    places: async (guild) => ticketLobbies(guild).map(({ id }) => ({ channelId: id, messageId: "" })),
    update: async (_client, guild) => {
      const { updated, missing, failed } = await updateTicketLobbies(guild);
      if (failed) throw new PostedError(502, "Discord nu a lăsat botul să schimbe toate panourile. Verifică dacă are voie să scrie și să pună poze în canalele lor.");
      if (!updated && missing) throw new PostedError(404, "Nu găsesc panourile în canalele lor.");
    },
  },
  {
    id: "alliances", title: "Anunțurile alianțelor", href: "/config/mesaje/alianta", finds: true,
    places: async (guild) => (await postedAlliances(guild)).map(({ state }) => ({ channelId: state.alliancePublicChannelId, messageId: state.alliancePublicMessageId })),
    update: async (client, guild, after) => {
      const { next, failed } = await updateAlliances(client, guild, after);
      if (failed) throw new PostedError(502, "Discord nu a lăsat botul să schimbe toate anunțurile. Verifică ce drepturi are pe canalul alianțelor.");
      return next;
    },
  },
  {
    id: "suggestions", title: "Cutia cu sugestii", href: "/sugestii", finds: true,
    places: async (guild) => { const found = await findSuggestionsIntro(guild, (await getConfigCached(guild.id)).suggestions); return found ? [{ channelId: found.channelId, messageId: found.id }] : []; },
    update: async (_client, guild) => { if (!await updateSuggestionsIntro(guild, (await getConfigCached(guild.id)).suggestions)) throw new PostedError(404, "Nu mai găsesc mesajul cu butonul în canalul de sugestii."); },
  },
  {
    id: "staff-board", title: "Staff Hall", href: "/staff",
    places: async (guild) => { const c = await staffBoard.getConfig(guild.id); return at(c.enabled, c.channelId, c.messageId); },
    update: async (_client, guild) => need(await staffBoard.update(guild.id, { force: true })),
  },
  {
    id: "daily-xp", title: "Panoul Daily XP", href: "/ranguri-activitate",
    places: async (guild) => { const c = await loadDailyXpConfig(guild.id); return at(true, c.channelId, c.messageId); },
    update: async (client, guild) => need(await publishDailyXpPanel(client, guild.id)),
  },
  {
    id: "recruitment", title: "Panoul de recrutare", href: "/control/recrutare",
    places: async (guild) => {
      const [panel, tracking] = await Promise.all([loadRecruitmentPanel(guild.id), loadInviteTrackingConfig(guild.id)]);
      return at(tracking.recruitment.enabled, panel.channelId, panel.messageId);
    },
    update: async (client, guild) => need(await publishRecruitmentPanel(client, guild.id, (await loadInviteTrackingConfig(guild.id)).recruitment)),
  },
  kept("voice-panel", "Panoul „Creează voice”", "/camere", (c) => (c.voiceRooms.enabled ? c.voiceRooms.panelChannelId : null)),
  kept("staff-guide", "Ghidul staff-ului", "/ghid-staff", (c) => c.staffGuide.channelId),
  {
    id: "map", title: "Harta Regatului", href: "/harta", ownerOnly: true,
    places: async (guild) => { const known = await postedMap(guild.id); return known ? [known] : []; },
    update: async (client, guild) => { await postMap(client, guild.id, (await postedMap(guild.id))!.channelId); },
  },
];

const mine = (guildId: string, owner: boolean) => ITEMS.filter((item) => !item.ownerOnly || (owner && guildId === MAIN_GUILD_ID));

/** Ce e postat acum, fără să întrebe Discord. O parte care nu se poate citi nu le ascunde pe celelalte. */
export async function listPosted(guild: Guild, owner: boolean): Promise<Array<{ id: string; title: string; href: string }>> {
  const found = await Promise.all(mine(guild.id, owner).map(async (item) => {
    const places = await item.places(guild).catch((err: unknown) => { logger.warn({ err, guildId: guild.id, item: item.id }, "Posted message could not be read"); return []; });
    return places.length ? [{ id: item.id, title: item.title, href: item.href }] : [];
  }));
  return found.flat();
}

/** Unde ar trebui să fie fiecare panou; cele care își caută singure mesajele nu intră. */
export async function postedPlaces(guild: Guild, owner: boolean): Promise<Array<Place & { id: string; title: string; href: string }>> {
  const found = await Promise.all(mine(guild.id, owner).filter((item) => !item.finds).map(async (item) => {
    const places = await item.places(guild).catch(() => []);
    return places.filter(({ channelId }) => channelId).map((place) => ({ ...place, id: item.id, title: item.title, href: item.href }));
  }));
  return found.flat();
}

/** Publicarea obișnuită: ce lipsește se postează din nou, restul se actualizează. */
export async function repostMissing(client: Client, guild: Guild, id: string): Promise<void> {
  const item = mine(guild.id, true).find((entry) => entry.id === id && !entry.finds);
  if (!item) throw new PostedError(404, "Mesajul ăsta nu există.");
  await item.update(client, guild, "");
}

/** Fiecare mesaj trebuie să mai fie la locul lui; altfel publicarea ar posta altul. */
async function stillThere(guild: Guild, places: Place[]): Promise<boolean> {
  const found = await Promise.all(places.map(async ({ channelId, messageId }) => {
    if (!messageId) return false;
    const channel = await guild.channels.fetch(channelId).catch(() => null);
    if (!channel?.isTextBased() || !("messages" in channel)) return false;
    try { return Boolean(await channel.messages.fetch({ message: messageId, force: true })); }
    catch (error) {
      if ((error as { code?: unknown }).code === 10008) return false;
      throw new PostedError(502, "Botul nu poate citi mesajul. Verifică dacă vede canalul și istoricul lui.");
    }
  }));
  return found.every(Boolean);
}

export async function updatePosted(client: Client, guild: Guild, id: string, owner: boolean, after = ""): Promise<{ next: string | null }> {
  const item = mine(guild.id, owner).find((entry) => entry.id === id);
  if (!item) throw new PostedError(404, "Mesajul ăsta nu există. Reîncarcă pagina.");
  const places = await item.places(guild);
  if (!places.length) throw new PostedError(409, "Nu mai e postat. Reîncarcă pagina.");
  if (!item.finds && !(await stillThere(guild, places))) throw new PostedError(409, "Un mesaj a fost șters, mutat sau încă nepublicat. Publică-l din pagina lui.");
  try { return { next: await item.update(client, guild, after) || null }; } catch (error) {
    if (error instanceof PostedError) throw error;
    if (error instanceof RulebookError || error instanceof MapPostError || error instanceof KeptPanelError) throw new PostedError(error.status, error.message);
    logger.warn({ err: error, guildId: guild.id, item: id }, "Posted message could not be updated");
    throw new PostedError(502, "Discord nu a lăsat botul să schimbe mesajul. Verifică ce drepturi are pe canal.");
  }
}
