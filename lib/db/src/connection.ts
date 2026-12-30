import { SUPABASE_CA } from "./supabase-ca";

/** Adresa bazei de date: cea din afară (Supabase) pe botul publicat, altfel cea dată de Replit. */
export type DatabaseTarget = {
  external: boolean;
  config: { connectionString: string; ssl?: { ca: string; rejectUnauthorized: true }; max: number; connectionTimeoutMillis: number; keepAlive: boolean };
};

const isSupabase = (host: string) => /\.supabase\.(com|co)$/i.test(host);

/** Doar botul publicat merge pe baza din afară: cel de probă nu are voie să scrie în datele adevărate. */
export function externalDatabaseWanted(env: NodeJS.ProcessEnv = process.env): boolean {
  return Boolean(env.BOT_DATABASE_URL?.trim()) && env.REPLIT_DEPLOYMENT === "1" && env.BOT_DATABASE_OFF !== "1";
}

/** Parola stă în secretul ei, ca să nu trebuiască scrisă de mână (și codată) în adresă. */
export function externalConfig(env: NodeJS.ProcessEnv = process.env): DatabaseTarget["config"] {
  const password = env.BOT_DATABASE_PASSWORD?.trim();
  const filled = env.BOT_DATABASE_URL!.trim().replace(/^["']|["']$/g, "").replace(/\[YOUR-PASSWORD\]|%5BYOUR-PASSWORD%5D/gi, encodeURIComponent(password ?? ""));
  let url: URL;
  // Mesajul implicit ar arăta adresa cu tot cu parolă.
  try { url = new URL(filled); } catch { throw new Error("BOT_DATABASE_URL nu e o adresă bună de bază de date."); }
  if (!/^postgres(ql)?:$/.test(url.protocol)) throw new Error("BOT_DATABASE_URL trebuie să înceapă cu postgresql://");
  if (!url.password) {
    if (!password) throw new Error("Lipsește BOT_DATABASE_PASSWORD, parola bazei.");
    url.password = encodeURIComponent(password);
  }
  // 6543 e pentru cereri scurte și nu ține lacătele de care are nevoie botul; același server le ține pe 5432.
  if (isSupabase(url.hostname) && url.port === "6543") url.port = "5432";
  for (const key of ["sslmode", "pgbouncer", "sslrootcert"]) url.searchParams.delete(key);
  return {
    connectionString: url.toString(),
    ...(isSupabase(url.hostname) ? { ssl: { ca: SUPABASE_CA, rejectUnauthorized: true as const } } : {}),
    // Planul gratuit dă 15 legături; la o publicare merg puțin timp două sau trei copii ale botului.
    max: 6, connectionTimeoutMillis: 10_000, keepAlive: true,
  };
}

export function databaseTarget(env: NodeJS.ProcessEnv = process.env): DatabaseTarget {
  if (externalDatabaseWanted(env)) return { external: true, config: externalConfig(env) };
  if (!env.DATABASE_URL) throw new Error("DATABASE_URL must be set. Did you forget to provision a database?");
  return { external: false, config: { connectionString: env.DATABASE_URL, max: 20, connectionTimeoutMillis: 5_000, keepAlive: true } };
}
