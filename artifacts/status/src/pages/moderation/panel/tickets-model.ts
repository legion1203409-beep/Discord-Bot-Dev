/**
 * Logica paginii Tichete, fără React: modulele grupului (cele patru fluxuri și
 * setările comune), întrebările unui flux, publicarea alianțelor, termenele
 * pentru tichetele neterminate, rezumatele din meniu și verificările de
 * dinainte de salvare.
 *
 * Ce scrie pagina este ce citește botul: api-server/src/bot/ticket-config.ts
 * (normalizeTicketConfig) și ticket-ui.ts. Botul pune panoul unui flux în orice
 * canal nou din categoria fluxului, cere întrebările pe rând, la final anunță
 * rolul staff-ului dacă fluxul o cere și șterge tichetele neterminate.
 */
import { TICKET_SCENES, openLabel, sceneFor, stepsBlock, type TicketScene } from "./ticket-scenes";
import { TICKETS_MODULE_ROUTES, cleanPath, countLabel, deepEqual, getAt, isDiscordId, isValidInteger } from "./model";
import { isMessageImageUrl } from "./verification-model";

export { TICKETS_ROUTE, isTicketsRoute } from "./model";

/* ------------------------------------------------------------------ */
/* Modulele grupului                                                   */
/* ------------------------------------------------------------------ */

export type FlowKind = "staff" | "partnership" | "help_report" | "appeal";
export type TicketsModuleId = keyof typeof TICKETS_MODULE_ROUTES;
export const FLOW_KINDS: readonly FlowKind[] = ["staff", "partnership", "help_report", "appeal"];

export type TicketsModuleDef = {
  id: TicketsModuleId;
  route: string;
  short: string;
  title: string;
  description: string;
  /** What the module edits; a change in any of these marks it unsaved in the menu. */
  paths: readonly string[];
};

const ALLIANCE_PATHS = [
  "tickets.alliancePublicChannelId", "tickets.allianceOwnerGuildId", "tickets.allianceAnnouncementMode",
  "tickets.allianceAnnouncementImageUrl", "tickets.allianceAnnouncementThumbnailUrl", "tickets.allianceAnnouncementImageMode",
  "tickets.allianceAnnouncementTemplate", "tickets.allianceMention", "tickets.allianceRules", "allianceRecruitmentText",
];
const COMMON_PATHS = ["tickets.staffReviewRoleId", "tickets.firstWarningMinutes", "tickets.secondWarningMinutes", "tickets.incompleteTimeoutMinutes"];
const flowPaths = (kind: FlowKind) => [`tickets.categories.${kind}`, `tickets.flows.${kind}`];

export const TICKETS_MODULES: readonly TicketsModuleDef[] = [
  {
    id: "staff", route: TICKETS_MODULE_ROUTES.staff, short: "Aplicații staff", title: "Aplicații de staff",
    description: "Cine vrea în echipă răspunde pe rând la întrebări, iar staff-ul primește răspunsurile în ticket.",
    paths: [...flowPaths("staff"), "tickets.staffTest", "tickets.staffAcceptRoleIds"],
  },
  {
    id: "partnership", route: TICKETS_MODULE_ROUTES.partnership, short: "Parteneriate", title: "Cereri de parteneriat",
    description: "Alt server trimite o cerere de alianță; botul o publică automat în canalul configurat după completarea formularului.",
    paths: [...flowPaths("partnership"), ...ALLIANCE_PATHS],
  },
  {
    id: "help_report", route: TICKETS_MODULE_ROUTES.help_report, short: "Ajutor și raportări", title: "Ajutor și raportări",
    description: "Membrii cer ajutor sau raportează pe cineva, cu detaliile de care are nevoie staff-ul.",
    paths: flowPaths("help_report"),
  },
  {
    id: "appeal", route: TICKETS_MODULE_ROUTES.appeal, short: "Contestații", title: "Contestații",
    description: "Un membru sancționat cere revizuirea unui caz; staff-ul acceptă, respinge sau cere clarificări din ticket.",
    paths: flowPaths("appeal"),
  },
  {
    id: "bot", route: TICKETS_MODULE_ROUTES.bot, short: "Tichetele botului", title: "Tichetele botului",
    description: "Botul creează singur tichetul: membrul apasă un buton, iar botul îi face un canal privat cu staff-ul, cu „Preia” și „Închide”, transcriere și evaluare cu stele.",
    paths: ["supportTickets"],
  },
  {
    id: "reputation", route: TICKETS_MODULE_ROUTES.reputation, short: "Reputația staff-ului", title: "Reputația staff-ului",
    description: "După fiecare tichet închis, membrul dă 1–5 stele celui care l-a ajutat. Aici e clasamentul; în Discord, /topstaff.",
    paths: [],
  },
  {
    id: "common", route: TICKETS_MODULE_ROUTES.common, short: "Setări comune", title: "Setări comune",
    description: "Rolul staff-ului care se ocupă de tichete și cât timp are un membru să termine formularul.",
    paths: COMMON_PATHS,
  },
];

