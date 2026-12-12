import { describe, expect, it } from "vitest";
import { closeDangling } from "./text";
import { nextTypeStep } from "./typing";

describe("nextTypeStep", () => {
  it("adaugă câteva litere pe pas și nu depășește textul", () => {
    expect(nextTypeStep("Salut, lume", 0).end).toBe(2);
    expect(nextTypeStep("ab", 0).end).toBe(2);
    expect(nextTypeStep("abc", 2).end).toBe(3);
  });

  it("scrie mai multe litere pe pas când răspunsul e lung", () => {
    const short = nextTypeStep("a".repeat(100), 0).end;
    const long = nextTypeStep("a".repeat(800), 0).end;
    expect(long).toBeGreaterThan(short);
  });

  it("face pauză la punctuație, mai lungă la sfârșit de propoziție", () => {
    const plain = nextTypeStep("abcdef", 0).delay;
    const comma = nextTypeStep("a,bcdef", 0).delay; // pasul se oprește după „a,”
    const stop = nextTypeStep("a.bcdef", 0).delay;
    expect(comma).toBeGreaterThan(plain);
    expect(stop).toBeGreaterThan(comma);
  });

  it("nu rupe o pereche surogat la mijloc", () => {
    const text = "a😀b";
    const step = nextTypeStep(text, 0);
    expect(step.end).toBe(3);
    expect(text.slice(0, step.end)).toBe("a😀");
  });
});

describe("closeDangling", () => {
  it("închide un **bold** deschis ca textul din el să apară pe măsură ce e scris", () => {
    expect(closeDangling("Bine ai venit în **Regat")).toBe("Bine ai venit în **Regat**");
  });

  it("închide un `cod` deschis", () => {
    expect(closeDangling("scrie `/war")).toBe("scrie `/war`");
  });

  it("taie semnul deschis când nu are încă niciun text după el", () => {
    expect(closeDangling("Bine ai venit în **")).toBe("Bine ai venit în ");
    expect(closeDangling("Bine ai venit în *")).toBe("Bine ai venit în ");
    expect(closeDangling("scrie `")).toBe("scrie ");
  });

  it("taie un marcaj de listă rămas singur pe ultimul rând", () => {
    expect(closeDangling("Poți:\n-")).toBe("Poți:\n");
  });

  it("lasă în pace textul gata", () => {
    expect(closeDangling("Un **bold** și `cod`.")).toBe("Un **bold** și `cod`.");
  });
});
