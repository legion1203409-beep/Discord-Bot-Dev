/**
 * Lumânarea (spânzurătoarea, dar cu o lumânare) — regulile, fără Discord:
 * ce literă e bună, cât a mai rămas din lumânare și ce cuvinte alege botul.
 * Diacriticele nu contează: „s” le deschide și pe „ș”.
 */
import { normalizeWord } from "./fazan-core";

/** La atâtea greșeli lumânarea se stinge; fiecare are filmul ei (lumanare-0 … lumanare-6). */
export const CANDLE_LIVES = 6;

export type CandleWord = { word: string; hint: string };

const LISTS: Record<string, string> = {
  "🏰 Din regat": "castel cavaler coroană scutier armură fortăreață domniță turnir catapultă temniță trubadur drapel sigiliu vistierie potcoavă fierar arcaș paznic moștenitor tron pergament blazon",
  "🐉 Din povești": "dragon balaur vrăjitor zmeu sirenă unicorn pitic uriaș fantomă baghetă talisman comoară blestem zână licornă căpcăun poțiune vârcolac",
  "🐾 Animal": "elefant girafă crocodil veveriță pinguin delfin broască cămilă papagal fluture licurici arici caracatiță cangur leopard căprioară țestoasă rândunică bufniță liliac hamster măgar barză viespe",
  "🍽️ De mâncare": "sarmale mămăligă clătite ciocolată înghețată prăjitură cozonac friptură pizza spaghete cartofi salam brânză gogoașă plăcintă omletă biscuiți floricele chiftele papanași",
  "🍓 Fruct sau legumă": "căpșună portocală pepene cireașă ananas banană castravete morcov ardei vânătă struguri lămâie piersică zmeură dovleac conopidă ridiche afină",
  "🏠 Din casă": "frigider oglindă televizor covor bibliotecă aspirator dulap pernă lustră perdea scaun robinet ceainic farfurie furculiță cuptor sertar saltea umbrelă",
  "🌍 Din natură": "munte pădure cascadă furtună curcubeu vulcan zăpadă insulă deșert fulger peșteră avalanșă cutremur izvor ocean răsărit ghețar trandafir ghiocel stejar",
  "🎮 Jocuri și internet": "calculator tastatură parolă imprimantă consolă controler mesaj internet telefon ecran avatar aplicație server emoticon bliț căști microfon",
  "⚽ Sport": "fotbal baschet gimnastică înot portar arbitru medalie antrenor maraton stadion schior trofeu volei echipă campion",
  "👷 Meserie": "doctor pompier profesor bucătar polițist pilot electrician astronaut frizer avocat dentist grădinar croitor detectiv arhitect pescar șofer",
  "🚗 Pe drum": "bicicletă autobuz elicopter semafor tramvai avion corabie motocicletă trotinetă autostradă locomotivă submarin rachetă pasaport valiză bilet",
  "🎁 De sărbătoare": "cadou petrecere artificii beteală colindător brăduț lumânare felicitare invitație tort baloane confetti globuri clopoțel sanie",
  "🎵 Muzică și scenă": "chitară tobă vioară pian trompetă orchestră dansator refren scenă concert acordeon melodie teatru actor",
  "🏫 La școală": "ghiozdan creion caiet matematică vacanță recreație dicționar istorie geografie ascuțitoare radieră catalog examen",
};

export const CANDLE_WORDS: readonly CandleWord[] = Object.entries(LISTS).flatMap(([hint, words]) => words.split(" ").map((word) => ({ word, hint })));

/** Un cuvânt pus din panou: „cuvânt” sau „cuvânt | indiciu”. Null = nu se poate juca. */
export function ownWord(row: string): CandleWord | null {
  const [word = "", hint = ""] = row.split("|").map((part) => part.trim());
  return /^\p{L}{4,16}$/u.test(word) && normalizeWord(word).length === [...word].length ? { word: word.toLocaleLowerCase("ro"), hint: hint.slice(0, 80) || "✨ Cuvântul serverului" } : null;
}

/** Alege la întâmplare, ocolind cuvintele jucate de curând. */
export function pickWord(own: readonly string[], recent: readonly string[], random: () => number = Math.random): CandleWord {
  const mine = own.map(ownWord).filter((item): item is CandleWord => item !== null);
  // Cuvintele serverului ies mai des decât cele ale botului, altfel s-ar pierde printre ele.
  const fresh = (list: readonly CandleWord[]) => list.filter((item) => !recent.includes(item.word));
  const pool = fresh(mine).length && random() < 0.4 ? fresh(mine) : fresh(CANDLE_WORDS);
  const list = pool.length ? pool : CANDLE_WORDS;
  return list[Math.floor(random() * list.length)]!;
}

export type CandleState = CandleWord & {
  /** Literele încercate, fără diacritice; prima literă e dată de la început. */
  tried: Set<string>;
  /** Ce s-a greșit, în ordine: litere sau cuvinte întregi. */
  wrong: string[];
  /** Membru → câte litere bune a găsit. */
  helpers: Map<string, number>;
};

export function newCandle({ word, hint }: CandleWord): CandleState {
  return { word, hint, tried: new Set([normalizeWord(word)[0]!]), wrong: [], helpers: new Map() };
}

const open = (state: CandleState, letter: string) => state.tried.has(normalizeWord(letter));
export const candleSolved = (state: CandleState) => [...state.word].every((letter) => open(state, letter));
export const candleOut = (state: CandleState) => state.wrong.length >= CANDLE_LIVES;
/** `C _ _ _ Ș _` */
export const candleMask = (state: CandleState) => [...state.word].map((letter) => (open(state, letter) ? letter.toLocaleUpperCase("ro") : "_")).join(" ");

export type CandleGuess = { kind: "letter" | "word"; text: string };

/** Mesajul e o încercare? O literă, sau un cuvânt care se potrivește cu ce se vede; restul e vorbă obișnuită. */
export function asCandleGuess(content: string, state: CandleState): CandleGuess | null {
  const text = content.trim();
  if (!/^\p{L}+$/u.test(text)) return null;
  const plain = normalizeWord(text), secret = normalizeWord(state.word);
  if ([...text].length === 1) return plain.length === 1 ? { kind: "letter", text: plain } : null;
  if (plain.length !== secret.length) return null;
  const fits = [...plain].every((letter, i) => (state.tried.has(secret[i]!) ? letter === secret[i] : !state.tried.has(letter)));
  return fits ? { kind: "word", text: plain } : null;
}

export type CandleResult = "hit" | "miss" | "repeat" | "win" | "out";

export function playCandle(state: CandleState, guess: CandleGuess, userId: string): CandleResult {
  const secret = normalizeWord(state.word), shown = guess.text.toUpperCase();
  if (guess.kind === "letter" ? state.tried.has(guess.text) : state.wrong.includes(shown)) return "repeat";
  const good = guess.kind === "letter" ? secret.includes(guess.text) : secret === guess.text;
  if (guess.kind === "letter") state.tried.add(guess.text);
  if (!good) {
    state.wrong.push(shown);
    return candleOut(state) ? "out" : "miss";
  }
  if (guess.kind === "word") for (const letter of secret) state.tried.add(letter);
  state.helpers.set(userId, (state.helpers.get(userId) ?? 0) + 1);
  return candleSolved(state) ? "win" : "hit";
}
