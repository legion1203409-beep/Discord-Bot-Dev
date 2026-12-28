import { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import { Link, useParams } from "wouter";
import {
  ArrowLeft, CalendarDays, Crown, Flame, Headphones, HeartHandshake, Lightbulb, LoaderCircle, LogOut, MessageSquare, Search, Sparkles, Star, Trophy, UserPlus, Zap,
} from "lucide-react";
import {
  PROFILE_ERRORS, PROFILE_LOGIN_URL, barHeights, chartDayLabel, dailyLine, daysInKingdom, fmt, formatDate, formatDay, formatVoice,
  levelFraction, levelLine, profileAvatarUrl, profilePath, rankLine, sortedBadges, earnedCount, BADGE_GROUPS, BADGE_TIER_LABELS, SUGGESTION_LABELS, voteShare,
  type MemberProfile, type ProfileListEntry, type ProfileSession,
} from "./profile-model";
import "./profile-page.css";

const BASE = "/api/moderation/profile";
const RING_R = 92;
const RING_C = 2 * Math.PI * RING_R;

async function call<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(`${BASE}${path}`, {
    credentials: "same-origin",
    ...init,
    headers: { "Content-Type": "application/json", ...(init?.headers ?? {}) },
  });
  const data = await response.json().catch(() => ({})) as { error?: string };
  if (!response.ok) throw Object.assign(new Error(data.error ?? "Ceva n-a mers. Încearcă din nou."), { status: response.status });
  return data as T;
}

const reduceMotion = () => typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

