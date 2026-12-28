/**
 * Sala modulelor: pagina de start a panoului, cu toate setările botului
 * grupate pe categorii. Fiecare card duce la pagina modulului, iar
 * scurtăturile de sub el duc direct la o parte din pagină.
 */
import type { IconName } from "./fields";

export type HubLink = { readonly label: string; readonly href: string };
export type HubCard = {
  readonly id: string;
  readonly title: string;
  readonly text: string;
  readonly href: string;
  readonly icon: IconName;
  readonly links?: readonly HubLink[];
  readonly keywords?: string;
};
export type HubHall = {
  readonly id: string;
  readonly title: string;
  readonly text: string;
  readonly tint: string;
  readonly cards: readonly HubCard[];
};

export const HUB_HALLS: readonly HubHall[] = [
  {
    id: "aparare", title: "Apărarea serverului", text: "Ce oprește botul singur, înainte să intervină cineva.", tint: "#4FB6FF",
    cards: [
      { id: "protection", title: "Protecție", text: "AutoMod, spam, flood, raid și comportament suspect.", href: "/protectie", icon: "shield",
        links: [{ label: "AutoMod", href: "/automod" }, { label: "Anti-spam", href: "/anti-spam" }, { label: "Anti-flood", href: "/anti-flood" }, { label: "Anti-raid", href: "/anti-raid" }, { label: "Comportament suspect", href: "/comportament-suspect" }],
        keywords: "automod spam flood raid filtru linkuri" },
      { id: "guard", title: "Garda Regatului", text: "Oprește pe loc un cont din staff care strică serverul și pune totul înapoi.", href: "/garda", icon: "shield",
        keywords: "garda anti nuke carantina atac backup copie siguranta refacere incident aprobare" },
      { id: "chat-heat", title: "Termometrul chatului", text: "Staff-ul află când se încinge o ceartă, înainte să fie nevoie de mute.", href: "/termometru", icon: "info",
        keywords: "termometru cearta conflict chat tensiune alerta slowmode" },
      { id: "reports", title: "Raportări", text: "Membrii raportează un mesaj cu click dreapta, iar staff-ul rezolvă dintr-un singur loc.", href: "/raportari", icon: "alert",
        keywords: "raportari raport report mesaj click dreapta warn mute" },
      { id: "judge", title: "Judecător AI", text: "Moderarea cu AI și criteriile după care judecă.", href: "/ai", icon: "scale", keywords: "ai judecator moderare" },
    ],
  },
  {
    id: "dreptate", title: "Sancțiuni și dosare", text: "Pedepsele, comenzile staff-ului și tot ce rămâne scris.", tint: "#E2B467",
    cards: [
      { id: "config-ai", title: "Asistent AI", text: "Vorbești cu el și setează singur panoul: roluri, comenzi staff, module. Orice poți anula.", href: "/asistent-ai", icon: "quill",
        keywords: "asistent ai configurare helper rol comenzi staff grad automat" },
      { id: "sanctions", title: "Sancțiuni", text: "Cum crește pedeapsa, ce comenzi are staff-ul și când.", href: "/sanctiuni", icon: "gavel",
        links: [{ label: "Escaladare", href: "/sanctiuni/escaladare" }, { label: "Comenzi staff", href: "/sanctiuni/comenzi" }, { label: "Roluri și canale", href: "/sanctiuni/roluri-canale" }, { label: "Program", href: "/sanctiuni/program" }, { label: "Contestații", href: "/sanctiuni/contestatii" }, { label: "Ocolire ban", href: "/sanctiuni/ocolire-ban" }],
        keywords: "warn mute kick ban escaladare politici" },
      { id: "cases", title: "Cazuri și jurnale", text: "Dosarele membrilor, auditul și jurnalele de activitate.", href: "/jurnale", icon: "scroll",
        links: [{ label: "Lista cazurilor", href: "/cazuri" }, { label: "Jurnal de audit", href: "/audit" }, { label: "Jurnale de activitate", href: "/jurnale/activitate" }],
        keywords: "cazuri dosare audit loguri" },
      { id: "manual", title: "Acțiuni manuale", text: "Dai o comandă de moderare direct din site.", href: "/comenzi", icon: "slash", keywords: "comanda ban kick mute" },
    ],
  },
  {
    id: "comunitate", title: "Comunitate", text: "Cum intră oamenii, cum cer ajutor și cum cresc pe server.", tint: "#2FCB8C",
    cards: [
      { id: "xp", title: "XP, niveluri și Daily XP", text: "Cardul /rank, rolurile pe nivel, focul și streak-ul zilnic.", href: "/ranguri-activitate", icon: "star",
        keywords: "xp nivel rank daily foc streak claim ranguri" },
      { id: "staff-activity", title: "Activitatea staffului", text: "Mesaje și voice pe săptămână, cine urcă și cine coboară în grad.", href: "/activitate-staff", icon: "stairs",
        keywords: "staff activitate grade grad helper moderator promovare retrogradare urcare coborare cerinte mesaje voice" },
      { id: "achievements", title: "Realizări", text: "Ce câștigă membrii și ce rol primesc pentru fiecare.", href: "/realizari", icon: "star",
        keywords: "realizari realizări achievements insigne roluri nivel mesaje voice streak podium trofee" },
      { id: "suggestions", title: "Sugestii", text: "Membrii propun idei, ceilalți votează, staff-ul hotărăște.", href: "/sugestii", icon: "message",
        keywords: "sugestii sugestie idei voturi propuneri cutie" },
      { id: "rulebook", title: "Regulament", text: "Regulile serverului pe capitole și ce primești dacă le încalci.", href: "/regulament", icon: "scroll",
        keywords: "regulament reguli rules pergament capitole sanctiuni" },
      { id: "kingdom-map", title: "Harta Regatului", text: "Harta 3D de pe site: ce canal e la fiecare loc și mesajul de pe Discord.", href: "/harta", icon: "star",
        keywords: "harta regat canale dragon site 3d" },
      { id: "card-theme", title: "Tema pozelor", text: "O singură temă pentru toate pozele botului; o poate face și AI-ul.", href: "/tema-poze", icon: "star",
        keywords: "tema poze culori imagini design card ai" },
      { id: "answers", title: "Răspunsuri cu AI", text: "Botul răspunde singur la întrebările despre server, pe canalele alese.", href: "/raspunsuri", icon: "message",
        keywords: "raspunsuri intrebari ai faq automat ajutor canal" },
      { id: "thanks", title: "Mulțumiri", text: "Cine ajută primește puncte de respect, cu /multumesc.", href: "/multumiri", icon: "star",
        keywords: "multumiri multumesc respect puncte ajutor reputatie" },
      { id: "voice-rooms", title: "Camera ta", text: "Fiecare își face camera lui vocală și poate căuta coechipieri.", href: "/camere", icon: "users",
        keywords: "camera camere voce voice vocal canal temporar coechipieri lfg" },
      { id: "fazan", title: "Fazan", text: "Jocul de cuvinte pe chat: botul îl pornește și e arbitru.", href: "/fazan", icon: "message",
        keywords: "fazan joc cuvinte chat litere" },
      { id: "season", title: "Teme de sezon", text: "AI-ul decorează canalele de sărbători; botul le pune la loc singur.", href: "/teme-sezon", icon: "star",
        keywords: "teme sezon craciun halloween paste sarbatori decor canale ai" },
      { id: "verification", title: "Verificare", text: "Rolurile primite, panoul și verificarea manuală.", href: "/verificare",
        icon: "verified", links: [{ label: "Mesajele verificării", href: "/verificare/mesaje" }, { label: "Membri verificați", href: "/verificare/membri" }], keywords: "verificare roluri membri" },
      { id: "tickets", title: "Tichete", text: "Aplicații, parteneriate, ajutor, contestații și reputație.", href: "/tichete", icon: "tag",
        links: [{ label: "Aplicații staff", href: "/tichete/aplicatii" }, { label: "Parteneriate", href: "/tichete/parteneriate" }, { label: "Ajutor", href: "/tichete/ajutor" }, { label: "Tichetele botului", href: "/tichete/bot" }, { label: "Reputație", href: "/tichete/reputatie" }],
        keywords: "tichete ticket aplicatii parteneriat ajutor" },
      { id: "staff", title: "Staff Hall", text: "Panoul cu tot staff-ul și statusul lui live, într-un canal ales.", href: "/staff", icon: "users",
        keywords: "staff echipa status online offline prezenta panou staffboard hall moderatori admini" },
      { id: "welcome", title: "Bun venit și plecare", text: "Mesajele cu care botul primește și petrece membrii.", href: "/setari/bun-venit", icon: "users", keywords: "bun venit plecare intrare" },
    ],
  },
  {
    id: "oracol", title: "Oracolul", text: "Vocea AI a serverului: unde vorbește, cum și ce prezice.", tint: "#B28CFF",
    cards: [
      { id: "oracle", title: "Oracolul", text: "Pornire, conversație, ton, întrebarea și profeția zilei.", href: "/oracol", icon: "orb",
        links: [{ label: "În voce", href: "/voce" }, { label: "Pornire", href: "/oracol/pornire" }, { label: "Conversație", href: "/oracol/conversatie" }, { label: "Ton", href: "/oracol/ton" }, { label: "Comunitate", href: "/oracol/comunitate" }, { label: "Profeții", href: "/oracol/profetii" }],
        keywords: "oracol ai chat profetie ton" },
      { id: "voice-ai", title: "AI Voice Assistant", text: "Oracolul în canalele vocale: transcriere cu acord, răspunsuri pe voce, rezumat pentru staff.", href: "/voce", icon: "orb",
        keywords: "voce vocal voice transcriere rezumat voiceai asistent microfon" },
    ],
  },
  {
    id: "vestitor", title: "Anunțuri și activitate", text: "Ce postează botul și ce numără pe server.", tint: "#FF6B3D",
    cards: [
      { id: "announce", title: "Anunțuri", text: "Scrii textul, botul îl postează cu banner animat.", href: "/anunturi", icon: "mega", keywords: "anunt update postare" },
      { id: "invites", title: "Invitații și recrutare", text: "De unde vin membrii și câți rămân, /invita, puncte și praguri.", href: "/control/invitatii", icon: "users",
        links: [{ label: "Recrutare", href: "/control/recrutare" }], keywords: "invitatii recrutare puncte surse de unde vin membrii parteneri linkuri" },
      { id: "daily", title: "Raport zilnic și top activi", text: "Statisticile zilei și cei mai activi membri.", href: "/control/raport", icon: "calendar",
        links: [{ label: "Top activi", href: "/control/top-activi" }], keywords: "raport statistici top activi" },
      { id: "translate", title: "Traducere", text: "Anunțurile traduse automat în română.", href: "/control/traducere", icon: "message", keywords: "traducere engleza romana" },
    ],
  },
  {
    id: "site", title: "Site-ul public", text: "Ce văd vizitatorii pe codelinked.app.", tint: "#F3D08E",
    cards: [
      { id: "promo", title: "Promovare", text: "Postările din canalele alese apar pe site.", href: "/promovare", icon: "image", keywords: "promovare servere reclama" },
      { id: "director", title: "Director de servere", text: "Aprobi serverele trimise, categorii și recomandări.", href: "/director", icon: "list", keywords: "director servere aprobare" },
    ],
  },
  {
    id: "turn", title: "Botul și setările", text: "Accesul staff-ului, mesajele botului și starea lui pe server.", tint: "#FFB45E",
    cards: [
      { id: "bot", title: "Botul pe server", text: "Conexiunea, permisiunile, canalele create și accesul lor.", href: "/control/bot", icon: "bot",
        links: [{ label: "Canale și acces", href: "/control/canale" }], keywords: "permisiuni conectat canale provisioning" },
      { id: "settings", title: "Setări bot", text: "Acces staff, notificările de moderare și mesajele în privat.", href: "/setari", icon: "key",
        links: [{ label: "Acces staff", href: "/setari/acces" }, { label: "Notificări", href: "/setari/notificari" }, { label: "Mesaje în privat", href: "/setari/privat" }],
        keywords: "setari acces staff embed dm" },
      { id: "messages", title: "Personalizare mesaje", text: "Toate textele botului, jurnalelor și ale alianței.", href: "/config/mesaje", icon: "quill", keywords: "mesaje texte personalizare" },
      { id: "modules", title: "Toate modulele", text: "Starea fiecărui modul, import și copiere de setări.", href: "/config", icon: "folder",
        links: [{ label: "Pornire server", href: "/pornire-server" }, { label: "Asistent", href: "/asistent" }], keywords: "module config import ghid asistent" },
    ],
  },
];

