/**
 * Promovare: ce se postează în canalele alese apare pe site ca listă de
 * servere, cu buton spre serverul original. Aici se aleg canalele, se
 * importă istoricul și se ascund postările nepotrivite.
 */
import "./panel.css";
import "./promo.css";
import { useCallback, useEffect, useRef, useState } from "react";
import { Redirect } from "wouter";
import { ownerOnMain } from "./hub-model";
import { apiFetchWithMeta, useActiveGuild, useModerationMetadata, useSession } from "../../../hooks/use-moderation-api";
import { PageHead, PanelState } from "./draft";
import { Ico, IdPicker, Note, SectionCard, Spinner, SwitchField, cx, messageChannelOptions } from "./fields";
import {
  DEFAULT_PROMO_CONFIG, PROMO_FILTERS, purgeSummary, type PromoPurgeProgress, PROMO_MAX_CHANNELS, PROMO_MAX_SWEEP_CHANNELS, importSummary, inviteStatusLabel, promoConfigChanged, readsMessagesProblem,
  validSinceDate, type PromoAdminListing, type PromoConfig, type PromoFilter, type PromoImportProgress, type PromoOverview,
} from "./promo-model";

const PAGE_SIZE = 20;
const errorText = (error: unknown, fallback: string) => (error instanceof Error && error.message ? error.message : fallback);

