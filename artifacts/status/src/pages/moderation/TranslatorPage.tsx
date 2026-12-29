import { useEffect, useState } from "react";
import { apiFetchWithMeta, useActiveGuild, useModerationMetadata } from "../../hooks/use-moderation-api";
import { requestManualTranslation } from "./translator-model";
import { PageReset } from "./panel/reset";

const MAX_DAILY_LIMIT = 10_000;

type TranslationSettings = {
  channelId: string | null;
  dailyLimit: number;
  usedToday: number;
  remainingToday: number;
  limitReached: boolean;
  resetsAt: string;
};

function usageFields(settings: TranslationSettings): Omit<TranslationSettings, "channelId"> {
  const { dailyLimit, usedToday, remainingToday, limitReached, resetsAt } = settings;
  return { dailyLimit, usedToday, remainingToday, limitReached, resetsAt };
}

const languages = [
  ["Romanian", "Română"], ["English", "Engleză"], ["French", "Franceză"], ["German", "Germană"], ["Spanish", "Spaniolă"],
] as const;

export function TranslatorPage() {
  const { guildId } = useActiveGuild();
  const metadata = useModerationMetadata(guildId);
  const [channelId, setChannelId] = useState("");
  const [dailyLimit, setDailyLimit] = useState("500");
  const [usage, setUsage] = useState<Omit<TranslationSettings, "channelId"> | null>(null);
  const [text, setText] = useState("");
  const [targetLanguage, setTargetLanguage] = useState<(typeof languages)[number][0]>("Romanian");
  const [translated, setTranslated] = useState("");
  const [status, setStatus] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!guildId) return;
    let active = true;
    setUsage(null);
    setStatus("");
    const fetchSettings = () => apiFetchWithMeta<TranslationSettings>(`/guilds/${guildId}/translation`);
    const refresh = () => fetchSettings()
      .then(({ data }) => {
        if (!active) return;
        setChannelId(data.channelId ?? "");
        setDailyLimit(String(data.dailyLimit));
        setUsage(usageFields(data));
      });
    void refresh()
      .catch(() => { if (active) setStatus("Nu s-au putut încărca setările traducătorului."); });
    const timer = window.setInterval(() => {
      void fetchSettings().then(({ data }) => {
        if (active) setUsage(usageFields(data));
      }).catch(() => undefined);
    }, 30_000);
    return () => { active = false; window.clearInterval(timer); };
  }, [guildId]);

  const saveSettings = async () => {
    if (!guildId) return;
    const limit = Number(dailyLimit);
    if (!Number.isInteger(limit) || limit < 1 || limit > MAX_DAILY_LIMIT) {
      setStatus(`Limita zilnică trebuie să fie între 1 și ${MAX_DAILY_LIMIT}.`);
      return;
    }
    setBusy(true);
    try {
      const { data } = await apiFetchWithMeta<TranslationSettings>(`/guilds/${guildId}/translation`, {
        method: "PUT", body: JSON.stringify({ channelId: channelId || null, dailyLimit: limit }),
      });
      setUsage(usageFields(data));
      setStatus(channelId ? "Setările au fost salvate. Traducerea automată în română este activată în canal." : "Setările au fost salvate. Traducerea automată este oprită.");
    } catch (error) {
      setStatus(error instanceof Error ? error.message : "Setarea nu s-a putut salva.");
    } finally { setBusy(false); }
  };

  const refreshUsage = async () => {
    if (!guildId) return;
    try {
      const { data } = await apiFetchWithMeta<TranslationSettings>(`/guilds/${guildId}/translation`);
      setUsage(usageFields(data));
    } catch { /* Keep the last known quota status visible if a refresh fails. */ }
  };

  const translate = async () => {
    if (!guildId || !text.trim()) return;
    setBusy(true);
    setStatus("");
    setTranslated("");
    try {
      const result = await requestManualTranslation(apiFetchWithMeta, guildId, text, targetLanguage);
      setTranslated(result.translatedText ?? "");
      setStatus(result.errorMessage ?? "");
    } finally {
      await refreshUsage();
      setBusy(false);
    }
  };

  const channels = (metadata.data?.channels ?? []).filter((channel) => channel.type === 0 || channel.type === "GuildText");
  return (
    <main className="mx-auto w-full max-w-4xl space-y-6 p-6" data-testid="translator-page">
      <PageReset name="Traducător" onReset={() => { setChannelId(""); setDailyLimit("500"); setStatus("Setările de început sunt în formular. Salvează ca să rămână așa."); }} />
      <header><p className="text-xs uppercase tracking-[.2em] text-muted-foreground">Instrument AI</p>
        <h1 className="mt-2 text-3xl font-semibold">Traducător</h1>
        <p className="mt-2 text-muted-foreground">Traduce manual text sau activează traducerea automată în română pentru un canal.</p>
      </header>
      <section className="mod-card space-y-4 rounded-xl border p-5">
        <h2 className="text-xl font-medium">Traducere automată în canal</h2>
        <p className="text-sm text-muted-foreground">Mesajele scrise de membri în canalul ales primesc răspuns cu traducerea în română. Mesajele botului nu sunt retraduse.</p>
        {metadata.data?.botCapabilities?.messageContent === false
          ? <p role="alert" className="rounded-md border border-amber-500/40 p-3 text-sm">Activează Message Content Intent în Discord Developer Portal; fără el, botul nu poate citi mesajele de tradus.</p>
          : null}
        <label className="block text-sm">Limită zilnică de traduceri pentru server
          <input className="mt-2 block w-full rounded-md border bg-background p-3" type="number" min={1} max={MAX_DAILY_LIMIT} step={1} value={dailyLimit} onChange={(event) => setDailyLimit(event.target.value)} data-testid="translation-daily-limit" />
        </label>
        <p className="text-xs text-muted-foreground">Limita se aplică traducerilor automate și manuale. Fiecare cerere inițiată este numărată, inclusiv cele care eșuează.</p>
        {usage ? (
          <div className={`rounded-md border p-3 text-sm ${usage.limitReached ? "border-amber-500/50" : ""}`} role={usage.limitReached ? "alert" : "status"} data-testid="translation-usage">
            {usage.limitReached
              ? <>Limita zilnică a fost atinsă ({usage.usedToday} din {usage.dailyLimit}). Traducerea automată și cea manuală sunt oprite până la {new Date(usage.resetsAt).toLocaleTimeString("ro-RO", { hour: "2-digit", minute: "2-digit", timeZone: "UTC" })} UTC.</>
              : <>Utilizate astăzi: {usage.usedToday} din {usage.dailyLimit}. Mai sunt {usage.remainingToday} traduceri până la limită; resetarea are loc la miezul nopții UTC.</>}
          </div>
        ) : null}
        <label className="block text-sm">Canal
          <select className="mt-2 block w-full rounded-md border bg-background p-3" value={channelId} onChange={(event) => setChannelId(event.target.value)} data-testid="translation-channel">
            <option value="">Oprit</option>
            {channels.map((channel) => <option key={channel.id} value={channel.id}>#{channel.name}</option>)}
          </select>
        </label>
        <button type="button" className="button button--primary" disabled={busy || metadata.loading} onClick={() => void saveSettings()} data-testid="save-translation-channel">Salvează setările</button>
      </section>
      <section className="mod-card space-y-4 rounded-xl border p-5">
        <h2 className="text-xl font-medium">Tradu text manual</h2>
        <label className="block text-sm">Text de tradus
          <textarea className="mt-2 block w-full rounded-md border bg-background p-3" rows={6} maxLength={4000} value={text} onChange={(event) => setText(event.target.value)} placeholder="Scrie sau lipește textul aici…" data-testid="translation-input" />
          <p className="mt-1 text-xs text-muted-foreground">{text.length.toLocaleString("ro-RO")} / 4.000 de caractere</p>
        </label>
        <label className="block text-sm">Tradu în
          <select className="mt-2 block rounded-md border bg-background p-3" value={targetLanguage} onChange={(event) => setTargetLanguage(event.target.value as typeof targetLanguage)}>
            {languages.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select>
        </label>
        <button type="button" className="button button--primary" disabled={busy || !text.trim()} onClick={() => void translate()} data-testid="translate-text">{busy ? "Se traduce…" : "Tradu"}</button>
        {translated ? <div className="rounded-md border p-4" role="status" data-testid="translation-result"><h3 className="mb-2 font-medium">Traducere</h3><p className="whitespace-pre-wrap">{translated}</p></div> : null}
        {status ? <p role="status" className="text-sm text-muted-foreground">{status}</p> : null}
      </section>
    </main>
  );
}
