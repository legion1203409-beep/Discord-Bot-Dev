/**
 * „Publică pe Discord” pentru mesajele ținute de bot într-un canal: panoul
 * „Creează voice” și ghidul staff-ului (botul: api-server/src/bot/kept-panels.ts).
 */
import { useCallback, useEffect, useState } from "react";
import { apiFetchWithMeta, useActiveGuild } from "../../../hooks/use-moderation-api";
import { usePanel } from "./context";
import { Ico, Note, Spinner } from "./fields";
import { deepEqual } from "./model";
import type { GuideRank } from "./staff-guide-text";

export type KeptInfo = { url: string | null; channelId: string | null; ranks?: GuideRank[]; disabled?: string[] | null };

export function useKeptPanel(kind: "voice-panel" | "staff-guide") {
  const { guildId } = useActiveGuild();
  const [info, setInfo] = useState<KeptInfo | null>(null);
  const [failed, setFailed] = useState(false);
  const load = useCallback(async () => {
    try { setInfo((await apiFetchWithMeta<KeptInfo>(`/guilds/${guildId}/kept-panels/${kind}`)).data); setFailed(false); } catch { setFailed(true); }
  }, [guildId, kind]);
  useEffect(() => { setInfo(null); void load(); }, [load]);
  return { info, failed, load, guildId };
}

/** `section` = partea din setări pe care o arată mesajul: se publică doar ce e salvat. */
export function PublishRow({ kind, section, channelId, kept }: { kind: "voice-panel" | "staff-guide"; section: "voiceRooms" | "staffGuide"; channelId: string | null | undefined; kept: ReturnType<typeof useKeptPanel> }) {
  const { config, saved } = usePanel();
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ bad: boolean; text: string } | null>(null);
  const unsaved = !deepEqual(config?.[section], saved?.[section]);
  const posted = Boolean(kept.info?.url && kept.info.channelId === channelId);
  const publish = async () => {
    setBusy(true); setNote(null);
    try {
      const { data } = await apiFetchWithMeta<{ url: string; edited: boolean }>(`/guilds/${kept.guildId}/kept-panels/${kind}/publish`, { method: "POST", body: "{}" });
      setNote({ bad: false, text: data.edited ? "Mesajul de pe Discord a fost actualizat." : "Mesajul e acum pe Discord." });
      await kept.load();
    } catch (error) {
      setNote({ bad: true, text: error instanceof Error ? error.message : "Nu a mers. Încearcă din nou." });
    } finally { setBusy(false); }
  };
  return (
    <div className="kp-row" data-testid={`${kind}-publish-row`}>
      <button type="button" className="pn-btn" disabled={busy || unsaved || !channelId} onClick={() => void publish()} data-testid={`${kind}-publish`}>
        {busy ? <Spinner /> : <Ico name="send" />}{busy ? "Se postează, durează puțin…" : posted ? "Actualizează pe Discord" : "Publică pe Discord"}
      </button>
      {posted ? <a href={kept.info!.url!} target="_blank" rel="noopener noreferrer">Vezi mesajul</a> : null}
      <span className="pn-fh">{!channelId ? "Alege întâi canalul." : unsaved ? "Salvează schimbările, apoi publică." : posted ? "Schimbă mesajul care e deja în canal, nu face altul." : "Botul pune mesajul în canalul ales."}</span>
      {note ? <Note tone={note.bad ? "bad" : "plain"} role={note.bad ? "alert" : "status"}>{note.text}</Note> : null}
    </div>
  );
}
