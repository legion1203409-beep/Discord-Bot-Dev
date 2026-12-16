import { describe, expect, it, vi } from "vitest";
vi.mock("../db", async (importOriginal) => ({
  ...await importOriginal<typeof import("../db")>(),
  loadTicketProgress: vi.fn(async () => null),
  loadTicketProgressForChannel: vi.fn(async () => []),
}));
import { ticketDecisionRow, ticketRejectReasonModal } from "../ticket-ui";

const buttons = (kind: "staff" | "help_report", userId: string) =>
  ticketDecisionRow(kind, userId).toJSON().components.map((component) => ({
    id: "custom_id" in component ? component.custom_id : "",
    label: "label" in component ? component.label : "",
    style: "style" in component ? component.style : 0,
  }));

describe("butoanele de decizie de pe ticket", () => {
  it("aplicațiile de staff au Acceptă și Respinge, cu ID-ul aplicantului", () => {
    const [accept, reject] = buttons("staff", "585841275765522442");
    expect(accept).toMatchObject({ id: "ticket_decide_accept_staff_585841275765522442", style: 3 });
    expect(accept!.label).toContain("Acceptă");
    expect(reject).toMatchObject({ id: "ticket_decide_reject_staff_585841275765522442", style: 4 });
    expect(reject!.label).toContain("Respinge");
  });

  it("cererile de ajutor au Rezolvat și Respinge", () => {
    const [accept, reject] = buttons("help_report", "111111111111111111");
    expect(accept!.label).toContain("Rezolvat");
    expect(reject!.id).toBe("ticket_decide_reject_help_report_111111111111111111");
  });

  it("ID-urile butoanelor se potrivesc cu tiparul citit de bot", () => {
    const pattern = /^ticket_decide_(accept|reject)_(staff|help_report)_(\d{5,25})$/;
    for (const kind of ["staff", "help_report"] as const) {
      for (const button of buttons(kind, "585841275765522442")) expect(button.id).toMatch(pattern);
    }
  });

  it("respingerea cere un motiv, dar îl poți lăsa gol", () => {
    const modal = ticketRejectReasonModal("staff", "585841275765522442").toJSON();
    expect(modal.custom_id).toBe("ticket_form_decide_staff_585841275765522442");
    expect(modal.custom_id).toMatch(/^ticket_form_decide_(staff|help_report)_(\d{5,25})$/);
    const row = modal.components[0]!;
    if (!("components" in row)) throw new Error("Expected a modal action row");
    const input = row.components[0]!;
    expect(input).toMatchObject({ custom_id: "decision_reason", required: false, style: 2 });
  });
});
