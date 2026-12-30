/**
 * Categoriile panoului: fiecare modul stă într-un singur loc, iar meniul
 * lateral, pagina principală și paginile de categorie se fac de aici.
 */
import type { IconName } from "./fields";
import { PROTECTION_CARDS, cardState } from "./overview-model";

export type HubLink = { readonly label: string; readonly href: string };
/** Ce face modulul acum. `none` = nu are comutator; `page` = starea se vede doar în pagina lui. */
export type HubState = { readonly tone: "on" | "paused" | "off" | "none"; readonly text: string };
export type HubCard = {
  readonly id: string;
  readonly title: string;
  readonly text: string;
  readonly href: string;
  readonly icon: IconName;
  readonly links?: readonly HubLink[];
  readonly keywords?: string;
  /** Unde e comutatorul: `config` = setările de moderare, `bot` = setările botului. */
  readonly flag?: { readonly from: "config" | "bot"; readonly on: (value: any) => boolean };
  /** Starea nu vine cu setările panoului, ci se citește în pagina modulului. */
  readonly ownState?: true;
};
export type HubHall = {
  readonly id: string;
  readonly title: string;
  readonly text: string;
  readonly icon: IconName;
  readonly cards: readonly HubCard[];
};

const cfg = (on: (config: any) => boolean) => ({ from: "config" as const, on });
const bot = (on: (bot: any) => boolean) => ({ from: "bot" as const, on });
const own = { ownState: true as const };

