import { describe, expect, it } from "vitest";
import { createProfileToken, parseProfileToken, profileIdentityFromRequest, PROFILE_COOKIE } from "../profile-auth";
import { createAppealToken } from "../appeal-auth";
import { profileRoles } from "../member-profile-core";

const identity = { userId: "585841275765522442", name: "Legion", username: "legion", avatar: null };

describe("cookie-ul de profil", () => {
  it("se citește înapoi și expiră", () => {
    const token = createProfileToken(identity, 1_000);
    expect(parseProfileToken(token, 2_000)).toEqual(identity);
    expect(parseProfileToken(token, 1_000 + 8 * 24 * 60 * 60 * 1_000)).toBeNull();
  });

  it("nu acceptă semnătura schimbată sau un cookie de contestație", () => {
    const token = createProfileToken(identity);
    expect(parseProfileToken(`${token}x`)).toBeNull();
    expect(parseProfileToken(createAppealToken(identity))).toBeNull();
  });

  it("vine din antetul Cookie", () => {
    const token = createProfileToken(identity);
    expect(profileIdentityFromRequest({ headers: { cookie: `a=1; ${PROFILE_COOKIE}=${encodeURIComponent(token)}` } })).toEqual(identity);
    expect(profileIdentityFromRequest({ headers: {} })).toBeNull();
  });
});

describe("rolurile de pe profil", () => {
  it("scoate @everyone, ordonează după poziție și dă culoarea", () => {
    const guildId = "1382035307607883816";
    const roles = profileRoles(guildId, [
      { id: guildId, name: "@everyone", color: 0, position: 0 },
      { id: "2", name: "Membru", color: 0, position: 1 },
      { id: "3", name: "Rege", color: 0xe0bc7f, position: 9 },
    ]);
    expect(roles).toEqual([
      { id: "3", name: "Rege", color: "#e0bc7f" },
      { id: "2", name: "Membru", color: null },
    ]);
  });
});

describe("mesajele și voice-ul de pe profil", () => {
  it("adună totalurile, ultimele 7 zile, ziua cea mai bună și cele 14 zile", async () => {
    const { summarizeChatActivity } = await import("../member-profile-core");
    const chat = summarizeChatActivity([
      { day: "2026-11-01", messages: 50, minutes: 0 },
      { day: "2026-12-10", messages: 120, minutes: 30 },
      { day: "2026-12-16", messages: 7, minutes: 45 },
      { day: "2026-12-16", messages: 0, minutes: 15 },
    ], "2026-12-16", { messageRank: 3, voiceRank: 5 });
    expect(chat.messages).toBe(177);
    expect(chat.voiceMinutes).toBe(90);
    expect(chat.messages7).toBe(127);
    expect(chat.voice7).toBe(90);
    expect(chat.messagesToday).toBe(7);
    expect(chat.voiceToday).toBe(60);
    expect(chat.bestDay).toEqual({ day: "2026-12-10", messages: 120, minutes: 30 });
    expect(chat.activeDays).toBe(3);
    expect(chat.since).toBe("2026-11-01");
    expect(chat.days).toHaveLength(14);
    expect(chat.days[0]!.day).toBe("2026-12-03");
    expect(chat.days[13]).toEqual({ day: "2026-12-16", messages: 7, minutes: 60 });
    expect(chat.messageRank).toBe(3);
  });

  it("fără activitate: zero și fără loc în top", async () => {
    const { summarizeChatActivity } = await import("../member-profile-core");
    const chat = summarizeChatActivity([], "2026-12-16", { messageRank: 1, voiceRank: 1 });
    expect(chat).toMatchObject({ messages: 0, voiceMinutes: 0, messageRank: null, voiceRank: null, bestDay: null, since: null });
    expect(chat.days.every((d) => d.messages === 0 && d.minutes === 0)).toBe(true);
  });
});