export function PromoPage() {
  const { guildId } = useActiveGuild();
  const { session } = useSession();
  const { data: metadata } = useModerationMetadata(guildId);
  const activeGuild = useRef(guildId);
  activeGuild.current = guildId;

  const [overview, setOverview] = useState<PromoOverview | null>(null);
  const [draft, setDraft] = useState<PromoConfig>(DEFAULT_PROMO_CONFIG);
  const [status, setStatus] = useState<"loading" | "error" | "ready">("loading");
  const [loadError, setLoadError] = useState<Error | null>(null);
  const [reload, setReload] = useState(0);
  const loadedGuild = useRef<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [saveState, setSaveState] = useState<{ tone: "info" | "bad"; text: string } | null>(null);

  useEffect(() => {
    setSaveState(null);
    if (!guildId) return;
    const controller = new AbortController();
    // O reîncărcare în fundal (după import, după ascundere) nu golește pagina și nu pierde ce ai scris.
    const background = loadedGuild.current === guildId;
    if (!background) setStatus("loading");
    void apiFetchWithMeta<PromoOverview>(`/guilds/${guildId}/promo`, { signal: controller.signal })
      .then(({ data }) => {
        if (controller.signal.aborted) return;
        setOverview(data);
        if (!background) setDraft(data.config);
        loadedGuild.current = guildId;
        setStatus("ready");
      })
      .catch((error: unknown) => {
        if (controller.signal.aborted || background) return;
        setLoadError(new Error(errorText(error, "Setările promovării nu au putut fi încărcate.")));
        setStatus("error");
      });
    return () => controller.abort();
  }, [guildId, reload]);

  // Doar proprietarul, doar pe Regatul Cenușii: pentru oricine altcineva pagina nu există.
  if (!ownerOnMain(Boolean(session?.isBotOwner), guildId)) return <Redirect to="/" replace />;
  if (!guildId) return <div className="pn"><p className="pn-fh">Alege un server ca să setezi promovarea.</p></div>;
  if (status !== "ready" || !overview) {
    return <PanelState status={status === "error" ? "error" : "loading"} error={loadError} onRetry={() => setReload((value) => value + 1)} loadingText="Se încarcă promovarea…" />;
  }

  const changed = promoConfigChanged(overview.config, draft);
  const needsChannel = draft.enabled && draft.channelIds.length === 0;
  const set = <K extends keyof PromoConfig>(key: K, value: PromoConfig[K]) => { setSaveState(null); setDraft((current) => ({ ...current, [key]: value })); };

  const save = async () => {
    if (saving || needsChannel) return;
    const savingGuild = guildId;
    setSaving(true); setSaveState(null);
    try {
      const { data } = await apiFetchWithMeta<{ config: PromoConfig }>(`/guilds/${savingGuild}/promo`, { method: "PUT", body: JSON.stringify(draft) });
      if (activeGuild.current !== savingGuild) return;
      setOverview((current) => (current ? { ...current, config: data.config } : current));
      setDraft(data.config);
      setSaveState({ tone: "info", text: "Salvat. Botul urmărește canalele alese." });
    } catch (error) {
      if (activeGuild.current === savingGuild) setSaveState({ tone: "bad", text: errorText(error, "Nu am putut salva.") });
    } finally {
      setSaving(false);
    }
  };

  const channels = messageChannelOptions(metadata?.channels, { textOnly: true });
  const siteLink = overview.siteOrigin ? `${overview.siteOrigin}/promovare` : "/promovare";

  return (
    <div className="pn" data-testid="promo-panel">
      <PageHead
        icon={<Ico name="mega" />}
        guildName={metadata?.guild.name ?? "Serverul meu"}
        title="Promovare"
        lede="Ce se postează în canalele alese apare pe site, într-o listă de servere, cu buton spre serverul original. Pe Discord, botul răspunde postării cu un buton spre site."
        summary={(
          <div className="pn-sum" data-testid="promo-summary">
            <b>{overview.counts.servers}</b> {overview.counts.servers === 1 ? "server pe site" : "servere pe site"}
            <a className="promo-link" href={siteLink} target="_blank" rel="noopener noreferrer">Deschide pagina</a>
          </div>
        )}
      />

      {!overview.readsMessages.ok ? (
        <Note tone="warn" role="alert" testId="promo-no-content">
          <b>{readsMessagesProblem(overview.readsMessages.reason)}</b> Fără asta botul nu vede linkurile din postări, deci nu poate face lista.
          Pune ORACLE_MESSAGE_CONTENT_ENABLED=true, pornește „Message Content Intent” în Developer Portal și redeploy-ează.
        </Note>
      ) : null}

      {overview.cannotDeleteIn?.length ? (
        <Note tone="warn" role="alert" testId="promo-no-delete">
          <b>Botul nu poate șterge mesajele cu invitații moarte în {overview.cannotDeleteIn.map((id) => `#${metadata?.channels?.find((c) => c.id === id)?.name ?? id}`).join(", ")}.</b> Îi lipsește permisiunea „Manage Messages” în canal. Le ascunde de pe site, dar rămân în Discord până i-o dai.
        </Note>
      ) : null}

      <SectionCard title="Canalele de promovare" small={draft.enabled ? "pornit" : "oprit"} testId="promo-settings">
        <div className="pn-fields">
          <SwitchField label="Promovarea pe site" hint="Oprită, lista de pe site rămâne goală și botul nu mai urmărește canalele." checked={draft.enabled} onChange={(next) => set("enabled", next)} testId="switch-promo-enabled" />
          <IdPicker
            label="Canalele" kind="channel" options={channels} selected={draft.channelIds} max={PROMO_MAX_CHANNELS}
            onChange={(next) => set("channelIds", next)} testId="promo-channels"
            hint="Botul trebuie să vadă canalul și istoricul lui."
          >
            {needsChannel ? <p className="pn-err" role="alert">Alege cel puțin un canal ca să pornești promovarea.</p> : null}
          </IdPicker>
          <SwitchField label="Doar postări cu invitație" hint="O postare apare pe site doar dacă are un link de invitație Discord care merge." checked={draft.requireInvite} onChange={(next) => set("requireInvite", next)} testId="switch-promo-require-invite" />
          <SwitchField label="Botul răspunde cu „Vezi pe site”" hint="Un răspuns scurt sub postare, cu buton spre pagina ei de pe site." checked={draft.replyWithSiteLink} onChange={(next) => set("replyWithSiteLink", next)} testId="switch-promo-reply" />
        </div>
        <div className="promo-actions">
          <button type="button" className="pn-btn" onClick={save} disabled={!changed || saving || needsChannel} data-testid="button-save-promo">
            {saving ? <Spinner /> : <Ico name="check" />}Salvează
          </button>
          {saveState ? <span className={cx("promo-state", saveState.tone === "bad" && "is-bad")} role={saveState.tone === "bad" ? "alert" : "status"}>{saveState.text}</span> : null}
        </div>
      </SectionCard>

      <PurgeCard guildId={guildId} initial={overview.purge} promoChannels={overview.config.channelIds.length} sweepIds={overview.config.sweepChannelIds ?? []} channels={channels} onFinished={() => setReload((value) => value + 1)} />

      <ImportCard
        guildId={guildId} initial={overview.import} canRun={!changed && overview.config.channelIds.length > 0 && overview.readsMessages.ok}
        blockedReason={changed ? "Salvează întâi setările." : overview.config.channelIds.length === 0 ? "Alege și salvează un canal." : !overview.readsMessages.ok ? "Botul nu citește textul mesajelor." : null}
        onFinished={() => setReload((value) => value + 1)}
      />

      <Listings guildId={guildId} refreshKey={overview.counts.total} onChanged={() => setReload((value) => value + 1)} />
    </div>
  );
}