export function ticketsModuleForRoute(path: string): TicketsModuleDef {
  const clean = cleanPath(path);
  return TICKETS_MODULES.find((module) => module.route === clean) ?? TICKETS_MODULES[0]!;
}

const changedPath = (saved: any, draft: any) => (path: string) => !deepEqual(getAt(saved, path.split(".")), getAt(draft, path.split(".")));

export function isTicketsModuleChanged(module: TicketsModuleDef, saved: any, draft: any): boolean {
  return module.paths.some(changedPath(saved, draft));
}

/** What the save bar lists as unsaved, one entry per module. */
export function changedTicketParts(saved: any, draft: any): Array<{ key: string; label: string }> {
  if (!saved || !draft) return [];
  return TICKETS_MODULES.filter((module) => isTicketsModuleChanged(module, saved, draft)).map((module) => ({ key: module.id, label: module.short }));
}

/* ------------------------------------------------------------------ */
/* Un flux                                                             */
/* ------------------------------------------------------------------ */

export type TicketQuestion = {
  key: string; label: string; description: string; placeholder: string; multiline: boolean; required: boolean;
  imageUrl?: string; thumbnailUrl?: string;
};

export type TicketFlow = {
  mode: "legacy" | "custom"; title: string; startButtonLabel: string; panelDescription: string; requirementsText: string;
  completionMessage: string; staffNotificationMessage: string; completionAction: "lock" | "notify_staff" | "keep_open";
  questions: TicketQuestion[]; postedQuestionKeys?: string[];
  panelImageUrl?: string; panelThumbnailUrl?: string; completionImageUrl?: string; completionThumbnailUrl?: string;
  staffNotificationImageUrl?: string; staffNotificationThumbnailUrl?: string;
};

export const FLOW_NAMES: Record<FlowKind, string> = {
  staff: "Aplicații staff", partnership: "Parteneriate", help_report: "Ajutor și raportări", appeal: "Contestații",
};

export const MAX_QUESTIONS = 20;
/** The appeal flow always starts with the case it contests (normalizeTicketConfig keeps it first). */
export const APPEAL_CASE_KEY = "case_id";

export function flowOf(config: any, kind: FlowKind): TicketFlow | undefined {
  return config?.tickets?.flows?.[kind];
}

export function categoryOf(config: any, kind: FlowKind): string {
  return String(config?.tickets?.categories?.[kind] ?? "");
}

/** A flow works only with a category: the bot answers in the channels opened in it. */
export function isFlowOn(config: any, kind: FlowKind): boolean {
  return Boolean(categoryOf(config, kind));
}

export function flowSummary(config: any, kind: FlowKind): string {
  if (!isFlowOn(config, kind)) return "Fără categorie";
  const count = flowOf(config, kind)?.questions?.length ?? 0;
  return countLabel(count, "întrebare", "întrebări");
}

/**
 * A changed flow uses its own texts and questions. Until its first change a
 * flow may still be "legacy" (the bot's built-in texts); the page edits it as
 * a custom one, as the bot then reads it.
 */
export function editFlow(flow: TicketFlow, change: Partial<TicketFlow>): TicketFlow {
  return { ...flow, ...change, mode: "custom" };
}

/** Whether the flow mentions the staff role when a form is finished (otherwise it only closes the form). */
export function notifiesStaff(flow: TicketFlow | undefined): boolean {
  return flow?.completionAction === "notify_staff";
}

/** A question key as the server accepts it: lowercase letters, digits and "_", at most 32. */
export function questionKey(text: string): string {
  return text.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9_]+/g, "_").slice(0, 32);
}

export function duplicateKeys(flow: TicketFlow | undefined): string[] {
  const counts = new Map<string, number>();
  for (const question of flow?.questions ?? []) counts.set(question.key, (counts.get(question.key) ?? 0) + 1);
  return [...counts].filter(([, count]) => count > 1).map(([key]) => key);
}

