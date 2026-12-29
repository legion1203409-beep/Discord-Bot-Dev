/**
 * Setările Cronica: alegerea canalelor, importul mesajelor vechi și
 * moderarea postărilor care apar pe pagina publică.
 */
import "./panel.css";
import "./promo.css";
import { useCallback, useEffect, useRef, useState } from "react";
import { Redirect } from "wouter";
import { apiFetchWithMeta, useActiveGuild, useModerationMetadata, useSession } from "../../../hooks/use-moderation-api";
import { PageHead, PanelState } from "./draft";
import { Ico, IdPicker, Note, SectionCard, Spinner, SwitchField, cx, messageChannelOptions } from "./fields";
import { ownerOnMain } from "./hub-model";
import {
  DEFAULT_PROMO_CONFIG,
  PROMO_FILTERS,
  PROMO_MAX_CHANNELS,
  PROMO_MAX_SWEEP_CHANNELS,
  importSummary,
  inviteStatusLabel,
  promoConfigBody,
  purgeSummary,
  promoConfigChanged,
  readsMessagesProblem,
  validSinceDate,
  type PromoAdminListing,
  type PromoConfig,
  type PromoFilter,
  type PromoImportProgress,
  type PromoPurgeProgress,
  type PromoOverview,
} from "./promo-model";
import { PageReset } from "./reset";

const PAGE_SIZE = 20;
const errorText = (error: unknown, fallback: string) =>
  error instanceof Error && error.message ? error.message : fallback;