const fold = (text: string) => text.toLocaleLowerCase("ro").normalize("NFD").replace(/\p{M}/gu, "");

/** Sălile și cardurile care se potrivesc cu ce caută omul; o sală fără carduri potrivite dispare. */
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

/** Doar pentru proprietarul botului: apare primul în sala „Botul și setările”. */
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
export const OWNER_MAIN_CARD_IDS: readonly string[] = ["promo", "director"];
/** Module care au sens doar pe serverul principal, pentru oricine are acces la panou. */
export const MAIN_CARD_IDS: readonly string[] = ["kingdom-map"];

export const ownerOnMain = (isOwner: boolean, guildId: string | null | undefined) =>
  isOwner && guildId === MAIN_GUILD_ID;

export function hallsFor(
  isOwner: boolean,
  halls: readonly HubHall[] = HUB_HALLS,
  guildId: string | null = MAIN_GUILD_ID,
): HubHall[] {
  const canManageMain = ownerOnMain(isOwner, guildId);
  const visible = halls
    .map((hall) => canManageMain ? hall : { ...hall, cards: hall.cards.filter((card) => !OWNER_MAIN_CARD_IDS.includes(card.id) && (guildId === MAIN_GUILD_ID || !MAIN_CARD_IDS.includes(card.id))) })
    .filter((hall) => hall.cards.length > 0);
  if (!isOwner) return visible;
  return visible.map((hall) => (hall.id === "turn" ? { ...hall, cards: [OWNER_CARD, OWNER_HEALTH_CARD, ...hall.cards] } : hall));
}
