import { afterEach, describe, expect, it, vi } from "vitest";
import { logger, registerCentralErrorLogSink, sanitizeLogText, sanitizeLogValue } from "../logger";

describe("logger redaction and central capture", () => {
  afterEach(() => {
    registerCentralErrorLogSink(() => undefined);
  });

  it("redacts secret strings embedded in messages", () => {
    const value = [
      "Authorization: Bearer super-secret-token",
      "password=hunter2",
      "https://service.test/path?access_token=query-secret",
      "sk-abcdefghijklmnopqrstuv",
      "eyJabcdefghijklmnop.abcdefghijklmno.abcdefghijklmno",
      "-----BEGIN PRIVATE KEY-----secret material-----END PRIVATE KEY-----",
      "contact member@example.com from 192.168.1.22",
    ].join(" | ");
    const safe = sanitizeLogText(value);

    expect(safe).not.toContain("super-secret-token");
    expect(safe).not.toContain("hunter2");
    expect(safe).not.toContain("query-secret");
    expect(safe).not.toContain("sk-abcdefghijklmnopqrstuv");
    expect(safe).not.toContain("eyJabcdefghijklmnop");
    expect(safe).not.toContain("secret material");
    expect(safe).not.toContain("member@example.com");
    expect(safe).not.toContain("192.168.1.22");
  });

  it("redacts sensitive object keys recursively and handles cycles", () => {
    const cyclic: Record<string, unknown> = {
      client_secret: "private",
      nested: { cookie: "session-cookie", visible: "safe text" },
    };
    cyclic.self = cyclic;
    const safe = sanitizeLogValue(cyclic) as Record<string, unknown>;

    expect(safe.client_secret).toBe("[REDACTED]");
    expect(safe.nested).toMatchObject({ cookie: "[REDACTED]", visible: "safe text" });
    expect(safe.self).toBe("[CIRCULAR]");
  });

  it("captures sanitized error logs without making the log path fail", () => {
    const sink = vi.fn();
    registerCentralErrorLogSink(sink);

    expect(() => logger.error(
      { err: new Error("token=private-token"), access_token: "secret-value" },
      "request failed",
    )).not.toThrow();

    expect(sink).toHaveBeenCalledOnce();
    const event = sink.mock.calls[0]?.[0];
    expect(event?.fields.access_token).toBe("[REDACTED]");
    expect((event?.error as { message?: string }).message).not.toContain("private-token");
    expect(event?.message).toBe("request failed");
  });
});