export function PromoPage() {
  const { guildId } = useActiveGuild();
  const { session, loading: sessionLoading } = useSession();
  const allowed = ownerOnMain(Boolean(session?.isBotOwner), guildId);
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
    if (!guildId || !allowed) return;
    const controller = new AbortController();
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
  }, [guildId, reload, allowed]);

  if (sessionLoading) return <PanelState status="loading" error={null} onRetry={() => {}} loadingText="Se verifică accesul…" />;
  if (!allowed) return <Redirect to="/" replace />;
  if (!guildId) return <div className="pn"><p className="pn-fh">Alege un server ca să setezi promovarea.</p></div>;
  if (status !== "ready" || !overview) {
    return (
      <PanelState
        status={status === "error" ? "error" : "loading"}
        error={loadError}
        onRetry={() => setReload((value) => value + 1)}
        loadingText="Se încarcă promovarea…"
      />
    );
  }

  const changed = promoConfigChanged(overview.config, draft);
  const needsChannel = draft.enabled && draft.channelIds.length === 0;
  const set = <K extends keyof PromoConfig>(key: K, value: PromoConfig[K]) => {
    setSaveState(null);
    setDraft((current) => ({ ...current, [key]: value }));
  };

  const save = async () => {
    if (saving || needsChannel) return;
    const savingGuild = guildId;
    setSaving(true);
    setSaveState(null);
    try {
      const { data } = await apiFetchWithMeta<{ config: PromoConfig }>(`/guilds/${savingGuild}/promo`, {
        method: "PUT",
        body: JSON.stringify(promoConfigBody(draft)),
      });
      if (activeGuild.current !== savingGuild) return;
      setOverview((current) => (current ? { ...current, config: data.config } : current));
      setDraft(data.config);
      setSaveState({ tone: "info", text: "Salvat. Botul urmărește canalele alese." });
    } catch (error) {
      if (activeGuild.current === savingGuild) {
        setSaveState({ tone: "bad", text: errorText(error, "Nu am putut salva.") });
      }
    } finally {
      setSaving(false);
    }
  };

  const channels = messageChannelOptions(metadata?.channels, { textOnly: true });
  const siteLink = `${window.location.origin}/cronica-cenusii/`;

  return (
    <div className="pn" data-testid="promo-panel">
      <PageReset name="Promovare" onReset={() => { setSaveState(null); setDraft(structuredClone(DEFAULT_PROMO_CONFIG)); }} />
      <PageHead
        icon={<Ico name="mega" />}
        guildName={metadata?.guild.name ?? "Serverul meu"}
        title="Promovare"
        lede="Alege canalele în care membrii postează invitații. Botul urmărește mesajele, iar serverele apar în Cronica Cenușii."
        summary={(
          <div className="pn-sum" data-testid="promo-summary">
            <b>{overview.counts.servers}</b> {overview.counts.servers === 1 ? "server pe site" : "servere pe site"}
            <a className="promo-link" href={siteLink} target="_blank" rel="noopener noreferrer" data-testid="link-open-cronica">
              Deschide Cronica
            </a>
          </div>
        )}
      />

      {!overview.readsMessages.ok ? (
        <Note tone="warn" role="alert" testId="promo-no-content">
          <b>{readsMessagesProblem(overview.readsMessages.reason)}</b>
          {" "}Fără acces la textul mesajelor, botul nu poate găsi invitațiile.
          Activează ORACLE_MESSAGE_CONTENT_ENABLED=true și „Message Content Intent” în Discord Developer Portal, apoi repornește botul.
        </Note>
      ) : null}

      <SectionCard title="Canalele de promovare" small={draft.enabled ? "pornit" : "oprit"} testId="promo-settings">
        <div className="pn-fields">
          <SwitchField
            label="Promovarea pe site"
            hint="Când este oprită, serverele din canalele alese nu apar în catalog."
            checked={draft.enabled}
            onChange={(next) => set("enabled", next)}
            testId="switch-promo-enabled"
          />
          <IdPicker
            label="Canalele urmărite"
            kind="channel"
            options={channels}
            selected={draft.channelIds}
            max={PROMO_MAX_CHANNELS}
            onChange={(next) => set("channelIds", next)}
            testId="promo-channels"
            hint="Botul are nevoie de acces la canal și la istoricul mesajelor."
          >
            {needsChannel ? <p className="pn-err" role="alert">Alege cel puțin un canal ca să pornești promovarea.</p> : null}
          </IdPicker>
          <SwitchField
            label="Cere o invitație Discord"
            hint="Doar postările cu o invitație Discord validă sau în curs de verificare pot apărea pe site."
            checked={draft.requireInvite}
            onChange={(next) => set("requireInvite", next)}
            testId="switch-promo-require-invite"
          />
          <SwitchField
            label="Răspunde cu linkul către pagină"
            hint="Botul răspunde la o postare nouă cu un buton spre pagina ei din Cronica."
            checked={draft.replyWithSiteLink}
            onChange={(next) => set("replyWithSiteLink", next)}
            testId="switch-promo-reply"
          />
        </div>
        <div className="promo-actions">
          <button
            type="button"
            className="pn-btn"
            onClick={save}
            disabled={!changed || saving || needsChannel}
            data-testid="button-save-promo"
          >
            {saving ? <Spinner /> : <Ico name="check" />}Salvează
          </button>
          {saveState ? (
            <span
              className={cx("promo-state", saveState.tone === "bad" && "is-bad")}
              role={saveState.tone === "bad" ? "alert" : "status"}
              data-testid="status-promo-save"
            >
              {saveState.text}
            </span>
          ) : null}
        </div>
      </SectionCard>

      <PurgeCard
        guildId={guildId}
        initial={overview.purge}
        sweepChannelIds={overview.config.sweepChannelIds ?? []}
        channels={channels}
        hasPromoChannels={overview.config.channelIds.length > 0}
        canRun={!changed && overview.readsMessages.ok}
        onFinished={() => setReload((value) => value + 1)}
      />

      <ImportCard
        guildId={guildId}
        initial={overview.import}
        canRun={!changed && overview.config.channelIds.length > 0 && overview.readsMessages.ok}
        blockedReason={
          changed
            ? "Salvează întâi setările."
            : overview.config.channelIds.length === 0
              ? "Alege și salvează un canal."
              : !overview.readsMessages.ok
                ? "Botul nu citește textul mesajelor."
                : null
        }
        onFinished={() => setReload((value) => value + 1)}
      />

      <Listings guildId={guildId} refreshKey={overview.counts.total} onChanged={() => setReload((value) => value + 1)} />
    </div>
  );
}

