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
