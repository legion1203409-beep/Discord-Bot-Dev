import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { TICKET_SCENES, openLabel, sceneFor } from "./ticket-scenes";
import { DEFAULT_SUPPORT_TICKETS, formCategories, singlePanel, supportTicketsOf, type SupportCategory } from "./tickets-model";

const bot = (file: string) => readFileSync(new URL(`../../../../../api-server/src/bot/${file}`, import.meta.url), "utf8");

describe("panourile de tichete din previzualizare", () => {
  it("au aceleași texte, culori și butoane ca pe Discord", () => {
    const view = bot("ticket-panel-view.ts"), tickets = bot("support-tickets.ts");
    for (const [scene, item] of Object.entries(TICKET_SCENES)) {
      expect(view, scene).toContain(`${scene}: { color: 0x${item.color.slice(1)}, title: "${item.title}", note: "${item.note}"`);
      for (const step of item.steps) expect(view, scene).toContain(`"${step}"`);
    }
    const rules = (source: string) => source.slice(source.indexOf("export function sceneFor"), source.indexOf('return "Deschide";')).replace(/\/\*\*[^\n]*\n/g, "");
    expect(rules(readFileSync(new URL("./ticket-scenes.ts", import.meta.url), "utf8"))).toBe(rules(view));
    expect(tickets).toContain(JSON.stringify(DEFAULT_SUPPORT_TICKETS.panelDescription));
    const config = { tickets: { categories: { staff: "1", partnership: "2", help_report: "3", appeal: "4" } } };
    for (const category of [...DEFAULT_SUPPORT_TICKETS.categories, ...formCategories(config)]) expect(tickets).toContain(`"${category.description}"`);
  });
  it("aleg sala și textul butonului după nume", () => {
    expect(["Contestație ban", "Parteneriate", "Vreau în staff", "Problemă tehnică", "Cumpără rol"].map(sceneFor)).toEqual(["appeal", "partnership", "staff", "help_report", "general"]);
    expect(["Contestație", "Parteneriat", "Aplică la staff", "Ajutor / raport", "Raportează un membru", "Problemă tehnică", "Întrebări despre server", "Cumpără rol"].map(openLabel)).toEqual(["Contestă", "Propune", "Aplică", "Cere ajutor", "Raportează", "Spune-ne", "Întreabă", "Deschide"]);
  });
  it("pe canalul lui, un formular vorbește cu textul formularului, iar un tichet scris de server cu al serverului", () => {
    const flows = { staff: { title: "🛡️ Vrei să aperi regatul?", panelDescription: "Căutăm oameni.", requirementsText: "Tag-ul e obligatoriu.", startButtonLabel: "Aplică acum" } };
    const config = { tickets: { categories: { staff: "1" }, flows } }, [form] = formCategories(config);
    expect(singlePanel(config, form!)).toMatchObject({ scene: "staff", title: "🛡️ Vrei să aperi regatul?", body: "Căutăm oameni.", button: "🛡️ Aplică acum", hall: { title: "Aplică la staff", note: TICKET_SCENES.staff.note } });
    expect(singlePanel(config, form!).blocks[0]).toContain("Tag-ul e obligatoriu.");
    const own: SupportCategory = { ...supportTicketsOf({}).categories[0]!, label: "Cumpără rol", emoji: "💎", description: "Rolurile speciale." };
    expect(singlePanel(config, own)).toMatchObject({ scene: "general", title: "💎 Cumpără rol", body: "Rolurile speciale.", button: "💎 Deschide tichetul", hall: { note: "Rolurile speciale." } });
  });
});
