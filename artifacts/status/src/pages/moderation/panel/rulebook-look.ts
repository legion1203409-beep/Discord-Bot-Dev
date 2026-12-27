/** Emoji-ul capitolelor, la fel ca în bot (api-server/src/bot/rulebook.ts). */
const CHAPTER_LOOK: ReadonlyArray<readonly [RegExp, string]> = [
  [/respect|comport|civiliz|limbaj|politet/, "🤝"], [/voce|vocal|voice|microfon/, "🎙️"], [/reclam|promov|link|publicit/, "📢"], [/sigur|protec|date|confiden|varst/, "🛡️"],
  [/staff|echip|moder|admin/, "👑"], [/tichet|ajutor|suport/, "🎫"], [/partener|alian/, "🤝"], [/profil|nume|poz|identit|avatar/, "🪪"], [/bot|comenz/, "🤖"], [/joc|event|eveniment/, "🎲"], [/chat|mesaj|scris|canal|text|spam/, "💬"],
];

/** Titlul cu emoji: al omului dacă a pus unul, altfel unul potrivit. */
export function decoratedTitle(title: string): string {
  if (/^\p{Extended_Pictographic}/u.test(title)) return title;
  const key = title.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
  return `${CHAPTER_LOOK.find(([pattern]) => pattern.test(key))?.[1] ?? "📖"} ${title}`;
}
