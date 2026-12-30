import { afterEach, describe, expect, it, vi } from "vitest";

import {
  beginDiscordOAuth,
  beginVerificationOAuth,
  consumeDiscordOAuthState,
  fetchDiscordOAuthIdentity,
  userFromIdToken,
  getVerificationOAuthUrl,
  getVerificationWebsiteUrl,
  resetDiscordOAuthStateForTests,
} from "../oauth";

describe("Discord OAuth browser nonce", () => {
  const originalEnv = { ...process.env };

  afterEach(() => {
    process.env = { ...originalEnv };
    resetDiscordOAuthStateForTests();
    vi.useRealTimers();
  });

  function setup() {
    process.env.DISCORD_CLIENT_ID = "123456789";
    process.env.DISCORD_CLIENT_SECRET = "server-secret";
    process.env.DISCORD_OAUTH_REDIRECT_URI = "https://portal.example/api/moderation/oauth/discord/callback";
    const response = {
      cookie: vi.fn(),
      clearCookie: vi.fn(),
    };
    const request = (cookie?: string) => ({ headers: { cookie } });
    const url = beginDiscordOAuth(response as never);
    const state = response.cookie.mock.calls[0]?.[1] as string;
    return { response, request, state, url };
  }

  it("requests profile, guild list, email, and own membership for moderation", () => {
    const { url, response, state } = setup();
    const parsed = new URL(url);
    expect(parsed.origin + parsed.pathname).toBe("https://discord.com/oauth2/authorize");
    expect(parsed.searchParams.get("response_type")).toBe("code");
    expect(parsed.searchParams.get("client_id")).toBe("123456789");
    expect(parsed.searchParams.get("scope")).toBe("openid identify guilds email guilds.members.read");
    expect(parsed.searchParams.get("redirect_uri")).toBe("https://portal.example/api/moderation/oauth/discord/callback");
    expect(parsed.searchParams.get("state")).toBe(state);
    expect(response.cookie).toHaveBeenCalledWith(
      "moderation_oauth_state",
      state,
      expect.objectContaining({ httpOnly: true, sameSite: "lax", path: "/api/moderation/oauth/discord" }),
    );
  });

  it("keeps public verification on the minimum OAuth scopes", () => {
    process.env.DISCORD_CLIENT_ID = "123456789";
    process.env.DISCORD_CLIENT_SECRET = "server-secret";
    process.env.DISCORD_OAUTH_REDIRECT_URI = "https://portal.example/api/moderation/oauth/discord/callback";
    const response = { cookie: vi.fn() };
    const url = beginVerificationOAuth(response as never, "987654321");
    const parsed = new URL(url);
    expect(parsed.searchParams.get("scope")).toBe("openid identify guilds");
  });

  it("uses the configured public origin for bot and moderation verification links", () => {
    process.env.MODERATION_WEB_ORIGIN = "https://codelinked.app";
    process.env.DISCORD_OAUTH_REDIRECT_URI = "https://discord-bot-dev-alaandrei09.replit.app/api/moderation/oauth/discord/callback";

    expect(getVerificationWebsiteUrl("987654321")).toBe(
      "https://codelinked.app/verificare?guildId=987654321",
    );
    expect(getVerificationOAuthUrl("987654321")).toBe(
      "https://codelinked.app/api/moderation/oauth/discord?verification=1&guildId=987654321",
    );
  });

  it("rejects a state mismatch in constant-time comparison and clears the nonce cookie", () => {
    const { response, request, state } = setup();
    expect(consumeDiscordOAuthState(request(`moderation_oauth_state=${state}`) as never, response as never, `${state}x`)).toBe(false);
    expect(response.clearCookie).toHaveBeenCalledWith("moderation_oauth_state", expect.objectContaining({ httpOnly: true }));
    // The browser-bound nonce is consumed on the mismatch, so the original
    // callback cannot be replayed after an attacker has forced a redirect.
    expect(consumeDiscordOAuthState(request(`moderation_oauth_state=${state}`) as never, response as never, state)).toBe(false);
  });

  it("consumes a valid state once and rejects replay", () => {
    const { response, request, state } = setup();
    expect(consumeDiscordOAuthState(request(`moderation_oauth_state=${state}`) as never, response as never, state)).toBe(true);
    expect(consumeDiscordOAuthState(request(`moderation_oauth_state=${state}`) as never, response as never, state)).toBe(false);
  });

  describe("conectarea când Discord limitează cererile", () => {
    const token = (claims: object) => `x.${Buffer.from(JSON.stringify({ iss: "https://discord.com", aud: "1", sub: "585841275765522442", exp: Date.now() / 1_000 + 600, ...claims })).toString("base64url")}.y`;
    it("ia ID-ul din id_token doar dacă e pentru noi și încă valabil", () => {
      expect(userFromIdToken(token({}), "1")).toBe("585841275765522442");
      for (const bad of [{ aud: "2" }, { iss: "https://altul.com" }, { exp: 5 }, { sub: "abc" }]) expect(userFromIdToken(token(bad), "1")).toBeNull();
      expect(userFromIdToken("stricat", "1")).toBeNull();
    });
    it("intră și fără lista de servere; fără id_token reîncearcă după cât cere Discord", async () => {
      const limited = (after: string) => ({ status: 429, ok: false, headers: new Headers({ "retry-after": after }) });
      const fetchMock = vi.fn(async (_url: string) => limited("60"));
      vi.stubGlobal("fetch", fetchMock);
      try {
        expect(await fetchDiscordOAuthIdentity("t", "585841275765522442")).toEqual({ id: "585841275765522442", guilds: undefined });
        expect(fetchMock).toHaveBeenCalledTimes(1);
        fetchMock.mockResolvedValueOnce(limited("0") as never).mockResolvedValueOnce({ status: 200, ok: true, json: async () => ({ id: "585841275765522442" }) } as never);
        expect((await fetchDiscordOAuthIdentity("t")).id).toBe("585841275765522442");
      } finally { vi.unstubAllGlobals(); }
    });
  });

  it("expires the state on the server independently of the cookie max-age", () => {
    vi.useFakeTimers();
    const { response, request, state } = setup();
    vi.advanceTimersByTime(10 * 60_000 + 1);
    expect(consumeDiscordOAuthState(request(`moderation_oauth_state=${state}`) as never, response as never, state)).toBe(false);
  });
});