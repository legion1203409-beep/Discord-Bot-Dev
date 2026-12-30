import { ChannelType, OverwriteType, PermissionFlagsBits as P, PermissionsBitField } from "discord.js";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ModerationConfigSchema } from "../../moderation/config";

const G = "900000000000000001", HUB = "900000000000000002", LFG = "900000000000000003", ME = "900000000000000009";
const ANA = "900000000000000011", BOB = "900000000000000012", MOD = "900000000000000013", NEW = "900000000000000014";
const VERIFIED = "900000000000000021", STAFF = "900000000000000022";
const config = ModerationConfigSchema.parse({ voiceRooms: { enabled: true, hubChannelId: HUB, lfgChannelId: LFG, cooldownSeconds: 0 }, autoMod: { forbiddenWords: ["bubulina"] } });
vi.mock("../config-cache", () => ({ getConfigCached: vi.fn(async () => config) }));
vi.mock("../ticket-config", () => ({ getTicketConfig: () => ({ staffReviewRoleId: "900000000000000022" }) }));
vi.mock("../member-analysis", () => ({ canAnalyzeMembers: () => false }));
const prefs = new Map<string, Record<string, unknown>>();
const saved = new Map<string, unknown>();
vi.mock("../voice-rooms-store", () => ({
  loadPrefs: vi.fn(async (_g: string, u: string) => prefs.get(u) ? { name: null, userLimit: null, locked: false, hidden: false, friends: [], blocked: [], ...prefs.get(u) } : null),
  savePrefs: vi.fn(async (_g: string, u: string, change: object) => { prefs.set(u, { ...prefs.get(u), ...change }); }),
  saveRoom: vi.fn(async (room: { channelId: string }) => { saved.set(room.channelId, structuredClone(room)); }),
  deleteRoom: vi.fn(async (id: string) => { saved.delete(id); }),
  loadRooms: vi.fn(async () => []),
}));
import { __voiceRooms, handleRoomInteraction, isVoiceRoom, onVoiceRoomState, publicRooms, renameWait, roomOverwrites, sweepVoiceRooms, textProblem } from "../voice-rooms";

/* Un server mic, cu permisiunile calculate ca pe Discord. */
class Coll<V> extends Map<string, V> {
  filter(test: (value: V) => boolean) { const out = new Coll<V>(); for (const [k, v] of this) if (test(v)) out.set(k, v); return out; }
  map<T>(fn: (value: V) => T) { return [...this.values()].map(fn); }
}
type Ow = { id: string; type: number; allow: bigint; deny: bigint };
let guild: any; let next = 0; let moveFails = false;
const roleBits: Record<string, bigint> = { [G]: P.ViewChannel | P.Connect | P.Speak, [VERIFIED]: 0n, [STAFF]: P.ModerateMembers };
const permsIn = (channel: any, member: any) => {
  const ows: Ow[] = channel.ows; let bits = [G, ...member.roleIds].reduce((sum: bigint, id: string) => sum | roleBits[id]!, 0n);
  const use = (allow: bigint, deny: bigint) => { bits = (bits & ~deny) | allow; };
  const every = ows.find((o) => o.id === G); if (every) use(every.allow, every.deny);
  const mine = ows.filter((o) => member.roleIds.includes(o.id)); use(mine.reduce((s, o) => s | o.allow, 0n), mine.reduce((s, o) => s | o.deny, 0n));
  const self = ows.find((o) => o.id === member.id); if (self) use(self.allow, self.deny);
  return new PermissionsBitField(bits);
};
const canJoin = (channel: any, id: string) => permsIn(channel, guild.members.cache.get(id)).has([P.ViewChannel, P.Connect]);
function voiceChannel(id: string, name: string, ows: Ow[], userLimit = 0): any {
  const channel: any = {
    id, name, type: ChannelType.GuildVoice, parentId: "p", ows, userLimit, guild,
    isVoiceBased: () => true, isTextBased: () => true, permissionsFor: (member: any) => permsIn(channel, member),
    get members() { return new Coll([...guild.members.cache].filter(([key]: any) => guild.voiceStates.cache.get(key)?.channelId === id) as any); },
    permissionOverwrites: {
      get cache() { return new Coll(channel.ows.map((o: Ow) => [o.id, { ...o, allow: { bitfield: o.allow }, deny: { bitfield: o.deny } }]) as any); },
      set: vi.fn(async (list: Ow[]) => { channel.ows = list; }),
    },
    send: vi.fn(async () => ({ id: `m${++next}`, delete: vi.fn(async () => undefined) })), messages: { edit: vi.fn(async () => undefined), delete: vi.fn(async () => undefined) },
    setName: vi.fn(async (value: string) => { channel.name = value; }), setUserLimit: vi.fn(async (value: number) => { channel.userLimit = value; }),
    delete: vi.fn(async () => { guild.channels.cache.delete(id); }), createInvite: vi.fn(async () => ({ url: `https://discord.gg/${id}` })),
  };
  return channel;
}
async function go(id: string, to: string | null) {
  const old = guild.voiceStates.cache.get(id)?.channelId ?? null;
  const member = guild.members.cache.get(id);
  if (to) guild.voiceStates.cache.set(id, { channelId: to, member }); else guild.voiceStates.cache.delete(id);
  await onVoiceRoomState({ channelId: old, guild } as never, { channelId: to, member, guild } as never);
}
const room = () => [...__voiceRooms.rooms.values()][0]!;
const roomChannel = () => guild.channels.cache.get(room().channelId);
async function press(user: string, kind: "button" | "pick" | "modal", customId: string, data: { values?: string[]; fields?: Record<string, string>; channelId?: string } = {}) {
  let text = "";
  const said = vi.fn(async (value: any) => { text = value.content ?? ""; });
  const it: any = {
    customId, guild, channelId: data.channelId ?? room()?.channelId, user: { id: user, tag: user }, values: data.values,
    isButton: () => kind === "button", isUserSelectMenu: () => kind === "pick", isModalSubmit: () => kind === "modal",
    fields: { getTextInputValue: (id: string) => data.fields?.[id] ?? "" }, showModal: vi.fn(), reply: said, editReply: said,
    deferReply: vi.fn(async () => { it.deferred = true; }), deferUpdate: vi.fn(async () => { it.deferred = true; }),
  };
  await handleRoomInteraction(it);
  return { text, it };
}