export const HUB_HALLS: readonly HubHall[] = [
  {
    id: "mesaje", title: "Mesaje", text: "Tot ce scrie botul pe server și cum arată.", icon: "message",
    cards: [
      { id: "announce", title: "Anunțuri", text: "Scrii textul, botul îl postează cu banner animat.", href: "/anunturi", icon: "mega", keywords: "anunt update postare" },
      { id: "welcome", title: "Bun venit și plecare", text: "Ce scrie botul când intră sau pleacă cineva.", href: "/setari/bun-venit", icon: "users", keywords: "bun venit plecare intrare",
        flag: bot((b) => Boolean(b.gameplayConfig?.memberMessages?.welcomeEnabled || b.gameplayConfig?.memberMessages?.leaveEnabled)) },
      { id: "boost", title: "Mulțumire pentru boost", text: "Animația cu cristalul când dă cineva boost.", href: "/setari/bun-venit#sec-multumire-pentru-boost", icon: "star", keywords: "boost nitro multumire booster animatie",
        flag: bot((b) => Boolean(b.gameplayConfig?.memberMessages?.boostEnabled)) },
      { id: "dm", title: "Mesaje în privat", text: "Ce primește membrul când ia o sancțiune.", href: "/setari/privat", icon: "send", keywords: "dm privat sanctiune", flag: cfg((c) => Boolean(c.sanctionDm?.enabled)) },
      { id: "notices", title: "Notificările de moderare", text: "Forma, culoarea și textul mesajelor din jurnale.", href: "/setari/notificari", icon: "image", keywords: "embed culoare notificari", flag: cfg((c) => Boolean(c.embeds?.enabled)) },
      { id: "answers", title: "Răspunsuri cu AI", text: "Botul răspunde la întrebările despre server, pe canalele alese.", href: "/raspunsuri", icon: "orb", keywords: "raspunsuri intrebari ai faq automat ajutor canal", flag: cfg((c) => Boolean(c.serverAnswers?.enabled)) },
      { id: "rulebook", title: "Regulament", text: "Regulile pe capitole și ce primești dacă le încalci.", href: "/regulament", icon: "scroll", keywords: "regulament reguli rules pergament capitole sanctiuni", ...own },
      { id: "messages", title: "Textele botului", text: "Toate mesajele botului, ale jurnalelor și ale alianței.", href: "/config/mesaje", icon: "quill",
        links: [{ label: "Textele jurnalelor", href: "/config/mesaje/jurnale" }, { label: "Anunțul alianței", href: "/config/mesaje/alianta" }], keywords: "mesaje texte personalizare joc" },
      { id: "card-theme", title: "Tema pozelor", text: "Culorile tuturor pozelor pe care le face botul.", href: "/tema-poze", icon: "sun", keywords: "tema poze culori imagini design card ai" },
      { id: "translate", title: "Traducător", text: "Traduce mesaje, manual sau automat pe un canal.", href: "/traducator", icon: "hash", keywords: "traducere engleza romana limba", ...own },
    ],
  },
  {
    id: "siguranta", title: "Siguranță", text: "Ce oprește botul singur și cine intră pe server.", icon: "shield",
    cards: [
      { id: "protection", title: "Protecția automată", text: "Comutatorul general, peste toate modulele de protecție.", href: "/protectie", icon: "power", keywords: "protectie automod spam flood raid", flag: cfg((c) => Boolean(c.protection?.enabled)) },
      { id: "automod", title: "AutoMod", text: "Cuvinte interzise, linkuri, autopromovare și înșelătorii.", href: "/automod", icon: "filter", keywords: "automod filtru cuvinte linkuri promovare scam" },
      { id: "anti-spam", title: "Anti-spam", text: "Mesaje, mențiuni și emoji trimise prea des.", href: "/anti-spam", icon: "waves", keywords: "spam mentiuni emoji" },
      { id: "anti-flood", title: "Anti-flood", text: "Mesaje foarte lungi și caractere repetate.", href: "/anti-flood", icon: "stairs", keywords: "flood caps lungi" },
      { id: "anti-raid", title: "Anti-raid", text: "Valuri de intrări și conturi prea noi.", href: "/anti-raid", icon: "raid", keywords: "raid intrari conturi noi lockdown" },
      { id: "suspicious", title: "Comportament suspect", text: "Alerte când un cont face ceva neobișnuit.", href: "/comportament-suspect", icon: "scan", keywords: "suspect alerta" },
      { id: "judge", title: "Judecător AI", text: "AI-ul citește mesajele și propune sancțiuni.", href: "/ai", icon: "scale", keywords: "ai judecator moderare" },
      { id: "guard", title: "Garda Regatului", text: "Oprește un cont din staff care strică serverul și reface totul.", href: "/garda", icon: "lock", keywords: "garda anti nuke carantina atac backup copie siguranta refacere incident aprobare", flag: cfg((c) => Boolean(c.guard?.enabled)) },
      { id: "chat-heat", title: "Termometrul chatului", text: "Anunță staff-ul când se încinge o ceartă.", href: "/termometru", icon: "info", keywords: "termometru cearta conflict chat tensiune alerta slowmode", flag: cfg((c) => Boolean(c.chatHeat?.enabled)) },
      { id: "reports", title: "Raportări și observație", text: "Raportează, Sancționează și Sub observație, din click dreapta.", href: "/raportari", icon: "alert", keywords: "observatie urmarire supraveghere sanctioneaza raportari raport report mesaj click dreapta warn mute", flag: cfg((c) => Boolean(c.messageReports?.enabled)) },
      { id: "verification", title: "Verificare", text: "Poarta de la intrare și rolurile primite.", href: "/verificare", icon: "verified",
        links: [{ label: "Mesajele verificării", href: "/verificare/mesaje" }, { label: "Membri verificați", href: "/verificare/membri" }], keywords: "verificare roluri membri poarta", flag: bot((b) => Boolean(b.verification?.enabled)) },
    ],
  },
  {
    id: "comenzi", title: "Comenzi și sancțiuni", text: "Ce poate face staff-ul și cum crește pedeapsa.", icon: "gavel",
    cards: [
      { id: "staff-commands", title: "Comenzi staff", text: "Ce comenzi sunt pornite și cine le folosește.", href: "/sanctiuni/comenzi", icon: "slash", keywords: "warn mute kick ban purge comenzi", flag: cfg((c) => Boolean(c.manualTools?.enabled)) },
      { id: "manual", title: "Dă o comandă", text: "Trimiți o comandă de moderare direct de aici.", href: "/comenzi", icon: "send", keywords: "comanda ban kick mute manual actiuni" },
      { id: "escalation", title: "Escaladare", text: "Pedeapsa crește la abateri repetate.", href: "/sanctiuni/escaladare", icon: "stairs", keywords: "trepte abateri sanctiuni", flag: cfg((c) => Boolean(c.escalation?.enabled)) },
      { id: "policies", title: "Roluri și canale", text: "Roluri protejate, canale ignorate sau mai stricte.", href: "/sanctiuni/roluri-canale", icon: "hash", keywords: "politici protejate ignorate slowmode" },
      { id: "schedule", title: "Program", text: "Severitate diferită noaptea, în weekend sau la evenimente.", href: "/sanctiuni/program", icon: "clock", keywords: "ore noapte weekend program",
        flag: cfg((c) => ["strictNight", "softDay", "weekend", "majorEvent"].some((key) => Boolean(c.timeProfiles?.[key]?.enabled))) },
      { id: "appeals", title: "Contestații de ban", text: "Pagina de pe site unde se contestă un ban.", href: "/sanctiuni/contestatii", icon: "scale", keywords: "contestatie apel unban", flag: cfg((c) => Boolean(c.appeals?.enabled)) },
      { id: "evasion", title: "Ocolire ban", text: "Alerte când un cont nou seamănă cu cineva banat.", href: "/sanctiuni/ocolire-ban", icon: "ban", keywords: "alt cont multicont evaziune", flag: cfg((c) => Boolean(c.banEvasion?.enabled)) },
    ],
  },
  {
    id: "tichete", title: "Tichete", text: "Cererile membrilor și cum le rezolvă staff-ul.", icon: "tag",
    cards: [
      { id: "tickets", title: "Aplicații staff", text: "Formularul pentru cine vrea în echipă.", href: "/tichete/aplicatii", icon: "quill", keywords: "tichete ticket aplicatii staff candidatura", flag: bot((b) => Boolean(b.tickets?.categories?.staff)) },
      { id: "tickets-partnership", title: "Parteneriate", text: "Cererile de alianță, regulile lor și anunțul.", href: "/tichete/parteneriate", icon: "users", keywords: "parteneriat alianta pact", flag: bot((b) => Boolean(b.tickets?.categories?.partnership)) },
      { id: "tickets-help", title: "Ajutor și raportări", text: "Cererile de ajutor și reclamațiile.", href: "/tichete/ajutor", icon: "info", keywords: "ajutor raport sesizare", flag: bot((b) => Boolean(b.tickets?.categories?.help_report)) },
      { id: "tickets-appeal", title: "Contestații în tichet", text: "Un membru cere să i se revizuiască sancțiunea.", href: "/tichete/contestatii", icon: "scale", keywords: "contestatie apel sanctiune", flag: bot((b) => Boolean(b.tickets?.categories?.appeal)) },
      { id: "tickets-bot", title: "Panourile de tichete", text: "Categorii, butoane, Preia și Închide, evaluare.", href: "/tichete/bot", icon: "bot", keywords: "tichete categorii panou meniu preia inchide transcriere", flag: bot((b) => Boolean(b.supportTickets?.enabled)) },
      { id: "tickets-common", title: "Termene și rol de staff", text: "Cât așteaptă un tichet neterminat și cine răspunde.", href: "/tichete/setari", icon: "clock", keywords: "termene avertisment stergere rol staff" },
    ],
  },
  {
    id: "comunitate", title: "Comunitate", text: "Ce ține membrii aproape și aduce oameni noi.", icon: "users",
    cards: [
      { id: "xp", title: "Niveluri, roluri și Daily XP", text: "Cardul /rank, rolurile pe nivel și focul zilnic.", href: "/ranguri-activitate", icon: "star", keywords: "xp nivel rank daily foc streak claim ranguri economie", ...own },
      { id: "suggestions", title: "Sugestii", text: "Membrii propun idei, ceilalți votează.", href: "/sugestii", icon: "message", keywords: "sugestii sugestie idei voturi propuneri cutie", flag: cfg((c) => Boolean(c.suggestions?.enabled)) },
      { id: "thanks", title: "Mulțumiri", text: "Puncte de respect cu /multumesc.", href: "/multumiri", icon: "star", keywords: "multumiri multumesc respect puncte ajutor reputatie", flag: cfg((c) => Boolean(c.thanks?.enabled)) },
      { id: "achievements", title: "Realizări", text: "Ce câștigă membrii și ce rol primesc.", href: "/realizari", icon: "verified", keywords: "realizari achievements insigne roluri nivel mesaje voice streak podium trofee", flag: cfg((c) => Boolean(c.achievements?.enabled)) },
      { id: "invites", title: "Invitații", text: "Cine a adus pe cine și câți au rămas.", href: "/control/invitatii", icon: "send", keywords: "invitatii surse de unde vin membrii parteneri linkuri", flag: bot((b) => Boolean(b.inviteTracking?.enabled)) },
      { id: "recruitment", title: "Recrutare", text: "/invita, puncte și roluri la praguri.", href: "/control/recrutare", icon: "plus", keywords: "recrutare invita puncte praguri", flag: bot((b) => Boolean(b.inviteTracking?.recruitment?.enabled)) },
      { id: "question", title: "Întrebarea zilei", text: "O întrebare nouă pentru chat, în fiecare zi.", href: "/oracol/comunitate", icon: "calendar", keywords: "intrebarea zilei comunitate", flag: bot((b) => Boolean(b.oracle?.community?.dailyQuestion?.enabled)) },
      { id: "voice-rooms", title: "Camera ta", text: "Butonul „Creează voice”, camere proprii și „Caut coechipieri”.", href: "/camere", icon: "lock", keywords: "creeaza voice buton panou camera camere voce voice vocal canal temporar coechipieri lfg", flag: cfg((c) => Boolean(c.voiceRooms?.enabled)) },
      { id: "kingdom-map", title: "Harta Regatului", text: "Harta 3D de pe site și casele membrilor.", href: "/harta", icon: "folder", keywords: "harta regat canale dragon site 3d case insule", flag: cfg((c) => c.kingdomMap?.enabled !== false) },
      { id: "bot-look", title: "Hainele botului", text: "Poza, bannerul și statusul botului, după sezon.", href: "/hainele-botului", icon: "moon", keywords: "haine infatisare poza avatar banner status bot sezon craciun halloween paste vara", ...own },
      { id: "season", title: "Teme de sezon", text: "Canalele decorate de sărbători, puse la loc după.", href: "/teme-sezon", icon: "moon", keywords: "teme sezon craciun halloween paste sarbatori decor canale ai", ...own },
    ],
  },
  {
    id: "divertisment", title: "Divertisment", text: "Oracolul, jocurile și vocea AI.", icon: "orb",
    cards: [
      { id: "oracle", title: "Oracolul", text: "Pornire, unde vorbește și pe ce ton.", href: "/oracol", icon: "eye",
        links: [{ label: "Conversație", href: "/oracol/conversatie" }, { label: "Ton", href: "/oracol/ton" }, { label: "Pornire", href: "/oracol/pornire" }], keywords: "oracol ai chat ton", flag: bot((b) => b.oracle?.enabled !== false) },
      { id: "prophecy", title: "Profeții", text: "/profetie și profeția zilei.", href: "/oracol/profetii", icon: "moon", keywords: "profetie profetia zilei", flag: bot((b) => Boolean(b.oracle?.prophecy?.commandEnabled || b.oracle?.prophecy?.daily?.enabled)) },
      { id: "voice-ai", title: "AI Voice Assistant", text: "Oracolul vorbește în canalele vocale.", href: "/voce", icon: "waves", keywords: "voce vocal voice transcriere rezumat voiceai asistent microfon", ...own },
      { id: "fazan", title: "Fazan", text: "Jocul de cuvinte pe chat, cu botul arbitru.", href: "/fazan", icon: "msgx", keywords: "fazan joc cuvinte chat litere", flag: cfg((c) => Boolean(c.fazan?.enabled)) },
      { id: "candle", title: "Lumânarea", text: "Spânzurătoarea cu lumânare 3D: tot chatul ghicește cuvântul.", href: "/lumanarea", icon: "msgx", keywords: "lumanarea spanzuratoarea joc cuvant litere ghiceste chat", flag: cfg((c) => Boolean(c.lumanare?.enabled)) },
    ],
  },
  {
    id: "statistici", title: "Statistici și jurnale", text: "Ce s-a întâmplat pe server și ce rămâne scris.", icon: "list",
    cards: [
      { id: "daily", title: "Raport zilnic", text: "Statisticile zilei, postate după miezul nopții.", href: "/control/raport", icon: "calendar", keywords: "raport statistici", flag: bot((b) => Boolean(b.dailyStats?.channelId)) },
      { id: "active-top", title: "Top activi", text: "Cei mai activi membri, pe chat și pe voce.", href: "/control/top-activi", icon: "stairs", keywords: "top activi clasament mesaje voce", flag: bot((b) => Boolean(b.activeTop?.enabled)) },
      { id: "cases", title: "Cazuri", text: "Dosarele membrilor, cu note și închidere.", href: "/cazuri", icon: "folder", links: [{ label: "Setările cazurilor", href: "/jurnale/cazuri" }], keywords: "cazuri dosare note" },
      { id: "audit", title: "Jurnal de audit", text: "Cine a schimbat ce, în bot și în panou.", href: "/audit", icon: "scroll", links: [{ label: "Setările auditului", href: "/jurnale/audit" }], keywords: "audit modificari", flag: cfg((c) => Boolean(c.audit?.enabled)) },
      { id: "activity-logs", title: "Jurnale de activitate", text: "Mesaje editate, intrări, voce, roluri, pe canale private.", href: "/jurnale/activitate", icon: "list", links: [{ label: "Toate setările de jurnal", href: "/jurnale" }], keywords: "loguri jurnale activitate mesaje membri voce", flag: cfg((c) => Boolean(c.activityLog?.enabled)) },
    ],
  },
  {
    id: "staff", title: "Echipa", text: "Cine e în staff, ce drepturi are și cât muncește.", icon: "key",
    cards: [
      { id: "settings", title: "Acces staff", text: "Rolurile de staff și cine intră în panou.", href: "/setari/acces", icon: "key", keywords: "setari acces staff roluri permisiuni panou" },
      { id: "staff-activity", title: "Activitatea staffului", text: "Cine urcă, cine coboară și pe ce cerințe.", href: "/activitate-staff", icon: "stairs", keywords: "staff activitate grade grad helper moderator promovare retrogradare urcare coborare cerinte mesaje voice", flag: cfg((c) => Boolean(c.staffRanks?.enabled)) },
      { id: "staff", title: "Staff Hall", text: "Tot staff-ul și statusul lui, live, într-un canal.", href: "/staff", icon: "users", keywords: "staff echipa status online offline prezenta panou staffboard hall moderatori admini", ...own },
      { id: "staff-guide", title: "Ghidul staff-ului", text: "Mesajul cu ce poate fiecare grad și comenzile lui.", href: "/ghid-staff", icon: "scroll", keywords: "ghid staff comenzi grade permisiuni ce poate blocat reguli moderator helper", flag: cfg((c) => Boolean(c.staffGuide?.channelId)) },
      { id: "reputation", title: "Reputația staff-ului", text: "Stelele primite după tichete și clasamentul.", href: "/tichete/reputatie", icon: "star", keywords: "reputatie staff stele evaluare topstaff clasament", flag: bot((b) => Boolean(b.supportTickets?.rating?.enabled)) },
    ],
  },
  {
    id: "bot", title: "Botul", text: "Conexiunea, canalele create și uneltele panoului.", icon: "bot",
    cards: [
      { id: "bot", title: "Botul pe server", text: "Dacă e conectat și ce permisiuni are.", href: "/control/bot", icon: "bot", keywords: "permisiuni conectat canale provisioning" },
      { id: "channels", title: "Canale și acces", text: "Canalele create de bot și cine le vede.", href: "/control/canale", icon: "hash", keywords: "canale provisioning permisiuni roluri joc" },
      { id: "config-ai", title: "Asistent AI", text: "Îi spui ce vrei și setează el panoul. Poți anula.", href: "/asistent-ai", icon: "quill", keywords: "asistent ai configurare helper rol comenzi staff grad automat" },
      { id: "modules", title: "Toate modulele", text: "Lista completă, cu starea fiecăruia.", href: "/config", icon: "list", keywords: "module config import" },
      { id: "setup", title: "Pornire server", text: "Ghidul pas cu pas pentru un server nou.", href: "/pornire-server", icon: "check", keywords: "ghid pornire configurare" },
      { id: "assistant", title: "Ajutor în panou", text: "Cauți o pagină sau o explicație.", href: "/asistent", icon: "search", keywords: "ajutor asistent offline cauta" },
      { id: "promo", title: "Promovare pe site", text: "Postările din canalele alese apar pe site.", href: "/promovare", icon: "image", keywords: "promovare servere reclama", ...own },
      { id: "director", title: "Director de servere", text: "Aprobi serverele trimise pe site.", href: "/director", icon: "list", keywords: "director servere aprobare", ...own },
    ],
  },
];