function PurgeCard({ guildId, initial, sweepChannelIds, channels, hasPromoChannels, canRun, onFinished }: {
  guildId: string;
  initial?: PromoPurgeProgress;
  sweepChannelIds: string[];
  channels: ReturnType<typeof messageChannelOptions>;
  hasPromoChannels: boolean;
  canRun: boolean;
  onFinished: () => void;
}) {
  const [progress, setProgress] = useState<PromoPurgeProgress | undefined>(initial);
  const [selectedSweepChannels, setSelectedSweepChannels] = useState(sweepChannelIds);
  const [error, setError] = useState<string | null>(null);
  const [starting, setStarting] = useState(false);
  const running = progress?.state === "running";
  const finished = useRef(onFinished);
  finished.current = onFinished;

  useEffect(() => { setProgress(initial); }, [initial]);
  useEffect(() => { setSelectedSweepChannels(sweepChannelIds); }, [sweepChannelIds]);
  useEffect(() => {
    if (!running) return;
    const timer = window.setInterval(() => {
      void apiFetchWithMeta<{ purge: PromoPurgeProgress }>(`/guilds/${guildId}/promo/purge-dead`)
        .then(({ data }) => {
          setProgress(data.purge);
          if (data.purge.state === "done") finished.current();
        })
        .catch(() => undefined);
    }, 1500);
    return () => window.clearInterval(timer);
  }, [guildId, running]);

  const start = async () => {
    if (starting || running || !canRun || (!hasPromoChannels && selectedSweepChannels.length === 0)) return;
    setStarting(true);
    setError(null);
    try {
      const { data } = await apiFetchWithMeta<{ purge: PromoPurgeProgress }>(
        `/guilds/${guildId}/promo/purge-dead`,
        { method: "POST", body: JSON.stringify({ channelIds: selectedSweepChannels }) },
      );
      setProgress(data.purge);
    } catch (failure) {
      setError(errorText(failure, "Verificarea nu a pornit."));
    } finally {
      setStarting(false);
    }
  };

  return (
    <SectionCard title="Invitații expirate" small="verificare la cerere" testId="promo-purge">
      <p className="pn-fh">
        În canalele de promovare și în cele suplimentare selectate, mesajele se șterg doar dacă toate invitațiile sunt confirmate invalide de două ori. Istoricul listărilor rămâne păstrat. Dacă verificarea Discord se blochează, expiră controlat și mesajele neverificate rămân intacte.
      </p>
      <IdPicker
        label="Și în aceste canale suplimentare"
        hint="Canalele suplimentare nu publică postări pe site. Selecția se aplică atunci când apeși butonul de mai jos."
        kind="channel"
        options={channels}
        selected={selectedSweepChannels}
        max={PROMO_MAX_SWEEP_CHANNELS}
        onChange={setSelectedSweepChannels}
        testId="promo-sweep-channels"
      />
      <div className="promo-actions">
        <button type="button" className="pn-btn" onClick={() => void start()} disabled={!canRun || running || starting || (!hasPromoChannels && selectedSweepChannels.length === 0)} data-testid="button-promo-purge">
          {running || starting ? <Spinner /> : <Ico name="refresh" />}{running ? "Se verifică…" : "Verifică invitațiile acum"}
        </button>
        {progress && progress.state !== "idle" ? <span className={cx("promo-state", (progress.state === "error" || progress.failed > 0 || progress.cannotDelete > 0) && "is-bad")} role="status" data-testid="promo-purge-status">{purgeSummary(progress)}</span> : null}
        {error ? <span className="promo-state is-bad" role="alert">{error}</span> : null}
      </div>
      {!canRun && !running ? <p className="pn-fh" role="status">Salvează întâi setările și verifică accesul botului la textul mesajelor.</p> : null}
      {canRun && !hasPromoChannels && selectedSweepChannels.length === 0 && !running ? <p className="pn-fh" role="status">Alege cel puțin un canal suplimentar pentru curățare.</p> : null}
    </SectionCard>
  );
}

