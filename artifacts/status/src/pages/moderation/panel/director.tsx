/**
 * Director: serverele trimise de oameni prin formularul de pe site. Aici se
 * aprobă sau se resping, se alege categoria, se marchează „recomandat” și se
 * țin categoriile.
 */
import "./panel.css";
import "./promo.css";
import "./director.css";
import { useCallback, useEffect, useState } from "react";
import { Redirect } from "wouter";
import { apiFetchWithMeta, useActiveGuild, useModerationMetadata, useSession } from "../../../hooks/use-moderation-api";
import { PageHead, PanelState } from "./draft";
import { Ico, SectionCard, Spinner, cx } from "./fields";
import { ownerOnMain } from "./hub-model";

type Status = "pending" | "approved" | "rejected";
interface DirCategory { slug: string; name: string; position: number; count: number }
interface DirItem {
  id: number; name: string; description: string; category: string | null; tags: string[]; website: string | null;
  memberCount: number | null; inviteUrl: string; featured: boolean; status: Status; rejectReason: string | null;
  inviteStatus: "valid" | "invalid" | "unknown"; submittedAt: string;
}
interface Listing { total: number; counts: Record<Status, number>; items: DirItem[]; categories: DirCategory[] }

const TABS: ReadonlyArray<readonly [Status, string]> = [["pending", "În așteptare"], ["approved", "Aprobate"], ["rejected", "Respinse"]];
const errorText = (error: unknown, fallback: string) => (error instanceof Error && error.message ? error.message : fallback);
const when = (iso: string) => new Date(iso).toLocaleDateString("ro-RO", { day: "numeric", month: "short", year: "numeric" });

export function DirectorPage() {
  const { guildId } = useActiveGuild();
  const { session, loading: sessionLoading } = useSession();
  const allowed = ownerOnMain(Boolean(session?.isBotOwner), guildId);
  const { data: metadata } = useModerationMetadata(guildId);
  const [tab, setTab] = useState<Status>("pending");
  const [data, setData] = useState<Listing | null>(null);
  const [state, setState] = useState<"loading" | "error" | "ready">("loading");
  const [error, setError] = useState<string | null>(null);
  const [tick, setTick] = useState(0);
  const reload = useCallback(() => setTick((value) => value + 1), []);

  useEffect(() => {
    if (!guildId || !allowed) return;
    const controller = new AbortController();
    setState("loading");
    void apiFetchWithMeta<Listing>(`/guilds/${guildId}/directory?status=${tab}`, { signal: controller.signal })
      .then(({ data: next }) => { if (!controller.signal.aborted) { setData(next); setState("ready"); setError(null); } })
      .catch((failure: unknown) => { if (!controller.signal.aborted) { setError(errorText(failure, "Lista nu a putut fi încărcată.")); setState("error"); } });
    return () => controller.abort();
  }, [guildId, tab, tick, allowed]);

  if (sessionLoading) return <PanelState status="loading" error={null} onRetry={() => {}} loadingText="Se verifică accesul…" />;
  if (!allowed) return <Redirect to="/" replace />;
  if (!guildId) return <div className="pn"><p className="pn-fh">Alege un server ca să vezi directorul.</p></div>;

  return (
    <div className="pn" data-testid="director-panel">
      <PageHead
        icon={<Ico name="mega" />}
        guildName={metadata?.guild.name ?? "Serverul meu"}
        title="Director de servere"
        lede="Serverele trimise de oameni pe site apar aici. Nimic nu ajunge în listă până nu îl aprobi."
        summary={data ? <div className="pn-sum"><b>{data.counts.pending}</b> {data.counts.pending === 1 ? "server așteaptă" : "servere așteaptă"}</div> : null}
      />
      <SectionCard title="Trimiteri" small={data ? `${data.total}` : undefined} testId="director-list">
        <div className="promo-filters dir-tabs" role="group" aria-label="Stare">
          {TABS.map(([id, label]) => (
            <button key={id} type="button" className={cx("promo-chip", tab === id && "is-on")} aria-pressed={tab === id} onClick={() => setTab(id)} data-testid={`button-dir-tab-${id}`}>
              {label}{data ? ` (${data.counts[id]})` : ""}
            </button>
          ))}
        </div>
        {error ? <p className="pn-err" role="alert">{error}</p> : null}
        {state === "loading" && !data ? <div className="pn-state" role="status"><Spinner /><span className="pn-sr">Se încarcă…</span></div> : null}
        {data && data.items.length === 0 ? <p className="pn-fh promo-empty" role="status">Nimic aici momentan.</p> : null}
        {data && data.items.length > 0 ? (
          <ul className={cx("promo-rows", state === "loading" && "is-loading")}>
            {data.items.map((item) => <Row key={item.id} guildId={guildId} item={item} categories={data.categories} onChanged={reload} onError={setError} />)}
          </ul>
        ) : null}
      </SectionCard>
      <Reports guildId={guildId} onChanged={reload} />
      <Promotions guildId={guildId} approved={tab === "approved" ? data?.items ?? [] : []} />
      <ReviewReports guildId={guildId} />
      {data ? <Categories guildId={guildId} categories={data.categories} onChanged={reload} /> : null}
    </div>
  );
}

