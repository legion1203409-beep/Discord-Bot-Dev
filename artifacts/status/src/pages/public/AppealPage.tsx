import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Flame, LoaderCircle } from "lucide-react";
import {
  APPEAL_ERRORS, APPEAL_MAX, APPEAL_MIN, appealAvatarUrl, appealScreen, appealSteps, appealTorches, formatAppealDate,
  type AppealScreen, type AppealSession, type AppealView,
} from "./appeal-model";
import { canDrawGate } from "./gate/GateView";
import type { GateScene } from "./gate/gate-scene";
import { dateLook } from "./map/growth";
import "./appeal-page.css";

const BASE = "/api/moderation/appeals";

async function call<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(`${BASE}${path}`, {
    credentials: "same-origin",
    ...init,
    headers: { "Content-Type": "application/json", ...(init?.headers ?? {}) },
  });
  const data = await response.json().catch(() => ({})) as { error?: string };
  if (!response.ok) throw new Error(data.error ?? "Ceva n-a mers. Încearcă din nou.");
  return data as T;
}

const REFRESH_MS = 45_000;
const draftKey = (guildId: string | undefined) => `contestatie:${guildId ?? "server"}`;
const readDraft = (guildId: string | undefined) => { try { return localStorage.getItem(draftKey(guildId)) ?? ""; } catch { return ""; } };
const saveDraft = (guildId: string | undefined, text: string) => { try { if (text) localStorage.setItem(draftKey(guildId), text); else localStorage.removeItem(draftKey(guildId)); } catch { /* ciorna e doar o comoditate */ } };

/** Poarta castelului, deschisă doar când banul e scos; torțele spun cât de departe a ajuns contestația. Fără placă video rămâne poza. */
function Gate({ torches, open }: { torches: number; open: boolean }) {
  const host = useRef<HTMLDivElement>(null);
  const gate = useRef<GateScene | null>(null);
  const latest = useRef({ torches, open });
  latest.current = { torches, open };
  useEffect(() => {
    let alive = true;
    if (!canDrawGate()) return;
    void import("./gate/gate-scene").then(({ createGate }) => {
      if (!alive) return;
      gate.current = createGate(host.current!, dateLook(new Date()));
      gate.current.progress(latest.current.torches);
      if (latest.current.open) gate.current.ajar();
    }).catch(() => undefined);
    return () => { alive = false; gate.current?.destroy(); gate.current = null; };
  }, []);
  useEffect(() => { gate.current?.progress(torches); if (open) gate.current?.ajar(); }, [torches, open]);
  return <div className="ap-scene" ref={host} aria-hidden="true" />;
}

function Steps({ screen }: { screen: AppealScreen }) {
  return (
    <ol className="ap-steps">
      {appealSteps(screen).map((step) => (
        <li key={step.label} data-state={step.state} aria-current={step.state === "now" ? "step" : undefined}>{step.label}</li>
      ))}
    </ol>
  );
}

const Quote = ({ from, children }: { from: string; children: ReactNode }) => (
  <figure className="ap-quote"><figcaption>{from}</figcaption><blockquote>{children}</blockquote></figure>
);