const PROTECTION_IDS: Record<string, string> = { automod: "autoMod", "anti-spam": "antiSpam", "anti-flood": "antiFlood", "anti-raid": "antiRaid", suspicious: "suspiciousBehavior", judge: "ai" };

/** Starea reală a modulului; null cât timp setările nu s-au încărcat. */
export function hubState(card: HubCard, config: any, botConfig: any): HubState | null {
  const protection = PROTECTION_CARDS.find((item) => item.key === PROTECTION_IDS[card.id]);
  if (protection) {
    if (!config) return null;
    const { tone } = cardState(config, protection);
    return { tone, text: tone === "on" ? "Activ" : tone === "paused" ? "Protecția generală e oprită" : "Inactiv" };
  }
  if (card.flag) {
    const source = card.flag.from === "config" ? config : botConfig;
    if (!source) return null;
    const on = card.flag.on(source);
    return { tone: on ? "on" : "off", text: on ? "Activ" : "Inactiv" };
  }
  return { tone: "none", text: card.ownState ? "Starea e în pagină" : "Mereu disponibil" };
}

/** Câte module cu comutator sunt pornite. */
export function hallCount(cards: readonly HubCard[], config: any, botConfig: any): { on: number; total: number } {
  const states = cards.map((card) => hubState(card, config, botConfig)).filter((state) => state && state.tone !== "none");
  return { on: states.filter((state) => state!.tone === "on").length, total: states.length };
}

