import { afterEach, describe, expect, it } from "vitest";
import {
  attachJournalStore, clearJournal, journalCounts, journalEntries, recordLog, resetJournalForTests, scrubSecrets,
  type JournalEntry,
} from "../error-journal";

afterEach(() => resetJournalForTests());

describe("jurnalul de erori", () => {
  it("ignoră info și debug, ține avertismentele și erorile", () => {
    recordLog(30, ["pornit"]);
    recordLog(20, ["detalii"]);
    recordLog(40, [{ guildId: "1382035307607883816" }, "Ceva ciudat"]);
    recordLog(50, [{ err: new Error("conexiune pierdută") }, "Nu am putut trimite"]);
    const list = journalEntries();
    expect(list.map((e) => e.level).sort()).toEqual(["error", "warn"]);
    const error = list.find((e) => e.level === "error")!;
    expect(error.message).toBe("Nu am putut trimite");
    expect(error.detail).toBe("conexiune pierdută");
    expect(error.errorName).toBe("Error");
    expect(list.find((e) => e.level === "warn")!.guildId).toBe("1382035307607883816");
  });

  it("grupează aceeași eroare, chiar cu ID-uri diferite", () => {
    recordLog(50, [{ error: new Error("Unknown Message 123") }, "Șterge mesajul"], 1_000);
    recordLog(50, [{ error: new Error("Unknown Message 456") }, "Șterge mesajul"], 2_000);
    const list = journalEntries();
    expect(list).toHaveLength(1);
    expect(list[0]!.count).toBe(2);
    expect(list[0]!.firstAt).toBe(1_000);
    expect(list[0]!.lastAt).toBe(2_000);
  });

  it("acceptă eroarea ca prim argument și motivul unei promisiuni respinse", () => {
    recordLog(50, [new TypeError("x is undefined")]);
    recordLog(50, [{ reason: "timeout" }, "Unhandled promise rejection"]);
    const list = journalEntries();
    expect(list.some((e) => e.errorName === "TypeError" && e.message === "x is undefined")).toBe(true);
    expect(list.some((e) => e.detail === "timeout")).toBe(true);
  });

  it("ascunde tokenurile și parolele", () => {
    const token = `${"A".repeat(24)}.${"b".repeat(6)}.${"c".repeat(27)}`;
    expect(scrubSecrets(`token ${token}`)).toBe("token [token ascuns]");
    expect(scrubSecrets("Authorization: Bot abcdefghijklmnopqrstuvwxyz")).toContain("Bot [ascuns]");
    expect(scrubSecrets("postgresql://user:pass@host/db")).toBe("postgres://[ascuns]");
    recordLog(50, [{ err: new Error(`bad ${token}`) }, "Login"]);
    expect(journalEntries()[0]!.detail).not.toContain(token);
  });

  it("numără problemele diferite din ultima oră și se golește", () => {
    const now = Date.now();
    recordLog(50, ["A"], now - 2 * 60 * 60 * 1_000);
    recordLog(50, ["B"], now - 60_000);
    recordLog(40, ["C"], now - 60_000);
    expect(journalCounts(now - 60 * 60 * 1_000)).toEqual({ warn: 1, error: 1, fatal: 0 });
    clearJournal();
    expect(journalEntries()).toEqual([]);
  });

  it("aduce erorile din rularea de dinainte, marcate", async () => {
    const old: JournalEntry = {
      key: "error|vechi||", level: "error", message: "vechi", detail: null, errorName: null, stack: null,
      guildId: null, count: 3, firstAt: 1, lastAt: 2,
    };
    await attachJournalStore({ load: async () => [old], save: async () => undefined });
    const [entry] = journalEntries();
    expect(entry!.previousRun).toBe(true);
    expect(journalCounts(0).error).toBe(0);
  });
});