function ImportCard({ guildId, initial, canRun, blockedReason, onFinished }: {
  guildId: string; initial: PromoImportProgress; canRun: boolean; blockedReason: string | null; onFinished: () => void;
}) {
  const [progress, setProgress] = useState<PromoImportProgress>(initial);
  const [since, setSince] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [starting, setStarting] = useState(false);
  const wasRunning = useRef(initial.state === "running");
  const activeGuild = useRef(guildId);
  activeGuild.current = guildId;

  const running = progress.state === "running";
  useEffect(() => {
    if (!running) {
      if (wasRunning.current) { wasRunning.current = false; onFinished(); }
      return;
    }
    wasRunning.current = true;
    const timer = window.setInterval(() => {
      void apiFetchWithMeta<{ import: PromoImportProgress }>(`/guilds/${guildId}/promo/import`)
        .then(({ data }) => { if (activeGuild.current === guildId) setProgress(data.import); })
        .catch(() => undefined);
    }, 2000);
    return () => window.clearInterval(timer);
  }, [running, guildId, onFinished]);

  const sinceBad = since !== "" && !validSinceDate(since);
  const start = async () => {
    if (starting || running || !canRun || sinceBad) return;
    setStarting(true); setError(null);
    try {
      const { data } = await apiFetchWithMeta<{ import: PromoImportProgress }>(`/guilds/${guildId}/promo/import`, {
        method: "POST", body: JSON.stringify(since ? { since } : {}),
      });
      if (activeGuild.current === guildId) setProgress(data.import);
    } catch (failure) {
      setError(errorText(failure, "Importul nu a pornit."));
    } finally {
      setStarting(false);
    }
  };

  const summary = importSummary(progress);
  return (
    <SectionCard title="Postările de dinainte" small="import din istoric" testId="promo-import">
      <p className="pn-fh promo-intro">
        Botul citește istoricul canalelor și adaugă pe site și postările vechi. Poți relua importul oricând: nu apar dubluri, iar ce s-a șters pe Discord dispare și de pe site.
      </p>
      <div className="promo-actions">
        <label className="promo-since">
          <span className="pn-lbl">De la data (opțional)</span>
          <input className="pn-inp" type="date" value={since} max={new Date().toISOString().slice(0, 10)} onChange={(event) => setSince(event.target.value)} disabled={running} data-testid="input-promo-since" aria-invalid={sinceBad} />
        </label>
        <button type="button" className="pn-btn" onClick={start} disabled={!canRun || running || starting || sinceBad} data-testid="button-promo-import">
          {running || starting ? <Spinner /> : <Ico name="refresh" />}{running ? "Se importă…" : "Importă istoricul"}
        </button>
      </div>
      {sinceBad ? <p className="pn-err" role="alert">Alege o zi care există și nu e în viitor.</p> : null}
      {!canRun && blockedReason && !running ? <p className="pn-fh" role="status">{blockedReason}</p> : null}
      {error ? <p className="pn-err" role="alert">{error}</p> : null}
      {summary ? <p className={cx("promo-progress", progress.state === "error" && "is-bad")} role="status" data-testid="promo-import-status">{summary}</p> : null}
    </SectionCard>
  );
}