export function isLockedQuestion(kind: FlowKind, question: TicketQuestion | undefined): boolean {
  return kind === "appeal" && question?.key === APPEAL_CASE_KEY;
}

const postedKeys = (flow: TicketFlow) => flow.postedQuestionKeys ?? flow.questions.map((question) => question.key);

export function addQuestion(flow: TicketFlow): TicketFlow {
  if (flow.questions.length >= MAX_QUESTIONS) return flow;
  const used = new Set(flow.questions.map((question) => question.key));
  let number = flow.questions.length + 1;
  while (used.has(`intrebare_${number}`)) number += 1;
  const question: TicketQuestion = {
    key: `intrebare_${number}`, label: "Întrebare nouă", description: "Scrie întrebarea la care răspunde membrul.",
    placeholder: "Scrie răspunsul tău...", multiline: true, required: true,
  };
  return editFlow(flow, { questions: [...flow.questions, question], postedQuestionKeys: [...postedKeys(flow), question.key] });
}

export function removeQuestion(kind: FlowKind, flow: TicketFlow, index: number): TicketFlow {
  const question = flow.questions[index];
  if (!question || flow.questions.length <= 1 || isLockedQuestion(kind, question)) return flow;
  return editFlow(flow, {
    questions: flow.questions.filter((_, position) => position !== index),
    postedQuestionKeys: postedKeys(flow).filter((key) => key !== question.key),
  });
}

export function moveQuestion(kind: FlowKind, flow: TicketFlow, index: number, step: -1 | 1): TicketFlow {
  const target = index + step;
  if (target < 0 || target >= flow.questions.length) return flow;
  if (isLockedQuestion(kind, flow.questions[index]) || isLockedQuestion(kind, flow.questions[target])) return flow;
  const questions = [...flow.questions];
  [questions[index], questions[target]] = [questions[target]!, questions[index]!];
  return editFlow(flow, { questions });
}

export function setQuestion(flow: TicketFlow, index: number, change: Partial<TicketQuestion>): TicketFlow {
  const before = flow.questions[index];
  if (!before) return flow;
  const next = { ...before, ...change };
  const questions = flow.questions.map((question, position) => position === index ? next : question);
  const posted = change.key !== undefined && change.key !== before.key
    ? postedKeys(flow).map((key) => key === before.key ? next.key : key)
    : flow.postedQuestionKeys;
  return editFlow(flow, { questions, ...(posted ? { postedQuestionKeys: posted } : {}) });
}

/* ------------------------------------------------------------------ */
/* Parteneriate                                                        */
/* ------------------------------------------------------------------ */

/** The answers the bot uses in the alliance summary and announcement, in this order (partnershipAnswersForCustomFlow). */
export const PARTNERSHIP_FIELDS: ReadonlyArray<readonly [string, string]> = [
  ["server_name", "numele serverului"], ["representative", "reprezentantul"], ["invite", "linkul serverului"],
  ["members", "membrii"], ["description", "descrierea"], ["motivation", "motivul alianței"],
  ["offer", "ce oferă"], ["terms", "condițiile"],
];

/**
 * Which alliance field each question fills: a field is filled by the question
 * with its key, else by the question in its position.
 */
export function partnershipFieldsByQuestion(flow: TicketFlow | undefined): string[][] {
  const questions = flow?.questions ?? [];
  const fields = questions.map(() => [] as string[]);
  PARTNERSHIP_FIELDS.forEach(([key, label], position) => {
    const byKey = questions.findIndex((question) => question.key === key);
    const index = byKey >= 0 ? byKey : position < questions.length ? position : -1;
    if (index >= 0) fields[index]!.push(label);
  });
  return fields;
}

/** Approved alliances are published only on the server named in the settings (ticket-ui: allianceOwnerGuildId). */
export function alliancePublishingOn(config: any, guildId: string | null | undefined): boolean {
  return Boolean(guildId) && config?.tickets?.allianceOwnerGuildId === guildId;
}

/* ------------------------------------------------------------------ */
/* Termene pentru tichetele neterminate                                */
/* ------------------------------------------------------------------ */

export const DEADLINES = [
  { key: "firstWarningMinutes", label: "Primul avertisment", min: 1, max: 180 },
  { key: "secondWarningMinutes", label: "Al doilea avertisment", min: 2, max: 239 },
  { key: "incompleteTimeoutMinutes", label: "Ștergerea ticketului", min: 10, max: 240 },
] as const;

