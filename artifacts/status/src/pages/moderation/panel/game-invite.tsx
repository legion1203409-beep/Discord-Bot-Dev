/** „Hai la joacă!”: invitația din chatul mare spre canalele de joc. Aceeași pe pagina fiecărui joc. */
import React from "react";
import { usePanel } from "./context";
import { ChannelField, Fields, NumField, SectionCard, SwitchField } from "./fields";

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
        <ChannelField label="Chatul" hint="De obicei chatul general. Canalele jocurilor rămân active și ele." value={settings.channelId ?? null} channels={channels} onChange={(next) => put("channelId", next)} />
        <SwitchField
          label="Se poate juca și în chat" testId="game-invite-play"
          hint="Cineva scrie „fazan” sau „lumânarea” pe chat, iar jocul pornește acolo. Merge și cu comanda. Pe un canal se joacă un singur joc odată."
          checked={Boolean(settings.playInChat)} onChange={(next) => put("playInChat", next)}
        />
        <SwitchField
          label="Botul cheamă lumea la joacă" testId="game-invite-enabled"
          hint="Când e lume pe chat, scrie „🎮 Hai la joacă!” cu butoane spre canalele jocurilor pornite. Invitația nouă o șterge pe cea veche."
          checked={Boolean(settings.enabled)} onChange={(next) => put("enabled", next)}
        />
        <NumField label="De câte ori pe zi, maxim" testId="game-invite-max" value={settings.maxPerDay} min={1} max={10} onChange={(next) => put("maxPerDay", next)} />
        <NumField label="De la ora" hint="Ora României." unit=":00" testId="game-invite-from" value={settings.startHour} min={0} max={23} onChange={(next) => put("startHour", next)} />
        <NumField label="Până la ora" unit=":00" testId="game-invite-to" value={settings.endHour} min={0} max={23} onChange={(next) => put("endHour", next)} />
      </Fields>
    </SectionCard>
  );
}
