import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Client } from "discord.js";

const dbMocks = vi.hoisted(() => ({
  loadBotErrorLedger: vi.fn(async () => null as unknown),
  saveBotErrorLedger: vi.fn(async (_value: unknown) => undefined),
}));

vi.mock("../db", () => dbMocks);

import {
  BotErrorManager,
  classifyBotError,
  getBotErrorSettings,
  isExpiredDiscordInteractionError,
  isRetryableBotError,
  withTransientRetry,
} from "../error-manager";

const ORIGINAL_ENV = {
  ERROR_LOG_CHANNEL_ID: process.env.ERROR_LOG_CHANNEL_ID,
  ERROR_OWNER_IDS: process.env.ERROR_OWNER_IDS,
  ERROR_ALERT_THRESHOLD: process.env.ERROR_ALERT_THRESHOLD,
  ERROR_RETENTION_DAYS: process.env.ERROR_RETENTION_DAYS,
};

function restoreEnv(): void {
  for (const [key, value] of Object.entries(ORIGINAL_ENV)) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
}

describe("central error manager", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    dbMocks.loadBotErrorLedger.mockResolvedValue(null);
    dbMocks.saveBotErrorLedger.mockResolvedValue(undefined);
    delete process.env.ERROR_LOG_CHANNEL_ID;
    delete process.env.ERROR_OWNER_IDS;
    process.env.ERROR_ALERT_THRESHOLD = "5";
    process.env.ERROR_RETENTION_DAYS = "30";
  });

  afterEach(restoreEnv);

  it("creates unique IDs and sanitizes stored error text", async () => {
    const manager = new BotErrorManager();
    const first = manager.report(new Error("password=hunter2 Authorization: Bearer access-token-value"), {
      component: "discord-interaction",
      guildId: "123456789012345678",
    });
    const second = manager.report(new Error("another failure"), { component: "http-api" });
    const records = await manager.list(undefined, 500);

    expect(first.errorId).toMatch(/^ERR-[A-F0-9]{6}$/);
    expect(second.errorId).not.toBe(first.errorId);
    expect(records).toHaveLength(2);
    expect(records[0]?.technicalMessage).not.toContain("hunter2");
    expect(records[0]?.technicalMessage).not.toContain("access-token-value");
    expect(records[0]?.safeMessage).toContain("înregistrată");
    expect(dbMocks.saveBotErrorLedger).toHaveBeenCalled();

    const validation = Object.assign(new Error('Invalid email: member@example.com'), { name: "ZodError" });
    const validationRecord = manager.report(validation, { component: "http-api" });
    await manager.list(undefined, 500);
    expect(validationRecord.technicalMessage).toContain("Request validation failed");
    expect(validationRecord.technicalMessage).not.toContain("member@example.com");
  });

  it("classifies permissions as non-retryable and network failures as transient", () => {
    const forbidden = Object.assign(new Error("Missing permissions"), { code: 50013 });
    const invalid = Object.assign(new Error("Invalid request"), { status: 400 });
    const timeout = Object.assign(new Error("Socket timed out"), { code: "ETIMEDOUT" });
    const rateLimit = Object.assign(new Error("Rate limited"), { status: 429, retry_after: 0.01 });

    expect(classifyBotError(forbidden)).toBe("WARNING");
    expect(isRetryableBotError(forbidden)).toBe(false);
    expect(isRetryableBotError(invalid)).toBe(false);
    expect(classifyBotError(timeout)).toBe("WARNING");
    expect(isRetryableBotError(timeout)).toBe(true);
    expect(isRetryableBotError(rateLimit)).toBe(true);
  });

  it("retries timeouts and rate limits with a bounded retry count", async () => {
    const sleep = vi.fn(async () => undefined);
    const operation = vi.fn()
      .mockRejectedValueOnce(Object.assign(new Error("timeout"), { code: "ETIMEDOUT" }))
      .mockRejectedValueOnce(Object.assign(new Error("rate limited"), { status: 429, retry_after: 0.02 }))
      .mockResolvedValue("recovered");

    await expect(withTransientRetry(operation, { retries: 2, sleep })).resolves.toBe("recovered");
    expect(operation).toHaveBeenCalledTimes(3);
    expect(sleep).toHaveBeenCalledTimes(2);
    expect(sleep).toHaveBeenLastCalledWith(20);

    const forbidden = vi.fn().mockRejectedValue(Object.assign(new Error("forbidden"), { code: 50013 }));
    await expect(withTransientRetry(forbidden, { sleep })).rejects.toThrow("forbidden");
    expect(forbidden).toHaveBeenCalledTimes(1);
  });

  it("aggregates repeated errors and sends one alert during the cooldown", async () => {
    process.env.ERROR_LOG_CHANNEL_ID = "123456789012345678";
    const send = vi.fn(async (_payload: unknown) => undefined);
    const client = {
      channels: { fetch: vi.fn(async () => ({ send })) },
      users: { fetch: vi.fn() },
    } as unknown as Client;
    const manager = new BotErrorManager();
    manager.setClient(client);

    manager.report(new Error("database temporarily unavailable"), { component: "database", guildId: "111111111111111111" });
    await manager.list("111111111111111111", 10);
    manager.report(new Error("database temporarily unavailable"), { component: "database", guildId: "111111111111111111" });
    const records = await manager.list("111111111111111111", 10);

    expect(records[0]?.repeatCount).toBe(2);
    expect(send).toHaveBeenCalledTimes(1);
    expect(send.mock.calls[0]?.[0]).toMatchObject({ allowedMentions: { parse: [] } });
  });

  it("escalates at the threshold and tracks critical recovery", async () => {
    process.env.ERROR_ALERT_THRESHOLD = "2";
    process.env.ERROR_OWNER_IDS = "123456789012345678";
    const ownerSend = vi.fn(async (_payload: unknown) => undefined);
    const client = {
      channels: { fetch: vi.fn() },
      users: { fetch: vi.fn(async () => ({ send: ownerSend })) },
    } as unknown as Client;
    const manager = new BotErrorManager();
    manager.setClient(client);
    const error = Object.assign(new Error("gateway crashed"), { stack: "Error: gateway crashed\n at safe.ts:2" });

    manager.report(error, { component: "discord-gateway", severity: "CRITICAL", recoveryHint: "Supervisor retrying" });
    const [record] = await manager.list(undefined, 10);
    expect(record?.severity).toBe("CRITICAL");
    expect(record?.recoveryState).toBe("recovering");
    expect(ownerSend).toHaveBeenCalledTimes(1);
    const ownerMessage = ownerSend.mock.calls[0]?.[0] as {
      embeds: Array<{ toJSON: () => { fields?: Array<{ name: string }> } }>;
    };
    expect(ownerMessage.embeds[0]?.toJSON().fields?.some((field) => field.name === "Stack trace")).toBe(true);

    await manager.markComponentRecovered("discord-gateway");
    expect((await manager.find(record!.errorId))?.recoveryState).toBe("recovered");
  });

  it("clears one server without removing another server's history", async () => {
    const manager = new BotErrorManager();
    manager.report(new Error("server one"), { component: "moderation", guildId: "111111111111111111" });
    manager.report(new Error("server two"), { component: "moderation", guildId: "222222222222222222" });
    await manager.list(undefined, 10);

    await expect(manager.clear("111111111111111111")).resolves.toBe(1);
    expect((await manager.list(undefined, 10)).map((record) => record.guildId)).toEqual(["222222222222222222"]);
    await expect(manager.clear()).resolves.toBe(1);
    expect(await manager.list(undefined, 10)).toEqual([]);
  });

  it("does not lose the ledger when storage rejects a clear operation", async () => {
    const manager = new BotErrorManager();
    manager.report(new Error("keep this record"), { component: "database", guildId: "111111111111111111" });
    await manager.list(undefined, 10);
    dbMocks.saveBotErrorLedger.mockRejectedValueOnce(new Error("database unavailable"));

    await expect(manager.clear("111111111111111111")).rejects.toThrow("database unavailable");
    expect((await manager.list(undefined, 10)).map((record) => record.technicalMessage)).toEqual(["Error: keep this record"]);
  });

  it("does not overwrite an unreadable ledger with an empty one", async () => {
    const manager = new BotErrorManager();
    dbMocks.loadBotErrorLedger.mockRejectedValue(new Error("Stored bot error ledger is invalid JSON"));
    manager.report(new Error("new in-memory record"), { component: "database" });
    await manager.list(undefined, 10);

    await expect(manager.clear()).rejects.toThrow("Stored bot error ledger is invalid JSON");
    expect(dbMocks.saveBotErrorLedger).not.toHaveBeenCalled();
    expect(await manager.list(undefined, 10)).toHaveLength(1);
  });

  it("validates configuration and recognizes expired interactions", () => {
    expect(getBotErrorSettings({
      ERROR_LOG_CHANNEL_ID: "bad",
      ERROR_OWNER_IDS: "123456789012345678,not-an-id",
      ERROR_ALERT_THRESHOLD: "0",
      ERROR_RETENTION_DAYS: "999",
    })).toMatchObject({
      channelId: "",
      ownerIds: ["123456789012345678"],
      repeatAlertThreshold: 5,
      retentionDays: 30,
    });
    expect(isExpiredDiscordInteractionError({ code: 10062 })).toBe(true);
    expect(isExpiredDiscordInteractionError({ message: "Unknown webhook" })).toBe(true);
    expect(isExpiredDiscordInteractionError({ code: 50013 })).toBe(false);
  });
});