export function deadlinesProblem(tickets: any): string | null {
  for (const deadline of DEADLINES) {
    if (!isValidInteger(tickets?.[deadline.key], deadline.min, deadline.max)) {
      return `${deadline.label}: un număr de minute între ${deadline.min} și ${deadline.max}.`;
    }
  }
  const { firstWarningMinutes: first, secondWarningMinutes: second, incompleteTimeoutMinutes: end } = tickets;
  if (first >= second) return "Primul avertisment trebuie să vină înaintea celui de-al doilea.";
  if (second >= end) return "Al doilea avertisment trebuie să vină înainte de ștergerea ticketului.";
  return null;
}

export function deadlinesSummary(config: any): string {
  const end = config?.tickets?.incompleteTimeoutMinutes;
  return isValidInteger(end, 10, 240) ? `Șterse după ${countLabel(end, "minut", "minute")}` : "Termene de verificat";
}

/* ------------------------------------------------------------------ */
/* Înainte de salvare                                                  */
/* ------------------------------------------------------------------ */

const FLOW_TEXTS: ReadonlyArray<readonly [keyof TicketFlow, string, number]> = [
  ["title", "Titlul panoului", 256], ["startButtonLabel", "Textul butonului", 80], ["panelDescription", "Descrierea panoului", 2_000],
  ["requirementsText", "Ghidul", 2_000], ["completionMessage", "Mesajul de final", 2_000], ["staffNotificationMessage", "Mesajul pentru staff", 2_000],
];
const FLOW_IMAGES: ReadonlyArray<keyof TicketFlow> = [
  "panelImageUrl", "panelThumbnailUrl", "completionImageUrl", "completionThumbnailUrl", "staffNotificationImageUrl", "staffNotificationThumbnailUrl",
];
const QUESTION_TEXTS: ReadonlyArray<readonly [keyof TicketQuestion, string, number]> = [
  ["label", "Întrebarea", 45], ["description", "Explicația", 900], ["placeholder", "Exemplul din câmp", 100],
];

function flowError(kind: FlowKind, flow: TicketFlow | undefined): string | null {
  const name = FLOW_NAMES[kind];
  if (!flow) return null;
  for (const [key, label, max] of FLOW_TEXTS) {
    const value = String(flow[key] ?? "").trim();
    if (!value) return `${name} — ${label} nu poate fi gol.`;
    if (value.length > max) return `${name} — ${label} are ${value.length} de caractere; cel mult ${max}.`;
  }
  for (const key of FLOW_IMAGES) {
    if (!isMessageImageUrl(String(flow[key] ?? "").trim())) return `${name} — o imagine nu e un link HTTPS sau o imagine încărcată.`;
  }
  if (!flow.questions.length) return `${name} — Formularul are nevoie de cel puțin o întrebare.`;
  if (flow.questions.length > MAX_QUESTIONS) return `${name} — Cel mult ${MAX_QUESTIONS} de întrebări.`;
  for (const [index, question] of flow.questions.entries()) {
    const where = `${name} — Întrebarea ${index + 1}`;
    if (!/^[a-z0-9_]{1,32}$/.test(question.key)) return `${where}: cheia poate avea doar litere mici, cifre și „_”.`;
    for (const [key, label, max] of QUESTION_TEXTS) {
      const value = String(question[key] ?? "").trim();
      if (!value) return `${where}: ${label.toLocaleLowerCase("ro")} nu poate fi goală.`;
      if (value.length > max) return `${where}: ${label.toLocaleLowerCase("ro")} are ${value.length} de caractere; cel mult ${max}.`;
    }
    if (!isMessageImageUrl(String(question.imageUrl ?? "").trim()) || !isMessageImageUrl(String(question.thumbnailUrl ?? "").trim())) {
      return `${where}: o imagine nu e un link HTTPS sau o imagine încărcată.`;
    }
  }
  const duplicates = duplicateKeys(flow);
  if (duplicates.length) return `${name} — Aceeași cheie apare de mai multe ori: ${duplicates.join(", ")}.`;
  return null;
}

/* ------------------------------------------------------------------ */
/* Tichetele botului                                                   */
/* ------------------------------------------------------------------ */