function Row({ guildId, item, categories, onChanged, onError }: { guildId: string; item: DirItem; categories: DirCategory[]; onChanged: () => void; onError: (text: string | null) => void }) {
  const [busy, setBusy] = useState(false);
  const [editing, setEditing] = useState(false);
  const [rejecting, setRejecting] = useState(false);
  const [reason, setReason] = useState("");
  const [description, setDescription] = useState(item.description);
  const [category, setCategory] = useState(item.category ?? "");
  const [tags, setTags] = useState(item.tags.join(", "));
  const [website, setWebsite] = useState(item.website ?? "");

  const call = async (path: string, method: string, body: unknown, done?: () => void) => {
    if (busy) return;
    setBusy(true); onError(null);
    try { await apiFetchWithMeta(`/guilds/${guildId}/directory/${path}`, { method, body: JSON.stringify(body) }); done?.(); onChanged(); }
    catch (failure) { onError(errorText(failure, "Nu am putut salva schimbarea.")); }
    finally { setBusy(false); }
  };
  const review = (status: Status, why?: string) => call(`${item.id}/review`, "POST", why ? { status, reason: why } : { status }, () => { setRejecting(false); setReason(""); });
  const save = () => call(`${item.id}`, "PATCH", { description, category: category || undefined, tags: tags.split(/[,\s]+/).filter(Boolean), website: website.trim() || null }, () => setEditing(false));
  const invalid = item.inviteStatus === "invalid";

  return (
    <li className="promo-row dir-row" data-testid={`dir-row-${item.id}`}>
      <div className="promo-row-main">
        <b>{item.name}</b>
        <span className="promo-row-by">trimis pe {when(item.submittedAt)}{item.memberCount != null ? ` · ${item.memberCount} membri` : ""}</span>
        {editing ? (
          <div className="dir-edit">
            <label><span className="pn-lbl">Descriere</span><textarea className="pn-inp" rows={4} maxLength={600} value={description} onChange={(e) => setDescription(e.target.value)} /></label>
            <label><span className="pn-lbl">Categorie</span>
              <select className="pn-inp" value={category} onChange={(e) => setCategory(e.target.value)}>
                <option value="">Fără categorie</option>
                {categories.map((c) => <option key={c.slug} value={c.slug}>{c.name}</option>)}
              </select>
            </label>
            <label><span className="pn-lbl">Etichete (până la 5)</span><input className="pn-inp" value={tags} onChange={(e) => setTags(e.target.value)} /></label>
            <label><span className="pn-lbl">Site (https://)</span><input className="pn-inp" value={website} onChange={(e) => setWebsite(e.target.value)} /></label>
          </div>
        ) : (
          <>
            <p>{item.description}</p>
            <div className="promo-row-meta">
              <span className={cx("promo-badge", invalid ? "is-bad" : item.inviteStatus === "valid" ? "is-ok" : "is-warn")}>{invalid ? "Invitația nu mai merge" : item.inviteStatus === "valid" ? "Invitație bună" : "Invitație necunoscută"}</span>
              {item.category ? <span className="promo-badge">{categories.find((c) => c.slug === item.category)?.name ?? item.category}</span> : null}
              {item.featured ? <span className="promo-badge is-ok">Recomandat</span> : null}
              {item.tags.map((t) => <span key={t} className="promo-badge">#{t}</span>)}
              <a href={item.inviteUrl} target="_blank" rel="noopener noreferrer">Invitația</a>
              {item.rejectReason ? <span className="promo-badge is-bad">Motiv: {item.rejectReason}</span> : null}
            </div>
          </>
        )}
        {rejecting ? (
          <div className="dir-edit">
            <label><span className="pn-lbl">Motivul respingerii (obligatoriu)</span><input className="pn-inp" maxLength={300} value={reason} onChange={(e) => setReason(e.target.value)} /></label>
            <div className="dir-btns">
              <button type="button" className="pn-btn pn-btn-sm" disabled={busy || reason.trim().length < 3} onClick={() => review("rejected", reason.trim())}>Respinge</button>
              <button type="button" className="pn-btn-ghost pn-btn-sm" onClick={() => setRejecting(false)}>Renunță</button>
            </div>
          </div>
        ) : null}
      </div>
      <div className="dir-btns">
        {editing ? (
          <>
            <button type="button" className="pn-btn pn-btn-sm" disabled={busy || description.trim().length < 20} onClick={save}>{busy ? <Spinner /> : null}Salvează</button>
            <button type="button" className="pn-btn-ghost pn-btn-sm" onClick={() => setEditing(false)}>Renunță</button>
          </>
        ) : (
          <>
            {item.status !== "approved" ? <button type="button" className="pn-btn pn-btn-sm" disabled={busy || invalid} onClick={() => review("approved")} data-testid={`button-dir-approve-${item.id}`}>Aprobă</button> : null}
            {item.status === "approved" ? (
              <button type="button" className="pn-btn-ghost pn-btn-sm" disabled={busy} onClick={() => call(`${item.id}`, "PATCH", { featured: !item.featured })}>{item.featured ? "Scoate din recomandate" : "Recomandă"}</button>
            ) : null}
            {item.status !== "rejected" ? <button type="button" className="pn-btn-ghost pn-btn-sm" disabled={busy} onClick={() => setRejecting(true)}>Respinge</button> : null}
            <button type="button" className="pn-btn-ghost pn-btn-sm" onClick={() => setEditing(true)}>Editează</button>
          </>
        )}
      </div>
    </li>
  );
}

function Categories({ guildId, categories, onChanged }: { guildId: string; categories: DirCategory[]; onChanged: () => void }) {
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const run = async (path: string, method: string, body?: unknown) => {
    setBusy(true); setError(null);
    try { await apiFetchWithMeta(`/guilds/${guildId}/directory/categories${path}`, { method, body: body ? JSON.stringify(body) : undefined }); onChanged(); return true; }
    catch (failure) { setError(errorText(failure, "Nu am putut schimba categoria.")); return false; }
    finally { setBusy(false); }
  };
  const rename = async (c: DirCategory) => {
    const next = window.prompt("Numele nou al categoriei", c.name)?.trim();
    if (next && next !== c.name) await run(`/${c.slug}`, "PUT", { name: next, position: c.position });
  };
  const remove = async (c: DirCategory) => {
    if (window.confirm(`Ștergi categoria „${c.name}”? Cele ${c.count} servere rămân în listă, fără categorie.`)) await run(`/${c.slug}`, "DELETE");
  };
  return (
    <SectionCard title="Categorii" small={`${categories.length}`} testId="director-categories">
      {error ? <p className="pn-err" role="alert">{error}</p> : null}
      <ul className="promo-rows">
        {categories.map((c) => (
          <li key={c.slug} className="promo-row">
            <div className="promo-row-main"><b>{c.name}</b><span className="promo-row-by">{c.count} servere</span></div>
            <div className="dir-btns">
              <button type="button" className="pn-btn-ghost pn-btn-sm" disabled={busy} onClick={() => rename(c)}>Redenumește</button>
              <button type="button" className="pn-btn-ghost pn-btn-sm" disabled={busy} onClick={() => remove(c)}>Șterge</button>
            </div>
          </li>
        ))}
      </ul>
      <form className="promo-actions" onSubmit={async (e) => { e.preventDefault(); if (name.trim().length >= 2 && await run("", "POST", { name: name.trim() })) setName(""); }}>
        <label className="promo-since"><span className="pn-lbl">Categorie nouă</span><input className="pn-inp" value={name} maxLength={40} onChange={(e) => setName(e.target.value)} /></label>
        <button type="submit" className="pn-btn" disabled={busy || name.trim().length < 2}><Ico name="check" />Adaugă</button>
      </form>
    </SectionCard>
  );
}

interface Report { id: number; serverId: number; serverName: string; reason: string; details: string | null; status: "open" | "resolved" | "dismissed"; createdAt: string }
const REASONS: Record<string, string> = { invalid_link: "Link invalid", inactive: "Server inactiv", inappropriate: "Conținut necorespunzător", spam: "Spam", scam: "Înșelătorie", misleading: "Descriere înșelătoare" };

function Reports({ guildId, onChanged }: { guildId: string; onChanged: () => void }) {
  const [data, setData] = useState<{ open: number; items: Report[] } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<number | null>(null);
  const [tick, setTick] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    void apiFetchWithMeta<{ open: number; items: Report[] }>(`/guilds/${guildId}/directory/reports?status=open`, { signal: controller.signal })
      .then(({ data: next }) => { if (!controller.signal.aborted) { setData(next); setError(null); } })
      .catch((failure: unknown) => { if (!controller.signal.aborted) setError(errorText(failure, "Raportările nu au putut fi încărcate.")); });
    return () => controller.abort();
  }, [guildId, tick]);
  const close = async (item: Report, status: "resolved" | "dismissed") => {
    setBusy(item.id); setError(null);
    try { await apiFetchWithMeta(`/guilds/${guildId}/directory/reports/${item.id}`, { method: "POST", body: JSON.stringify({ status }) }); setTick((v) => v + 1); onChanged(); }
    catch (failure) { setError(errorText(failure, "Nu am putut închide raportarea.")); }
    finally { setBusy(null); }
  };
  return (
    <SectionCard title="Raportări" small={data ? `${data.open} deschise` : undefined} testId="director-reports">
      {error ? <p className="pn-err" role="alert">{error}</p> : null}
      {data && data.items.length === 0 ? <p className="pn-fh promo-empty" role="status">Nicio raportare deschisă.</p> : null}
      {data && data.items.length > 0 ? (
        <ul className="promo-rows">
          {data.items.map((item) => (
            <li key={item.id} className="promo-row" data-testid={`dir-report-${item.id}`}>
              <div className="promo-row-main">
                <b>{item.serverName}</b>
                <span className="promo-row-by">{REASONS[item.reason] ?? item.reason} · {when(item.createdAt)}</span>
                {item.details ? <p>{item.details}</p> : null}
              </div>
              <div className="dir-btns">
                <button type="button" className="pn-btn pn-btn-sm" disabled={busy === item.id} onClick={() => close(item, "resolved")}>Rezolvată</button>
                <button type="button" className="pn-btn-ghost pn-btn-sm" disabled={busy === item.id} onClick={() => close(item, "dismissed")}>Respinge</button>
              </div>
            </li>
          ))}
        </ul>
      ) : null}
      <p className="pn-fh">Ca să scoți un server din listă, mută-l la „Respinse” în „Trimiteri”.</p>
    </SectionCard>
  );
}

interface ReportedReview {
  id: number;
  source: "directory" | "promo";
  serverName: string;
  userName: string;
  stars: number;
  body: string | null;
  hidden: boolean;
  reportCount: number;
}

function ReviewReports({ guildId }: { guildId: string }) {
  const [items, setItems] = useState<ReportedReview[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [tick, setTick] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    void Promise.all([
      apiFetchWithMeta<{ items: Omit<ReportedReview, "source">[] }>(`/guilds/${guildId}/directory/review-reports`, { signal: controller.signal }),
      apiFetchWithMeta<{ items: Omit<ReportedReview, "source">[] }>(`/guilds/${guildId}/promo/review-reports`, { signal: controller.signal }),
    ])
      .then(([directory, promo]) => {
        if (!controller.signal.aborted) {
          setItems([
            ...directory.data.items.map((item) => ({ ...item, source: "directory" as const })),
            ...promo.data.items.map((item) => ({ ...item, source: "promo" as const })),
          ]);
          setError(null);
        }
      })
      .catch((failure: unknown) => {
        if (!controller.signal.aborted) setError(errorText(failure, "Recenziile raportate nu au putut fi încărcate."));
      });
    return () => controller.abort();
  }, [guildId, tick]);

  const toggle = async (item: ReportedReview) => {
    const key = `${item.source}:${item.id}`;
    setBusy(key);
    setError(null);
    try {
      const path = item.source === "promo" ? "promo" : "directory";
      await apiFetchWithMeta(`/guilds/${guildId}/${path}/reviews/${item.id}`, {
        method: "POST",
        body: JSON.stringify({ hidden: !item.hidden }),
      });
      setTick((value) => value + 1);
    } catch (failure) {
      setError(errorText(failure, "Nu am putut schimba recenzia."));
    } finally {
      setBusy(null);
    }
  };

  return (
    <SectionCard title="Recenzii raportate" small={items ? `${items.length}` : undefined} testId="director-review-reports">
      {error ? <p className="pn-err" role="alert">{error}</p> : null}
      {items && items.length === 0 ? <p className="pn-fh promo-empty" role="status">Nicio recenzie raportată.</p> : null}
      {items && items.length > 0 ? (
        <ul className="promo-rows">
          {items.map((item) => (
            <li key={`${item.source}-${item.id}`} className="promo-row" data-testid={`${item.source}-review-${item.id}`}>
              <div className="promo-row-main">
                <b>{item.serverName}</b>
                <span className="promo-row-by">
                  {item.userName} · {"★".repeat(item.stars)} · {item.reportCount} {item.reportCount === 1 ? "raportare" : "raportări"}
                  {item.hidden ? " · ascunsă" : ""}
                </span>
                {item.body ? <p>{item.body}</p> : null}
              </div>
              <div className="dir-btns">
                <button
                  type="button"
                  className={item.hidden ? "pn-btn-ghost pn-btn-sm" : "pn-btn pn-btn-sm"}
                  disabled={busy === `${item.source}:${item.id}`}
                  onClick={() => void toggle(item)}
                >
                  {item.hidden ? "Arată din nou" : "Ascunde"}
                </button>
              </div>
            </li>
          ))}
        </ul>
      ) : null}
      <p className="pn-fh">Recenzia ascunsă nu mai apare pe site și nu mai intră în medie.</p>
    </SectionCard>
  );
}

