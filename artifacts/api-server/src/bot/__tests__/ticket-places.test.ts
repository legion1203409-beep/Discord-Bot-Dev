import { ChannelType, Collection, PermissionFlagsBits as P, PermissionsBitField } from "discord.js";
import { describe, expect, it, vi } from "vitest";
import { createTicketPlace, normalizeSupportTicketsConfig, panelGroups } from "../support-tickets";

const G = "883000000000000001", BOT = "883000000000000002", STAFF = "883000000000000003", RAPORT = "883000000000000004", PANEL = "883000000000000010", MEMBER = "883000000000000005";
const config = normalizeSupportTicketsConfig({
  enabled: true, panelChannelId: PANEL, staffRoleIds: [STAFF],
  categories: [{ id: "ajutor", label: "Ajutor", emoji: "🙋" }, { id: "raport", label: "Raport", emoji: "🚨", staffRoleIds: [RAPORT] }],
});
const bits = (...list: bigint[]) => new PermissionsBitField(list);

function guild() {
  const main = { id: PANEL, name: "cere-ajutor", type: ChannelType.GuildText, parentId: "77", permissionOverwrites: { cache: new Collection<string, any>([
    [G, { id: G, type: 0, allow: bits(), deny: bits(P.ViewChannel) }],
    [MEMBER, { id: MEMBER, type: 0, allow: bits(P.ViewChannel, P.SendMessages, P.ManageMessages), deny: bits() }],
  ]) } };
  const cache = new Collection<string, any>([[PANEL, main]]);
  const create = vi.fn(async (options: any) => { const made = { id: `9${cache.size}`, ...options }; cache.set(made.id, made); return made; });
  return { create, guild: { id: G, client: { user: { id: BOT } }, roles: { everyone: { id: G }, cache: new Collection([[STAFF, {}], [RAPORT, {}]]) }, channels: { cache, create } } as any };
}

describe("locuri noi pentru tichete", () => {
  it("face o categorie privată, văzută doar de staff-ul acelui tichet", async () => {
    const { guild: server, create } = guild();
    const made = await createTicketPlace(server, config, "category", { id: "raport", label: "Raport", emoji: "🚨" });
    expect(made).toMatchObject({ name: "🚨 Raport", type: ChannelType.GuildCategory, created: true });
    const rules = create.mock.calls[0]![0].permissionOverwrites;
    expect(rules.find((rule: any) => rule.id === G).deny).toContain(P.ViewChannel);
    expect(rules.map((rule: any) => rule.id)).toEqual([G, BOT, RAPORT]);
  });
  it("canalul nou se vede ca panoul mare, dar membrii nu pot scrie", async () => {
    const { guild: server, create } = guild();
    await createTicketPlace(server, config, "channel", { id: "ajutor", label: "Ajutor general", emoji: "🙋" });
    const options = create.mock.calls[0]![0];
    expect(options).toMatchObject({ name: "🙋・ajutor-general", parent: "77" });
    const of = (id: string) => options.permissionOverwrites.find((rule: any) => rule.id === id);
    expect(of(G).deny).toEqual([P.SendMessages, P.ViewChannel]);
    expect(of(MEMBER).allow).toEqual([P.ViewChannel]);
  });
  it("apăsat de două ori nu face două", async () => {
    const { guild: server, create } = guild();
    const want = { id: "raport", label: "Raport", emoji: "🚨" };
    const first = await createTicketPlace(server, config, "category", want);
    expect(await createTicketPlace(server, config, "category", want)).toEqual({ ...first, created: false });
    expect(create).toHaveBeenCalledTimes(1);
  });
  it("tichetele cu același canal stau pe același panou", () => {
    const split = { ...config, categories: config.categories.map((category) => ({ ...category, panelChannelId: category.id === "raport" ? "883000000000000011" : PANEL })) };
    expect(panelGroups(split).map((group) => [group.channelId, group.own, group.categories.length])).toEqual([[PANEL, false, 1], ["883000000000000011", true, 1]]);
  });
  it("jurnalul îl vede doar staff-ul", async () => {
    const { guild: server, create } = guild();
    const made = await createTicketPlace(server, config, "log", { id: "jurnal", label: "Jurnal", emoji: "📜" });
    expect(made.name).toBe("📜・jurnal-tichete");
    const rules = create.mock.calls[0]![0].permissionOverwrites;
    expect(rules[0]).toEqual({ id: G, deny: [P.ViewChannel] });
    expect(rules.map((rule: any) => rule.id)).toEqual([G, BOT, STAFF]);
  });
  it("fără panou mare, canalele cu butoane stau într-o singură categorie nouă", async () => {
    const { guild: server, create } = guild();
    const bare = { ...config, panelChannelId: "" };
    await createTicketPlace(server, bare, "channel", { id: "ajutor", label: "Ajutor", emoji: "🙋" });
    await createTicketPlace(server, bare, "channel", { id: "raport", label: "Raport", emoji: "🚨" });
    expect(create.mock.calls.map(([options]) => options.name)).toEqual(["🎫 Tichete", "🙋・ajutor", "🚨・raport"]);
    expect(create.mock.calls[2]![0].parent).toBe(create.mock.calls[1]![0].parent);
  });
});
