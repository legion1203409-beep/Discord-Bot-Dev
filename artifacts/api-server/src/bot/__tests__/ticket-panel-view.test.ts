import { ContainerComponent, MessageFlags } from "discord.js";
import { describe, expect, it, vi } from "vitest";
import { pool } from "@workspace/db";
import { DEFAULT_THEME, hallColor, saveCardTheme } from "../card-theme";
import { DEFAULT_SUPPORT_TICKETS_CONFIG, buildSinglePanel, buildTicketPanel, normalizeSupportTicketsConfig } from "../support-tickets";
import { DEFAULT_TICKET_CONFIG, normalizeTicketConfig } from "../ticket-config";
import { HALL_FILE, componentIds, editPanel, panelPrint } from "../panel-view";
import { TICKET_SCENES } from "../ticket-panel-view";

const HALL = `attachment://${HALL_FILE}`;
/** Mesajul așa cum îl dă înapoi Discord: clasele discord.js și pozele cu adresă de CDN. */
const back = (components: readonly unknown[], picture = "https://cdn.discordapp.com/attachments/1/2/hall.gif?ex=abc") =>
  (JSON.parse(JSON.stringify(components).replaceAll(HALL, picture)) as object[]).map((raw) => Reflect.construct(ContainerComponent, [raw]) as ContainerComponent);
const category = DEFAULT_SUPPORT_TICKETS_CONFIG.categories[0]!;

describe("panoul de tichete", () => {
  it("mesajul venit de pe Discord e recunoscut: butoanele și amprenta lui", () => {
    const sent = buildTicketPanel(DEFAULT_SUPPORT_TICKETS_CONFIG, HALL).components, seen = back(sent);
    expect(componentIds(seen)).toEqual(DEFAULT_SUPPORT_TICKETS_CONFIG.categories.map((item) => `tichet_open_${item.id}`));
    expect(panelPrint(seen)).toBe(panelPrint(sent));
    // Alt text, altă poză sau niciuna: panoul nu mai e la fel.
    expect(panelPrint(seen)).not.toBe(panelPrint(buildTicketPanel({ ...DEFAULT_SUPPORT_TICKETS_CONFIG, panelDescription: "Altceva" }, HALL).components));
    expect(panelPrint(back(sent, "https://i.imgur.com/a.png"))).not.toBe(panelPrint(sent));
    expect(panelPrint(seen)).not.toBe(panelPrint(buildTicketPanel(DEFAULT_SUPPORT_TICKETS_CONFIG, null).components));
  });

  it("textele din start de dinainte se schimbă singure, ale serverului rămân", () => {
    const saved = normalizeSupportTicketsConfig({
      panelDescription: "Alege mai jos ce te aduce aici și apasă butonul.",
      categories: [{ ...category, description: "Cineva încalcă regulile." }, { ...category, id: "x", description: "Scrie-ne orice, frate." }],
    });
    expect(saved.panelDescription).toBe(DEFAULT_SUPPORT_TICKETS_CONFIG.panelDescription);
    expect(saved.categories.map((item) => item.description)).toEqual(["Cineva încalcă regulile? Spune-ne, rămâne între noi.", "Scrie-ne orice, frate."]);
    expect(normalizeSupportTicketsConfig({ panelDescription: "Textul meu" }).panelDescription).toBe("Textul meu");
    const { staff } = normalizeTicketConfig({ flows: { staff: { mode: "custom", title: "Vino în echipă", startButtonLabel: "Deschide aplicația", panelDescription: "Un contract de candidatură pentru Regatul Cenușii. Răspunde sincer la fiecare întrebare." } } }).flows;
    expect(staff).toMatchObject({ mode: "custom", title: "Vino în echipă", startButtonLabel: "Aplică acum", panelDescription: DEFAULT_TICKET_CONFIG.flows.staff.panelDescription });
  });

  it("panoul unui singur fel de tichet vorbește doar despre el, cu scena lui", () => {
    const own = buildSinglePanel("g-panel", DEFAULT_SUPPORT_TICKETS_CONFIG, { ...category, id: "contestatie", label: "Contestație", emoji: "⚖️", description: "Ai fost sancționat? Hai să vorbim." }, HALL);
    const box = own.components[0] as { accent_color?: number }, text = JSON.stringify(own.components);
    expect(own.flags).toBe(MessageFlags.IsComponentsV2);
    expect(own.allowedMentions).toEqual({ parse: [] });
    expect(box.accent_color).toBe(TICKET_SCENES.appeal.color);
    for (const part of ["## ⚖️ Contestație", "Ai fost sancționat? Hai să vorbim.", HALL, "Tichetul îl vedeți doar tu și staff-ul."]) expect(text).toContain(part);
    expect(componentIds(own.components)).toEqual(["tichet_open_contestatie"]);
    // Culoarea aleasă de server are întâietate.
    expect((buildSinglePanel("g-panel", { ...DEFAULT_SUPPORT_TICKETS_CONFIG, color: "#123456" }, category, null).components[0] as { accent_color?: number }).accent_color).toBe(0x123456);
  });

  it("pune forma nouă peste mesajul vechi, iar dacă Discord nu vrea, îl înlocuiește", async () => {
    const payload = { ...buildTicketPanel(DEFAULT_SUPPORT_TICKETS_CONFIG, null), files: [] };
    const make = (code?: number, flagged = false) => ({
      id: "vechi", flags: { has: () => flagged }, delete: vi.fn(async () => undefined), channel: { send: vi.fn(async (_payload: unknown) => ({ id: "nou" })) },
      edit: vi.fn(async (_payload: unknown) => { if (code) throw Object.assign(new Error("Discord"), { code }); }),
    });
    const good = make();
    expect(await editPanel(good as never, payload)).toBe("vechi");
    expect(good.edit.mock.calls[0]![0]).toMatchObject({ content: null, embeds: [], attachments: [], flags: MessageFlags.IsComponentsV2 });
    const refused = make(50035);
    expect(await editPanel(refused as never, payload)).toBe("nou");
    expect(refused.delete).toHaveBeenCalledOnce();
    // Fără drepturi sau cu un panou deja nou, eroarea ajunge la cine a cerut; nu apar dubluri.
    for (const bad of [make(50013), make(50035, true)]) {
      await expect(editPanel(bad as never, payload)).rejects.toThrow("Discord");
      expect(bad.channel.send).not.toHaveBeenCalled();
    }
  });

  it("cu altă temă pe server, scenele calde iau culoarea ei", async () => {
    const query = vi.spyOn(pool, "query").mockResolvedValue({ rows: [] } as never);
    try {
      expect(await hallColor("g-obisnuit", "general")).toBeNull();
      await saveCardTheme("g-gheata", { ...DEFAULT_THEME, name: "Gheață", glow: "#1b5f9e" });
      expect([await hallColor("g-gheata", "general"), await hallColor("g-gheata", "staff"), await hallColor("g-gheata", "appeal")]).toEqual(["#1b5f9e", "#1b5f9e", null]);
    } finally { query.mockRestore(); }
  });
});
