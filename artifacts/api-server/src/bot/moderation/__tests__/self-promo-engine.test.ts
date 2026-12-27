import { ChannelType, PermissionsBitField } from "discord.js";
import { pool } from "@workspace/db";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { ModerationConfigSchema } from "../../../moderation/config";
import { moderationStore } from "../../../moderation/store";

vi.mock("../self-promo", () => ({ detectSelfPromo: vi.fn(async () => ({ kind: "promo", detail: "Autopromovare: cheamă membrii pe alt server sau canal" })) }));
import { attachModeration, handleModerationMessage } from "../engine";

const G = "770000000000000001", USER = "770000000000000002", BOT = "770000000000000003", CHAN = "770000000000000004", LOG = "770000000000000005", FREE = "770000000000000006";
const TEXT = "cine ar dori sa intre intr un servar de discord?";

beforeAll(async () => {
  const config = ModerationConfigSchema.parse({ autoMod: { enabled: true, logChannelId: LOG, promoFilter: { enabled: true, allowedChannelIds: [FREE] } } });
  await moderationStore.putConfig(G, config, "test", (await moderationStore.getConfig(G)).version);
});
afterAll(async () => {
  const { rows } = await pool.query<{ table_name: string }>("SELECT table_name FROM information_schema.columns WHERE table_schema = 'public' AND column_name = 'guild_id' AND table_name LIKE 'moderation_%'");
  for (const row of rows) await pool.query(`DELETE FROM ${row.table_name} WHERE guild_id = $1`, [G]).catch(() => undefined);
});

function setup(channelId: string, id: string) {
  const deleted = vi.fn(async () => undefined); const logged = vi.fn(async (_: unknown) => ({ id: "1" })); const dm = vi.fn(async (_: unknown) => ({ id: "2" }));
  const perms = new PermissionsBitField(PermissionsBitField.All);
  const person = (memberId: string, position: number, bot: boolean) => ({
    id: memberId, user: { id: memberId, bot, tag: memberId, username: memberId, send: dm, displayAvatarURL: () => "https://cdn.discordapp.com/a.png" }, displayName: memberId, send: dm,
    roles: { cache: null as any, highest: { position, comparePositionTo: (o: { position: number }) => position - o.position } },
    permissions: perms, permissionsIn: () => perms, moderatable: true, kickable: true, bannable: true, manageable: true, displayAvatarURL: () => "https://cdn.discordapp.com/a.png",
  });
  const people = new Map([[USER, person(USER, 1, false)], [BOT, person(BOT, 9, true)]]);
  for (const item of people.values()) Object.assign(item.roles, { guild: { ownerId: "1" }, cache: Object.assign(new Map(), { some: () => false, map: () => [] }) });
  const channels: any = new Map();
  const guild: any = { id: G, name: "Regatul", ownerId: "1", members: { cache: people, fetch: async (x: any) => people.get(typeof x === "string" ? x : x.user), me: people.get(BOT) }, channels: { cache: channels, fetch: async (x: string) => channels.get(x) ?? null }, iconURL: () => null };
  const channel = (cid: string, send: unknown) => ({ id: cid, name: cid, guild, guildId: G, type: ChannelType.GuildText, parentId: null, isThread: () => false, isTextBased: () => true, isSendable: () => true, permissionsFor: () => perms, send, messages: { delete: deleted, fetch: async () => ({ id, delete: deleted, author: { id: USER } }) } });
  channels.set(channelId, channel(channelId, vi.fn(async () => ({ id: "9" })))); channels.set(LOG, channel(LOG, logged));
  const client: any = { user: { id: BOT }, on: vi.fn(), once: vi.fn(), isReady: () => true, guilds: { cache: new Map([[G, guild]]), fetch: async () => guild }, users: { fetch: async () => people.get(USER)!.user }, channels: { fetch: async (x: string) => channels.get(x) } };
  guild.client = client;
  attachModeration(client);
  const message: any = { id, guild, guildId: G, channelId, channel: channels.get(channelId), author: people.get(USER)!.user, member: people.get(USER), content: TEXT, embeds: [], attachments: new Map(), delete: deleted };
  return { client, message, deleted, logged };
}

it("șterge, avertizează și păstrează mesajul în jurnal și în caz", async () => {
  const { client, message, deleted, logged } = setup(CHAN, "770000000000000101");
  expect(await handleModerationMessage(client, message)).toBe(true);
  expect(deleted).toHaveBeenCalled();
  expect(JSON.stringify(logged.mock.calls)).toContain("servar de discord");
  const { rows } = await pool.query("SELECT * FROM moderation_cases WHERE guild_id = $1", [G]);
  const text = JSON.stringify(rows);
  expect(text).toContain("warn");
  expect(text).toContain(`Mesajul: ${TEXT}`);
});

it("nu atinge canalul unde reclama e permisă", async () => {
  const { client, message, deleted } = setup(FREE, "770000000000000102");
  expect(await handleModerationMessage(client, message)).toBe(false);
  expect(deleted).not.toHaveBeenCalled();
});
