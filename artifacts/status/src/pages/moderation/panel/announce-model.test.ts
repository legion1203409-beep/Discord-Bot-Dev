import { describe, expect, it } from "vitest";
import { bannerTitle, splitSections, updateTemplate } from "./announce-model";

const facts = { enabled: true, channelId: "1382042144717410385", baseXp: 50, cooldownHours: 24, streakEnabled: true, streakBonusXp: 10, streakMaxDays: 0, messagesRequired: 50, announceStreaks: true };

describe("șablonul de anunț pentru update", () => {
  it("folosește cifrele reale din setări", () => {
    const { title, body } = updateTemplate(facts);
    expect(title).toContain("Update nou");
    expect(body).toContain("**50 de mesaje**");
    expect(body).toContain("**+50 XP**");
    expect(body).toContain("**+10 XP** în plus, fără limită");
    expect(body).toContain("<#1382042144717410385>");
    expect(body).toContain("/card");
    expect(body.length).toBeLessThanOrEqual(4000);
  });

  it("se adaptează când nu e nevoie de mesaje și nu e streak", () => {
    const { body } = updateTemplate({ ...facts, messagesRequired: 0, streakEnabled: false, streakMaxDays: 7 });
    expect(body).toContain("o dată la 24 h");
    expect(body).not.toContain("Focul (streak-ul)");
  });
});

describe("designul automat în previzualizare", () => {
  it("împarte șablonul în secțiuni", () => {
    const parts = splitSections(updateTemplate(facts).body);
    expect(parts?.intro).toBe("**Ce e nou în regat:**");
    expect(parts?.sections[0]?.name).toBe("🎁 Daily XP");
    expect(parts?.sections.length).toBeGreaterThanOrEqual(5);
  });

  it("scoate emoji-urile de pe banner", () => {
    expect(bannerTitle("🔥 Update nou: Daily XP, focul și /card")).toBe("Update nou: Daily XP, focul și /card");
  });
});
