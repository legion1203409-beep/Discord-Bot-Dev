/**
 * Interogările din store.ts, pe un Postgres adevărat. Rulează doar când
 * PROMO_TEST_DATABASE_URL arată spre o bază goală de încercare; altfel sunt
 * sărite (restul testelor din proiect nu au nevoie de bază).
 *
 *   PROMO_TEST_DATABASE_URL=postgres://postgres@127.0.0.1:5544/promo_test pnpm --filter @workspace/api-server exec vitest run src/promo
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { PromoListingInput, PromoStore } from "../store";

const url = process.env.PROMO_TEST_DATABASE_URL;
const GUILD = "1000000000000001";
const CHANNEL = "2000000000000001";
const CHANNELS = [CHANNEL];
const OTHER_GUILD = "1000000000000002";

function listing(over: Partial<PromoListingInput> & { messageId: string }): PromoListingInput {
  return {
    guildId: GUILD,
    channelId: CHANNEL,
    authorName: "Autor",
    title: "Server",
    description: "",
    images: [],
    imagesExpireAt: null,
    inviteCode: "abc",
    targetGuildId: "3000000000000001",
    targetGuildName: "Server",
    targetGuildIcon: null,
    memberCount: 10,
    onlineCount: 2,
    inviteStatus: "valid",
    inviteChecked: true,
    postedAt: new Date("2026-12-01T10:00:00Z"),
    editedAt: null,
    ...over,
  };
}

describe.skipIf(!url)("promo store pe Postgres", () => {
  let store: PromoStore;
  let end: () => Promise<void>;
  let query: (sql: string, params?: unknown[]) => Promise<unknown>;

  beforeAll(async () => {
    process.env.DATABASE_URL = url;
    const mod = await import("../store");
    const db = await import("@workspace/db");
    store = new mod.PostgresPromoStore();
    end = () => db.pool.end();
    query = (sql, params) => db.pool.query(sql, params);
    await store.ensureSchema();
  });

  beforeEach(async () => {
    await query("DELETE FROM promo_listings");
    await query("DELETE FROM promo_settings");
  });

  afterAll(async () => {
    await end?.();
  });

  it("creează tabelele de mai multe ori fără să se plângă", async () => {
    const mod = await import("../store");
    const second = new mod.PostgresPromoStore();
    await second.ensureSchema();
    await second.ensureSchema();
  });

  it("păstrează setările și le curăță la citire", async () => {
    expect(await store.loadConfig(GUILD)).toEqual({ enabled: false, channelIds: [], requireInvite: true, replyWithSiteLink: true, sweepChannelIds: [] });
    const saved = await store.saveConfig(GUILD, { enabled: true, channelIds: ["2000000000000001", "nu-e-id"], requireInvite: false, replyWithSiteLink: true, sweepChannelIds: [] });
    expect(saved.channelIds).toEqual(["2000000000000001"]);
    expect(await store.loadConfig(GUILD)).toEqual(saved);
    expect(await store.loadConfig(OTHER_GUILD)).toMatchObject({ enabled: false });
  });

  it("o postare nouă e „creată”, aceeași postare editată e „actualizată” și își păstrează ascunderea", async () => {
    const first = await store.upsertListing(listing({ messageId: "m1", title: "Vechi" }));
    expect(first.created).toBe(true);
    await store.setHidden(GUILD, first.listing.id, true);
    const edited = await store.upsertListing(listing({ messageId: "m1", title: "Nou", description: "text nou", editedAt: new Date("2026-12-02T10:00:00Z") }));
    expect(edited.created).toBe(false);
    expect(edited.listing).toMatchObject({ id: first.listing.id, title: "Nou", description: "text nou", hidden: true });
  });

  it("pe site un server apare o dată, cu postarea cea mai nouă; dacă aceea se șterge, apare cea dinainte", async () => {
    await store.upsertListing(listing({ messageId: "m1", title: "Veche", postedAt: new Date("2026-12-01T10:00:00Z") }));
    const newer = await store.upsertListing(listing({ messageId: "m2", title: "Nouă", postedAt: new Date("2026-12-03T10:00:00Z") }));
    await store.upsertListing(listing({ messageId: "m3", title: "Alt server", targetGuildId: "3000000000000002", postedAt: new Date("2026-12-02T10:00:00Z") }));

    let page = await store.listPublic(GUILD, { channelIds: CHANNELS, limit: 10, offset: 0 });
    expect(page.total).toBe(2);
    expect(page.items.map((item) => item.title)).toEqual(["Nouă", "Alt server"]);

    await store.deleteByMessage(GUILD, "m2");
    page = await store.listPublic(GUILD, { channelIds: CHANNELS, limit: 10, offset: 0 });
    expect(page.items.map((item) => item.title)).toEqual(["Alt server", "Veche"]);
    expect(newer.listing.id).toBeGreaterThan(0);
  });

  it("ascunderea ține de server, iar o postare nouă a serverului ascuns rămâne ascunsă", async () => {
    const old = await store.upsertListing(listing({ messageId: "m1", postedAt: new Date("2026-12-01T10:00:00Z") }));
    await store.upsertListing(listing({ messageId: "m2", postedAt: new Date("2026-12-02T10:00:00Z") }));
    await store.upsertListing(listing({ messageId: "m3", title: "Alt server", targetGuildId: "3000000000000002" }));

    const hidden = await store.setHidden(GUILD, old.listing.id, true);
    expect(hidden?.hidden).toBe(true);
    expect((await store.listPublic(GUILD, { channelIds: CHANNELS, limit: 10, offset: 0 })).items.map((item) => item.title)).toEqual(["Alt server"]);

    const repost = await store.upsertListing(listing({ messageId: "m4", postedAt: new Date("2026-12-04T10:00:00Z") }));
    expect(repost.listing.hidden).toBe(true);
    expect((await store.listPublic(GUILD, { channelIds: CHANNELS, limit: 10, offset: 0 })).total).toBe(1);

    await store.setHidden(GUILD, old.listing.id, false);
    expect((await store.listPublic(GUILD, { channelIds: CHANNELS, limit: 10, offset: 0 })).total).toBe(2);
    expect(await store.setHidden(GUILD, 999999, true)).toBeNull();
    expect(await store.setHidden(OTHER_GUILD, old.listing.id, true)).toBeNull();
  });

  it("o postare fără server cunoscut se ascunde singură", async () => {
    const a = await store.upsertListing(listing({ messageId: "m1", targetGuildId: null, inviteCode: null, inviteStatus: "unknown", inviteChecked: false }));
    await store.upsertListing(listing({ messageId: "m2", targetGuildId: null, inviteCode: null, inviteStatus: "unknown", inviteChecked: false }));
    expect((await store.listPublic(GUILD, { channelIds: CHANNELS, limit: 10, offset: 0 })).total).toBe(2);
    await store.setHidden(GUILD, a.listing.id, true);
    expect((await store.listPublic(GUILD, { channelIds: CHANNELS, limit: 10, offset: 0 })).total).toBe(1);
  });

  it("invitațiile moarte nu se văd pe site, dar se văd în panou", async () => {
    const dead = await store.upsertListing(listing({ messageId: "m1", title: "Mort", inviteStatus: "invalid", targetGuildId: "3000000000000009" }));
    await store.upsertListing(listing({ messageId: "m2", title: "Viu", targetGuildId: "3000000000000008" }));
    expect((await store.listPublic(GUILD, { channelIds: CHANNELS, limit: 10, offset: 0 })).items.map((item) => item.title)).toEqual(["Viu"]);
    expect(await store.getPublic(GUILD, CHANNELS, dead.listing.id)).toBeNull();
    expect((await store.listAdmin(GUILD, { filter: "dead", limit: 10, offset: 0 })).items.map((item) => item.title)).toEqual(["Mort"]);
    expect((await store.listAdmin(GUILD, { filter: "all", limit: 10, offset: 0 })).total).toBe(2);
    expect((await store.listAdmin(GUILD, { filter: "visible", limit: 10, offset: 0 })).total).toBe(1);
  });

  it("serverele pentru adulți nu se văd pe site, dar se văd în panou printre cele „moarte”", async () => {
    const adult = await store.upsertListing(listing({ messageId: "m1", title: "Adulți", inviteStatus: "blocked", targetGuildId: "3000000000000031" }));
    await store.upsertListing(listing({ messageId: "m2", title: "Obișnuit", targetGuildId: "3000000000000032" }));
    expect((await store.listPublic(GUILD, { channelIds: CHANNELS, limit: 10, offset: 0 })).items.map((item) => item.title)).toEqual(["Obișnuit"]);
    expect(await store.getPublic(GUILD, CHANNELS, adult.listing.id)).toBeNull();
    expect((await store.listAdmin(GUILD, { filter: "dead", limit: 10, offset: 0 })).items.map((item) => item.title)).toEqual(["Adulți"]);
    expect(await store.counts(GUILD, CHANNELS)).toMatchObject({ total: 2, servers: 1, dead: 1 });
  });

  it("pe site se văd doar postările din canalele de acum; dacă un canal iese din setări, postările lui dispar de pe site, nu din bază", async () => {
    const other = "2000000000000002";
    await store.upsertListing(listing({ messageId: "m1", title: "Din primul canal", targetGuildId: "3000000000000041" }));
    const second = await store.upsertListing(listing({ messageId: "m2", channelId: other, title: "Din al doilea", targetGuildId: "3000000000000042" }));
    const titles = async (channelIds: string[]) => (await store.listPublic(GUILD, { channelIds, limit: 10, offset: 0 })).items.map((item) => item.title).sort();
    expect(await titles([CHANNEL, other])).toEqual(["Din al doilea", "Din primul canal"]);
    expect(await titles([CHANNEL])).toEqual(["Din primul canal"]);
    expect(await titles([])).toEqual([]);
    expect(await store.getPublic(GUILD, [CHANNEL], second.listing.id)).toBeNull();
    expect(await store.getPublic(GUILD, [other], second.listing.id)).not.toBeNull();
    expect(await store.getPublic(GUILD, [], second.listing.id)).toBeNull();
    expect(await store.counts(GUILD, [CHANNEL])).toMatchObject({ total: 2, servers: 1 });
  });

  it("caută în titlu, text și numele serverului, fără să trateze semnele ca model", async () => {
    await store.upsertListing(listing({ messageId: "m1", title: "Pescari", description: "Prindem 100% pești", targetGuildId: "3000000000000001", targetGuildName: "Lacul Mare" }));
    await store.upsertListing(listing({ messageId: "m2", title: "Gamers", description: "Jocuri", targetGuildId: "3000000000000002", targetGuildName: "Arena" }));
    const search = (text: string) => store.listPublic(GUILD, { channelIds: CHANNELS, search: text, limit: 10, offset: 0 }).then((page) => page.items.map((item) => item.title));
    expect(await search("pești")).toEqual(["Pescari"]);
    expect(await search("ARENA")).toEqual(["Gamers"]);
    expect(await search("lacul")).toEqual(["Pescari"]);
    expect(await search("100%")).toEqual(["Pescari"]);
    expect(await search("%")).toEqual(["Pescari"]);
    expect(await search("_")).toEqual([]);
  });

  it("paginează și sortează după numărul de membri", async () => {
    for (let index = 1; index <= 5; index += 1) {
      await store.upsertListing(listing({
        messageId: `m${index}`, title: `S${index}`, targetGuildId: `30000000000001${index}`,
        memberCount: index === 3 ? null : index * 10, postedAt: new Date(`2026-12-0${index}T10:00:00Z`),
      }));
    }
    const recent = await store.listPublic(GUILD, { channelIds: CHANNELS, limit: 2, offset: 2 });
    expect(recent.total).toBe(5);
    expect(recent.items.map((item) => item.title)).toEqual(["S3", "S2"]);
    const bySize = await store.listPublic(GUILD, { channelIds: CHANNELS, sort: "members", limit: 10, offset: 0 });
    expect(bySize.items.map((item) => item.title)).toEqual(["S5", "S4", "S2", "S1", "S3"]);
  });

  it("numără postările, serverele de pe site, cele ascunse și cele moarte", async () => {
    await store.upsertListing(listing({ messageId: "m1" }));
    await store.upsertListing(listing({ messageId: "m2" }));
    await store.upsertListing(listing({ messageId: "m3", targetGuildId: "3000000000000002", inviteStatus: "invalid" }));
    const hidden = await store.upsertListing(listing({ messageId: "m4", targetGuildId: "3000000000000003" }));
    await store.setHidden(GUILD, hidden.listing.id, true);
    await store.upsertListing(listing({ messageId: "x", guildId: OTHER_GUILD }));
    expect(await store.counts(GUILD, CHANNELS)).toEqual({ total: 4, servers: 1, hidden: 1, dead: 1 });
  });

  it("alege invitațiile de verificat: întâi cele neverificate, apoi cele mai vechi, moartele mai rar", async () => {
    const now = Date.now();
    const hours = (count: number) => new Date(now - count * 3_600_000);
    const fresh = await store.upsertListing(listing({ messageId: "fresh", targetGuildId: "3000000000000011" }));
    const stale = await store.upsertListing(listing({ messageId: "stale", targetGuildId: "3000000000000012" }));
    const never = await store.upsertListing(listing({ messageId: "never", targetGuildId: "3000000000000013", inviteChecked: false }));
    const deadRecent = await store.upsertListing(listing({ messageId: "dead-recent", targetGuildId: "3000000000000014", inviteStatus: "invalid" }));
    await query("UPDATE promo_listings SET invite_checked_at = $2 WHERE id = $1", [fresh.listing.id, hours(1)]);
    await query("UPDATE promo_listings SET invite_checked_at = $2 WHERE id = $1", [stale.listing.id, hours(10)]);
    await query("UPDATE promo_listings SET invite_checked_at = $2 WHERE id = $1", [deadRecent.listing.id, hours(10)]);

    const due = await store.dueForRevalidation(10, hours(6), hours(48));
    expect(due.map((item) => item.messageId)).toEqual(["never", "stale"]);
    expect(never.listing.inviteCheckedAt).toBeNull();
  });

  it("un răspuns „necunoscut” de la Discord nu șterge ce știam despre server, unul „valid” îl împrospătează", async () => {
    const created = await store.upsertListing(listing({ messageId: "m1", targetGuildName: "Numele vechi", memberCount: 10 }));
    await store.updateInviteInfo(created.listing.id, { status: "unknown" });
    let row = await store.getByMessage(GUILD, "m1");
    expect(row).toMatchObject({ inviteStatus: "unknown", targetGuildName: "Numele vechi", memberCount: 10 });
    expect(row?.inviteCheckedAt).not.toBeNull();

    await store.updateInviteInfo(created.listing.id, { status: "valid", targetGuildId: "3000000000000001", targetGuildName: "Numele nou", targetGuildIcon: "https://cdn.discordapp.com/icons/1/x.png", memberCount: 99, onlineCount: 7 });
    row = await store.getByMessage(GUILD, "m1");
    expect(row).toMatchObject({ inviteStatus: "valid", targetGuildName: "Numele nou", memberCount: 99, onlineCount: 7 });

    await store.updateInviteInfo(created.listing.id, { status: "invalid" });
    row = await store.getByMessage(GUILD, "m1");
    expect(row).toMatchObject({ inviteStatus: "invalid", targetGuildName: "Numele nou" });
  });

  it("alege pozele care expiră curând, doar de la postările vizibile", async () => {
    const soon = new Date(Date.now() + 2 * 3_600_000);
    const later = new Date(Date.now() + 20 * 3_600_000);
    const img = ["https://cdn.discordapp.com/attachments/1/2/a.png"];
    await store.upsertListing(listing({ messageId: "soon", targetGuildId: "3000000000000021", images: img, imagesExpireAt: soon }));
    await store.upsertListing(listing({ messageId: "later", targetGuildId: "3000000000000022", images: img, imagesExpireAt: later }));
    await store.upsertListing(listing({ messageId: "none", targetGuildId: "3000000000000023" }));
    await store.upsertListing(listing({ messageId: "dead", targetGuildId: "3000000000000024", images: img, imagesExpireAt: soon, inviteStatus: "invalid" }));

    const due = await store.dueForImageRefresh(10, new Date(Date.now() + 6 * 3_600_000));
    expect(due.map((item) => item.messageId)).toEqual(["soon"]);
    await store.updateImages(due[0]!.id, ["https://cdn.discordapp.com/attachments/1/2/b.png"], later);
    expect(await store.dueForImageRefresh(10, new Date(Date.now() + 6 * 3_600_000))).toEqual([]);
    expect((await store.getByMessage(GUILD, "soon"))?.images).toEqual(["https://cdn.discordapp.com/attachments/1/2/b.png"]);
  });

  it("șterge după mesaj, după id și listează mesajele unui canal", async () => {
    const a = await store.upsertListing(listing({ messageId: "m1", postedAt: new Date("2026-11-01T10:00:00Z") }));
    await store.upsertListing(listing({ messageId: "m2", postedAt: new Date("2026-12-01T10:00:00Z") }));
    await store.upsertListing(listing({ messageId: "m3", channelId: "2000000000000009" }));
    expect((await store.listMessageIds(GUILD, "2000000000000001")).sort()).toEqual(["m1", "m2"]);
    expect(await store.listMessageIds(GUILD, "2000000000000001", new Date("2026-11-15T00:00:00Z"))).toEqual(["m2"]);
    expect(await store.deleteByMessage(GUILD, "m2")).toBe(1);
    expect(await store.deleteByMessage(GUILD, "m2")).toBe(0);
    await store.deleteById(a.listing.id);
    expect(await store.getByMessage(GUILD, "m1")).toBeNull();
  });
});
