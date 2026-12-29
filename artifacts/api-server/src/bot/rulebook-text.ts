/**
 * Scrisul regulamentului: coperta cu cuprins, câte o pagină de capitol și
 * treptele de la final, plus sala 3D a fiecăreia. Fără nimic din Discord sau
 * din bază, fiindcă previzualizarea din panou folosește o copie a fișierului:
 * status/src/pages/moderation/panel/rulebook-text.ts (rulebook.test.ts din
 * panou verifică să fie identice).
 */
export type RuleChapter = { title: string; rules: string[]; sanction: string };
export type PenaltyAction = "warn" | "mute" | "kick" | "ban";
export type RulePenalties = { enabled: boolean; steps: Array<{ when: string; action: PenaltyAction; detail: string }>; note: string };
export const PENALTY_NAMES: Record<PenaltyAction, string> = { warn: "Avertisment", mute: "Mute", kick: "Dat afară", ban: "Ban" };
export const PENALTY_EMOJI: Record<PenaltyAction, string> = { warn: "⚠️", mute: "🔇", kick: "🚪", ban: "⛔" };

export function roman(value: number): string {
  let rest = value, text = "";
  for (const [size, sign] of [[10, "X"], [9, "IX"], [5, "V"], [4, "IV"], [1, "I"]] as const) while (rest >= size) { text += sign; rest -= size; }
  return text;
}

const plain = (value: string) => value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
/** Emoji-ul, sala și culoarea unui capitol, după titlu. */
const CHAPTER_LOOK: ReadonlyArray<readonly [RegExp, string, string, string]> = [
  [/respect|comport|civiliz|limbaj|politet/, "🤝", "respect", "#ff8a4a"], [/voce|vocal|voice|microfon/, "🎙️", "voice", "#a06aff"],
  [/reclam|promov|link|publicit/, "📢", "ads", "#ffb02e"], [/sigur|protec|date|confiden|varst/, "🛡️", "safety", "#2fd08a"],
  [/staff|echip|moder|admin/, "👑", "crown", "#ffc03a"], [/tichet|ajutor|suport/, "🎫", "ticket", "#ff6a3a"], [/partener|alian/, "🤝", "partner", "#3f8cff"],
  [/profil|nume|poz|identit|avatar/, "🪪", "profile", "#ff5a92"], [/bot|comenz/, "🤖", "eye", "#ff3a1e"], [/joc|event|eveniment/, "🎲", "dice", "#8ee04a"],
  [/chat|mesaj|scris|canal|text|spam/, "💬", "chat", "#3f9cff"],
];
/** Sălile pentru un titlu care nu spune nimic și pentru al doilea capitol cu același subiect. */
const SPARE_HALLS = [["scroll", "#ff9a4a"], ["hourglass", "#e8b04a"], ["lantern", "#25c98a"]] as const;
export const HALLS = ["rules", "penalty", ...CHAPTER_LOOK.map(([, , scene]) => scene), ...SPARE_HALLS.map(([scene]) => scene)];

const lookOf = (title: string) => { const key = plain(title); return CHAPTER_LOOK.find(([pattern]) => pattern.test(key)); };
/** Un emoji întreg, cu tot cu variantele lui, sau unul propriu al serverului. */
const EMOJI = /<a?:\w+:\d+>|\p{Regional_Indicator}{2}|\p{Extended_Pictographic}[\ufe0f\u{1f3fb}-\u{1f3ff}]*(?:\u200d\p{Extended_Pictographic}[\ufe0f\u{1f3fb}-\u{1f3ff}]*)*/gu;
/** Titlul cu emoji: al omului dacă a pus unul, altfel unul potrivit. */
export const decoratedTitle = (title: string): string => (/^\p{Extended_Pictographic}/u.test(title) ? title : `${lookOf(title)?.[1] ?? "📖"} ${title}`);
/** Fiecare capitol cu sala lui, fără să se repete cât timp mai sunt săli libere. */
export function chapterHalls(titles: readonly string[]): Array<{ scene: string; color: string }> {
  const used = new Set<string>();
  return titles.map((title, index) => {
    const look = lookOf(title), spare = SPARE_HALLS.find(([scene]) => !used.has(scene));
    const [scene, color] = look && (!used.has(look[2]) || !spare) ? [look[2], look[3]] : spare ?? SPARE_HALLS[index % SPARE_HALLS.length]!;
    used.add(scene);
    return { scene, color };
  });
}

export type RulePage = {
  scene: string; color: string;
  /** Titlul și sigiliul de pe sală; null = pagina merge fără poză (urmarea unui capitol lung). */
  hall: { title: string; number: string } | null;
  /** Titlul scris apare când nu e poză; pe copertă, mereu. */
  title: string; always: boolean;
  body: string; blocks: string[]; foot: string;
};

