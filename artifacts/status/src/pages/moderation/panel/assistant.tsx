/**
 * Asistentul AI de configurare (/asistent-ai): vorbești cu el ca pe chat, el
 * schimbă singur setările și scrie sub răspuns ce a schimbat. Orice rundă se
 * poate anula cu un click.
 */
import "./panel.css";
import "./assistant.css";
import React, { useCallback, useEffect, useState } from "react";
import { apiFetchWithMeta, useActiveGuild } from "../../../hooks/use-moderation-api";
import { AssistantChat, RunBox } from "./AssistantChat";
import { undoAssistantRun, useAssistant, type AssistantRun } from "./assistant-store";

const EXAMPLES = [
  "Fă un rol Helper care poate da warn, mute și unmute, și pune-l la baza scării de grade.",
  "Pornește activitatea staffului, cu propunerile pe #staff.",
  "Pornește anti-spam și anti-flood cu setări potrivite pentru un server de 500 de membri.",
];

export function AssistantPage() {
  const { guildId } = useActiveGuild();
  const assistant = useAssistant(guildId);
  const [history, setHistory] = useState<AssistantRun[]>([]);

  const loadHistory = useCallback(async () => {
    if (!guildId) return;
    try {
      const { data } = await apiFetchWithMeta<{ runs: AssistantRun[] }>(`/guilds/${guildId}/assistant/runs`);
      setHistory(data.runs);
    } catch { /* istoricul e doar un bonus */ }
  }, [guildId]);
  useEffect(() => { void loadHistory(); }, [loadHistory, assistant.changedAt]);

  const inChat = new Set(assistant.chat.map((item) => item.run?.id).filter(Boolean));
  const older = history.filter((run) => !inChat.has(run.id));

  return (
    <div className="pn as" data-testid="assistant-page" style={{ "--tc": "#8FD3C8" } as React.CSSProperties}>
      <header className="as-head">
        <h1>Asistentul de configurare</h1>
        <p>Spune-i ce vrei, ca pe chat. Schimbă singur setările și îți scrie ce a făcut; orice poți anula. Nu umblă la accesul în panou, nu dă permisiuni Discord și nu șterge nimic. Îl ai și pe orice pagină: ochiul din colț.</p>
      </header>
      <AssistantChat guildId={guildId} examples={EXAMPLES} />
      {older.length ? (
        <details className="as-history">
          <summary>Ce a mai schimbat asistentul ({older.length})</summary>
          {older.map((run) => (
            <div key={run.id} className="as-old">
              <p className="as-old-req">„{run.request}” <small>{new Date(run.createdAt).toLocaleString("ro-RO")}</small></p>
              <RunBox run={run} onUndo={(id) => void undoAssistantRun(id)} busy={assistant.undoing === run.id} />
            </div>
          ))}
        </details>
      ) : null}
    </div>
  );
}
