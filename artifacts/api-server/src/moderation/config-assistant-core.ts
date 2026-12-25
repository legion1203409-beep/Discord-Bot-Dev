/**
 * Asistentul AI de configurare: bucăți pure (căi în setări, ce e voie, cum
 * se descrie o schimbare). Bucla cu AI-ul e în config-assistant.ts.
 */
export type AssistantStore = "moderation" | "bot";
export type AssistantChange = { store: AssistantStore; path: string; before: unknown; after: unknown; missing?: boolean };

const SNOWFLAKE = /^\d{17,20}$/;

export function splitPath(path: string): string[] {
  const parts = path.trim().replace(/\[(\d+)\]/g, ".$1").split(".").map((part) => part.trim()).filter(Boolean);
  if (!parts.length || parts.length > 12 || parts.some((part) => !/^[A-Za-z0-9_-]{1,60}$/.test(part) || ["__proto__", "constructor", "prototype"].includes(part))) {
    throw new Error(`Cale invalidă: ${path}`);
  }
  return parts;
}

export function getAt(root: unknown, path: string): unknown {
  let node: unknown = root;
  for (const part of splitPath(path)) {
    if (node === null || typeof node !== "object") return undefined;
    node = (node as Record<string, unknown>)[part];
  }
  return node;
}

/** Copie a lui root cu valoarea pusă la cale; creează obiectele care lipsesc. */
export function setAt<T>(root: T, path: string, value: unknown): T {
  const parts = splitPath(path);
  const copy = structuredClone(root) as Record<string, unknown>;
  let node: Record<string, unknown> = copy;
  for (const part of parts.slice(0, -1)) {
    const next = node[part];
    if (next === null || typeof next !== "object") node[part] = /^\d+$/.test(part) ? [] : {};
    node = node[part] as Record<string, unknown>;
  }
  const leaf = parts[parts.length - 1]!;
  if (value === undefined) delete node[leaf]; else node[leaf] = structuredClone(value);
  return copy as T;
}

export function sameValue(a: unknown, b: unknown): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

/** Zone pe care asistentul nu le atinge: acces la panou și permisiuni Discord. */
export function blockedReason(store: AssistantStore, path: string): string | null {
  const parts = splitPath(path);
  if (store === "moderation" && parts[0] === "permissions" && parts[1] !== "staffRoleIds") {
    return "Accesul la panou (permissions) îl schimbi doar tu, din Setări → Acces.";
  }
  if (store === "moderation" && parts[0] === "guard") return "Garda Regatului o schimbă doar owner-ul, din pagina ei.";
  if (store === "bot" && (parts[0] === "provisioningPermissions" || parts[0] === "discordLive" || parts[0] === "provisioning")) {
    return "Permisiunile Discord și stările citite din Discord nu se schimbă de aici.";
  }
  return null;
}

/** ID-urile Discord care apar în valoarea nouă și nu erau în cea veche. */
export function newSnowflakes(before: unknown, after: unknown): string[] {
  const collect = (value: unknown, into: Set<string>) => {
    if (typeof value === "string" && SNOWFLAKE.test(value)) into.add(value);
    else if (Array.isArray(value)) value.forEach((item) => collect(item, into));
    else if (value && typeof value === "object") Object.entries(value).forEach(([key, item]) => { if (SNOWFLAKE.test(key)) into.add(key); collect(item, into); });
    return into;
  };
  const old = collect(before, new Set());
  return [...collect(after, new Set())].filter((id) => !old.has(id));
}

/** Text scurt pentru valoare, cu numele rolurilor și canalelor în loc de ID-uri. */
export function describeValue(value: unknown, names: Map<string, string>): string {
  if (value === undefined) return "nimic";
  if (typeof value === "boolean") return value ? "pornit" : "oprit";
  const text = JSON.stringify(value, (_key, item) => (typeof item === "string" && names.has(item) ? names.get(item) : item)) ?? "";
  return text.length > 120 ? `${text.slice(0, 117)}…` : text;
}

export function changeLine(change: AssistantChange, names: Map<string, string>): string {
  const area = change.store === "bot" ? "Bot" : "Moderare";
  if (typeof change.after === "boolean") return `${area} → ${change.path}: ${change.after ? "pornit" : "oprit"}`;
  return `${area} → ${change.path}: ${describeValue(change.before, names)} → ${describeValue(change.after, names)}`;
}

/** Valoarea afișată AI-ului: mică, ca să nu umple contextul. */
export function previewForAi(value: unknown, limit = 12_000): string {
  const text = JSON.stringify(value ?? null);
  if (text.length <= limit) return text;
  if (value && typeof value === "object" && !Array.isArray(value)) {
    const keys = Object.fromEntries(Object.entries(value).map(([key, item]) => [key, `${typeof item}, ${JSON.stringify(item ?? null).length} caractere`]));
    return JSON.stringify({ preaMare: "Citește o cale mai precisă, de ex. una din chei.", chei: keys });
  }
  return `${text.slice(0, limit)}… (tăiat)`;
}