export type SupportCategory = {
  id: string; label: string; emoji: string; description: string; parentId: string; panelChannelId?: string; staffRoleIds: string[]; welcome: string; askReason: boolean;
};
export type SupportTickets = {
  enabled: boolean; panelChannelId: string; panelMessageId: string; panelTitle: string; panelDescription: string; color: string;
  staffRoleIds: string[]; logChannelId: string; maxOpenPerUser: number; deleteAfterClose: boolean; staffWriteAfterClaim: boolean;
  rating: { enabled: boolean; question: string; where: "auto" | "dm" | "ticket"; external: Record<ExternalKind, boolean> }; categories: SupportCategory[];
};

export const MAX_SUPPORT_CATEGORIES = 25;

/** The bot's defaults (api-server support-tickets.ts DEFAULT_SUPPORT_TICKETS_CONFIG). */
/** The ticket categories run by another bot, which can ask for stars too (bot/support-tickets.ts, EXTERNAL_TICKET_KINDS). */
export type ExternalKind = "staff" | "partnership" | "help_report" | "appeal";
export const EXTERNAL_KINDS: ReadonlyArray<readonly [ExternalKind, string, string]> = [
  ["staff", "Aplicații de staff", "🛡️"],
  ["partnership", "Parteneriate", "🤝"],
  ["help_report", "Ajutor și rapoarte", "🕯️"],
  ["appeal", "Contestații", "⚖️"],
];
export const RATING_WHERE: ReadonlyArray<readonly [string, string]> = [["auto", "Privat, apoi tichet"], ["dm", "Doar privat"], ["ticket", "Tichet, apoi privat"]];

export const DEFAULT_SUPPORT_TICKETS: SupportTickets = {
  enabled: false, panelChannelId: "", panelMessageId: "", panelTitle: "🎫 Deschide un tichet",
  panelDescription: "## ✨ Cu ce te putem ajuta?\nAlege mai jos și se deschide **un canal doar al tău**. Ne scrii acolo, iar staff-ul îți răspunde.",
  color: "#b3261e", staffRoleIds: [], logChannelId: "", maxOpenPerUser: 1, deleteAfterClose: true, staffWriteAfterClaim: true,
  rating: { enabled: true, question: "Cum ai evalua ajutorul primit?", where: "auto", external: { staff: true, partnership: true, help_report: true, appeal: true } },
  categories: [
    { id: "ajutor", label: "Ajutor general", emoji: "🙋", description: "Te-ai blocat undeva? Te ajutăm pas cu pas.", parentId: "", staffRoleIds: [], welcome: "Salut, {user}! Spune-ne cu ce te putem ajuta, iar cineva din staff îți răspunde cât mai repede.", askReason: false },
    { id: "raport", label: "Raportează un membru", emoji: "🚨", description: "Cineva încalcă regulile? Spune-ne, rămâne între noi.", parentId: "", staffRoleIds: [], welcome: "{user}, mulțumim că ne anunți. Scrie cine, ce s-a întâmplat și, dacă poți, pune capturi.", askReason: true },
    { id: "tehnic", label: "Problemă tehnică", emoji: "🛠️", description: "Un bot, un rol sau un canal nu merge cum trebuie.", parentId: "", staffRoleIds: [], welcome: "{user}, descrie problema și ce ai încercat deja.", askReason: false },
    { id: "intrebari", label: "Întrebări despre server", emoji: "❓", description: "Reguli, roluri, evenimente: orice vrei să afli.", parentId: "", staffRoleIds: [], welcome: "Salut, {user}! Pune întrebarea, te ajutăm imediat.", askReason: false },
  ],
};

export function supportTicketsOf(config: any): SupportTickets {
  const value = config?.supportTickets ?? {};
  const rating = { ...DEFAULT_SUPPORT_TICKETS.rating, ...(value.rating ?? {}) };
  return {
    ...DEFAULT_SUPPORT_TICKETS, ...value,
    rating: { ...rating, where: rating.where ?? "auto", external: { ...DEFAULT_SUPPORT_TICKETS.rating.external, ...(value.rating?.external ?? {}) } },
    categories: value.categories ?? DEFAULT_SUPPORT_TICKETS.categories,
  };
}

/** Descrierile puse singure la formulare; pe canalul lor, panoul arată textul întreg al formularului. */
const FORM_DESCRIPTIONS = [
  "Ai o problemă sau cineva încalcă regulile? Rămâne între noi.", "Crezi că pedeapsa nu e dreaptă? Spune-ne varianta ta.", "Ai un server? Hai să creștem împreună.", "Vrei să aperi regatul? Arată-ne cine ești.",
] as const;