interface Promotion {
  id: number;
  serverId: number;
  serverName: string;
  plan: "premium" | "featured";
  startsAt: string;
  endsAt: string;
  note: string | null;
  cancelledAt: string | null;
  active: boolean;
}
const PLAN_LABEL = { premium: "Premium", featured: "Featured" } as const;

function Promotions({ guildId, approved }: { guildId: string; approved: DirItem[] }) {
  const [items, setItems] = useState<Promotion[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [tick, setTick] = useState(0);
  const [serverId, setServerId] = useState("");
  const [plan, setPlan] = useState<"premium" | "featured">("premium");
  const [days, setDays] = useState(30);
  const [note, setNote] = useState("");
  useEffect(() => {
    const controller = new AbortController();
    void apiFetchWithMeta<{ items: Promotion[] }>(`/guilds/${guildId}/directory/promotions`, { signal: controller.signal })
      .then(({ data }) => {
        if (!controller.signal.aborted) { setItems(data.items); setError(null); }
      })
      .catch((failure: unknown) => {
        if (!controller.signal.aborted) setError(errorText(failure, "Promovările nu au putut fi încărcate."));
      });
    return () => controller.abort();
  }, [guildId, tick]);

  const run = async (path: string, method: string, body?: unknown) => {
    setBusy(true);
    setError(null);
    try {
      await apiFetchWithMeta(`/guilds/${guildId}/directory/${path}`, {
        method,
        body: body ? JSON.stringify(body) : undefined,
      });
      setTick((value) => value + 1);
      return true;
    } catch (failure) {
      setError(errorText(failure, "Nu am putut salva promovarea."));
      return false;
    } finally {
      setBusy(false);
    }
  };
  const date = (iso: string) => new Date(iso).toLocaleDateString("ro-RO", {
    day: "numeric",
    month: "short",
    year: "numeric",
  });

  return (
    <SectionCard title="Promovări" small="Gratuit, Premium, Featured" testId="director-promotions">
      <p className="pn-fh">
        Gratuit e implicit: orice server aprobat. Premium primește insigna „Promovat” și apare în raftul de promovate;
        Featured apare și în „Recomandate”. Nu există plăți: planurile le acorzi tu, pentru o perioadă.
      </p>
      {error ? <p className="pn-err" role="alert">{error}</p> : null}
      <form className="promo-actions" onSubmit={async (event) => {
        event.preventDefault();
        if (serverId && await run(`${serverId}/promotion`, "POST", { plan, days, note: note.trim() || undefined })) setNote("");
      }}>
        <label className="promo-since">
          <span className="pn-lbl">Server (din fila Aprobate)</span>
          <select className="pn-inp" value={serverId} onChange={(event) => setServerId(event.target.value)}>
            <option value="">{approved.length ? "Alege un server" : "Deschide fila Aprobate"}</option>
            {approved.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
          </select>
        </label>
        <label className="promo-since">
          <span className="pn-lbl">Plan</span>
          <select className="pn-inp" value={plan} onChange={(event) => setPlan(event.target.value as "premium" | "featured")}>
            <option value="premium">Premium</option>
            <option value="featured">Featured</option>
          </select>
        </label>
        <label className="promo-since">
          <span className="pn-lbl">Zile (1–365)</span>
          <input className="pn-inp" type="number" min={1} max={365} value={days}
            onChange={(event) => setDays(Math.min(365, Math.max(1, Number(event.target.value) || 1)))} />
        </label>
        <label className="promo-since">
          <span className="pn-lbl">Notiță (opțional)</span>
          <input className="pn-inp" maxLength={200} value={note} onChange={(event) => setNote(event.target.value)} />
        </label>
        <button type="submit" className="pn-btn" disabled={busy || !serverId}>Acordă planul</button>
      </form>
      {items && items.length === 0 ? <p className="pn-fh promo-empty">Nicio promovare încă.</p> : null}
      {items && items.length > 0 ? (
        <ul className="promo-rows">
          {items.map((item) => (
            <li key={item.id} className="promo-row" data-testid={`dir-promo-${item.id}`}>
              <div className="promo-row-main">
                <b>{item.serverName}</b>
                <span className="promo-row-by">
                  {PLAN_LABEL[item.plan]} · {date(item.startsAt)} – {date(item.endsAt)} ·
                  {" "}{item.active ? "activă" : item.cancelledAt ? "oprită" : "expirată"}
                </span>
                {item.note ? <p>{item.note}</p> : null}
              </div>
              {item.active ? (
                <div className="dir-btns">
                  <button type="button" className="pn-btn-ghost pn-btn-sm" disabled={busy}
                    onClick={() => void run(`promotions/${item.id}`, "DELETE")}>Oprește</button>
                </div>
              ) : null}
            </li>
          ))}
        </ul>
      ) : null}
    </SectionCard>
  );
}
