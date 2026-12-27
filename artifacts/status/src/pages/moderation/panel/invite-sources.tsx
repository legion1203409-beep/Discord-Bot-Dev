/** Cardul „De unde vin membrii” din Control bot › Invitații. */
import "./staff-activity.css";
import React, { useCallback, useEffect, useRef, useState } from "react";
import { apiFetchWithMeta, type InviteStatsRange } from "../../../hooks/use-moderation-api";
import { ChannelField, Fields, Fld, Ico, NoteRow, Pill, SectionCard, Seg, Spinner, SwitchField } from "./fields";
import type { ChannelOption } from "./fields";
import { bestSource, byInviter, partnerAdvice, partnerRanking, partnersWithoutLink, shareText, sourceName, type InvitePerson, type InviteSource } from "./invite-sources-model";

const RANGES: ReadonlyArray<readonly [InviteStatsRange, string]> = [["7", "7 zile"], ["30", "30 de zile"], ["90", "90 de zile"], ["all", "Tot"]];
type Data = { since: string | null; rows: InviteSource[]; people: InvitePerson[]; partners: string[]; hiddenPartners?: string[] };
const VIEWS = [["partners", "🏆 Top parteneri"], ["sources", "Servere și linkuri"], ["inviters", "Cine a invitat"], ["people", "Ultimii intrați"]] as const;
const day = (iso: string) => new Intl.DateTimeFormat("ro-RO", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }).format(new Date(iso));
const fmt = (value: number) => value.toLocaleString("ro-RO");
const problemOf = (failure: unknown, fallback: string) => (failure instanceof Error && failure.message ? failure.message : fallback);

