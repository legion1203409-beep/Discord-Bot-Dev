/**
 * Activitatea staffului (/activitate-staff): scara de grade, cât a fost activ
 * fiecare în ultimele 7 zile și propunerile de urcare sau coborâre. Botul
 * propune luni; aici sau în Discord, tu aprobi.
 */
import "./panel.css";
import "./staff-activity.css";
import React, { useCallback, useEffect, useState } from "react";
import { apiFetchWithMeta, useActiveGuild } from "../../../hooks/use-moderation-api";
import { PanelContext, usePanel } from "./context";
import { PageHead, PanelState, SaveBar, useConfigDraft } from "./draft";
import { Drawn } from "./card-theme";
import { ChannelField, Fields, Fld, Ico, NumField, Note, SectionCard, Seg, Spinner, SwitchField, cx, roleOptions } from "./fields";
import {
  STAFF_ACTIVITY_SECTIONS, DEMOTE_TEXTS, PROMOTE_TEXTS, STANDING_LABEL, actionText, agoText, deltaText, missingText, nextText, promotions, whenText, keepOf, keepProgress, moveRank, newRank, periodLabel, promoteOf, requirementText,
  staffRanksProblem, staffSummary, voiceText, type ActivityRow, type LastSeen, type Promotion, type Proposal, type StaffActivityData, type StaffRank, type StaffRanksSettings,
} from "./staff-activity-model";
import { PageReset } from "./reset";

const fmt = (value: number) => value.toLocaleString("ro-RO");

function useSettings(): [StaffRanksSettings, (path: string[], value: unknown) => void] {
  const { config, set } = usePanel();
  const settings: StaffRanksSettings = {
    enabled: Boolean(config?.staffRanks?.enabled),
    reportChannelId: config?.staffRanks?.reportChannelId ?? null,
    announceChannelId: config?.staffRanks?.announceChannelId ?? null,
    announceImage: config?.staffRanks?.announceImage ?? true,
    promoteMessage: config?.staffRanks?.promoteMessage ?? "",
    demoteMessage: config?.staffRanks?.demoteMessage ?? "",
    mode: config?.staffRanks?.mode === "all" ? "all" : "any",
    ranks: Array.isArray(config?.staffRanks?.ranks) ? config.staffRanks.ranks : [],
  };
  return [settings, (path, value) => set(["staffRanks", ...path], value)];
}

function RankEditor({ rank, index, total, nextName, onChange, onMove, onRemove }: {
  rank: StaffRank; index: number; total: number; nextName: string | null;
  onChange: (next: StaffRank) => void; onMove: (delta: -1 | 1) => void; onRemove: () => void;
}) {
  const { roles } = usePanel();
  const options = roleOptions(roles) ?? [];
  const isTop = index === total - 1;
  const patch = (key: keyof StaffRank, value: number | string | undefined) => onChange({ ...rank, [key]: value ?? 0 });
  return (
    <li className="sa-rank" data-testid={`staff-rank-${rank.id}`}>
      <div className="sa-rank-head">
        <span className="sa-step" aria-hidden="true">{index + 1}</span>
        <input className="pn-inp sa-name" value={rank.name} maxLength={60} aria-label="Numele gradului" onChange={(event) => patch("name", event.target.value)} />
        <select className="pn-inp sa-role" value={rank.roleId} aria-label={`Rolul pentru ${rank.name}`} onChange={(event) => patch("roleId", event.target.value)}>
          <option value="">Alege rolul…</option>
          {rank.roleId && !options.some((option) => option.id === rank.roleId) ? <option value={rank.roleId}>Rol salvat ({rank.roleId})</option> : null}
          {options.map((option) => <option key={option.id} value={option.id}>{option.name}</option>)}
        </select>
        <div className="sa-rank-tools">
          <button type="button" className="pn-btn-ghost pn-btn-sm" onClick={() => onMove(-1)} disabled={index === 0} aria-label="Mută mai jos în scară"><Ico name="down" /></button>
          <button type="button" className="pn-btn-ghost pn-btn-sm sa-up" onClick={() => onMove(1)} disabled={isTop} aria-label="Mută mai sus în scară"><Ico name="down" /></button>
          <button type="button" className="pn-btn-ghost pn-btn-sm" onClick={onRemove} aria-label={`Scoate gradul ${rank.name}`}><Ico name="trash" /></button>
        </div>
      </div>
      <div className="sa-reqs">
        <fieldset>
          <legend>Ca să-și păstreze gradul, pe 7 zile</legend>
          <Fields>
            <NumField label="Mesaje" value={rank.keepMessages} min={0} max={100_000} onChange={(value) => patch("keepMessages", value)} />
            <NumField label="Minute pe voice" value={rank.keepVoiceMinutes} min={0} max={10_080} unit="min" onChange={(value) => patch("keepVoiceMinutes", value)} />
            <NumField label="Acțiuni de moderare" value={rank.keepActions} min={0} max={10_000} onChange={(value) => patch("keepActions", value)} />
          </Fields>
        </fieldset>
        {!isTop ? (
          <fieldset>
            <legend>Ca să urce la {nextName ?? "gradul următor"}, pe 7 zile</legend>
            <Fields>
              <NumField label="Mesaje" value={rank.promoteMessages} min={0} max={100_000} onChange={(value) => patch("promoteMessages", value)} />
              <NumField label="Minute pe voice" value={rank.promoteVoiceMinutes} min={0} max={10_080} unit="min" onChange={(value) => patch("promoteVoiceMinutes", value)} />
              <NumField label="Acțiuni de moderare" value={rank.promoteActions} min={0} max={10_000} onChange={(value) => patch("promoteActions", value)} />
              <NumField label="Mulțumiri primite" value={rank.promoteThanks ?? 0} min={0} max={1_000} onChange={(value) => patch("promoteThanks", value)} />
            </Fields>
          </fieldset>
        ) : <p className="sa-top">Cel mai mare grad: de aici nu se mai urcă singur.</p>}
      </div>
    </li>
  );
}