beforeEach(() => {
  for (const item of Object.values(__voiceRooms)) item.clear();
  prefs.clear(); saved.clear(); next = 0; moveFails = false; config.voiceRooms.maxRooms = 25;
  guild = { id: G, ownerId: "1", available: true, client: { user: { id: ME } }, voiceStates: { cache: new Coll() }, members: { cache: new Coll() }, channels: { cache: new Coll() } };
  const role = (id: string) => ({ id, managed: false, permissions: new PermissionsBitField(roleBits[id]!) });
  guild.roles = { cache: new Coll([G, VERIFIED, STAFF].map((id) => [id, role(id)]) as any) };
  for (const [id, name, roleIds] of [[ANA, "Ana", [VERIFIED]], [BOB, "Bob", [VERIFIED]], [MOD, "Mod", [VERIFIED, STAFF]], [NEW, "Nou", []]] as const) {
    const member: any = { id, displayName: name, user: { bot: false, tag: name }, roleIds, guild, permissions: new PermissionsBitField(([...roleIds] as string[]).reduce((s: bigint, r) => s | roleBits[r]!, 0n)) };
    member.voice = { get channelId() { return guild.voiceStates.cache.get(id)?.channelId ?? null; }, setChannel: vi.fn(async (to: any) => { if (moveFails) throw new Error("gone"); await go(id, typeof to === "string" ? to : to.id); }), disconnect: vi.fn(async () => go(id, null)) };
    guild.members.cache.set(id, member);
  }
  guild.members.fetch = async (id: string) => guild.members.cache.get(id);
  guild.members.me = { id: ME, roleIds: [], permissions: new PermissionsBitField(P.Administrator) };
  guild.channels.fetch = async () => null;
  guild.channels.create = vi.fn(async (o: any) => { const made = voiceChannel(`90000000000000010${++next}`, o.name, o.permissionOverwrites, o.userLimit); guild.channels.cache.set(made.id, made); return made; });
  // Doar verificații văd canalul, iar pe el nu se vorbește.
  guild.channels.cache.set(HUB, voiceChannel(HUB, "hub", [
    { id: G, type: OverwriteType.Role, allow: 0n, deny: P.ViewChannel | P.Speak }, { id: VERIFIED, type: OverwriteType.Role, allow: P.ViewChannel | P.Connect, deny: 0n },
  ]));
  guild.channels.cache.set(LFG, voiceChannel(LFG, "lfg", []));
});

