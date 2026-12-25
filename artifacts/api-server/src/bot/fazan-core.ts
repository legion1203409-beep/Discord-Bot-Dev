/**
 * Fazan — regulile, fără Discord: cum se compară literele, ce e o mutare bună
 * și cine a câștigat. Diacriticele nu contează la potrivire (ș = s, ă = a).
 */

/** Cuvinte cu care poate începe botul: comune și ușor de continuat. */
export const FAZAN_START_WORDS = [
  "castel", "dragon", "cetate", "scutier", "sabie", "regat", "comoară", "fereastră", "pădure", "munte",
  "cavaler", "poveste", "lumină", "cenușă", "vrăjitor", "stejar", "fluture", "balaur", "corabie", "turnul",
  "zăpadă", "crăciun", "brad", "cadou", "ciocolată", "pisică", "câine", "mașină", "călător", "soldat",
  "pirat", "flacără", "furtună", "cărare", "oglindă", "candelă", "hartă", "secret", "lacăt", "cheie",
  "papagal", "vulpe", "ursuleț", "ceainic", "pahar", "telefon", "minge", "elefant", "pantof", "magazin",
];

/** Litere mici, fără diacritice, doar a–z. */
export function normalizeWord(word: string): string {
  return word
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z]/g, "");
}

/** Ultimele 2 litere: cu ele trebuie să înceapă următorul cuvânt. */
export function fazanEnding(word: string): string {
  return normalizeWord(word).slice(-2);
}

/** Un mesaj care arată ca o mutare: un singur cuvânt, doar litere (cu diacritice), 3–30. */
export function asFazanWord(content: string): string | null {
  const text = content.trim();
  if (!/^[\p{L}-]{3,30}$/u.test(text)) return null;
  if (normalizeWord(text).length < 3) return null;
  return text;
}

export type FazanState = {
  /** Cuvântul de acum, cum a fost scris. */
  current: string;
  /** Cine l-a spus (null = botul). */
  lastAuthorId: string | null;
  used: Set<string>;
  /** Membru → câte cuvinte bune a spus în jocul ăsta. */
  words: Map<string, number>;
};

export function newFazanState(startWord: string): FazanState {
  return { current: startWord, lastAuthorId: null, used: new Set([normalizeWord(startWord)]), words: new Map() };
}

export type FazanCheck =
  | { ok: true }
  | { ok: false; reason: "same-author" | "wrong-start" | "used" };

/** Regulile care nu au nevoie de dicționar. */
export function checkFazanMove(state: FazanState, word: string, authorId: string): FazanCheck {
  if (state.lastAuthorId === authorId) return { ok: false, reason: "same-author" };
  const normalized = normalizeWord(word);
  if (!normalized.startsWith(fazanEnding(state.current))) return { ok: false, reason: "wrong-start" };
  if (state.used.has(normalized)) return { ok: false, reason: "used" };
  return { ok: true };
}

export function applyFazanMove(state: FazanState, word: string, authorId: string): void {
  state.current = word;
  state.lastAuthorId = authorId;
  state.used.add(normalizeWord(word));
  state.words.set(authorId, (state.words.get(authorId) ?? 0) + 1);
}

/** Clasamentul jocului: cele mai multe cuvinte primele. */
export function fazanStandings(state: FazanState): Array<{ userId: string; words: number }> {
  return [...state.words].map(([userId, words]) => ({ userId, words })).sort((a, b) => b.words - a.words);
}

export function fazanRejectText(check: Exclude<FazanCheck, { ok: true }>, current: string): string {
  if (check.reason === "same-author") return "Lasă-i și pe alții: nu poți spune două cuvinte la rând.";
  if (check.reason === "used") return "Cuvântul ăsta a fost deja spus în jocul ăsta.";
  return `Cuvântul trebuie să înceapă cu **${fazanEnding(current).toUpperCase()}**.`;
}

/** Ora (0–23) e în intervalul [start, end); intervalul poate trece de miezul nopții. */
export function inHourWindow(hour: number, start: number, end: number): boolean {
  if (start === end) return true;
  return start < end ? hour >= start && hour < end : hour >= start || hour < end;
}
