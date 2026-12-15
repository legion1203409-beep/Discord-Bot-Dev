import { useCallback, useEffect, useMemo, useState } from "react";
import { Flame, LoaderCircle, LogOut, Sparkles, Trophy, UserPlus, Zap } from "lucide-react";
import {
  PROFILE_ERRORS, PROFILE_LOGIN_URL, dailyLine, daysInKingdom, fmt, formatDate, levelFraction, levelLine, profileAvatarUrl,
  type MemberProfile, type ProfileSession,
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
  if (!response.ok) throw new Error(data.error ?? "Ceva n-a mers. Încearcă din nou.");
  return data as T;
}

function LevelRing({ profile }: { profile: MemberProfile }) {
  const fraction = levelFraction(profile.activity);
  return (
    <div className="pf-ring" style={{ "--pf-dash": `${RING_C * (1 - fraction)}`, "--pf-c": `${RING_C}` } as React.CSSProperties}>
      <svg viewBox="0 0 200 200" aria-hidden="true" focusable="false">
        <defs>
          <linearGradient id="pf-ember" x1="0" y1="1" x2="1" y2="0">
            <stop offset="0" stopColor="#ee6a3a" />
            <stop offset=".6" stopColor="#ffb45e" />
            <stop offset="1" stopColor="#ffe2a8" />
          </linearGradient>
        </defs>
        <circle className="pf-ring-track" cx="100" cy="100" r={RING_R} />
        <circle className="pf-ring-fill" cx="100" cy="100" r={RING_R} />
      </svg>
      <span className="pf-avatar pf-avatar--letter" aria-hidden="true">{(profile.member.displayName.trim()[0] ?? "?").toUpperCase()}</span>
      <img className="pf-avatar" src={profileAvatarUrl(profile.user)} alt="" width={156} height={156} onError={(event) => { event.currentTarget.style.display = "none"; }} />
      <span className="pf-seal" aria-label={`Nivelul ${profile.activity.level}`}>
        <small aria-hidden="true">nivel</small>
        <b aria-hidden="true">{profile.activity.level}</b>
      </span>
    </div>
  );
}

function Stat({ icon, label, value, sub, testId }: { icon: React.ReactNode; label: string; value: React.ReactNode; sub?: React.ReactNode; testId: string }) {
  return (
    <div className="pf-stat" data-testid={testId}>
      <span className="pf-stat-i" aria-hidden="true">{icon}</span>
      <span className="pf-stat-l">{label}</span>
      <b className="pf-stat-v">{value}</b>
      {sub ? <span className="pf-stat-s">{sub}</span> : null}
    </div>
  );
}

function Profile({ profile, onLogout }: { profile: MemberProfile; onLogout: () => void }) {
  const { member, activity, daily, invites } = profile;
  const since = daysInKingdom(member.joinedAt);
  return (
    <article className="pf-card" data-testid="profile-card">
      <header className="pf-hero">
        <LevelRing profile={profile} />
        <h1>{member.displayName}</h1>
        <p className="pf-handle">
          {profile.user.username ? <>@{profile.user.username}</> : null}
          {since ? <span>{since}</span> : null}
        </p>
        <p className="pf-level-line" data-testid="profile-level-line">{levelLine(activity)}</p>
        <div className="pf-bar" role="progressbar" aria-label="Progresul nivelului" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(levelFraction(activity) * 100)}>
          <i style={{ width: `${levelFraction(activity) * 100}%` }} />
        </div>
      </header>

      {!member.inGuild ? (
        <div className="pf-note" role="status">
          <p>Nu te găsesc pe {profile.guild.name ?? "server"}. Intră în regat ca să aduni XP și roluri.</p>
          <a className="pf-btn" href="/server">Vezi serverul</a>
        </div>
      ) : null}

      <div className="pf-stats">
        <Stat testId="profile-month" icon={<Trophy size={18} />} label="Locul lunii"
          value={activity.monthlyPlace ? `#${activity.monthlyPlace}` : "—"}
          sub={activity.monthlyXp > 0 ? `${fmt(activity.monthlyXp)} XP luna asta` : "Fără XP luna asta"} />
        <Stat testId="profile-streak" icon={<Flame size={18} />} label="Zile la rând"
          value={fmt(daily.streak)} sub={`Recordul tău: ${fmt(daily.bestStreak)}`} />
        <Stat testId="profile-xp" icon={<Zap size={18} />} label="XP în total"
          value={fmt(activity.totalXp)} sub={`Nivelul ${activity.level}`} />
        <Stat testId="profile-invites" icon={<UserPlus size={18} />} label="Oameni aduși"
          value={fmt(invites.verified)} sub={invites.verified === 1 ? "membru verificat" : "membri verificați"} />
      </div>

      <p className={`pf-daily${daily.canClaim ? " is-ready" : ""}`} data-testid="profile-daily">{dailyLine(daily)}</p>

      {member.boostingSince ? (
        <p className="pf-boost"><Sparkles size={16} aria-hidden="true" /> Susții serverul cu boost din {formatDate(member.boostingSince)}. Mulțumim!</p>
      ) : null}

      {member.roles.length ? (
        <section className="pf-roles" aria-labelledby="pf-roles-t">
          <h2 id="pf-roles-t">Rolurile tale</h2>
          <ul>
            {member.roles.map((role) => (
              <li key={role.id} style={role.color ? { "--pf-role": role.color } as React.CSSProperties : undefined}>{role.name}</li>
            ))}
          </ul>
        </section>
      ) : null}

      <footer className="pf-foot">
        <a href="/server">Înapoi la server</a>
        <button type="button" onClick={onLogout} data-testid="profile-logout"><LogOut size={15} aria-hidden="true" /> Ieși din cont</button>
      </footer>
    </article>
  );
}

export function ProfilePage() {
  const urlError = useMemo(() => PROFILE_ERRORS[new URLSearchParams(window.location.search).get("profile_error") ?? ""] ?? null, []);
  const [session, setSession] = useState<ProfileSession | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setSession(await call<ProfileSession>("/me"));
      setLoadError(null);
    } catch (error) {
      setLoadError(error instanceof Error ? error.message : "Nu am putut încărca profilul.");
    }
  }, []);
  useEffect(() => { void load(); }, [load]);

  const logout = async () => {
    await call("/logout", { method: "POST", body: "{}" }).catch(() => undefined);
    setSession({ authenticated: false });
  };

  return (
    <div className="pf-page">
      <div className="pf-embers" aria-hidden="true" />
      <main className="pf-main" aria-live="polite">
        {(urlError || loadError) && <p className="pf-error" role="alert">{urlError ?? loadError}</p>}
        {!session && !loadError && <p className="pf-muted"><LoaderCircle className="pf-spin" size={16} aria-hidden="true" /> Se încarcă profilul…</p>}

        {session && !session.authenticated && (
          <section className="pf-card pf-login" data-testid="profile-login">
            <div className="pf-login-flame" aria-hidden="true"><Flame size={34} /></div>
            <h1>Profilul tău din regat</h1>
            <p>Conectează-te cu Discord ca să vezi nivelul, locul lunii, zilele la rând, oamenii aduși și rolurile tale.</p>
            <a className="pf-btn" href={PROFILE_LOGIN_URL} data-testid="profile-login-button">Conectează-te cu Discord</a>
            <p className="pf-muted">Vedem doar numele și poza contului. Nu primim acces la mesaje sau la serverele tale.</p>
            <a className="pf-back" href="/server">Înapoi la server</a>
          </section>
        )}

        {session?.authenticated && <Profile profile={session.profile} onLogout={() => void logout()} />}
      </main>
    </div>
  );
}
