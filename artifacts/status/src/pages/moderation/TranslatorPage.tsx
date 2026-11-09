import { useEffect, useState } from "react";
import { apiFetchWithMeta, useActiveGuild, useModerationMetadata } from "../../hooks/use-moderation-api";

const languages = [
  ["Romanian", "Română"], ["English", "Engleză"], ["French", "Franceză"], ["German", "Germană"], ["Spanish", "Spaniolă"],
] as const;

export function TranslatorPage() {
  const { guildId } = useActiveGuild();
  const metadata = useModerationMetadata(guildId);
  const [channelId, setChannelId] = useState("");
  const [text, setText] = useState("");
  const [targetLanguage, setTargetLanguage] = useState<(typeof languages)[number][0]>("Romanian");
  const [translated, setTranslated] = useState("");
  const [status, setStatus] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!guildId) return;
    let active = true;
    void apiFetchWithMeta<{ channelId: string | null }>(`/guilds/${guildId}/translation`)
      .then(({ data }) => { if (active) setChannelId(data.channelId ?? ""); })
      .catch(() => { if (active) setStatus("Nu s-au putut încărca setările traducătorului."); });
    return () => { active = false; };
  }, [guildId]);

  const saveChannel = async () => {
    if (!guildId) return;
    setBusy(true);
    try {
      await apiFetchWithMeta(`/guilds/${guildId}/translation`, {
        method: "PUT", body: JSON.stringify({ channelId: channelId || null }),
      });
      setStatus(channelId ? "Traducerea automată în română este activată în canal." : "Traducerea automată este oprită.");
    } catch (error) {
      setStatus(error instanceof Error ? error.message : "Setarea nu s-a putut salva.");
    } finally { setBusy(false); }
  };

  const translate = async () => {
    if (!guildId || !text.trim()) return;
    setBusy(true);
    setStatus("");
    setTranslated("");
    try {
      const { data } = await apiFetchWithMeta<{ translatedText: string }>(`/guilds/${guildId}/translate`, {
        method: "POST", body: JSON.stringify({ text, targetLanguage }),
      });
      setTranslated(data.translatedText);
    } catch (error) {
      setStatus(error instanceof Error ? error.message : "Traducerea nu a reușit. Încearcă din nou.");
    } finally { setBusy(false); }
  };

  const channels = (metadata.data?.channels ?? []).filter((channel) => channel.type === 0 || channel.type === "GuildText");
  return (
    <main className="mx-auto w-full max-w-4xl space-y-6 p-6" data-testid="translator-page">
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
        <label className="block text-sm">Canal
          <select className="mt-2 block w-full rounded-md border bg-background p-3" value={channelId} onChange={(event) => setChannelId(event.target.value)} data-testid="translation-channel">
            <option value="">Oprit</option>
            {channels.map((channel) => <option key={channel.id} value={channel.id}>#{channel.name}</option>)}
          </select>
        </label>
        <button type="button" className="button button--primary" disabled={busy || metadata.loading} onClick={() => void saveChannel()} data-testid="save-translation-channel">Salvează canalul</button>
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
