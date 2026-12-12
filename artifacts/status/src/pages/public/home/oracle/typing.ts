/**
 * Ritmul cu care Oracolul „scrie” un răspuns: literă cu literă, cu pauze mici
 * la virgulă și mai mari la sfârșit de propoziție. Funcția e pură ca să poată
 * fi testată fără timere.
 */

export interface TypeStep {
  /** Până unde (exclusiv) e scris textul după acest pas. */
  end: number;
  /** Cât se așteaptă înainte de pasul următor, în milisecunde. */
  delay: number;
}

const BASE_DELAY = 17;

/** Câte litere se adaugă pe pas: răspunsurile lungi merg mai repede, ca să nu dureze prea mult. */
function lettersPerStep(total: number): number {
  if (total > 700) return 5;
  if (total > 420) return 4;
  if (total > 220) return 3;
  return 2;
}

/** Pauza după ultima literă scrisă: respiră la punctuație. */
function pauseAfter(char: string): number {
  if (char === "\n") return 140;
  if (".!?…".includes(char)) return 150;
  if (":;".includes(char)) return 90;
  if (char === ",") return 55;
  return 0;
}

/** Următorul pas de scris, începând de la `at`. `at` trebuie să fie mai mic decât lungimea textului. */
export function nextTypeStep(text: string, at: number): TypeStep {
  const total = text.length;
  let end = Math.min(total, at + lettersPerStep(total));
  // Nu rupe o pereche surogat (emoji) la mijloc.
  const last = text.charCodeAt(end - 1);
  if (end < total && last >= 0xd800 && last <= 0xdbff) end += 1;
  return { end, delay: BASE_DELAY + pauseAfter(text.charAt(end - 1)) };
}