function LadderCard() {
  const [settings, set] = useSettings();
  const { roles } = usePanel();
  const update = (ranks: StaffRank[]) => set(["ranks"], ranks);
  const add = () => {
    const taken = settings.ranks.map((rank) => rank.id);
    const name = settings.ranks.length === 0 ? "Helper" : settings.ranks.length === 1 ? "Moderator" : "Grad nou";
    const role = (roleOptions(roles) ?? []).find((option) => option.name.toLowerCase().includes(name.toLowerCase()));
    update([...settings.ranks, newRank(name, role?.id ?? "", taken)]);
  };
  return (
    <SectionCard title="Scara de grade" small="de jos în sus: primul e cel mai mic grad" testId="staff-ladder">
      {settings.ranks.length ? (
        <ol className="sa-ladder">
          {settings.ranks.map((rank, index) => (
            <RankEditor
              key={rank.id} rank={rank} index={index} total={settings.ranks.length} nextName={settings.ranks[index + 1]?.name ?? null}
              onChange={(next) => update(settings.ranks.map((item, i) => (i === index ? next : item)))}
              onMove={(delta) => update(moveRank(settings.ranks, index, delta))}
              onRemove={() => update(settings.ranks.filter((_, i) => i !== index))}
            />
          ))}
        </ol>
      ) : <p className="sa-empty">Niciun grad încă. Adaugă de ex. Helper, apoi Moderator.</p>}
      <button type="button" className="pn-btn-ghost" onClick={add} disabled={settings.ranks.length >= 10} data-testid="staff-rank-add">
        <Ico name="plus" />Adaugă un grad
      </button>
      <Note tone="plain">0 înseamnă „nu se cere”. Dacă la „Ca să urce” lași totul 0, gradul nu urcă singur; îl urci tu, din Discord.</Note>
    </SectionCard>
  );
}

