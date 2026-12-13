import { describe, expect, it } from "vitest";
import { TICKET_LOBBY_TOPIC, isTicketLobbyTopic, ownedTicketTopic, privateTicketName, ticketOwnerFromTopic } from "../ticket-lobby";

describe("tichetele deschise de Oracol", () => {
  it("recunoaște canalul public cu panoul", () => {
    expect(isTicketLobbyTopic(TICKET_LOBBY_TOPIC)).toBe(true);
    expect(isTicketLobbyTopic(` ${TICKET_LOBBY_TOPIC} `)).toBe(true);
    expect(isTicketLobbyTopic("altceva")).toBe(false);
    expect(isTicketLobbyTopic(null)).toBe(false);
  });

  it("leagă ticketul privat de proprietarul lui, pentru fiecare fel", () => {
    for (const kind of ["staff", "partnership", "help_report", "appeal"] as const) {
      expect(ticketOwnerFromTopic(ownedTicketTopic(kind, "123456789012345678"))).toEqual({ kind, userId: "123456789012345678" });
    }
    expect(ownedTicketTopic("appeal", "1")).toBe("moderation-appeal:v1:1");
    expect(ticketOwnerFromTopic(TICKET_LOBBY_TOPIC)).toBeNull();
    expect(ticketOwnerFromTopic("oracle-ticket:v1:altceva:1")).toBeNull();
  });

  it("face nume de canal curate", () => {
    expect(privateTicketName("staff", "Ștefan.Ionuț__99")).toBe("aplicatie-stefan-ionut-99");
    expect(privateTicketName("help_report", "😀😀")).toBe("ajutor-membru");
  });
});