export function InviteSourcesCard({ guildId, channels, enabled, topChannelId, savedTopChannelId, onTopChannel }: {
  guildId: string; channels: ChannelOption[] | undefined; enabled: boolean;
  topChannelId: string; savedTopChannelId: string; onTopChannel: (next: string) => void;
}) {
  const [range, setRange] = useState<InviteStatsRange>("30");
  const [data, setData] = useState<Data | null>(null);
  const [view, setView] = useState<(typeof VIEWS)[number][0]>("partners");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [editing, setEditing] = useState<{ code: string; label: string; partner: boolean } | null>(null);
  const [label, setLabel] = useState("");
  const [partner, setPartner] = useState(true);
  const [channelId, setChannelId] = useState<string | null>(null);
  const request = useRef(0);

  const load = useCallback(async () => {
    const mine = ++request.current;
    try {
      const result = await apiFetchWithMeta<Data>(`/guilds/${guildId}/invite-sources?range=${range}`);
      if (mine === request.current) { setData(result.data); setError(""); }
    } catch (failure) {
      if (mine === request.current) setError(problemOf(failure, "Nu am putut citi sursele."));
    }
  }, [guildId, range]);
  useEffect(() => { setData(null); void load(); }, [load]);

  const run = async (work: () => Promise<void>, fallback: string) => {
    setBusy(true); setError(""); setNotice("");
    try { await work(); await load(); } catch (failure) { setError(problemOf(failure, fallback)); } finally { setBusy(false); }
  };
  const saveLabel = () => editing && run(async () => {
    await apiFetchWithMeta(`/guilds/${guildId}/invite-sources/${encodeURIComponent(editing.code)}`, { method: "PUT", body: JSON.stringify({ label: editing.label.trim(), partner: editing.partner }) });
    setEditing(null);
  }, "Nu am putut salva numele.");
  const create = () => run(async () => {
    const { data: made } = await apiFetchWithMeta<{ url: string }>(`/guilds/${guildId}/invite-sources`, { method: "POST", body: JSON.stringify({ label: label.trim(), channelId, partner }) });
    setNotice(`Linkul pentru „${label.trim()}” e gata: ${made.url}`);
    setLabel("");
  }, "Nu am putut face linkul.");

  const showOnSite = (name: string, shown: boolean) => run(async () => {
    await apiFetchWithMeta(`/guilds/${guildId}/partner-visibility`, { method: "PUT", body: JSON.stringify({ name, hidden: !shown }) });
    setNotice(shown ? `„${name}” apare din nou pe site.` : `„${name}” nu mai apare pe site.`);
  }, "Nu am putut schimba ce se vede pe site.");
  const sendTop = () => run(async () => {
    await apiFetchWithMeta(`/guilds/${guildId}/partner-top`, { method: "POST", body: JSON.stringify({}) });
    setNotice("Topul partenerilor a fost trimis pe Discord.");
  }, "Nu am putut trimite topul.");

  const ranking = data ? partnerRanking(data.rows) : [];
  const missing = data ? partnersWithoutLink(data.partners, data.rows) : [];
  const onSite = [...new Map([...ranking.map((item) => item.name), ...(data?.partners ?? [])].map((name) => [name.trim().toLowerCase(), name])).values()].sort((a, b) => a.localeCompare(b, "ro"));
  const best = data ? bestSource(data.rows) : null;
  return (
    <SectionCard title="De unde vin membrii" small={data?.since ? `urmărit din ${new Intl.DateTimeFormat("ro-RO", { day: "numeric", month: "long", year: "numeric" }).format(new Date(data.since))}` : undefined} testId="invite-sources">
      <Fields>
        {view !== "people" ? <Seg label="Au intrat în ultimele" value={range} options={RANGES} onChange={(next) => setRange(next as InviteStatsRange)} testId="invite-sources-range" /> : null}
        <Seg label="Arată" value={view} options={VIEWS} onChange={(next) => setView(next as typeof view)} testId="invite-sources-view" />
        {error ? <NoteRow tone="bad" role="alert">{error}</NoteRow> : null}
        {notice ? <NoteRow tone="plain" role="status">{notice}</NoteRow> : null}
        {best ? <NoteRow tone="plain">Cei mai activi vin de la <b>{sourceName(best)}</b>: au scris {shareText(best.wrote, best.joined)}.</NoteRow> : null}
        <div className="pn-fld pn-wide">
          {!data && !error ? <p className="pn-fh"><Spinner /> Se încarcă…</p> : data && view === "people" && data.people.length ? (
            <div className="sa-table-wrap">
              <table className="sa-table" data-testid="invite-sources-people">
                <thead><tr><th scope="col">Membru</th><th scope="col">Invitat de</th><th scope="col">Vine de la</th><th scope="col">A intrat</th><th scope="col">Mesaje</th><th scope="col">Stare</th></tr></thead>
                <tbody>
                  {data.people.map((person) => (
                    <tr key={`${person.userId}-${person.joinedAt}`}>
                      <th scope="row">{person.name ?? person.userId}</th>
                      <td>{person.inviterName ?? "necunoscut"}</td>
                      <td>{person.label ?? person.code ?? "necunoscut"}</td>
                      <td>{day(person.joinedAt)}</td>
                      <td>{fmt(person.messages)}</td>
                      <td>{person.leftAt ? <span className="sa-badge is-below" title={day(person.leftAt)}>a plecat</span> : <span className="sa-badge is-ok">e aici</span>}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : data && view === "partners" ? (
            ranking.length ? (
              <div className="sa-table-wrap">
                <table className="sa-table" data-testid="invite-sources-partners">
                  <thead><tr><th scope="col">Partener</th><th scope="col">Au scris</th><th scope="col">Sunt acum</th><th scope="col">Au intrat</th><th scope="col">Au rămas 7 zile</th><th scope="col">Părerea botului</th></tr></thead>
                  <tbody>
                    {ranking.map((item, index) => (
                      <tr key={item.name}>
                        <th scope="row"><span className="sa-who"><span className="sa-place">{["🥇", "🥈", "🥉"][index] ?? `${index + 1}.`}</span>{item.name}</span></th>
                        <td>{shareText(item.wrote, item.joined)}</td><td>{fmt(item.here)}</td><td>{fmt(item.joined)}</td><td>{shareText(item.kept, item.mature, item.joined ? "prea devreme" : "—")}</td>
                        <td><span className={partnerAdvice(item) === "merită repostat" ? "sa-badge is-ok" : "sa-badge"}>{partnerAdvice(item)}</span></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : <p className="pn-fh" role="status">Niciun partener în top încă. Fă mai jos câte un link pentru fiecare partener și dă-i-l doar lui.</p>
          ) : data && view === "inviters" && byInviter(data.rows).length ? (
            <div className="sa-table-wrap">
              <table className="sa-table" data-testid="invite-sources-inviters">
                <thead><tr><th scope="col">Cine a invitat</th><th scope="col">Au intrat</th><th scope="col">Au rămas 7 zile</th><th scope="col">Sunt acum</th><th scope="col">Au scris</th><th scope="col">Mesaje</th></tr></thead>
                <tbody>
                  {byInviter(data.rows).map((item) => (
                    <tr key={item.key}>
                      <th scope="row"><span className="sa-last">{item.name}<small>{item.links === 1 ? "un link" : `${item.links} linkuri`}</small></span></th>
                      <td>{fmt(item.joined)}</td><td>{shareText(item.kept, item.mature, "prea devreme")}</td><td>{fmt(item.here)}</td><td>{shareText(item.wrote, item.joined)}</td><td>{fmt(item.messages)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : view === "sources" && data?.rows.length ? (
            <div className="sa-table-wrap">
              <table className="sa-table">
                <thead><tr><th scope="col">Server sau link</th><th scope="col">Au intrat</th><th scope="col">Au rămas 7 zile</th><th scope="col">Sunt acum</th><th scope="col">Au scris</th><th scope="col">Mesaje</th></tr></thead>
                <tbody>
                  {data.rows.map((row) => (
                    <tr key={row.code ?? "necunoscut"}>
                      <th scope="row">
                        {editing && editing.code === row.code ? (
                          <form className="sa-who" style={{ flexWrap: "wrap", maxWidth: 300 }} onSubmit={(event) => { event.preventDefault(); void saveLabel(); }}>
                            <input className="pn-inp" style={{ width: 200, minWidth: 200 }} autoFocus maxLength={60} value={editing.label} aria-label={`Numele linkului ${row.code}`} list="invite-partners" placeholder="ex. numele serverului" onChange={(event) => setEditing({ ...editing, label: event.target.value })} />
                            <label className="sa-who"><input type="checkbox" checked={editing.partner} onChange={(event) => setEditing({ ...editing, partner: event.target.checked })} />partener</label>
                            <button type="submit" className="pn-btn pn-btn-sm" disabled={busy}>Salvează</button>
                            <button type="button" className="pn-btn-ghost pn-btn-sm" onClick={() => setEditing(null)}>Renunță</button>
                          </form>
                        ) : (
                          <span className="sa-who">
                            <span className="sa-last">{sourceName(row)}<small>{row.code ? [row.label ? row.code : null, row.inviterName ? `făcut de ${row.inviterName}` : null, row.active ? null : "inactiv"].filter(Boolean).join(", ") : "Discord n-a confirmat linkul"}</small></span>
                            {row.code ? <button type="button" className="pn-btn-ghost pn-btn-sm" aria-label={`Schimbă numele pentru ${sourceName(row)}`} onClick={() => setEditing({ code: row.code!, label: row.label ?? "", partner: row.label ? Boolean(row.partner) : true })}>{row.label ? "Redenumește" : "Dă-i un nume"}</button> : null}
                          </span>
                        )}
                      </th>
                      <td>{fmt(row.joined)}</td>
                      <td>{shareText(row.kept, row.mature, row.joined ? "prea devreme" : "—")}</td>
                      <td>{fmt(row.here)}</td>
                      <td>{shareText(row.wrote, row.joined)}</td>
                      <td>{fmt(row.messages)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : data ? <p className="pn-fh" role="status">{enabled ? "Încă n-a intrat nimeni de când botul ține minte sursa. Primele apar la următoarele intrări." : "Pornește urmărirea invitațiilor și salvează, ca să apară sursele."}</p> : null}
        </div>
        {view === "partners" && missing.length ? (
          <Fld label="Parteneri fără link" hint="Au alianța publicată, dar nu se știe câți aduc. Apasă pe unul și fă-i linkul mai jos." wide>
            <div className="sa-who" style={{ flexWrap: "wrap" }}>
              {missing.slice(0, 20).map((name) => <button key={name} type="button" className="pn-btn-ghost pn-btn-sm" aria-pressed={label === name} onClick={() => { setLabel(name); setPartner(true); }}>{name}</button>)}
            </div>
          </Fld>
        ) : null}
        {view === "partners" && onSite.length ? (
          <Fld label="Apar pe pagina publică" hint="Debifează un partener ca să nu mai apară pe codelinked.app/server. Se salvează pe loc; alianța rămâne, iar pe Discord nu se schimbă nimic." wide>
            <div className="sa-who" style={{ flexWrap: "wrap" }} data-testid="partner-visibility">
              {onSite.map((name) => (
                <Pill key={name} checked={!data?.hiddenPartners?.includes(name.trim().toLowerCase())} label={`${name} apare pe site`} onChange={(next) => { if (!busy) void showOnSite(name, next); }}>{name}</Pill>
              ))}
            </div>
          </Fld>
        ) : null}
        <Fld label="Link nou pentru un server" hint="Discord nu spune de pe ce server vine un om. De aceea fă câte un link pentru fiecare partener și dă-i-l doar lui. Nu expiră." wide>
          <input className="pn-inp" maxLength={60} value={label} aria-label="Numele sursei" list="invite-partners" placeholder="ex. DominosLand, TikTok" data-testid="invite-sources-label" onChange={(event) => setLabel(event.target.value)} />
        </Fld>
        <datalist id="invite-partners">{(data?.partners ?? []).map((name) => <option key={name} value={name} />)}</datalist>
        <SwitchField label="E server partener" hint="Intră în topul partenerilor. Oprește-l pentru TikTok, Instagram și altele." checked={partner} onChange={setPartner} testId="invite-sources-partner" />
        <ChannelField label="Canalul în care ajung" selectLabel="Canalul linkului nou" value={channelId} channels={channels} onChange={setChannelId} />
        <button type="button" className="pn-btn pn-btn-sm" data-testid="invite-sources-create" disabled={busy || !enabled || !label.trim() || !channelId} onClick={() => void create()}>
          {busy ? <Spinner /> : <Ico name="plus" />}Fă linkul
        </button>
        <ChannelField
          label="Topul partenerilor pe Discord" selectLabel="Canalul topului partenerilor" value={topChannelId || null} channels={channels} onChange={(next) => onTopChannel(next ?? "")}
          hint="Pe 1 ale lunii, după ora 12, botul postează aici topul lunii trecute, cu banner. Fără canal, topul apare doar pe pagina serverului de pe site."
        />
        <Fld label="Trimite topul acum" hint={topChannelId !== savedTopChannelId ? "Salvează întâi canalul ales." : "Pe ultimele 30 de zile. Nu dă tag nimănui."}>
          <button type="button" className="pn-btn-ghost pn-btn-sm" data-testid="partner-top-send" disabled={busy || !enabled || !savedTopChannelId || topChannelId !== savedTopChannelId} onClick={() => void sendTop()}>
            {busy ? <Spinner /> : <Ico name="send" />}Trimite topul
          </button>
        </Fld>
      </Fields>
    </SectionCard>
  );
}