function ProposalCard({ proposal, ranks, onDecide, busy }: {
  proposal: Proposal; ranks: StaffRank[]; onDecide: (id: string, approve: boolean) => void; busy: string | null;
}) {
  const from = ranks.find((rank) => rank.id === proposal.fromRank)?.name ?? proposal.fromRank;
  const to = proposal.toRank ? ranks.find((rank) => rank.id === proposal.toRank)?.name ?? proposal.toRank : null;
  const pending = proposal.status === "pending";
  return (
    <li className={cx("sa-prop", `is-${proposal.kind}`, !pending && "is-done")} data-testid={`staff-proposal-${proposal.id}`}>
      <span className="sa-prop-icon" aria-hidden="true">{proposal.kind === "promote" ? "⬆️" : "⬇️"}</span>
      <div className="sa-prop-text">
        <b>{proposal.name}: {from} → {to ?? "iese din staff"}</b>
        <small>{proposal.reason}</small>
        <small className="sa-prop-when">Săptămâna {periodLabel(proposal.period)}</small>
      </div>
      {pending ? (
        <div className="sa-prop-actions">
          <button type="button" className="pn-btn pn-btn-sm" disabled={busy !== null} onClick={() => onDecide(proposal.id, true)}>
            {busy === `${proposal.id}:1` ? <Spinner /> : <Ico name="check" />}Aprobă
          </button>
          <button type="button" className="pn-btn-ghost pn-btn-sm" disabled={busy !== null} onClick={() => onDecide(proposal.id, false)}>
            {busy === `${proposal.id}:0` ? <Spinner /> : <Ico name="x" />}{proposal.kind === "promote" ? "Nu primește grad" : "Își păstrează gradul"}
          </button>
        </div>
      ) : (
        <span className={cx("sa-badge", `is-${proposal.status}`)}>
          {proposal.status === "approved" ? "Aprobată" : proposal.status === "rejected" ? (proposal.kind === "promote" ? "Nu a primit grad" : "Și-a păstrat gradul") : "Expirată"}
        </span>
      )}
    </li>
  );
}

const PRESENCE = { online: "Online", idle: "Inactiv", dnd: "Nu deranja", offline: "Offline" } as const;
const KIND = { message: "mesaj", voice: "voice", action: "moderare" } as const;
const PART = { messages: "Mesaje", voiceMinutes: "Voice", actions: "Acțiuni", thanks: "Mulțumiri" } as const;
const amount = (key: keyof typeof PART, value: number) => (key === "voiceMinutes" ? voiceText(value) : fmt(value));

function Seen({ seen, children }: { seen: LastSeen; children?: React.ReactNode }) {
  return <><b>{agoText(seen)}</b>{whenText(seen) ? <small>{whenText(seen)}</small> : null}{children}</>;
}