function ImportCard({
  guildId,
  initial,
  canRun,
  blockedReason,
  onFinished,
}: {
  guildId: string;
  initial: PromoImportProgress;
  canRun: boolean;
  blockedReason: string | null;
  onFinished: () => void;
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
      if (wasRunning.current) {
        wasRunning.current = false;
        onFinished();
      }
      return;
    }
    wasRunning.current = true;
    const timer = window.setInterval(() => {
      void apiFetchWithMeta<{ import: PromoImportProgress }>(`/guilds/${guildId}/promo/import`)
        .then(({ data }) => {
          if (activeGuild.current === guildId) setProgress(data.import);
        })
        .catch(() => undefined);
    }, 2000);
    return () => window.clearInterval(timer);
  }, [running, guildId, onFinished]);

  const sinceBad = since !== "" && !validSinceDate(since);
  const start = async () => {
    if (starting || running || !canRun || sinceBad) return;
    setStarting(true);
    setError(null);
    try {
      const { data } = await apiFetchWithMeta<{ import: PromoImportProgress }>(`/guilds/${guildId}/promo/import`, {
        method: "POST",
        body: JSON.stringify(since ? { since } : {}),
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
    <SectionCard title="Postările mai vechi" small="import din istoric" testId="promo-import">
      <p className="pn-fh promo-intro">
        Botul citește istoricul canalelor și adaugă pe site postările vechi. Poți relua importul: nu apar dubluri, iar postările șterse pe Discord dispar din listă.
      </p>
      <div className="promo-actions">
        <label className="promo-since">
          <span className="pn-lbl">De la data (opțional)</span>
          <input
            className="pn-inp"
            type="date"
            value={since}
            max={new Date().toISOString().slice(0, 10)}
            onChange={(event) => setSince(event.target.value)}
            disabled={running}
            data-testid="input-promo-since"
            aria-invalid={sinceBad}
          />
        </label>
        <button
          type="button"
          className="pn-btn"
          onClick={start}
          disabled={!canRun || running || starting || sinceBad}
          data-testid="button-promo-import"
        >
          {running || starting ? <Spinner /> : <Ico name="refresh" />}
          {running ? "Se importă…" : "Importă istoricul"}
        </button>
      </div>
      {sinceBad ? <p className="pn-err" role="alert">Alege o zi validă, care nu este în viitor.</p> : null}
      {!canRun && blockedReason && !running ? <p className="pn-fh" role="status">{blockedReason}</p> : null}
      {error ? <p className="pn-err" role="alert">{error}</p> : null}
      {summary ? (
        <p className={cx("promo-progress", progress.state === "error" && "is-bad")} role="status" data-testid="promo-import-status">
          {summary}
        </p>
      ) : null}
    </SectionCard>
  );
}

function Listings({
  guildId,
  refreshKey,
  onChanged,
}: {
  guildId: string;
  refreshKey: number;
  onChanged: () => void;
}) {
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
    const timer = window.setTimeout(() => {
      setQuery(search.trim());
      setPage(1);
    }, 300);
    return () => window.clearTimeout(timer);
  }, [search]);

  useEffect(() => {
    const controller = new AbortController();
    setState("loading");
    const params = new URLSearchParams({ filter, page: String(page), pageSize: String(PAGE_SIZE) });
    if (query) params.set("q", query);
    void apiFetchWithMeta<{ total: number; items: PromoAdminListing[] }>(
      `/guilds/${guildId}/promo/listings?${params}`,
      { signal: controller.signal },
    )
      .then(({ data: next }) => {
        if (!controller.signal.aborted) {
          setData(next);
          setState("ready");
          setError(null);
        }
      })
      .catch((failure: unknown) => {
        if (!controller.signal.aborted) {
          setError(errorText(failure, "Lista nu a putut fi încărcată."));
          setState("error");
        }
      });
    return () => controller.abort();
  }, [guildId, filter, query, page, tick, refreshKey]);

  const toggle = useCallback(async (item: PromoAdminListing) => {
    setBusy(item.id);
    setError(null);
    try {
      await apiFetchWithMeta(`/guilds/${guildId}/promo/listings/${item.id}`, {
        method: "PATCH",
        body: JSON.stringify({ hidden: !item.hidden }),
      });
      setTick((value) => value + 1);
      onChanged();
    } catch (failure) {
      setError(errorText(failure, "Nu am putut schimba vizibilitatea postării."));
    } finally {
      setBusy(null);
    }
  }, [guildId, onChanged]);

  const pages = data ? Math.max(1, Math.ceil(data.total / PAGE_SIZE)) : 1;
  return (
    <SectionCard title="Postările găsite" small={data ? `${data.total}` : undefined} testId="promo-listings">
      <div className="promo-tools">
        <div className="promo-filters" role="group" aria-label="Filtrează postările">
          {PROMO_FILTERS.map(([id, label]) => (
            <button
              key={id}
              type="button"
              className={cx("promo-chip", filter === id && "is-on")}
              aria-pressed={filter === id}
              onClick={() => { setFilter(id); setPage(1); }}
              data-testid={`button-promo-filter-${id}`}
            >
              {label}
            </button>
          ))}
        </div>
        <input
          className="pn-inp promo-search"
          type="search"
          placeholder="Nume sau cuvânt-cheie"
          aria-label="Caută în postări"
          value={search}
          onChange={(event) => setSearch(event.target.value)}
          data-testid="input-promo-admin-search"
        />
      </div>
      {error ? <p className="pn-err" role="alert">{error}</p> : null}
      {state === "loading" && !data ? <div className="pn-state" role="status"><Spinner /><span className="pn-sr">Se încarcă postările…</span></div> : null}
      {data && data.items.length === 0 ? (
        <p className="pn-fh promo-empty" role="status" data-testid="promo-admin-empty">
          {query || filter !== "all"
            ? "Nicio postare nu se potrivește."
            : "Încă nu există postări. Importă istoricul sau așteaptă o postare nouă din canal."}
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
                    <a href={item.discordUrl} target="_blank" rel="noopener noreferrer" data-testid={`link-promo-source-${item.id}`}>
                      Mesajul pe Discord
                    </a>
                  </div>
                </div>
                <button
                  type="button"
                  className="pn-btn-ghost pn-btn-sm"
                  onClick={() => toggle(item)}
                  disabled={busy === item.id}
                  data-testid={`button-promo-hide-${item.id}`}
                  aria-label={`${item.hidden ? "Arată" : "Ascunde"} ${item.server.name} pe site`}
                >
                  {busy === item.id ? <Spinner /> : null}{item.hidden ? "Arată pe site" : "Ascunde"}
                </button>
              </li>
            );
          })}
        </ul>
      ) : null}
      {pages > 1 ? (
        <div className="promo-pager" aria-label="Paginarea postărilor">
          <button
            type="button"
            className="pn-btn-ghost pn-btn-sm"
            onClick={() => setPage((value) => Math.max(1, value - 1))}
            disabled={page <= 1}
            data-testid="button-promo-page-previous"
          >
            Înapoi
          </button>
          <span data-testid="text-promo-page">Pagina {page} din {pages}</span>
          <button
            type="button"
            className="pn-btn-ghost pn-btn-sm"
            onClick={() => setPage((value) => Math.min(pages, value + 1))}
            disabled={page >= pages}
            data-testid="button-promo-page-next"
          >
            Înainte
          </button>
        </div>
      ) : null}
    </SectionCard>
  );
}