function Listings({ guildId, refreshKey, onChanged }: { guildId: string; refreshKey: number; onChanged: () => void }) {
  const [filter, setFilter] = useState<PromoFilter>("all");
  const [search, setSearch] = useState("");
  const [query, setQuery] = useState("");
  const [page, setPage] = useState(1);
  const [data, setData] = useState<{ total: number; items: PromoAdminListing[] } | null>(null);
  const [state, setState] = useState<"loading" | "error" | "ready">("loading");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<number | null>(null);
  const [tick, setTick] = useState(0);

  useEffect(() => {
    const timer = window.setTimeout(() => { setQuery(search.trim()); setPage(1); }, 300);
    return () => window.clearTimeout(timer);
  }, [search]);

  useEffect(() => {
    const controller = new AbortController();
    setState("loading");
    const params = new URLSearchParams({ filter, page: String(page), pageSize: String(PAGE_SIZE) });
    if (query) params.set("q", query);
    void apiFetchWithMeta<{ total: number; items: PromoAdminListing[] }>(`/guilds/${guildId}/promo/listings?${params}`, { signal: controller.signal })
      .then(({ data: next }) => { if (!controller.signal.aborted) { setData(next); setState("ready"); } })
      .catch((failure: unknown) => { if (!controller.signal.aborted) { setError(errorText(failure, "Lista nu a putut fi încărcată.")); setState("error"); } });
    return () => controller.abort();
  }, [guildId, filter, query, page, tick, refreshKey]);

  const toggle = useCallback(async (item: PromoAdminListing) => {
    setBusy(item.id); setError(null);
    try {
      await apiFetchWithMeta(`/guilds/${guildId}/promo/listings/${item.id}`, { method: "PATCH", body: JSON.stringify({ hidden: !item.hidden }) });
      setTick((value) => value + 1);
      onChanged();
    } catch (failure) {
      setError(errorText(failure, "Nu am putut schimba postarea."));
    } finally {
      setBusy(null);
    }
  }, [guildId, onChanged]);

  const pages = data ? Math.max(1, Math.ceil(data.total / PAGE_SIZE)) : 1;
  return (
    <SectionCard title="Postările găsite" small={data ? `${data.total}` : undefined} testId="promo-listings">
      <div className="promo-tools">
        <div className="promo-filters" role="group" aria-label="Filtru">
          {PROMO_FILTERS.map(([id, label]) => (
            <button key={id} type="button" className={cx("promo-chip", filter === id && "is-on")} aria-pressed={filter === id} onClick={() => { setFilter(id); setPage(1); }} data-testid={`button-promo-filter-${id}`}>{label}</button>
          ))}
        </div>
        <input className="pn-inp promo-search" type="search" placeholder="Caută după nume sau text" aria-label="Caută în postări" value={search} onChange={(event) => setSearch(event.target.value)} data-testid="input-promo-admin-search" />
      </div>
      {error ? <p className="pn-err" role="alert">{error}</p> : null}
      {state === "loading" && !data ? <div className="pn-state" role="status"><Spinner /><span className="pn-sr">Se încarcă postările…</span></div> : null}
      {data && data.items.length === 0 ? (
        <p className="pn-fh promo-empty" role="status" data-testid="promo-admin-empty">
          {query || filter !== "all" ? "Nicio postare nu se potrivește." : "Încă nu e nicio postare. Pornește importul sau așteaptă prima postare nouă din canal."}
        </p>
      ) : null}
      {data && data.items.length > 0 ? (
        <ul className={cx("promo-rows", state === "loading" && "is-loading")}>
          {data.items.map((item) => {
            const invite = inviteStatusLabel(item.inviteStatus);
            return (
              <li key={item.id} className={cx("promo-row", item.hidden && "is-hidden")} data-testid={`promo-admin-row-${item.id}`}>
                <div className="promo-row-main">
                  <b>{item.server.name}</b>
                  <span className="promo-row-by">postat de {item.authorName}</span>
                  <p>{item.excerpt}</p>
                  <div className="promo-row-meta">
                    <span className={cx("promo-badge", `is-${invite.tone}`)}>{invite.text}</span>
                    {item.hidden ? <span className="promo-badge is-bad">Ascunsă de pe site</span> : null}
                    <a href={item.discordUrl} target="_blank" rel="noopener noreferrer">Mesajul pe Discord</a>
                  </div>
                </div>
                <button type="button" className="pn-btn-ghost pn-btn-sm" onClick={() => toggle(item)} disabled={busy === item.id} data-testid={`button-promo-hide-${item.id}`}>
                  {busy === item.id ? <Spinner /> : null}{item.hidden ? "Arată pe site" : "Ascunde"}
                </button>
              </li>
            );
          })}
        </ul>
      ) : null}
      {pages > 1 ? (
        <div className="promo-pager">
          <button type="button" className="pn-btn-ghost pn-btn-sm" onClick={() => setPage((value) => Math.max(1, value - 1))} disabled={page <= 1}>Înapoi</button>
          <span>Pagina {page} din {pages}</span>
          <button type="button" className="pn-btn-ghost pn-btn-sm" onClick={() => setPage((value) => Math.min(pages, value + 1))} disabled={page >= pages}>Înainte</button>
        </div>
      ) : null}
    </SectionCard>
  );
}