function MemberDetails({ row }: { row: ActivityRow }) {
  const info = row.details;
  if (!info) return <p className="sa-empty">Detaliile nu s-au putut citi acum.</p>;
  const top = Math.max(1, ...info.days.map((day) => day.messages));
  return (
    <div className="sa-details" data-testid={`staff-details-${row.userId}`}>
      <dl className="sa-facts">
        <div><dt>Ultimul mesaj</dt><dd>
          <Seen seen={info.lastMessage}>
            {info.lastMessage.channelName ? <small>în #{info.lastMessage.channelName}{info.lastMessage.url ? <> · <a href={info.lastMessage.url} target="_blank" rel="noreferrer">vezi mesajul</a></> : null}</small> : null}
          </Seen>
        </dd></div>
        <div><dt>Ultima dată pe voice</dt><dd>{info.inVoice ? <><b>acum</b><small>în {info.inVoice}</small></> : <Seen seen={info.lastVoice} />}</dd></div>
        <div><dt>Ultima acțiune de moderare</dt><dd>{info.lastAction
          ? <Seen seen={{ at: info.lastAction.at, day: null }}><small>{actionText(info.lastAction.type)}</small></Seen> : <b>niciodată</b>}</dd></div>
        <div><dt>Azi</dt><dd><b>{fmt(info.today.messages)} mesaje</b><small>{voiceText(info.today.voiceMinutes)} pe voice, {fmt(info.today.actions)} acțiuni</small></dd></div>
        <div><dt>Față de cele 7 zile dinainte</dt><dd><b>{deltaText(row.stats.messages, info.previous.messages)} mesaje</b><small>voice: {deltaText(row.stats.voiceMinutes, info.previous.voiceMinutes, voiceText)}, acțiuni: {deltaText(row.stats.actions, info.previous.actions)}</small></dd></div>
        <div><dt>Ultimele 30 de zile</dt><dd><b>activ în {info.month.activeDays} din 30</b><small>{fmt(info.month.messages)} mesaje, {voiceText(info.month.voiceMinutes)} pe voice, {fmt(info.month.actions)} acțiuni</small></dd></div>
        <div><dt>Mulțumiri primite</dt><dd><b>{fmt(row.stats.thanks ?? 0)} în 7 zile</b><small>{fmt(info.month.thanks ?? 0)} în 30 de zile</small></dd></div>
        <div><dt>Pe server din</dt><dd><b>{info.joinedAt ? whenText({ at: null, day: info.joinedAt.slice(0, 10) }) : "necunoscut"}</b></dd></div>
      </dl>
      <figure className="sa-days">
        <figcaption>Mesaje pe zi</figcaption>
        <ol>
          {info.days.map((day, index) => (
            <li key={day.day} title={`${whenText({ at: null, day: day.day })}: ${fmt(day.messages)} mesaje, ${voiceText(day.voiceMinutes)} pe voice`}>
              <b>{fmt(day.messages)}</b>
              <i style={{ height: `${Math.round((day.messages / top) * 48)}px` }} />
              <span>{index === info.days.length - 1 ? "azi" : new Intl.DateTimeFormat("ro-RO", { weekday: "short", timeZone: "UTC" }).format(new Date(`${day.day}T12:00:00Z`))}</span>
            </li>
          ))}
        </ol>
      </figure>
    </div>
  );
}

function PromotionCard({ rows, settings, promoted, busy, onPromote }: {
  rows: ActivityRow[]; settings: StaffRanksSettings; promoted: Set<string>; busy: string | null; onPromote: (item: Promotion) => void;
}) {
  const items = promotions(rows, settings);
  const ready = items.filter((item) => item.ready && !promoted.has(item.row.userId)).length;
  const name = (id: string) => settings.ranks.find((rank) => rank.id === id)?.name ?? id;
  const status = (item: Promotion) => {
    if (promoted.has(item.row.userId)) return "A urcat deja pentru săptămâna asta. Următoarea urcare se socotește din activitatea nouă.";
    if (item.ready) return `Îndeplinește cerințele. La aprobare primește rolul ${item.next.name}.`;
    if (item.blocked) return `${missingText(item, settings.mode)}. Acum e sub cerințele gradului lui.`;
    return `${missingText(item, settings.mode)}.`;
  };
  return (
    <SectionCard title="Cine poate urca în grad" small={ready ? `${ready} ${ready === 1 ? "e gata" : "sunt gata"}` : "nimeni gata acum"} testId="staff-promotions">
      {!items.length ? <p className="sa-empty">Nimeni de urcat: pune cerințe de urcare la grade, în scara de mai jos.</p> : (
        <ul className="sa-props">
          {items.map((item) => (
            <li key={item.row.userId} className={cx("sa-promo", item.ready && "is-ready")}>
              <div className="sa-promo-head">
                <span className="sa-who">{item.row.avatarUrl ? <img src={item.row.avatarUrl} alt="" width={28} height={28} /> : null}<b>{item.row.name}</b></span>
                <span>{name(item.row.rankId)} → {item.next.name}</span>
                <span className={cx("sa-badge", item.ready && "is-promote")}>{item.ready ? "Poate urca" : `${Math.min(99, Math.floor(item.progress * 100))}%`}</span>
              </div>
              <div className="sa-parts">
                {item.parts.map((part) => (
                  <div key={part.key}>
                    <span>{PART[part.key]}: <b>{amount(part.key, part.have)}</b> din {amount(part.key, part.need)}</span>
                    <span className="sa-meter"><i style={{ width: `${Math.min(100, Math.round((part.have / part.need) * 100))}%` }} /></span>
                  </div>
                ))}
              </div>
              <div className="sa-promo-foot">
                <small>{status(item)}</small>
                {item.ready && !promoted.has(item.row.userId) ? (
                  <button type="button" className="pn-btn pn-btn-sm" disabled={busy !== null} onClick={() => onPromote(item)} data-testid={`staff-promote-${item.row.userId}`}>
                    {busy === `promote:${item.row.userId}` ? <Spinner /> : <Ico name="check" />}Aprobă urcarea
                  </button>
                ) : null}
              </div>
            </li>
          ))}
        </ul>
      )}
    </SectionCard>
  );
}

function ActivityCard() {
  const [settings] = useSettings();
  const { guildId } = useActiveGuild();
  const [data, setData] = useState<StaffActivityData | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [checking, setChecking] = useState(false);
  const [notice, setNotice] = useState("");
  const [open, setOpen] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!guildId) return;
    setLoading(true);
    try {
      const { data: next } = await apiFetchWithMeta<StaffActivityData>(`/guilds/${guildId}/staff-activity`);
      setData(next); setError("");
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Nu am putut citi activitatea staffului.");
    } finally {
      setLoading(false);
    }
  }, [guildId]);
  useEffect(() => { void load(); }, [load]);

  const decide = async (id: string, approve: boolean) => {
    setBusy(`${id}:${approve ? 1 : 0}`);
    try {
      await apiFetchWithMeta(`/guilds/${guildId}/staff-activity/proposals/${id}/${approve ? "approve" : "reject"}`, { method: "POST", body: "{}" });
      setNotice(approve ? "Gata: rolurile au fost schimbate." : "Propunerea a fost respinsă.");
      await load();
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Nu am putut aplica decizia.");
    } finally {
      setBusy(null);
    }
  };
  const promote = async (item: Promotion) => {
    setBusy(`promote:${item.row.userId}`); setNotice(""); setError("");
    try {
      await apiFetchWithMeta(`/guilds/${guildId}/staff-activity/members/${item.row.userId}/promote`, { method: "POST", body: JSON.stringify({ fromRank: item.row.rankId }) });
      setNotice(`Gata: ${item.row.name} a urcat la ${item.next.name}.`);
      await load();
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Nu am putut aproba urcarea.");
    } finally {
      setBusy(null);
    }
  };
  const checkNow = async () => {
    setChecking(true); setNotice("");
    try {
      const { data: result } = await apiFetchWithMeta<{ proposals: number }>(`/guilds/${guildId}/staff-activity/check`, { method: "POST", body: "{}" });
      setNotice(result.proposals ? `Am făcut ${result.proposals} ${result.proposals === 1 ? "propunere" : "propuneri"}.` : "Toți își păstrează gradul; nimeni nu urcă săptămâna asta.");
      await load();
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Verificarea n-a mers.");
    } finally {
      setChecking(false);
    }
  };

  const pending = data?.proposals.filter((item) => item.status === "pending") ?? [];
  const history = data?.proposals.filter((item) => item.status !== "pending").slice(0, 8) ?? [];
  const rankName = (id: string) => settings.ranks.find((rank) => rank.id === id)?.name ?? id;

  return (
    <>
      <SectionCard title="Propuneri de aprobat" small={pending.length ? `${pending.length} în așteptare` : "nimic de aprobat acum"} testId="staff-proposals">
        <div className="sa-toolbar">
          <button type="button" className="pn-btn-ghost pn-btn-sm" onClick={() => void checkNow()} disabled={checking || !settings.enabled} data-testid="staff-check-now">
            {checking ? <Spinner /> : <Ico name="refresh" />}Verifică acum
          </button>
          <small>Altfel, botul verifică singur în fiecare luni la 10, pentru săptămâna dinainte.</small>
        </div>
        {notice ? <Note tone="info" role="status">{notice}</Note> : null}
        {error ? <Note tone="bad" role="alert">{error}</Note> : null}
        {pending.length ? (
          <ul className="sa-props">{pending.map((item) => <ProposalCard key={item.id} proposal={item} ranks={settings.ranks} onDecide={(id, ok) => void decide(id, ok)} busy={busy} />)}</ul>
        ) : null}
        {history.length ? (
          <details className="sa-history">
            <summary>Decizii recente</summary>
            <ul className="sa-props">{history.map((item) => <ProposalCard key={item.id} proposal={item} ranks={settings.ranks} onDecide={() => undefined} busy={null} />)}</ul>
          </details>
        ) : null}
      </SectionCard>

      {data?.rows.length ? (
        <PromotionCard rows={data.rows} settings={settings} busy={busy} onPromote={(item) => void promote(item)}
          promoted={new Set(data.proposals.filter((item) => item.kind === "promote" && item.status === "approved" && item.period === data.period).map((item) => item.userId))} />
      ) : null}

      <SectionCard title="Activitatea pe 7 zile" small={data?.period ? periodLabel(data.period) : undefined} testId="staff-activity-table">
        {loading && !data ? <p className="sa-empty"><Spinner />Se încarcă…</p> : null}
        {data && !data.rows.length ? <p className="sa-empty">Nimeni cu un rol din scară. Pune rolurile în scara de mai jos și salvează.</p> : null}
        {data?.rows.length ? (
          <div className="sa-table-wrap">
            <table className="sa-table">
              <thead>
                <tr><th scope="col">Membru</th><th scope="col">Grad</th><th scope="col">Ultima dată activ</th><th scope="col">Mesaje</th><th scope="col">Voice</th><th scope="col">Acțiuni</th><th scope="col">Stare</th><th scope="col"><span className="sr-only">Detalii</span></th></tr>
              </thead>
              <tbody>
                {data.rows.map((row) => {
                  const rank = settings.ranks.find((item) => item.id === row.rankId);
                  const progress = keepProgress(row.stats, rank, settings.mode);
                  const info = row.details;
                  const expanded = open === row.userId;
                  return (
                    <React.Fragment key={row.userId}>
                    <tr className={`is-${row.standing}`}>
                      <th scope="row">
                        <span className="sa-who">
                          {row.avatarUrl ? <img src={row.avatarUrl} alt="" width={28} height={28} /> : null}
                          <span className="sa-name">{row.name}{info?.presence ? <small className={`sa-pres is-${info.presence}`}>{PRESENCE[info.presence]}</small> : null}</span>
                        </span>
                      </th>
                      <td>{rankName(row.rankId)}</td>
                      <td title={info ? whenText(info.lastActive) : ""}>
                        {info?.inVoice ? <span className="sa-last">acum<small>pe voice</small></span>
                          : info ? <span className="sa-last">{agoText(info.lastActive)}{info.lastActive.kind ? <small>{KIND[info.lastActive.kind]}</small> : null}</span> : "—"}
                      </td>
                      <td>{fmt(row.stats.messages)}</td>
                      <td>{voiceText(row.stats.voiceMinutes)}</td>
                      <td>{fmt(row.stats.actions)}</td>
                      <td>
                        <span className={cx("sa-badge", `is-${row.standing}`)}>{STANDING_LABEL[row.standing]}</span>
                        <span className="sa-meter" title={rank ? `Cere: ${requirementText(keepOf(rank), settings.mode)}` : ""}>
                          <i style={{ width: `${Math.round(progress * 100)}%` }} />
                        </span>
                      </td>
                      <td>
                        <button type="button" className="pn-btn-ghost pn-btn-sm" aria-expanded={expanded} aria-label={`Detalii despre ${row.name}`} onClick={() => setOpen(expanded ? null : row.userId)}>
                          {expanded ? "Ascunde" : "Detalii"}
                        </button>
                      </td>
                    </tr>
                    {expanded ? <tr className="sa-more"><td colSpan={8}><MemberDetails row={row} /></td></tr> : null}
                    </React.Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : null}
      </SectionCard>
    </>
  );
}

function AnnounceCard() {
  const [settings, set] = useSettings();
  const { channels } = usePanel();
  const { guildId } = useActiveGuild();
  return (
    <SectionCard title="Anunțul după aprobare" small="botul îi dă tag membrului" testId="staff-announce">
      <Fields>
        <ChannelField
          label="Canalul de anunțuri" wide
          hint="După ce aprobi, botul scrie aici și îi dă tag membrului. Gol = fără anunț."
          value={settings.announceChannelId ?? null} channels={channels} onChange={(next) => set(["announceChannelId"], next)}
        />
        <SwitchField label="Imagine făcută automat" hint="Când urcă: omulețul 3D cu poza lui își schimbă mantia și primește coroana. Când coboară: un banner sobru, cu gradul vechi → gradul nou." checked={settings.announceImage !== false} onChange={(v) => set(["announceImage"], v)} testId="staff-announce-image" />
        {settings.announceImage !== false && guildId ? (
          <div className="pn-wide" data-testid="staff-announce-preview">
            <Drawn src={`/api/moderation/guilds/${guildId}/card-theme/sample?sample=grade`} alt="Imaginea de la avansarea în grad"><p className="pn-fh"><Spinner /> Se desenează imaginea de la urcare…</p></Drawn>
          </div>
        ) : null}
        <Fld label="Mesajul când urcă" wide htmlFor="sa-promote-msg" hint="{membru} = tag, {grad} = gradul nou, {gradVechi} = gradul de dinainte. Gol = nu anunță urcările.">
          <textarea id="sa-promote-msg" className="pn-inp sa-msg" rows={6} maxLength={1500} value={settings.promoteMessage ?? ""} onChange={(event) => set(["promoteMessage"], event.target.value)} />
          <button type="button" className="pn-btn-ghost pn-btn-sm" data-testid="staff-promote-text" onClick={() => set(["promoteMessage"], nextText(PROMOTE_TEXTS, settings.promoteMessage ?? ""))}><Ico name="refresh" />Alt text</button>
        </Fld>
        <Fld label="Mesajul când coboară" wide htmlFor="sa-demote-msg" hint="Aceleași etichete. Gol = nu anunță coborârile.">
          <textarea id="sa-demote-msg" className="pn-inp sa-msg" rows={6} maxLength={1500} value={settings.demoteMessage ?? ""} onChange={(event) => set(["demoteMessage"], event.target.value)} />
          <button type="button" className="pn-btn-ghost pn-btn-sm" data-testid="staff-demote-text" onClick={() => set(["demoteMessage"], nextText(DEMOTE_TEXTS, settings.demoteMessage ?? ""))}><Ico name="refresh" />Alt text</button>
        </Fld>
      </Fields>
    </SectionCard>
  );
}

function SettingsCard() {
  const [settings, set] = useSettings();
  const { channels } = usePanel();
  return (
    <SectionCard title="Cum merge" testId="staff-settings">
      <Fields>
        <SwitchField
          label="Verificarea staffului pornită" testId="staff-enabled"
          hint="În fiecare luni la 10, botul se uită la ultimele 7 zile și propune cine urcă și cine coboară. Rolurile se schimbă doar după ce aprobi."
          checked={settings.enabled} onChange={(next) => set(["enabled"], next)}
        />
        <ChannelField
          label="Canalul pentru propuneri" wide
          hint="Aici trimite botul propunerile, cu butoanele Aprobă și Nu primește grad. Le pot apăsa doar cei care administrează serverul. Gol = doar pe site."
          value={settings.reportChannelId} channels={channels} onChange={(next) => set(["reportChannelId"], next)}
        />
        <Seg
          label="Cerințele" value={settings.mode} onChange={(next) => set(["mode"], next)}
          options={[["any", "Ajunge una"], ["all", "Toate"]]}
          hint={settings.mode === "any" ? "De ex. 100 de mesaje SAU 3 ore pe voice: cine stă mult pe voice nu e pedepsit că scrie puțin." : "Le cere pe toate: mesaje ȘI voice ȘI acțiuni, cât ai pus la fiecare."}
        />
      </Fields>
    </SectionCard>
  );
}

export function StaffActivityPage() {
  const draft = useConfigDraft({
    sections: STAFF_ACTIVITY_SECTIONS,
    validate: (value) => staffRanksProblem(value?.staffRanks) || null,
  });
  const { api, config } = draft;
  if (draft.status !== "ready" || !api || !config) {
    return <PanelState status={draft.status === "ready" ? "loading" : draft.status} error={draft.error} onRetry={() => void draft.refetch()} loadingText="Se încarcă staffului…" />;
  }
  const settings = config.staffRanks as StaffRanksSettings | undefined;
  return (
    <PanelContext.Provider value={api}>
      <div className="pn sa" data-testid="staff-activity-page" style={{ "--tc": "#C58AF0" } as React.CSSProperties}>
        <PageHead icon={<Ico name="stairs" />} guildName={draft.guildName} title="Activitatea staffului" lede={staffSummary(settings)} />
        <ActivityCard />
        <SettingsCard />
        <AnnounceCard />
        <LadderCard />
        {settings?.ranks?.length ? (
          <Note tone="plain" testId="staff-ladder-summary">
            {settings.ranks.map((rank, index) => (
              <span key={rank.id} className="sa-sum">
                <b>{rank.name}</b>: păstrează cu {requirementText(keepOf(rank), settings.mode)}
                {index < settings.ranks.length - 1 && (rank.promoteMessages || rank.promoteVoiceMinutes || rank.promoteActions || rank.promoteThanks)
                  ? <>; urcă la {settings.ranks[index + 1]!.name} cu {requirementText(promoteOf(rank), settings.mode)}</> : null}.
              </span>
            ))}
          </Note>
        ) : null}
        <PageReset name="Activitatea staffului" api={api} source="config" paths={["staffRanks"]} />
        <SaveBar changed={draft.changed} saving={draft.saving} onSave={() => void draft.save()} onDiscard={draft.discard} testId="staff-activity" />
      </div>
    </PanelContext.Provider>
  );
}