/** Numărul urcă de la 0 la valoare, o singură dată, la intrarea pe pagină. */
function useCountUp(target: number, delay = 0, duration = 1100): number {
  const [value, setValue] = useState(() => (reduceMotion() ? target : 0));
  useEffect(() => {
    if (reduceMotion()) { setValue(target); return; }
    let raf = 0;
    const start = performance.now() + delay;
    const tick = (now: number) => {
      const p = Math.min(1, Math.max(0, (now - start) / duration));
      setValue(Math.round(target * (1 - Math.pow(1 - p, 3))));
      if (p < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [target, delay, duration]);
  return value;
}

/** Fundalul: cer, ceață colorată, stele, cetatea din depărtare și scântei. Stă fix în spatele paginii. */
function Backdrop() {
  return (
    <>
    <div className="pf-sky" aria-hidden="true">
      <span className="pf-haze pf-haze--one" />
      <span className="pf-haze pf-haze--two" />
      <span className="pf-haze pf-haze--three" />
      <span className="pf-stars" />
      <span className="pf-stars pf-stars--far" />
      <span className="pf-embers">
        <i /><i /><i /><i /><i /><i /><i /><i /><i /><i /><i /><i />
      </span>
      <span className="pf-vignette" />
    </div>
    <svg className="pf-scape" aria-hidden="true" viewBox="0 0 1440 320" preserveAspectRatio="xMidYMax slice" focusable="false">
        <defs>
          <radialGradient id="pf-glow" cx=".5" cy="1" r=".75">
            <stop offset="0" stopColor="#ff8c3c" stopOpacity=".5" />
            <stop offset=".55" stopColor="#c2451f" stopOpacity=".22" />
            <stop offset="1" stopColor="#c2451f" stopOpacity="0" />
          </radialGradient>
          <linearGradient id="pf-ridge-far" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor="#3a2318" />
            <stop offset="1" stopColor="#17100c" />
          </linearGradient>
          <linearGradient id="pf-ridge-near" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor="#1d130e" />
            <stop offset="1" stopColor="#0b0706" />
          </linearGradient>
        </defs>
        <rect className="pf-glow" x="-120" y="40" width="1680" height="280" fill="url(#pf-glow)" />
        <path className="pf-ridge-far" fill="url(#pf-ridge-far)"
          d="M0,320 L0,214 L92,172 L184,208 L262,152 L344,198 L432,142 L520,188 L612,156 L702,202 L800,166 L902,206 L1002,170 L1104,202 L1202,160 L1304,196 L1440,166 L1440,320 Z" />
        <g className="pf-ridge-near">
          <path fill="url(#pf-ridge-near)"
            d="M0,320 L0,268 L140,252 L300,272 L430,248 L520,266 L600,258 L620,196 L612,196 L612,178 L628,178 L628,188 L640,188 L640,178 L656,178 L656,196 L648,196 L668,258 L762,250 L820,246 L842,150 L832,150 L832,128 L852,128 L852,140 L866,140 L866,128 L886,128 L886,150 L876,150 L898,246 L960,252 L1010,248 L1028,172 L1018,172 L1018,152 L1036,152 L1036,162 L1050,162 L1050,152 L1068,152 L1068,172 L1058,172 L1076,248 L1180,256 L1320,242 L1440,262 L1440,320 Z" />
          <g className="pf-windows">
            <rect x="630" y="212" width="5" height="7" rx="1" />
            <rect x="846" y="168" width="5" height="8" rx="1" />
            <rect x="864" y="196" width="5" height="8" rx="1" />
            <rect x="1038" y="190" width="5" height="7" rx="1" />
            <rect x="1042" y="216" width="5" height="7" rx="1" />
          </g>
        </g>
      </svg>
    </>
  );
}

function Avatar({ user, name, size, className }: { user: { id: string; avatar: string | null }; name: string; size: number; className: string }) {
  const [broken, setBroken] = useState(false);
  return (
    <span className={`${className} pf-av`} style={{ width: size, height: size }} aria-hidden="true">
      <span className="pf-av-letter" style={{ fontSize: size * 0.42 }}>{(name.trim()[0] ?? "?").toUpperCase()}</span>
      {!broken ? <img src={profileAvatarUrl(user, size > 64 ? 256 : 64)} alt="" width={size} height={size} loading="lazy" onError={() => setBroken(true)} /> : null}
    </span>
  );
}

function LevelRing({ profile }: { profile: MemberProfile }) {
  const fraction = levelFraction(profile.activity);
  const gradient = useId().replace(/:/g, "");
  return (
    <div className="pf-ring" style={{ "--pf-dash": `${RING_C * (1 - fraction)}`, "--pf-c": `${RING_C}` } as React.CSSProperties}>
      <span className="pf-ring-runes" aria-hidden="true" />
      <svg viewBox="0 0 200 200" aria-hidden="true" focusable="false">
        <defs>
          <linearGradient id={gradient} x1="0" y1="1" x2="1" y2="0">
            <stop offset="0" stopColor="#ee6a3a" />
            <stop offset=".6" stopColor="#ffb45e" />
            <stop offset="1" stopColor="#ffe2a8" />
          </linearGradient>
        </defs>
        <circle className="pf-ring-track" cx="100" cy="100" r={RING_R} />
        <circle className="pf-ring-fill" cx="100" cy="100" r={RING_R} style={{ stroke: `url(#${gradient})` }} />
      </svg>
      <Avatar user={profile.user} name={profile.member.displayName} size={150} className="pf-avatar" />
      <span className="pf-seal" aria-label={`Nivelul ${profile.activity.level}`}>
        <small aria-hidden="true">nivel</small>
        <b aria-hidden="true">{profile.activity.level}</b>
      </span>
    </div>
  );
}

type StatProps = { icon: React.ReactNode; label: string; value: number; format?: (n: number) => string; sub?: React.ReactNode; index: number; testId: string; hot?: boolean };

function Stat({ icon, label, value, format = fmt, sub, index, testId, hot }: StatProps) {
  const shown = useCountUp(value, 250 + index * 90);
  return (
    <div className={`pf-stat${hot ? " is-hot" : ""}`} style={{ "--pf-i": index } as React.CSSProperties} data-testid={testId}>
      <span className="pf-stat-i" aria-hidden="true">{icon}</span>
      <span className="pf-stat-l">{label}</span>
      <b className="pf-stat-v" aria-label={format(value)}><span aria-hidden="true">{format(shown)}</span></b>
      {sub ? <span className="pf-stat-s">{sub}</span> : null}
    </div>
  );
}

function ActivityChart({ profile }: { profile: MemberProfile }) {
  const [series, setSeries] = useState<"messages" | "minutes">(profile.chat.messages7 === 0 && profile.chat.voice7 > 0 ? "minutes" : "messages");
  const days = profile.chat.days;
  const values = days.map((day) => day[series]);
  const heights = barHeights(values);
  const total = values.reduce((sum, value) => sum + value, 0);
  const label = (value: number) => (series === "messages" ? `${fmt(value)} ${value === 1 ? "mesaj" : "mesaje"}` : formatVoice(value));
  const peak = Math.max(0, ...values);
  return (
    <section className="pf-panel pf-chart" aria-labelledby="pf-chart-t" data-testid="profile-chart">
      <div className="pf-panel-head">
        <h2 id="pf-chart-t">Ultimele 14 zile</h2>
        <div className="pf-switch" role="radiogroup" aria-label="Ce arată graficul">
          <button type="button" role="radio" aria-checked={series === "messages"} className={series === "messages" ? "is-on" : ""} onClick={() => setSeries("messages")}>
            <MessageSquare size={14} aria-hidden="true" /> Mesaje
          </button>
          <button type="button" role="radio" aria-checked={series === "minutes"} className={series === "minutes" ? "is-on" : ""} onClick={() => setSeries("minutes")}>
            <Headphones size={14} aria-hidden="true" /> Voice
          </button>
        </div>
      </div>
      <p className="pf-chart-total">
        {total > 0 ? <>În total: <b>{label(total)}</b>{peak > 0 ? <>. Cel mai mult într-o zi: <b>{label(peak)}</b></> : null}</> : "Nicio activitate în ultimele 14 zile."}
      </p>
      <div className={`pf-bars is-${series}`} aria-hidden="true">
        {days.map((day, index) => {
          const tag = chartDayLabel(day.day);
          const isToday = index === days.length - 1;
          return (
            <div key={day.day} className={`pf-bar-col${isToday ? " is-today" : ""}`} style={{ "--pf-h": heights[index], "--pf-i": index } as React.CSSProperties}>
              <span className="pf-bar-tip">{formatDay(day.day)}: {label(values[index] ?? 0)}</span>
              <span className="pf-bar-track"><i /></span>
              <span className="pf-bar-day">{tag.weekday}</span>
              <span className="pf-bar-date">{tag.date}</span>
            </div>
          );
        })}
      </div>
      <table className="pf-sr">
        <caption>{series === "messages" ? "Mesaje pe zi" : "Timp pe voice pe zi"}</caption>
        <tbody>{days.map((day, index) => <tr key={day.day}><th scope="row">{formatDay(day.day)}</th><td>{label(values[index] ?? 0)}</td></tr>)}</tbody>
      </table>
    </section>
  );
}

function MemberFinder({ currentId }: { currentId: string }) {
  const [query, setQuery] = useState("");
  const [members, setMembers] = useState<ProfileListEntry[] | null>(null);
  const [mode, setMode] = useState<"top" | "search">("top");
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const seq = useRef(0);

  useEffect(() => {
    const id = ++seq.current;
    const timer = window.setTimeout(async () => {
      setLoading(true);
      try {
        const data = await call<{ mode: "top" | "search"; members: ProfileListEntry[] }>(`/search?q=${encodeURIComponent(query.trim())}`);
        if (id !== seq.current) return;
        setMembers(data.members); setMode(data.mode); setError(null);
      } catch (failure) {
        if (id === seq.current) setError(failure instanceof Error ? failure.message : "Căutarea n-a mers.");
      } finally {
        if (id === seq.current) setLoading(false);
      }
    }, query.trim().length >= 2 ? 300 : 0);
    return () => window.clearTimeout(timer);
  }, [query]);

  return (
    <section className="pf-panel pf-finder" aria-labelledby="pf-finder-t" data-testid="profile-finder">
      <div className="pf-panel-head">
        <h2 id="pf-finder-t">Alți membri</h2>
      </div>
      <label className="pf-search">
        <Search size={16} aria-hidden="true" />
        <span className="pf-sr">Caută un membru după nume</span>
        <input type="search" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Caută un membru după nume" autoComplete="off" data-testid="profile-search" />
        {loading ? <LoaderCircle className="pf-spin" size={16} aria-hidden="true" /> : null}
      </label>
      {error ? <p className="pf-error" role="alert">{error}</p> : null}
      {!error && members ? (
        <>
          <p className="pf-finder-note">{mode === "top" ? "Cei mai activi luna asta" : members.length ? "Rezultate" : "N-am găsit pe nimeni cu numele ăsta."}</p>
          <ul className="pf-people">
            {members.map((member, index) => (
              <li key={member.id} style={{ "--pf-i": index } as React.CSSProperties}>
                <Link href={profilePath(member.id)} className={`pf-person${member.id === currentId ? " is-current" : ""}`} aria-current={member.id === currentId ? "page" : undefined}>
                  {mode === "top" ? <span className={`pf-person-n${index < 3 ? ` is-${index + 1}` : ""}`}>{index + 1}</span> : null}
                  <Avatar user={member} name={member.name} size={36} className="pf-person-av" />
                  <span className="pf-person-name">{member.name}<small>@{member.username}</small></span>
                  {typeof member.monthlyXp === "number" ? <span className="pf-person-xp">{fmt(member.monthlyXp)} XP</span> : null}
                </Link>
              </li>
            ))}
          </ul>
        </>
      ) : null}
    </section>
  );
}

function Badges({ profile }: { profile: MemberProfile }) {
  const [group, setGroup] = useState("all");
  const all = profile.badges ?? [];
  if (!all.length) return null;
  const earned = earnedCount(all);
  const shown = sortedBadges(all, group);
  const groups = BADGE_GROUPS.filter((item) => item.id === "all" || all.some((badge) => badge.group === item.id));
  return (
    <section className="pf-panel pf-badges" aria-labelledby="pf-badges-t" data-testid="profile-badges">
      <div className="pf-panel-head">
        <h2 id="pf-badges-t">Realizări</h2>
        <span className="pf-badges-n" data-testid="profile-badges-count"><b>{fmt(earned)}</b> din {fmt(all.length)}</span>
      </div>
      <div className="pf-badges-bar" role="progressbar" aria-label="Realizări luate" aria-valuemin={0} aria-valuemax={all.length} aria-valuenow={earned}>
        <i style={{ "--pf-w": `${(earned / all.length) * 100}%` } as React.CSSProperties} />
      </div>
      <div className="pf-tabs" role="tablist" aria-label="Grupe de realizări">
        {groups.map((item) => {
          const inGroup = item.id === "all" ? all : all.filter((badge) => badge.group === item.id);
          return (
            <button key={item.id} type="button" role="tab" aria-selected={group === item.id} className={group === item.id ? "is-on" : ""} onClick={() => setGroup(item.id)}>
              {item.label}<small>{earnedCount(inGroup)}/{inGroup.length}</small>
            </button>
          );
        })}
      </div>
      <ul key={group}>
        {shown.map((badge, index) => (
          <li
            key={badge.id} className={`${badge.earnedAt ? "is-earned" : "is-locked"}${badge.tier ? ` is-t${badge.tier}` : ""}${badge.secret ? " is-secret" : ""}`} style={{ "--pf-i": index } as React.CSSProperties}
            title={badge.secret && !badge.earnedAt ? `Realizare secretă. Indiciu: ${badge.description}` : `${badge.tier ? `${BADGE_TIER_LABELS[badge.tier]} · ` : ""}${badge.earnedAt ? `${badge.description} Câștigată pe ${formatDate(badge.earnedAt)}.` : `Încă neluată: ${badge.description}`}`}
          >
            {badge.image
              ? <img className="pf-badge-img" src={badge.image} alt="" width={64} height={64} loading="lazy" />
              : <span className="pf-badge-e" aria-hidden="true">{badge.emoji}</span>}
            <b>{badge.name}</b>
            <small>{badge.earnedAt ? formatDate(badge.earnedAt) : badge.secret ? <i>{badge.description}</i> : badge.description}</small>
            {!badge.earnedAt ? <span className="pf-sr">încă neluată</span> : null}
          </li>
        ))}
      </ul>
    </section>
  );
}

function Thanks({ profile, isMine }: { profile: MemberProfile; isMine: boolean }) {
  const thanks = profile.thanks;
  if (!thanks) return null;
  return (
    <section className="pf-panel pf-thanks" aria-labelledby="pf-thanks-t" data-testid="profile-thanks">
      <div className="pf-panel-head"><h2 id="pf-thanks-t">Mulțumiri</h2></div>
      <p className="pf-big"><HeartHandshake size={26} aria-hidden="true" /><b>{fmt(thanks.total)}</b> {thanks.total === 1 ? "primită" : "primite"}</p>
      {thanks.latest.length ? (
        <ul className="pf-notes">
          {thanks.latest.map((item) => (
            <li key={`${item.at}-${item.from}`}>
              <p>{item.reason ? <>„{item.reason}”</> : "Ți-a mulțumit"}</p>
              <small>{item.from}, {formatDate(item.at)}</small>
            </li>
          ))}
        </ul>
      ) : <p className="pf-empty">{!isMine ? "Primite cu /multumesc, de la cei pe care i-a ajutat." : thanks.total ? "" : "Când ajuți pe cineva, îți poate mulțumi pe Discord cu /multumesc."}</p>}
    </section>
  );
}

function Suggestions({ profile, isMine }: { profile: MemberProfile; isMine: boolean }) {
  const data = profile.suggestions;
  if (!data || (!isMine && !data.items.length)) return null;
  return (
    <section className="pf-panel pf-ideas" aria-labelledby="pf-ideas-t" data-testid="profile-suggestions">
      <div className="pf-panel-head">
        <h2 id="pf-ideas-t">{isMine ? "Ideile tale" : "Idei acceptate"}</h2>
        {data.total > data.items.length ? <span className="pf-badges-n">ultimele {data.items.length} din <b>{fmt(data.total)}</b></span> : null}
      </div>
      {data.items.length ? (
        <ul>
          {data.items.map((item) => {
            const share = voteShare(item);
            return (
              <li key={item.id} className={`is-${item.status}`}>
                <div className="pf-idea-top">
                  {item.url ? <a href={item.url} target="_blank" rel="noreferrer">{item.body}</a> : <span>{item.body}</span>}
                  <em>{SUGGESTION_LABELS[item.status]}</em>
                </div>
                <span className={`pf-votes${share === null ? " is-none" : ""}`} aria-hidden="true"><i style={{ width: `${share ?? 0}%` }} /></span>
                <small>{share === null ? "Încă fără voturi" : `${share}% pentru: ${fmt(item.up)} da, ${fmt(item.down)} nu`}</small>
              </li>
            );
          })}
        </ul>
      ) : <p className="pf-empty"><Lightbulb size={18} aria-hidden="true" /> N-ai propus încă nimic. Scrie /sugestie pe Discord.</p>}
    </section>
  );
}

function Profile({ profile, viewerId, onLogout }: { profile: MemberProfile; viewerId: string; onLogout: () => void }) {
  const { member, activity, daily, invites, chat } = profile;
  const since = daysInKingdom(member.joinedAt);
  const daily_ = dailyLine(daily);
  const fraction = levelFraction(activity);
  const isMine = profile.self || profile.user.id === viewerId;
  return (
    <div className="pf-layout" data-testid="profile-card">
      {!isMine ? (
        <p className="pf-viewing" data-testid="profile-viewing">
          Te uiți la profilul membrului <b>{member.displayName}</b>. <Link href="/profil">Vezi profilul tău</Link>
        </p>
      ) : null}

      <header className="pf-hero pf-panel">
        <LevelRing profile={profile} />
        <div className="pf-hero-text">
          <h1>{member.displayName}</h1>
          <p className="pf-handle">
            {profile.user.username ? <span>@{profile.user.username}</span> : null}
            {since ? <span>{since}</span> : null}
          </p>
          <p className="pf-level-line" data-testid="profile-level-line">{levelLine(activity)}</p>
          <div className="pf-bar" role="progressbar" aria-label="Progresul nivelului" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(fraction * 100)}>
            <i style={{ "--pf-w": `${fraction * 100}%` } as React.CSSProperties} />
          </div>
          {member.boostingSince ? (
            <p className="pf-boost"><Sparkles size={15} aria-hidden="true" /> {isMine ? "Susții" : "Susține"} serverul cu boost din {formatDate(member.boostingSince)}</p>
          ) : null}
          {member.roles.length ? (
            <ul className="pf-roles" aria-label="Roluri">
              {member.roles.map((role, index) => (
                <li key={role.id} style={{ "--pf-role": role.color ?? "#9b8f86", "--pf-i": index } as React.CSSProperties}>{role.name}</li>
              ))}
            </ul>
          ) : null}
        </div>
      </header>

      {!member.inGuild ? (
        <div className="pf-note" role="status">
          <p>Nu te găsesc pe {profile.guild.name ?? "server"}. Intră în regat ca să aduni XP și roluri.</p>
          <a className="pf-btn" href="/server">Vezi serverul</a>
        </div>
      ) : null}

      <div className="pf-stats">
        <Stat index={0} testId="profile-messages" icon={<MessageSquare size={18} />} label="Mesaje" value={chat.messages}
          sub={rankLine(chat.messageRank) ?? `${fmt(chat.messages7)} în ultimele 7 zile`} hot={chat.messageRank !== null && chat.messageRank <= 3} />
        <Stat index={1} testId="profile-voice" icon={<Headphones size={18} />} label="Pe voice" value={chat.voiceMinutes} format={formatVoice}
          sub={rankLine(chat.voiceRank) ?? `${formatVoice(chat.voice7)} în ultimele 7 zile`} hot={chat.voiceRank !== null && chat.voiceRank <= 3} />
        <Stat index={2} testId="profile-month" icon={<Trophy size={18} />} label="Locul lunii" value={activity.monthlyPlace ?? 0}
          format={(n) => (activity.monthlyPlace ? `#${n}` : "—")}
          sub={activity.monthlyXp > 0 ? `${fmt(activity.monthlyXp)} XP luna asta` : "Fără XP luna asta"} hot={activity.monthlyPlace !== null && activity.monthlyPlace <= 3} />
        <Stat index={3} testId="profile-streak" icon={<Flame size={18} />} label="Zile la rând" value={daily.streak} sub={`Recordul: ${fmt(daily.bestStreak)}`} />
        <Stat index={4} testId="profile-xp" icon={<Zap size={18} />} label="XP în total" value={activity.totalXp} sub={`Nivelul ${activity.level}`} />
        <Stat index={5} testId="profile-invites" icon={<UserPlus size={18} />} label="Oameni aduși" value={invites.verified}
          sub={invites.verified === 1 ? "membru verificat" : "membri verificați"} />
        <Stat index={6} testId="profile-active-days" icon={<CalendarDays size={18} />} label="Zile active" value={chat.activeDays}
          sub={chat.since ? `Numărate din ${formatDay(chat.since)}` : "Încă nimic numărat"} />
        <Stat index={7} testId="profile-best-day" icon={<Star size={18} />} label="Cea mai bună zi" value={chat.bestDay?.messages ?? 0}
          format={(n) => (chat.bestDay ? `${fmt(n)} mesaje` : "—")} sub={chat.bestDay ? formatDay(chat.bestDay.day) : "Încă nicio zi"} />
      </div>

      {daily_ && isMine ? <p className={`pf-daily${daily.canClaim ? " is-ready" : ""}`} data-testid="profile-daily"><Crown size={16} aria-hidden="true" /> {daily_}</p> : null}

      <Badges profile={profile} />

      <div className={`pf-pair${isMine || profile.suggestions?.items.length ? "" : " is-one"}`}>
        <Thanks profile={profile} isMine={isMine} />
        <Suggestions profile={profile} isMine={isMine} />
      </div>

      <div className="pf-split">
        <ActivityChart key={profile.user.id} profile={profile} />
        <MemberFinder currentId={profile.user.id} />
      </div>

      <footer className="pf-foot">
        <a href="/server"><ArrowLeft size={15} aria-hidden="true" /> Înapoi la server</a>
        <button type="button" onClick={onLogout} data-testid="profile-logout"><LogOut size={15} aria-hidden="true" /> Ieși din cont</button>
      </footer>
    </div>
  );
}

export function ProfilePage() {
  const params = useParams<{ userId?: string }>();
  const targetId = params.userId && /^\d{5,25}$/.test(params.userId) ? params.userId : null;
  const urlError = useMemo(() => PROFILE_ERRORS[new URLSearchParams(window.location.search).get("profile_error") ?? ""] ?? null, []);
  const [session, setSession] = useState<ProfileSession | null>(null);
  const [other, setOther] = useState<MemberProfile | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const me = await call<ProfileSession>("/me");
      setSession(me);
      setLoadError(null);
      if (me.authenticated && targetId && targetId !== me.profile.user.id) {
        setOther(null);
        const data = await call<{ profile: MemberProfile }>(`/u/${targetId}`);
        setOther(data.profile);
      } else {
        setOther(null);
      }
    } catch (error) {
      setLoadError(error instanceof Error ? error.message : "Nu am putut încărca profilul.");
    }
  }, [targetId]);
  useEffect(() => { void load(); window.scrollTo?.({ top: 0 }); }, [load]);

  const logout = async () => {
    await call("/logout", { method: "POST", body: "{}" }).catch(() => undefined);
    setSession({ authenticated: false });
    setOther(null);
  };

  const shown = session?.authenticated ? (targetId && targetId !== session.profile.user.id ? other : session.profile) : null;

  return (
    <div className="pf-page">
      <Backdrop />
      <main className="pf-main" aria-live="polite">
        {(urlError || loadError) && (
          <p className="pf-error" role="alert">
            {urlError ?? loadError} {loadError && targetId ? <Link href="/profil">Înapoi la profilul tău</Link> : null}
          </p>
        )}
        {!loadError && (!session || (session.authenticated && !shown)) && (
          <p className="pf-muted pf-loading"><LoaderCircle className="pf-spin" size={16} aria-hidden="true" /> Se încarcă profilul…</p>
        )}

        {session && !session.authenticated && (
          <section className="pf-panel pf-login" data-testid="profile-login">
            <div className="pf-login-flame" aria-hidden="true"><Flame size={34} /></div>
            <h1>{targetId ? "Profilul unui membru" : "Profilul tău din regat"}</h1>
            <p>
              {targetId
                ? "Conectează-te cu Discord ca să vezi profilul. Profilurile membrilor le văd doar cei din regat."
                : "Conectează-te cu Discord ca să vezi nivelul, mesajele, timpul pe voice, locul lunii și rolurile tale."}
            </p>
            <a className="pf-btn" href={PROFILE_LOGIN_URL} data-testid="profile-login-button">Conectează-te cu Discord</a>
            <p className="pf-muted">Vedem doar numele și poza contului. Nu primim acces la mesaje sau la serverele tale.</p>
            <a className="pf-back" href="/server">Înapoi la server</a>
          </section>
        )}

        {session?.authenticated && shown && <Profile key={shown.user.id} profile={shown} viewerId={session.profile.user.id} onLogout={() => void logout()} />}
      </main>
    </div>
  );
}