/** Curățenia la cerere: verifică acum toate invitațiile și șterge din canal mesajele cu invitații moarte. */
function PurgeCard({ guildId, initial, promoChannels, sweepIds, channels, onFinished }: {
  guildId: string; initial?: PromoPurgeProgress; promoChannels: number; sweepIds: string[];
  channels: Parameters<typeof IdPicker>[0]["options"]; onFinished: () => void;
}) {
  const [selected, setSelected] = useState<string[]>(sweepIds);
  useEffect(() => { setSelected(sweepIds); }, [sweepIds.join(",")]);
  const canRun = promoChannels > 0 || selected.length > 0;
  const [progress, setProgress] = useState<PromoPurgeProgress | undefined>(initial);
  const [error, setError] = useState<string | null>(null);
  const [starting, setStarting] = useState(false);
  const running = progress?.state === "running";
  const finished = useRef(onFinished);
  finished.current = onFinished;

  useEffect(() => { setProgress(initial); }, [initial]);
  useEffect(() => {
    if (!running) return;
    const timer = window.setInterval(() => {
      void apiFetchWithMeta<{ purge: PromoPurgeProgress }>(`/guilds/${guildId}/promo/purge-dead`)
        .then(({ data }) => { setProgress(data.purge); if (data.purge.state === "done") finished.current(); })
        .catch(() => undefined);
    }, 1500);
    return () => window.clearInterval(timer);
  }, [guildId, running]);

  const start = async () => {
    setStarting(true); setError(null);
    try {
      const { data } = await apiFetchWithMeta<{ purge: PromoPurgeProgress }>(`/guilds/${guildId}/promo/purge-dead`, { method: "POST", body: JSON.stringify({ channelIds: selected }) });
      setProgress(data.purge);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Nu a mers. Încearcă din nou.");
    } finally {
      setStarting(false);
    }
  };

  return (
    <SectionCard title="Invitații moarte" small="se verifică singure la 2 ore" testId="promo-purge">
      <p className="pn-fh">Botul verifică singur invitațiile noi. Butonul citește <b>tot istoricul</b> canalelor de promovare și al canalelor alese mai jos, inclusiv mesajele vechi de dinainte de bot, și șterge fiecare mesaj în care invitația e expirată. La canale mari durează câteva minute.</p>
      <div className="pn-fields">
        <IdPicker
          label="Și în aceste canale" kind="channel" options={channels} selected={selected} max={PROMO_MAX_SWEEP_CHANNELS}
          onChange={setSelected} testId="promo-sweep-channels"
          hint="Orice canal de pe server. Aici botul doar șterge mesajele cu invitații moarte, nu pune nimic pe site. Alegerea se ține minte când apeși butonul."
        />
      </div>
      <div className="promo-actions">
        <button type="button" className="pn-btn" onClick={() => void start()} disabled={!canRun || running || starting} data-testid="button-promo-purge">
          {running || starting ? <Spinner /> : <Ico name="trash" />}Șterge acum invitațiile moarte
        </button>
        {progress && progress.state !== "idle" ? <span className="promo-state" role="status">{purgeSummary(progress)}</span> : null}
        {error ? <span className="promo-state is-bad" role="alert">{error}</span> : null}
      </div>
    </SectionCard>
  );
}
