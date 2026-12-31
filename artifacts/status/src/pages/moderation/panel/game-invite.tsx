/** Jocurile în chatul mare: unde se joacă, canalele care rămân doar cu butonul și invitația „Hai la joacă!”. Aceeași pe pagina fiecărui joc. */
import React, { useState } from "react";
import { apiFetchWithMeta, useActiveGuild } from "../../../hooks/use-moderation-api";
import { usePanel } from "./context";
import { ChannelField, Fields, Ico, Note, NumField, SectionCard, Spinner, SwitchField } from "./fields";
import { deepEqual } from "./model";

export type InviteSettings = { enabled?: boolean; playInChat?: boolean; channelId?: string | null; maxPerDay?: number; startHour?: number; endHour?: number };
export const inviteProblem = (settings: InviteSettings | undefined) =>
  (settings?.enabled || settings?.playInChat) && !settings.channelId ? "Alege chatul pentru jocuri și invitație." : "";

export function GameInvite() {
  const { config, set, channels } = usePanel();
  const settings: InviteSettings = config?.gameInvite ?? {};
  const put = (key: keyof InviteSettings, next: unknown) => set(["gameInvite", key], next);
  return (
    <SectionCard title="Jocurile în chat" small="Aceeași pentru toate jocurile." testId="game-invite">
      <Fields>
        <ChannelField label="Chatul" hint="De obicei chatul general." value={settings.channelId ?? null} channels={channels} onChange={(next) => put("channelId", next)} />
        <SwitchField
          label="Jocurile se joacă în chat" testId="game-invite-play"
          hint="Jocul pornește în chat când cineva scrie „fazan” sau „lumânarea”, dă comanda ori apasă butonul din canalul jocului. Se joacă un singur joc odată. După joc, botul șterge mesajele lui și cuvintele jucate; rezultatul stă 10 minute. Pornirea singură nu merge în chat, acolo cheamă invitația."
          checked={Boolean(settings.playInChat)} onChange={(next) => put("playInChat", next)}
        />
        <SwitchField
          label="Botul cheamă lumea la joacă" testId="game-invite-enabled"
          hint="Când e lume pe chat, scrie „🎮 Hai la joacă!” cu butoane pentru jocurile pornite. Invitația nouă o șterge pe cea veche."
          checked={Boolean(settings.enabled)} onChange={(next) => put("enabled", next)}
        />
        <NumField label="De câte ori pe zi, maxim" testId="game-invite-max" value={settings.maxPerDay} min={1} max={10} onChange={(next) => put("maxPerDay", next)} />
        <NumField label="De la ora" hint="Ora României." unit=":00" testId="game-invite-from" value={settings.startHour} min={0} max={23} onChange={(next) => put("startHour", next)} />
        <NumField label="Până la ora" unit=":00" testId="game-invite-to" value={settings.endHour} min={0} max={23} onChange={(next) => put("endHour", next)} />
      </Fields>
      <TidyChannels inChat={Boolean(settings.playInChat && settings.channelId)} />
    </SectionCard>
  );
}

/** Lasă canalele jocurilor doar cu mesajul fixat; șterge restul, deci cere întâi un „da”. */
function TidyChannels({ inChat }: { inChat: boolean }) {
  const { config, saved } = usePanel();
  const { guildId } = useActiveGuild();
  const [step, setStep] = useState<"idle" | "sure" | "busy">("idle");
  const [note, setNote] = useState<{ bad: boolean; text: string } | null>(null);
  const unsaved = (["gameInvite", "fazan", "lumanare"] as const).some((key) => !deepEqual(config?.[key], saved?.[key]));
  const run = async () => {
    setStep("busy"); setNote(null);
    try {
      const { data } = await apiFetchWithMeta<{ done: string[]; skipped: string[] }>(`/guilds/${guildId}/game-channels/tidy`, { method: "POST", body: "{}" });
      setNote({ bad: !data.done.length, text: data.done.length ? `Gata: ${data.done.map((name) => `#${name}`).join(", ")}.` : "Niciun canal de joc în categoria „Arena jocurilor”. Creează-le întâi din pagina jocului." });
    } catch (error) {
      setNote({ bad: true, text: error instanceof Error ? error.message : "Nu a mers. Încearcă din nou." });
    } finally { setStep("idle"); }
  };
  return (
    <div className="kp-row" data-testid="game-tidy-row">
      {step === "sure" ? (
        <>
          <button type="button" className="pn-btn" onClick={() => void run()} data-testid="game-tidy-yes"><Ico name="trash" />Da, șterge și închide</button>
          <button type="button" className="pn-btn" onClick={() => setStep("idle")}>Renunță</button>
        </>
      ) : (
        <button type="button" className="pn-btn" disabled={step === "busy" || unsaved} onClick={() => (inChat ? setStep("sure") : void run())} data-testid="game-tidy">
          {step === "busy" ? <Spinner /> : <Ico name={inChat ? "lock" : "check"} />}{step === "busy" ? "Durează puțin…" : inChat ? "Lasă canalele doar cu butonul" : "Deschide canalele jocurilor"}
        </button>
      )}
      <span className="pn-fh">{unsaved ? "Salvează schimbările întâi." : inChat ? "În canalele jocurilor rămâne doar mesajul cu butonul: restul mesajelor se șterg și nu mai scrie nimeni acolo." : "Membrii pot scrie din nou în canalele jocurilor."}</span>
      {note ? <Note tone={note.bad ? "bad" : "plain"} role={note.bad ? "alert" : "status"}>{note.text}</Note> : null}
    </div>
  );
}