/** Cele patru formulare ale serverului, ca butoane ale panoului: canalul se face în categoria formularului, deci botul îl pune singur acolo. */
export function formCategories(config: any): SupportCategory[] {
  const parents = config?.tickets?.categories ?? {};
  const make = (id: string, kind: ExternalKind, label: string, emoji: string, description: string, welcome: string): SupportCategory =>
    ({ id, label, emoji, description, parentId: parents[kind] ?? "", staffRoleIds: [], welcome, askReason: false });
  return [
    make("ajutor", "help_report", "Ajutor / raport", "🕯️", FORM_DESCRIPTIONS[0], "Salut, {user}! Completează formularul din tichet, iar cineva din staff te ajută."),
    make("contestatie", "appeal", "Contestație", "⚖️", FORM_DESCRIPTIONS[1], "{user}, completează contestația din tichet. Staff-ul o analizează și îți răspunde aici."),
    make("parteneriat", "partnership", "Parteneriat", "🤝", FORM_DESCRIPTIONS[2], "Salut, {user}! Completează formularul cu datele serverului tău."),
    make("staff", "staff", "Aplică la staff", "🛡️", FORM_DESCRIPTIONS[3], "Salut, {user}! Răspunde sincer la întrebările din tichet."),
  ].filter((category) => category.parentId);
}

/** Formularul care îl așteaptă pe membru în tichet, după categoria din Discord. */
export function formOf(config: any, category: SupportCategory): ExternalKind | null {
  return category.parentId ? EXTERNAL_KINDS.find(([kind]) => config?.tickets?.categories?.[kind] === category.parentId)?.[0] ?? null : null;
}
/** Categoria din Discord a unui formular (aplicații, parteneriate…): dacă tichetul se mută de acolo, formularul nu mai apare. */
export const hasTicketForm = (config: any, category: SupportCategory): boolean => formOf(config, category) !== null;

/** Panoul de pe canalul propriu al unui singur fel de tichet, ca buildSinglePanel din bot. */
export function singlePanel(config: any, category: SupportCategory) {
  const form = formOf(config, category), scene: TicketScene = form ?? sceneFor(category.label);
  const own = !["", ...FORM_DESCRIPTIONS].includes(category.description.trim());
  const flow = form && !own ? flowOf(config, form) : undefined, open = openLabel(category.label);
  return {
    scene, hall: category.label,
    title: flow?.title ?? `${category.emoji} ${category.label || "…"}`, body: flow?.panelDescription ?? (category.description || "Apasă butonul și spune-ne despre ce e vorba."),
    blocks: [[stepsBlock(form ? scene : "general"), flow?.requirementsText?.trim()].filter(Boolean).join("\n\n")],
    button: `${category.emoji} ${flow?.startButtonLabel.replace(/<a?:\w+:\d+>/g, "").trim() || (open === "Deschide" ? "Deschide tichetul" : open)}`,
  };
}

/** Panourile care vor fi pe Discord: cel mare și câte unul pentru fiecare canal ales separat. */
export function ticketPanels(tickets: SupportTickets): Array<{ channelId: string; own: boolean; categories: SupportCategory[] }> {
  const groups = new Map<string, SupportCategory[]>();
  for (const category of tickets.categories) {
    const key = category.panelChannelId && category.panelChannelId !== tickets.panelChannelId ? category.panelChannelId : "";
    groups.set(key, [...(groups.get(key) ?? []), category]);
  }
  return [...groups].map(([key, categories]) => ({ channelId: key || tickets.panelChannelId, own: Boolean(key), categories }));
}

export type TicketPlaceJob = { kind: "category" | "channel" | "log"; category: SupportCategory | null };

/** Ce mai lipsește ca fiecare tichet să aibă canalul lui cu buton și locul lui, plus jurnalul. */
export function missingTicketPlaces(tickets: SupportTickets): TicketPlaceJob[] {
  const jobs: TicketPlaceJob[] = [];
  for (const category of tickets.categories.filter((item) => item.label.trim())) {
    if (!category.panelChannelId || category.panelChannelId === tickets.panelChannelId) jobs.push({ kind: "channel", category });
    if (!category.parentId) jobs.push({ kind: "category", category });
  }
  if (!tickets.logChannelId) jobs.push({ kind: "log", category: null });
  return jobs;
}