export function AppealPage() {
  const params = useMemo(() => new URLSearchParams(window.location.search), []);
  const guildId = params.get("guildId") ?? undefined;
  const urlError = APPEAL_ERRORS[params.get("appeal_error") ?? ""] ?? null;
  const query = guildId ? `?guildId=${encodeURIComponent(guildId)}` : "";
  const [session, setSession] = useState<AppealSession | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [text, setText] = useState(() => readDraft(guildId));
  const [answer, setAnswer] = useState("");
  const [busy, setBusy] = useState(false);
  const [sealed, setSealed] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setSession(await call<AppealSession>(`/session${query}`));
      setLoadError(null);
    } catch (error) {
      setLoadError(error instanceof Error ? error.message : "Nu am putut încărca pagina.");
    }
  }, [query]);
  useEffect(() => { void load(); }, [load]);
  useEffect(() => { document.title = "Contestă banul"; }, []);

  const send = async (path: string, body: Record<string, unknown>, done: () => void) => {
    setBusy(true);
    setFormError(null);
    try {
      const result = await call<{ status: AppealView }>(path, { method: "POST", body: JSON.stringify({ guildId, ...body }) });
      setSession((current) => current && current.authenticated ? { ...current, status: result.status } : current);
      done();
    } catch (error) {
      setFormError(error instanceof Error ? error.message : "Nu am putut trimite.");
    } finally {
      setBusy(false);
    }
  };

  const logout = async () => {
    await call("/logout", { method: "POST", body: "{}" }).catch(() => undefined);
    setSession({ authenticated: false, enabled: true });
  };

  const login = `/api/moderation/oauth/discord?appeal=1${guildId ? `&guildId=${encodeURIComponent(guildId)}` : ""}`;
  const user = session?.authenticated ? session.user : null;
  const status = session?.authenticated ? session.status : null;
  const screen = status ? appealScreen(status) : null;
  const length = text.trim().length;
  const appeal = status?.appeal ?? null;
  const writing = screen === "form" || screen === "rejected-open";
  const waiting = screen === "pending" || screen === "question";

  // Cât așteaptă, răspunsul staff-ului apare singur.
  useEffect(() => {
    if (!waiting) return;
    const check = () => { if (!document.hidden) void load(); };
    const timer = window.setInterval(check, REFRESH_MS);
    document.addEventListener("visibilitychange", check);
    return () => { window.clearInterval(timer); document.removeEventListener("visibilitychange", check); };
  }, [waiting, load]);

  const title = screen === "accepted" ? "Poarta e deschisă" : screen === "rejected-wait" ? "Contestația a fost respinsă"
    : screen === "question" ? "Staff-ul are o întrebare" : screen === "pending" ? "Contestația ta e la staff"
      : screen === "not-banned" ? "Nu ai niciun ban" : "Contestă banul";

  return (
    <div className="ap" data-screen={screen ?? "guest"}>
      <Gate torches={appealTorches(screen, length)} open={screen === "accepted"} />
      <p className="ap-brand">{status?.guild.name ?? (session && !session.authenticated ? session.guildName : null) ?? "Oracolul Cenușii"}</p>
      <svg className="ap-defs" aria-hidden="true"><filter id="ap-burn" x="-3%" y="-3%" width="106%" height="106%"><feTurbulence type="fractalNoise" baseFrequency=".035" numOctaves="4" seed="7" /><feDisplacementMap in="SourceGraphic" scale="17" xChannelSelector="R" yChannelSelector="G" /></filter></svg>
      <main className="ap-letter" aria-live="polite">
        {user ? (
          <div className="ap-user">
            <img src={appealAvatarUrl(user)} alt="" width={34} height={34} />
            <span>{user.name}</span>
            <button type="button" className="ap-link" onClick={() => void logout()}>Alt cont</button>
          </div>
        ) : null}
        <h1>{title}</h1>

        {(urlError || loadError) && <p className="ap-error" role="alert">{urlError ?? loadError}</p>}
        {!session && !loadError && <p className="ap-muted"><LoaderCircle className="ap-spin" size={16} /> Se încarcă…</p>}

        {session && !session.authenticated && (
          <>
            <p>Ai primit ban și nu mai poți deschide un tichet pe server. Scrie-ne de aici, iar staff-ul citește fiecare contestație.</p>
            <ol className="ap-how">
              <li>Te conectezi cu contul Discord care are banul.</li>
              <li>Ne spui ce s-a întâmplat.</li>
              <li>Revii pe pagina asta și vezi răspunsul.</li>
            </ol>
            {session.enabled
              ? <a className="ap-btn" href={login}>Conectează-te cu Discord</a>
              : <p className="ap-error">Contestațiile de pe site sunt oprite acum.</p>}
            <p className="ap-muted">Vedem doar numele și poza contului. Nu putem citi mesaje.</p>
          </>
        )}

        {status && screen ? (
          <>
            {writing || waiting || screen === "rejected-wait" || screen === "accepted" ? <Steps screen={screen} /> : null}
            {status.ban && screen !== "accepted" && screen !== "not-banned" && screen !== "disabled" ? (
              <p className="ap-ban"><b>Motivul banului{status.ban.at ? `, din ${formatAppealDate(status.ban.at)}` : ""}</b>{status.ban.reason || "Fără motiv trecut."}</p>
            ) : null}

            {screen === "disabled" && <p>Contestațiile de pe site sunt oprite pe acest server. Scrie unui staff dacă îl cunoști.</p>}
            {screen === "not-banned" && <p>Contul {user!.name} nu are ban aici, deci nu ai ce contesta. Dacă banul e pe alt cont, apasă „Alt cont”.</p>}

            {writing && (
              <>
                {screen === "rejected-open" && appeal ? (
                  <Quote from="Contestația de dinainte a fost respinsă">{appeal.decisionNote || "Fără explicație trecută."}</Quote>
                ) : null}
                <label htmlFor="ap-text">Ce s-a întâmplat?</label>
                <p className="ap-tips" id="ap-tips">Spune ce ai făcut, ce crezi acum despre asta și de ce să fie scos banul. Sincer și pe scurt ajunge.</p>
                <textarea id="ap-text" aria-describedby="ap-tips ap-count" value={text} maxLength={APPEAL_MAX} rows={7} data-testid="appeal-text"
                  onChange={(event) => { setText(event.target.value); saveDraft(guildId, event.target.value); }} />
                <p className="ap-muted" id="ap-count">{length < APPEAL_MIN ? `Încă ${APPEAL_MIN - length} ${APPEAL_MIN - length === 1 ? "caracter" : "caractere"} până poți trimite` : `${length} din ${APPEAL_MAX}`}</p>
                {formError && <p className="ap-error" role="alert">{formError}</p>}
                <button type="button" className="ap-btn" data-testid="appeal-send" disabled={busy || length < APPEAL_MIN}
                  onClick={() => void send("", { text }, () => { setText(""); saveDraft(guildId, ""); setSealed(true); })}>
                  {busy ? "Se trimite…" : "Trimite contestația"}
                </button>
              </>
            )}

            {screen === "pending" && appeal && (
              <>
                <p>Trimisă pe {formatAppealDate(appeal.createdAt)}. Răspunsul apare aici singur, poți închide pagina și reveni oricând.</p>
                <Quote from="Ce ai scris">{appeal.body}</Quote>
                <span className={`ap-seal${sealed ? " is-new" : ""}`} aria-hidden="true"><Flame size={30} /></span>
              </>
            )}

            {screen === "question" && appeal?.question && (
              <>
                <Quote from="Întrebarea staff-ului">{appeal.question.text}</Quote>
                <label htmlFor="ap-answer">Răspunsul tău</label>
                <textarea id="ap-answer" value={answer} maxLength={1500} rows={5} onChange={(event) => setAnswer(event.target.value)} />
                {formError && <p className="ap-error" role="alert">{formError}</p>}
                <button type="button" className="ap-btn" disabled={busy || answer.trim().length < 2}
                  onClick={() => void send("/answer", { clarificationId: appeal.question!.id, text: answer }, () => { setAnswer(""); setSealed(true); })}
                >{busy ? "Se trimite…" : "Trimite răspunsul"}</button>
              </>
            )}

            {screen === "rejected-wait" && appeal && (
              <>
                {appeal.decisionNote ? <Quote from="Răspunsul staff-ului">{appeal.decisionNote}</Quote> : <p>Staff-ul nu a lăsat o explicație.</p>}
                {status.nextAllowedAt && <p>Poți scrie o contestație nouă după {formatAppealDate(status.nextAllowedAt)}.</p>}
              </>
            )}

            {screen === "accepted" && (
              <>
                <p>Contestația ta a fost acceptată și banul a fost scos. Te poți întoarce pe server.</p>
                {appeal?.decisionNote && <Quote from="Mesajul staff-ului">{appeal.decisionNote}</Quote>}
                {status.inviteUrl && <a className="ap-btn" href={status.inviteUrl}>{status.inviteLabel || "Intră în regat"}</a>}
              </>
            )}
          </>
        ) : null}
      </main>
    </div>
  );
}