/** Câte caractere de reguli intră într-un mesaj, ca să rămână loc de sancțiune și de buton. */
const PAGE_ROOM = 3_300;
function pageBodies(rules: readonly string[]): string[] {
  const pages: string[] = [];
  let now = "";
  for (const [index, rule] of rules.entries()) {
    const row = `**${index + 1}.** ${rule}`;
    if (now && now.length + row.length >= PAGE_ROOM) { pages.push(now); now = ""; }
    now += `${now ? "\n" : ""}${row}`;
  }
  return [...pages, now];
}

const NOTE_LOOK: ReadonlyArray<readonly [RegExp, string]> = [[/\buit|sterg|reset/, "♻️"], [/grav|direct/, "🚨"], [/nedrept|contest/, "🕊️"]];
/** Rândurile de sub trepte: cele cunoscute primesc un emoji, dacă omul nu a pus deja unul. */
const noteRow = (row: string) => {
  const emoji = /^\p{Extended_Pictographic}/u.test(row) ? undefined : NOTE_LOOK.find(([pattern]) => pattern.test(plain(row)))?.[1];
  return `> ${emoji ? `${emoji} ` : ""}${row}`;
};

/** Toate mesajele regulamentului, în ordine. `accept` = cum se scrie rolul primit la buton; `link` = adresa unei pagini deja postate. */
export function rulePages({ server, chapters, penalties, accept = null, link = () => null }: {
  server: string; chapters: readonly RuleChapter[]; penalties: RulePenalties | null; accept?: string | null; link?: (page: number) => string | null;
}): RulePage[] {
  const halls = chapterHalls(chapters.map((chapter) => chapter.title)), first: number[] = [], pages: RulePage[] = [];
  chapters.forEach((chapter, index) => {
    const bodies = pageBodies(chapter.rules), title = decoratedTitle(chapter.title);
    first.push(pages.length + 1);
    bodies.forEach((body, part) => pages.push({
      ...halls[index]!, hall: part ? null : { title: chapter.title, number: roman(index + 1) }, title: part ? `${title} · urmare` : title, always: false, body,
      blocks: chapter.sanction && part === bodies.length - 1 ? [`> ⚖️ **Sancțiune:** ${chapter.sanction}`] : [], foot: "",
    }));
  });
  if (penalties) {
    pages.push({
      scene: "penalty", color: "#e0322a", hall: { title: "Ce primești dacă încalci", number: "" }, title: "⚖️ Ce primești dacă încalci", always: false,
      body: penalties.steps.map((step) => `${PENALTY_EMOJI[step.action]} **${step.when}** ➜ ${PENALTY_NAMES[step.action]}${step.detail ? ` · ${step.detail}` : ""}`).join("\n"),
      blocks: penalties.note.trim() ? [penalties.note.trim().split(/\s*\n\s*/).map(noteRow).join("\n")] : [], foot: "",
    });
  }
  // Discord nu face legătură dintr-un text cu emoji: emoji-ul stă în fața ei.
  const entry = (page: number, mark: string, title: string) => {
    const url = link(page), name = title.replace(EMOJI, "").replace(/[[\]]/g, "").replace(/\s+/g, " ").trim();
    return `> \`${mark.padStart(4)}\` ${url && name ? `${title.match(EMOJI)?.[0] ?? "📖"} [${name}](${url})` : title}`;
  };
  const contents = [
    ...chapters.map((chapter, index) => entry(first[index]!, roman(index + 1), decoratedTitle(chapter.title))),
    ...(penalties ? [entry(pages.length, "!", "⚖️ Ce primești dacă încalci")] : []),
  ];
  const last = pages.at(-1), top = link(0);
  if (last && accept !== null) last.blocks = [...last.blocks, `### ✍️ Ai citit tot?\nApasă butonul și primești rolul ${accept}.`];
  // Discord deschide canalul la ultimul mesaj: de acolo se ajunge ușor la început.
  if (last && top) last.foot = `👆 [Citește de la început](${top})`;
  return [{
    scene: "rules", color: "#e0322e", hall: { title: "Regulament", number: "" }, title: `👋 Bine ai venit pe ${server}!`, always: true,
    body: "Ne înțelegem bine când știm cu toții **aceleași reguli**. Citește-le o dată, durează două minute.\nDacă rămâi pe server, înseamnă că le **accepți**.",
    blocks: [`### 🧭 Cuprins\n${contents.join("\n")}`], foot: chapters.length && link(1) ? "👆 Apasă pe un capitol și ajungi direct la el." : "",
  }, ...pages];
}