/** „4 canale cu buton, 3 categorii private și jurnalul”. */
export function describeTicketPlaces(jobs: readonly TicketPlaceJob[]): string {
  const count = (kind: TicketPlaceJob["kind"]) => jobs.filter((job) => job.kind === kind).length;
  const channels = count("channel"), folders = count("category");
  const parts = [
    channels ? `${channels} ${channels === 1 ? "canal cu buton" : "canale cu buton"}` : "",
    folders ? `${folders} ${folders === 1 ? "categorie privată" : "categorii private"}` : "",
    count("log") ? "jurnalul pentru staff" : "",
  ].filter(Boolean);
  return parts.length > 1 ? `${parts.slice(0, -1).join(", ")} și ${parts.at(-1)}` : parts[0] ?? "";
}

export function categoryIdFor(label: string, taken: string[]): string {
  const base = label.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 32) || "categorie";
  let id = base;
  for (let index = 2; taken.includes(id); index += 1) id = `${base.slice(0, 28)}-${index}`;
  return id;
}

export function newSupportCategory(taken: string[]): SupportCategory {
  return { id: categoryIdFor("Categorie nouă", taken), label: "Categorie nouă", emoji: "🎫", description: "", parentId: "", staffRoleIds: [], welcome: "Salut, {user}! Spune-ne cu ce te putem ajuta.", askReason: false };
}

export function supportTicketsSummary(config: any): string {
  const tickets = supportTicketsOf(config);
  if (!tickets.enabled) return "oprite";
  return `${tickets.categories.length} ${tickets.categories.length === 1 ? "categorie" : "categorii"}${tickets.panelMessageId ? "" : ", panou nepublicat"}`;
}

export function supportTicketsProblem(config: any): string | null {
  if (!config?.supportTickets) return null;
  const tickets = supportTicketsOf(config);
  for (const key of ["panelChannelId", "logChannelId"] as const) {
    if (tickets[key] && !isDiscordId(tickets[key])) return `„${tickets[key]}” nu este un ID de canal Discord.`;
  }
  if (tickets.categories.length > MAX_SUPPORT_CATEGORIES) return `Cel mult ${MAX_SUPPORT_CATEGORIES} de categorii (atât încape în meniul Discord).`;
  if (tickets.categories.some((category) => !category.label.trim())) return "Fiecare categorie are nevoie de un nume.";
  if (tickets.enabled && !tickets.categories.length) return "Adaugă cel puțin o categorie.";
  if (tickets.enabled && !tickets.staffRoleIds.length && tickets.categories.some((category) => !category.staffRoleIds.length)) {
    return "Alege rolul staff-ului care vede tichetele.";
  }
  if (!/^#[0-9a-f]{6}$/i.test(tickets.color)) return "Culoarea are forma #RRGGBB.";
  return null;
}

/** The first problem that would make the server refuse the tickets, or null. */
export function ticketsDraftError(config: any): string | null {
  const support = supportTicketsProblem(config);
  if (support) return `Tichetele botului — ${support}`;
  const tickets = config?.tickets;
  if (!tickets) return null;
  if (!isDiscordId(String(tickets.staffReviewRoleId ?? ""))) return "Setări comune — Alege rolul staff-ului care se ocupă de tichete.";
  for (const kind of FLOW_KINDS) {
    const category = categoryOf(config, kind);
    if (category && !isDiscordId(category)) return `${FLOW_NAMES[kind]} — Categoria: „${category}” nu este un ID Discord.`;
  }
  const publicChannel = String(tickets.alliancePublicChannelId ?? "");
  if (publicChannel && !isDiscordId(publicChannel)) return `Parteneriate — Canalul alianțelor: „${publicChannel}” nu este un ID Discord.`;
  for (const key of ["allianceAnnouncementImageUrl", "allianceAnnouncementThumbnailUrl"]) {
    if (!isMessageImageUrl(String(tickets[key] ?? "").trim())) return "Parteneriate — o imagine a anunțului nu e un link HTTPS sau o imagine încărcată.";
  }
  if (String(config.allianceRecruitmentText ?? "").trim().length > 2_000) return "Parteneriate — Textul de recrutare are cel mult 2000 de caractere.";
  for (const kind of FLOW_KINDS) {
    const problem = flowError(kind, flowOf(config, kind));
    if (problem) return problem;
  }
  const deadlines = deadlinesProblem(tickets);
  return deadlines ? `Setări comune — ${deadlines}` : null;
}