const plainPath = (href: string) => href.split(/[?#]/)[0]!.replace(/\/+$/, "") || "/";

/** Categoria și modulul unei pagini: potrivirea exactă câștigă, apoi pagina părinte. */
export function hallOf(path: string, halls: readonly HubHall[] = HUB_HALLS): { hall: HubHall; card: HubCard | null } | null {
  const here = plainPath(path);
  const category = here.match(/^\/categorie\/([a-z-]+)$/)?.[1];
  if (category) { const hall = halls.find((item) => item.id === category); return hall ? { hall, card: null } : null; }
  let best: { hall: HubHall; card: HubCard; score: number } | null = null;
  for (const hall of halls) for (const card of hall.cards) for (const [index, href] of [card.href, ...(card.links ?? []).map((link) => link.href)].entries()) {
    const target = plainPath(href);
    // Un card care duce la o parte dintr-o pagină (#…) nu o ia înaintea cardului paginii.
    const score = here === target ? 1_000 - index - (href.includes("#") ? 500 : 0) : here.startsWith(`${target}/`) ? target.length : 0;
    if (score > (best?.score ?? 0)) best = { hall, card, score };
  }
  if (best) return best;
  const parent = SHARED_PAGES[here];
  if (!parent) return null;
  const hall = halls.find((item) => item.cards.some((card) => card.id === parent));
  return hall ? { hall, card: hall.cards.find((card) => card.id === parent)! } : null;
}
/** Paginile care strâng mai multe module: ce modul se aprinde în meniu. */
const SHARED_PAGES: Record<string, string> = { "/sanctiuni": "escalation", "/tichete": "tickets", "/setari": "settings", "/control": "bot", "/jurnale": "activity-logs" };

const fold = (text: string) => text.toLocaleLowerCase("ro").normalize("NFD").replace(/\p{M}/gu, "");

/** Categoriile și modulele care se potrivesc cu ce caută omul; o categorie fără module potrivite dispare. */
export function filterHalls(query: string, halls: readonly HubHall[] = HUB_HALLS): HubHall[] {
  const needle = fold(query.trim());
  if (!needle) return [...halls];
  const words = needle.split(/\s+/);
  return halls
    .map((hall) => ({
      ...hall,
      cards: hall.cards.filter((card) => {
        const hay = fold([hall.title, card.title, card.text, card.keywords ?? "", ...(card.links ?? []).map((link) => link.label)].join(" "));
        return words.every((word) => hay.includes(word));
      }),
    }))
    .filter((hall) => hall.cards.length > 0);
}

export const hubCardCount = (halls: readonly HubHall[]) => halls.reduce((sum, hall) => sum + hall.cards.length, 0);

/** Doar pentru proprietarul botului: apare primul în categoria „Botul”. */
export const OWNER_CARD: HubCard = {
  id: "licenses", title: "Coduri de activare", text: "Faci coduri, vezi pe ce server e fiecare și scoți botul de unde vrei.",
  href: "/coduri", icon: "key", keywords: "cod coduri activare licenta blocat blocare scoate bot server iesire",
};

/** Tot doar pentru proprietar: botul online, baza de date și ultimele erori. */
export const OWNER_HEALTH_CARD: HubCard = {
  id: "bot-health", title: "Starea botului", text: "Vezi dacă botul e online, de când rulează și ultimele erori.",
  href: "/stare-bot", icon: "alert", keywords: "stare bot erori eroare online offline ping baza de date uptime jurnal log",
};

/** Serverul principal: Regatul Cenușii. */
export const MAIN_GUILD_ID = "1382035307607883816";
/** Module disponibile numai proprietarului pe serverul principal. */
export const OWNER_MAIN_CARD_IDS: readonly string[] = ["promo", "director", "kingdom-map", "bot-look"];

export const ownerOnMain = (isOwner: boolean, guildId: string | null | undefined) =>
  isOwner && guildId === MAIN_GUILD_ID;

export function hallsFor(
  isOwner: boolean,
  halls: readonly HubHall[] = HUB_HALLS,
  guildId: string | null = MAIN_GUILD_ID,
): HubHall[] {
  const canManageMain = ownerOnMain(isOwner, guildId);
  const visible = halls
    .map((hall) => canManageMain ? hall : { ...hall, cards: hall.cards.filter((card) => !OWNER_MAIN_CARD_IDS.includes(card.id)) })
    .filter((hall) => hall.cards.length > 0);
  if (!isOwner) return visible;
  return visible.map((hall) => (hall.id === "bot" ? { ...hall, cards: [OWNER_CARD, OWNER_HEALTH_CARD, ...hall.cards] } : hall));
}