describe("camera ta", () => {
  it("se face, te mută în ea și dispare când pleci", async () => {
    await go(ANA, HUB);
    const channel = roomChannel();
    expect(channel.name).toBe("🔊 Camera lui Ana");
    expect(guild.voiceStates.cache.get(ANA).channelId).toBe(channel.id);
    expect(canJoin(channel, BOB)).toBe(true);
    expect(canJoin(channel, NEW)).toBe(false);
    expect(permsIn(channel, guild.members.cache.get(BOB)).has(P.Speak)).toBe(true);
    await go(ANA, null);
    expect(channel.delete).toHaveBeenCalledTimes(1);
    expect(saved.size).toBe(0);
    expect(isVoiceRoom(channel.id)).toBe(true); // jurnalul încă o recunoaște
  });

  it("butonul o face și fără canalul vocal: te mută sau te așteaptă câteva minute", async () => {
    const PANEL = "900000000000000005";
    config.voiceRooms.hubChannelId = null; config.voiceRooms.panelChannelId = PANEL;
    try {
      // Pe canalul cu butonul nu scrie nimeni, iar neverificații nu îl văd.
      const panel = voiceChannel(PANEL, "creează-voice", [
        { id: G, type: OverwriteType.Role, allow: 0n, deny: P.ViewChannel | P.SendMessages }, { id: VERIFIED, type: OverwriteType.Role, allow: P.ViewChannel, deny: P.SendMessages },
      ]);
      panel.type = ChannelType.GuildText;
      guild.channels.cache.set(PANEL, panel);

      expect((await press(NEW, "button", "room_make")).text).toContain("Nu ai voie");
      const said = (await press(ANA, "button", "room_make")).text;
      expect(said).toContain("Intră în **3 minute**");
      expect(said).toContain("https://discord.gg/");
      const channel = roomChannel();
      expect(canJoin(channel, BOB)).toBe(true);
      expect(canJoin(channel, NEW)).toBe(false);
      expect(channel.ows.find((o: Ow) => o.id === VERIFIED).deny & P.SendMessages).toBe(0n);
      // Goală, dar încă așteptată; încă o apăsare dă aceeași cameră.
      await sweepVoiceRooms({ guilds: { cache: new Map([[G, guild]]) } } as never);
      expect(guild.channels.cache.has(channel.id)).toBe(true);
      expect((await press(ANA, "button", "room_make")).text).toContain(channel.id);
      expect(__voiceRooms.rooms.size).toBe(1);
      __voiceRooms.waiting.set(channel.id, Date.now() - 1);
      await sweepVoiceRooms({ guilds: { cache: new Map([[G, guild]]) } } as never);
      expect(guild.channels.cache.has(channel.id)).toBe(false);

      // Cine e deja pe voce e mutat direct, iar camera dispare când pleacă.
      await go(BOB, LFG);
      expect((await press(BOB, "button", "room_make")).text).toContain("Te-am mutat");
      expect(guild.voiceStates.cache.get(BOB).channelId).toBe(room().channelId);
      expect((await press(ANA, "button", "room_list")).text).toContain(room().channelId);
      await go(BOB, null);
      expect(__voiceRooms.rooms.size).toBe(0);
    } finally { config.voiceRooms.hubChannelId = HUB; config.voiceRooms.panelChannelId = null; }
  });

  it("nu rămâne goală dacă omul pleacă înainte și nu atinge alte canale", async () => {
    moveFails = true;
    await go(ANA, HUB);
    expect(__voiceRooms.rooms.size).toBe(0);
    expect(guild.channels.cache.size).toBe(2);
    await go(BOB, LFG); await go(BOB, null);
    expect(guild.channels.cache.has(LFG)).toBe(true);
  });

  it("la verificare nu șterge camera în care e cineva necunoscut încă botului", async () => {
    await go(ANA, HUB);
    guild.members.cache.delete(ANA);
    guild.voiceStates.cache.set(ANA, { channelId: room().channelId, member: null });
    await sweepVoiceRooms({ guilds: { cache: new Map([[G, guild]]) } } as never);
    expect(__voiceRooms.rooms.size).toBe(1);
  });

  it("oprește la numărul maxim de camere", async () => {
    config.voiceRooms.maxRooms = 1;
    await go(ANA, HUB); await go(BOB, HUB);
    expect(__voiceRooms.rooms.size).toBe(1);
    expect(guild.channels.cache.get(HUB).send).toHaveBeenCalled();
  });

  it("încuiată: intră staff-ul și invitații, nu și restul; data viitoare e la fel", async () => {
    await go(ANA, HUB);
    await press(ANA, "button", "room_lock");
    expect(canJoin(roomChannel(), BOB)).toBe(false);
    expect(canJoin(roomChannel(), MOD)).toBe(true);
    await press(ANA, "pick", "room_invite", { values: [BOB] });
    expect(canJoin(roomChannel(), BOB)).toBe(true);
    const refused = await press(ANA, "pick", "room_invite", { values: [NEW] });
    expect(refused.text).toContain("nu pot intra");
    expect(canJoin(roomChannel(), NEW)).toBe(false);
    await press(ANA, "modal", "room_name", { fields: { value: "La Ana" } });
    await press(ANA, "modal", "room_limit", { fields: { value: "4" } });
    await go(ANA, null); await go(ANA, HUB);
    const again = roomChannel();
    expect([again.name, again.userLimit, room().locked]).toEqual(["La Ana", 4, true]);
    expect(canJoin(again, BOB)).toBe(true);
  });

  it("dă afară și ține afară, dar nu pe staff; străinii nu pot schimba nimic", async () => {
    await go(ANA, HUB); await go(BOB, room().channelId); await go(MOD, room().channelId);
    expect((await press(BOB, "button", "room_lock")).text).toContain("Doar");
    expect((await press(ANA, "pick", "room_kick", { values: [MOD] })).text).toContain("Nu îi poți");
    await press(ANA, "pick", "room_kick", { values: [BOB] });
    expect(guild.voiceStates.cache.has(BOB)).toBe(false);
    expect(canJoin(roomChannel(), BOB)).toBe(false);
    expect(prefs.get(ANA)!.blocked).toEqual([BOB]);
  });

  it("camera se preia doar după ce pleacă stăpânul, și se poate da", async () => {
    await go(ANA, HUB); await go(BOB, room().channelId);
    expect((await press(BOB, "button", "room_claim")).text).toContain("încă aici");
    await go(ANA, null);
    await press(BOB, "button", "room_claim");
    expect(room().ownerId).toBe(BOB);
    await go(ANA, room().channelId);
    await press(BOB, "pick", "room_give", { values: [ANA] });
    expect(room().ownerId).toBe(ANA);
  });

  it("dacă permisiunile nu se pot schimba, starea rămâne cea veche", async () => {
    await go(ANA, HUB);
    roomChannel().permissionOverwrites.set.mockRejectedValueOnce(new Error("50013"));
    expect((await press(ANA, "button", "room_lock")).text).toContain("Nu a mers");
    expect(room().locked).toBe(false);
  });

  it("anunțul lasă jucătorul într-o cameră încuiată și dispare când e plină", async () => {
    await go(ANA, HUB); await press(ANA, "button", "room_lock");
    const answer = await press(ANA, "modal", "room_lfg", { fields: { game: "CS2", need: "1", details: "" } });
    expect(answer.text).toContain(`<#${LFG}>`);
    const lfg = guild.channels.cache.get(LFG);
    expect(lfg.send.mock.calls[0][0].embeds[0].toJSON().description).toContain("1/2");
    expect((await press(NEW, "button", `room_join_${room().channelId}`)).text).toContain("Nu poți");
    vi.useFakeTimers();
    await press(BOB, "button", `room_join_${room().channelId}`);
    expect(canJoin(roomChannel(), BOB)).toBe(true);
    await go(BOB, room().channelId);
    await vi.advanceTimersByTimeAsync(3_100);
    vi.useRealTimers();
    expect(lfg.messages.delete).toHaveBeenCalledTimes(1);
    expect(room().lfg).toBeNull();
  });

  it("pe site: camerele, jocul și câți lipsesc, dar nu cele ascunse", async () => {
    await go(ANA, HUB);
    await press(ANA, "modal", "room_lfg", { fields: { game: "CS2", need: "3", details: "" } });
    expect(publicRooms(guild)).toEqual([{ id: room().channelId, name: "🔊 Camera lui Ana", people: 1, limit: 0, locked: false, game: "CS2", missing: 3, url: `https://discord.com/channels/${G}/${room().channelId}` }]);
    await press(ANA, "button", "room_hide");
    expect(publicRooms(guild)).toEqual([]);
  });

  it("filtrează textele și respectă limita Discord la nume", () => {
    expect(textProblem("Meci de seară", [])).toBeNull();
    for (const bad of ["", "discord.gg/abc", "hai @everyone", "muie la toti", "bubulina"]) expect(textProblem(bad, ["bubulina"])).toBeTruthy();
    __voiceRooms.renames.set("c", [0, 60_000]);
    expect(renameWait("c", 120_000)).toBe(8);
    expect(renameWait("c", 11 * 60_000)).toBe(0);
  });

  it("nu cere drepturi pe care botul nu le are", () => {
    const own = P.ViewChannel | P.Connect | P.ManageChannels;
    const out = roomOverwrites([], { ownerId: ANA, botId: ME, everyoneId: G, staffRoleIds: [], locked: false, hidden: false, guests: [], blocked: [], botPermissions: own });
    for (const item of out) expect(BigInt(item.allow as bigint) & ~own).toBe(0n);
  });
});
