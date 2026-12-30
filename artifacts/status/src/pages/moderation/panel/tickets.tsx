/**
 * Modulele paginii Tichete: cele patru fluxuri (Aplicații staff, Parteneriate,
 * Ajutor și raportări, Contestații) și Setări comune. Fiecare flux are
 * categoria în care se deschid tichetele, panoul, întrebările, finalul și o
 * încercare a formularului; logica e în tickets-model.ts.
 */
import React, { useId, useState } from "react";
import { Link } from "wouter";
import { DiscordEmojiText } from "../../../components/moderation/DiscordEmojiText";
import { useBotDraft } from "./bot-draft";
import { usePanel } from "./context";
import { ChannelField, Fields, Fld, Ico, IdPicker, Note, NoteRow, NumField, SectionCard, Seg, SwitchField, cx, roleOptions, type ChannelOption, type IconName } from "./fields";
import { apiFetchWithMeta, createTicketPlace, publishSupportTicketPanel, useStaffReputation } from "../../../hooks/use-moderation-api";
import { EmojiTextField, ImageUrlField } from "./message-fields";
import { ModuleNotes, ModuleView } from "./rules";
import { DiscordPanel, ROW_TONES } from "./discord-panel";
import { PRIVATE_NOTE, TICKET_SCENES, openLabel, stepsBlock } from "./ticket-scenes";
import {
  DEADLINES, FLOW_KINDS, FLOW_NAMES, MAX_QUESTIONS, TICKETS_MODULES, addQuestion, alliancePublishingOn, categoryOf, deadlinesProblem,
  duplicateKeys, editFlow, flowOf, isFlowOn, isLockedQuestion, moveQuestion, notifiesStaff, partnershipFieldsByQuestion, questionKey,
  removeQuestion, setQuestion, type FlowKind, type TicketFlow, type TicketQuestion, type TicketsModuleId,
  EXTERNAL_KINDS, MAX_SUPPORT_CATEGORIES, RATING_WHERE, newSupportCategory, supportTicketsOf, describeTicketPlaces, formCategories, hasTicketForm, missingTicketPlaces, singlePanel, supportTicketsProblem, ticketPanels, type SupportCategory, type SupportTickets,
} from "./tickets-model";

const MODULE: Record<TicketsModuleId, (typeof TICKETS_MODULES)[number]> = Object.fromEntries(
  TICKETS_MODULES.map((module) => [module.id, module]),
) as Record<TicketsModuleId, (typeof TICKETS_MODULES)[number]>;

export const TICKET_ICONS: Record<TicketsModuleId, IconName> = {
  bot: "message", reputation: "stairs", staff: "star", partnership: "users", help_report: "info", appeal: "scale", common: "clock",
};

function useFlow(kind: FlowKind) {
  const { config, update } = usePanel();
  const flow = flowOf(config, kind)!;
  return {
    flow,
    change: (patch: Partial<TicketFlow>) => update(["tickets", "flows", kind], (current: TicketFlow) => editFlow(current, patch)),
    replace: (next: (current: TicketFlow) => TicketFlow) => update(["tickets", "flows", kind], next),
  };
}

/* ------------------------------------------------------------------ */
/* Categoria                                                           */
/* ------------------------------------------------------------------ */

const WHERE: Record<FlowKind, string> = {
  staff: "Când botul tău de tichete deschide un canal nou în categoria asta, Oracolul pune în el panoul și cere răspunsurile pe rând.",
  partnership: "Când botul tău de tichete deschide un canal nou în categoria asta, Oracolul pune în el panoul și cere răspunsurile pe rând.",
  help_report: "Când botul tău de tichete deschide un canal nou în categoria asta, Oracolul pune în el panoul și cere răspunsurile pe rând.",
  appeal: "Fă în categorie un canal pe care îl văd membrii, de exemplu #contestații: acolo apare panoul. Butonul deschide pentru fiecare membru un canal privat, văzut doar de el și de rolul staff-ului.",
};

function CategoryCard({ kind }: { kind: FlowKind }) {
  const { config, set, channels } = usePanel();
  const value = categoryOf(config, kind);
  const categories = (channels ?? [])
    .filter((channel) => String(channel.type) === "4" || channel.type === "GuildCategory")
    .sort((a, b) => a.name.localeCompare(b.name, "ro"));
  const known = categories.some((channel) => channel.id === value);
  const id = useId();
  return (
    <SectionCard title="Unde se deschid" small={value ? "flux pornit" : "flux oprit"} testId={`tickets-${kind}-category`}>
      <Fields>
        <Fld label="Categoria Discord" labelId={`${id}-l`} hint="Fără categorie, fluxul e oprit: botul nu răspunde în niciun canal.">
          <div className="pn-chan">
            <select
              className="pn-inp" aria-label={`Categoria pentru ${FLOW_NAMES[kind]}`} value={value}
              onChange={(event) => set(["tickets", "categories", kind], event.target.value)}
            >
              <option value="">Nicio categorie (oprit)</option>
              {value && !known ? <option value={value}>Categorie salvată, indisponibilă ({value})</option> : null}
              {categories.map((channel) => <option key={channel.id} value={channel.id}>▰ {channel.name}</option>)}
            </select>
            <input
              className="pn-inp pn-inp-mono" aria-label={`ID categorie ${FLOW_NAMES[kind]}`} value={value} placeholder="ID categorie" inputMode="numeric"
              autoComplete="off" onChange={(event) => set(["tickets", "categories", kind], event.target.value.trim())}
            />
          </div>
        </Fld>
        <NoteRow tone="plain">{WHERE[kind]}</NoteRow>
      </Fields>
    </SectionCard>
  );
}

/** Canalul public în care stă butonul unui formular, dacă botul l-a făcut. */
function lobbyOf(channels: ChannelOption[] | undefined, categoryId: string): ChannelOption | undefined {
  return categoryId ? (channels ?? []).find((channel) => channel.ticketLobby && channel.parentId === categoryId) : undefined;
}

/** Fiecare formular cu canalul lui: botul face canalul cu butonul, iar fiecare membru primește apoi canalul lui privat. */
function OwnChannelCard({ kind }: { kind: FlowKind }) {
  const { config, set, update, channels } = usePanel();
  const { guildId, refetch, refetchMetadata } = useBotDraft();
  const [ai, setAi] = useState(true);
  const [style, setStyle] = useState("");
  const id = useId();
  const [state, setState] = useState<{ busy?: string; done?: string; error?: string }>({});
  const mine = lobbyOf(channels, categoryOf(config, kind));
  const missing = FLOW_KINDS.filter((item) => !lobbyOf(channels, categoryOf(config, item)));
  // Întrebările intră în formularul de pe pagină; se aplică pe Discord abia după „Salvează”.
  const propose = async (item: FlowKind) => {
    const { data } = await apiFetchWithMeta<{ category: string; lobby: string; texts: Partial<TicketFlow>; questions: TicketQuestion[] }>(
      `/guilds/${guildId}/tickets/${item}/suggest`, { method: "POST", body: JSON.stringify({ style: style.trim() }) },
    );
    update(["tickets", "flows", item], (current: TicketFlow) => editFlow(current, { ...data.texts, questions: data.questions, postedQuestionKeys: data.questions.map((question) => question.key) }));
    return { category: data.category, lobby: data.lobby };
  };
  const rewrite = async () => {
    if (state.busy || !guildId) return;
    setState({ busy: "AI-ul scrie mesajul și întrebările…" });
    try {
      await propose(kind);
      setState({ done: "Mesajul și întrebările noi sunt mai jos. Citește-le, schimbă ce vrei, apoi apasă „Salvează” și apar pe Discord." });
    } catch (error: any) {
      setState({ error: error?.message || "AI-ul nu a răspuns." });
    }
  };
  const run = async (kinds: readonly FlowKind[]) => {
    if (state.busy || !guildId) return;
    const made: string[] = [];
    let aiFailed = "";
    try {
      for (const item of kinds) {
        let names = {};
        if (ai) {
          setState({ busy: `AI-ul pregătește: ${FLOW_NAMES[item]}…` });
          // Fără AI canalul se face oricum, cu numele și întrebările de bază.
          names = await propose(item).catch((error: any) => { aiFailed = error?.message || "AI-ul nu a răspuns."; return {}; });
        }
        setState({ busy: `Se face canalul: ${FLOW_NAMES[item]}…` });
        const { data } = await apiFetchWithMeta<{ category: { id: string; name: string }; lobby: { id: string; name: string } }>(
          `/guilds/${guildId}/tickets/${item}/setup`, { method: "POST", body: JSON.stringify(names) },
        );
        set(["tickets", "categories", item], data.category.id);
        made.push(`#${data.lobby.name}`);
      }
      setState({ done: `Gata: ${made.join(", ")}. Botul pune singur butonul în ${made.length === 1 ? "el" : "fiecare"}.${aiFailed ? ` ${aiFailed} Au rămas textele de bază.` : ai ? " Mesajul și întrebările de la AI sunt pe pagină: citește-le și apasă „Salvează”, ca să apară pe Discord." : ""}` });
    } catch (error: any) {
      setState({ error: `${made.length ? `Făcute: ${made.join(", ")}. ` : ""}${error?.message || "Canalul nu a putut fi creat."}` });
    }
    await Promise.all([refetchMetadata(), refetch()]).catch(() => undefined);
  };
  return (
    <div className={cx("pn-own", mine && "is-on")} data-testid={`tickets-${kind}-own`}>
      <div>
        <strong>{mine ? <>Are canalul lui: #{mine.name}</> : `Fă un canal doar pentru ${FLOW_NAMES[kind].toLowerCase()}`}</strong>
        <p>{mine
          ? "Acolo stă butonul. Cine îl apasă primește un canal privat, văzut doar de el și de staff."
          : "Botul face canalul și pune butonul în el. Cine îl apasă primește un canal privat, văzut doar de el și de staff, cu întrebările de mai jos."}</p>
        <div className="pn-own-ai">
          {!mine ? <label className="pn-own-check"><input type="checkbox" checked={ai} data-testid={`tickets-${kind}-own-ai`} onChange={(event) => setAi(event.target.checked)} />AI-ul scrie numele canalului, mesajul și întrebările</label> : null}
          {ai || mine ? <input id={`${id}-s`} className="pn-inp" maxLength={300} value={style} aria-label="Stilul pentru AI" placeholder="Stilul, dacă vrei: medieval, serios, glumeț…" onChange={(event) => setStyle(event.target.value)} /> : null}
        </div>
        {state.done ? <p className="pn-auto-ok" role="status">{state.done}</p> : null}
        {state.error ? <p className="pn-auto-err" role="alert">{state.error}</p> : null}
      </div>
      {state.busy ? <span className="pn-own-busy" role="status">{state.busy}</span> : (
        <div className="pn-own-act">
          {mine ? <button type="button" className="pn-btn" data-testid={`tickets-${kind}-own-questions`} disabled={!guildId} onClick={() => void rewrite()}>Rescrie cu AI</button> : null}
          {!mine ? <button type="button" className="pn-btn" data-testid={`tickets-${kind}-own-make`} disabled={!guildId} onClick={() => void run([kind])}><Ico name="plus" />Creează canalul</button> : null}
          {missing.length > (mine ? 0 : 1) ? <button type="button" className="pn-btn-ghost" data-testid={`tickets-${kind}-own-all`} disabled={!guildId} onClick={() => void run(missing)}>{mine ? "Fă-le și pe celelalte" : missing.length === 4 ? "Fă-le pe toate 4" : `Fă-le pe toate ${missing.length} care lipsesc`}</button> : null}
        </div>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Panoul                                                              */
/* ------------------------------------------------------------------ */

function PanelTextsCard({ kind }: { kind: FlowKind }) {
  const { flow, change } = useFlow(kind);
  return (
    <SectionCard title="Panoul" small="primul mesaj din ticket" testId={`tickets-${kind}-panel`}>
      <Fields>
        <EmojiTextField label="Titlul panoului" max={256} value={flow.title ?? ""} onChange={(next) => change({ title: next })} />
        <EmojiTextField label="Textul butonului" max={80} value={flow.startButtonLabel ?? ""} onChange={(next) => change({ startButtonLabel: next })} hint="Butonul care pornește formularul." />
        <EmojiTextField label="Descrierea panoului" max={2_000} multiline rows={3} value={flow.panelDescription ?? ""} onChange={(next) => change({ panelDescription: next })} />
        <EmojiTextField label="Ghidul" max={2_000} multiline rows={3} value={flow.requirementsText ?? ""} onChange={(next) => change({ requirementsText: next })} hint="Apare în panou, sub pași: ce trebuie să știe membrul înainte să înceapă." />
        <ImageUrlField label="Imaginea mare" hint="Apare sus, în locul animației. Goală înseamnă animația." value={flow.panelImageUrl ?? ""} onChange={(next) => change({ panelImageUrl: next })} />
        <ImageUrlField label="Imaginea mică" hint="În colțul din dreapta sus." value={flow.panelThumbnailUrl ?? ""} onChange={(next) => change({ panelThumbnailUrl: next })} />
      </Fields>
    </SectionCard>
  );
}

/* ------------------------------------------------------------------ */
/* Întrebările                                                         */
/* ------------------------------------------------------------------ */

function QuestionCard({ kind, index, question, total, fields }: {
  kind: FlowKind; index: number; question: TicketQuestion; total: number; fields: string[] | null;
}) {
  const { isOpen, toggleOpen } = usePanel();
  const { replace } = useFlow(kind);
  const locked = isLockedQuestion(kind, question);
  const openKey = `question:${kind}:${index}`;
  const open = isOpen(openKey);
  const edit = (change: Partial<TicketQuestion>) => replace((current) => setQuestion(current, index, change));
  const facts = [
    question.required ? "obligatorie" : "opțională",
    question.multiline ? "răspuns lung" : "răspuns scurt",
    ...(fields?.length ? [`în anunț: ${fields.join(", ")}`] : []),
  ];
  const keyId = useId();
  return (
    <div className={cx("pn-rule is-on", open && "is-open")} data-testid={`question-${kind}-${index}`}>
      <div className="pn-rule-h">
        <button type="button" className="pn-rule-x" aria-expanded={open} onClick={() => toggleOpen(openKey)} data-testid={`question-${kind}-${index}-open`}>
          <span className="pn-qnum" aria-hidden="true">{index + 1}</span>
          <span>
            <b>{question.label.trim() || "Întrebare fără text"}</b>
            <small>{locked ? "ID-ul cazului contestat · mereu prima" : facts.join(" · ")}</small>
          </span>
          <Ico name="down" />
        </button>
        <span className="pn-qmove">
          <button type="button" className="pn-rm" aria-label={`Mută întrebarea ${index + 1} mai sus`} disabled={index === 0 || locked || (kind === "appeal" && index === 1)}
            onClick={() => replace((current) => moveQuestion(kind, current, index, -1))}>↑</button>
          <button type="button" className="pn-rm" aria-label={`Mută întrebarea ${index + 1} mai jos`} disabled={index === total - 1 || locked}
            onClick={() => replace((current) => moveQuestion(kind, current, index, 1))}>↓</button>
          <button type="button" className="pn-rm" aria-label={`Șterge întrebarea ${index + 1}`} disabled={total <= 1 || locked}
            onClick={() => replace((current) => removeQuestion(kind, current, index))}><Ico name="trash" /></button>
        </span>
      </div>
      <div className="pn-rule-b"><div>
        <Fields>
          {locked ? (
            <NoteRow tone="plain">Întrebarea despre caz e fixă: botul o pune mereu prima, ca să știe ce sancțiune e contestată.</NoteRow>
          ) : (
            <>
              <EmojiTextField label="Întrebarea" max={45} value={question.label} onChange={(next) => edit({ label: next })} hint="Titlul scurt al pasului." />
              <EmojiTextField label="Explicația" max={900} multiline rows={2} value={question.description} onChange={(next) => edit({ description: next })} />
              <EmojiTextField label="Exemplul din câmp" max={100} value={question.placeholder} onChange={(next) => edit({ placeholder: next })} hint="Textul gri din căsuța de răspuns." />
              <SwitchField label="Răspuns lung" hint="O căsuță pe mai multe rânduri." checked={question.multiline} onChange={(next) => edit({ multiline: next })} />
              <SwitchField label="Obligatorie" hint="Fără răspuns, membrul nu poate trece mai departe." checked={question.required} onChange={(next) => edit({ required: next })} />
              <Fld label="Cheia" htmlFor={keyId} hint="Numele intern al răspunsului: litere mici, cifre și „_”, unic în formular.">
                <input
                  id={keyId} className="pn-inp pn-inp-mono" value={question.key} maxLength={32} autoComplete="off"
                  onChange={(event) => edit({ key: questionKey(event.target.value) })}
                />
              </Fld>
              <ImageUrlField label="Imagine după răspuns" hint="Opțional, sub confirmarea răspunsului." value={question.imageUrl ?? ""} onChange={(next) => edit({ imageUrl: next })} />
              <ImageUrlField label="Imagine mică după răspuns" hint="Opțional, în colțul confirmării." value={question.thumbnailUrl ?? ""} onChange={(next) => edit({ thumbnailUrl: next })} />
            </>
          )}
        </Fields>
      </div></div>
    </div>
  );
}

function QuestionsCard({ kind }: { kind: FlowKind }) {
  const { flow, replace } = useFlow(kind);
  const fields = kind === "partnership" ? partnershipFieldsByQuestion(flow) : null;
  const duplicates = duplicateKeys(flow);
  return (
    <SectionCard title="Întrebările" small={`${flow.questions.length} din ${MAX_QUESTIONS}`} testId={`tickets-${kind}-questions`}>
      <div className="pn-rules">
        {flow.questions.map((question, index) => (
          <QuestionCard key={`${index}-${question.key}`} kind={kind} index={index} question={question} total={flow.questions.length} fields={fields?.[index] ?? null} />
        ))}
        {duplicates.length ? (
          <Note tone="bad" role="alert">Aceeași cheie apare de mai multe ori: {duplicates.join(", ")}. Schimb-o la una dintre întrebări.</Note>
        ) : null}
        {kind === "partnership" ? (
          <Note tone="plain">Botul ia din răspunsuri numele serverului, reprezentantul, linkul, membrii, descrierea, motivul, oferta și condițiile, după cheie sau, altfel, după poziție.</Note>
        ) : null}
        <button
          type="button" className="pn-btn-ghost pn-btn-sm pn-add" disabled={flow.questions.length >= MAX_QUESTIONS}
          data-testid={`tickets-${kind}-add-question`} onClick={() => replace((current) => addQuestion(current))}
        ><Ico name="plus" />Adaugă o întrebare</button>
      </div>
    </SectionCard>
  );
}

/* ------------------------------------------------------------------ */
/* Finalul                                                             */
/* ------------------------------------------------------------------ */

const AFTER: Partial<Record<FlowKind, string>> = {
  partnership: "După completare, botul publică automat cererea în canalul alianțelor configurat.",
  appeal: "Staff-ul primește în ticket contestația, cu „Acceptă”, „Respinge” și „Cere clarificări”. Decizia nu ridică singură sancțiunea.",
};

function FinishCard({ kind }: { kind: FlowKind }) {
  const { flow, change } = useFlow(kind);
  const notify = notifiesStaff(flow);
  return (
    <SectionCard title="La final" small="după ultimul răspuns" testId={`tickets-${kind}-finish`}>
      <Fields>
        <EmojiTextField label="Mesajul de final" max={2_000} multiline rows={3} value={flow.completionMessage ?? ""} onChange={(next) => change({ completionMessage: next })} hint="Apare în ticket deasupra rezumatului cu toate răspunsurile." />
        <ImageUrlField label="Imaginea mare a finalului" hint="Opțional." value={flow.completionImageUrl ?? ""} onChange={(next) => change({ completionImageUrl: next })} />
        <ImageUrlField label="Imaginea mică a finalului" hint="Opțional." value={flow.completionThumbnailUrl ?? ""} onChange={(next) => change({ completionThumbnailUrl: next })} />
        {kind !== "partnership" ? (
          <>
            <SwitchField
              label="Anunță staff-ul" testId={`tickets-${kind}-notify`}
              hint={<>Menționează rolul staff-ului ales la <Link href={MODULE.common.route}>Setări comune</Link>, cu mesajul de mai jos. Oprit, formularul doar se închide.</>}
              checked={notify} onChange={(next) => change({ completionAction: next ? "notify_staff" : "lock" })}
            />
            <EmojiTextField label="Mesajul pentru staff" max={2_000} multiline rows={2} value={flow.staffNotificationMessage ?? ""} onChange={(next) => change({ staffNotificationMessage: next })} hint={notify ? "Lângă mențiunea rolului." : "Se trimite doar cât timp e pornit „Anunță staff-ul”."} />
            {notify ? (
              <>
                <ImageUrlField label="Imaginea mare pentru staff" hint="Opțional." value={flow.staffNotificationImageUrl ?? ""} onChange={(next) => change({ staffNotificationImageUrl: next })} />
                <ImageUrlField label="Imaginea mică pentru staff" hint="Opțional." value={flow.staffNotificationThumbnailUrl ?? ""} onChange={(next) => change({ staffNotificationThumbnailUrl: next })} />
              </>
            ) : null}
          </>
        ) : null}
        {AFTER[kind] ? <NoteRow tone="plain">{AFTER[kind]}</NoteRow> : null}
      </Fields>
    </SectionCard>
  );
}

/* ------------------------------------------------------------------ */
/* Alianțele                                                           */
/* ------------------------------------------------------------------ */

const DEFAULT_ALLIANCE_RULES = { minMembers: 50, minOnline: 0, permanentInvite: true, noNsfw: true, community: false, notDuplicate: true };

const MAX_SCENARIOS = 30;

/** Ce roluri primește candidatul când staff-ul apasă „Acceptă aplicația”. */
function AcceptRolesCard() {
  const { config, set } = usePanel();
  const roles = useBotDraft().metadata?.roles, selected = config.tickets.staffAcceptRoleIds ?? [];
  return (
    <SectionCard title="Rolurile la acceptare" small={selected.length ? `${selected.length} ${selected.length === 1 ? "rol" : "roluri"}` : "niciun rol"} testId="tickets-staff-accept">
      <Fields>
        <IdPicker
          label="Rolurile primite" kind="role" testId="tickets-staff-accept-roles" options={roleOptions(roles?.filter((role) => role.assignable !== false || selected.includes(role.id)))} max={10}
          hint="Când staff-ul apasă „Acceptă aplicația”, botul le dă pe loc și îi arată în tichet ghidul gradului. Fără niciunul, rolurile se dau de mână."
          selected={selected} onChange={(next) => set(["tickets", "staffAcceptRoleIds"], next)}
        />
        <NoteRow tone="plain">Un rol cu Administrator, Manage Server, Manage Roles, Manage Channels sau Manage Webhooks nu e acceptat aici: pe acela îl dai tu.</NoteRow>
      </Fields>
    </SectionCard>
  );
}

/** Testul cu situații, pus de bot în tichet după formularul de aplicare. */
function StaffTestCard() {
  const { config, set } = usePanel();
  const test: { enabled: boolean; count: number; scenarios: string[] } = config.tickets.staffTest ?? { enabled: true, count: 5, scenarios: [] };
  const change = (patch: Partial<typeof test>) => set(["tickets", "staffTest"], { ...test, ...patch });
  return (
    <SectionCard title="Testul de staff" small={test.enabled ? `${Math.min(test.count, test.scenarios.length)} situații` : "oprit"} testId="tickets-staff-test">
      <Fields>
        <SwitchField
          label="Test după formular" testId="tickets-staff-test-switch"
          hint="Când formularul e gata, candidatul primește în tichet câteva situații și scrie ce ar face."
          checked={test.enabled} onChange={(next) => change({ enabled: next })}
        />
        <NumField label="Câte situații primește" hint="Alese la întâmplare din lista de mai jos." testId="tickets-staff-test-count" value={test.count} min={3} max={8} onChange={(next) => change({ count: next })} />
        {test.scenarios.map((scenario, index) => (
          <Fld key={index} label={`Situația ${index + 1}`} wide>
            <div style={{ display: "flex", gap: 8, alignItems: "flex-start", width: "100%" }}>
              <textarea
                className="pn-inp" rows={3} maxLength={400} value={scenario} aria-label={`Situația ${index + 1}`} style={{ flex: 1, minWidth: 0, width: "100%", maxWidth: "none", minHeight: 92, fieldSizing: "content", resize: "vertical", font: "inherit" } as React.CSSProperties}
                onChange={(event) => change({ scenarios: test.scenarios.map((item, at) => (at === index ? event.target.value : item)) })}
              />
              <button type="button" className="pn-btn-ghost pn-btn-sm" aria-label={`Scoate situația ${index + 1}`} disabled={test.scenarios.length <= 3} onClick={() => change({ scenarios: test.scenarios.filter((_item, at) => at !== index) })}><Ico name="trash" /></button>
            </div>
            {!scenario.trim() ? <p className="pn-err" role="alert">Scrie situația sau scoate-o; goală nu se poate salva.</p> : null}
          </Fld>
        ))}
        <button type="button" className="pn-btn-ghost pn-btn-sm" data-testid="tickets-staff-test-add" disabled={test.scenarios.length >= MAX_SCENARIOS} onClick={() => change({ scenarios: [...test.scenarios, ""] })}><Ico name="plus" />Adaugă o situație</button>
        <NoteRow tone="plain">
          La final, staff-ul apasă <b>🎓 Vezi răspunsurile și rezumatul</b>, iar totul apare în tichet, pentru staff și pentru candidat: ce a făcut bine, ce e de urmărit și ce să-l întrebați. AI-ul nu dă note și nu hotărăște.
        </NoteRow>
      </Fields>
    </SectionCard>
  );
}

function AlliancesCard() {
  const draft = useBotDraft();
  const { config, set, channels } = usePanel();
  const tickets = config.tickets;
  const on = alliancePublishingOn(config, draft.guildId);
  const rules = { ...DEFAULT_ALLIANCE_RULES, ...(tickets.allianceRules ?? {}) };
  const setRule = <K extends keyof typeof rules>(key: K, value: (typeof rules)[K]) => set(["tickets", "allianceRules"], { ...rules, [key]: value });
  const roles = (roleOptions(draft.metadata?.roles ?? []) ?? []).map((role) => ({ id: role.id, name: role.name }));
  return (
    <>
    <SectionCard title="🏆 Topul partenerilor" testId="tickets-partner-top">
      <p className="pn-fh" style={{ marginBottom: 12 }}>Ce parteneri îți aduc oameni care chiar scriu. Fă câte un link pentru fiecare partener, ca botul să știe de unde vine lumea. Topul apare și pe pagina publică a serverului.</p>
      <Link href="/control/invitatii" className="pn-btn-ghost pn-btn-sm" data-testid="link-partner-top">Vezi topul și fă linkuri</Link>
    </SectionCard>
    <SectionCard title="Publicarea alianțelor" testId="tickets-alliances">
      <Fields>
        <SwitchField
          label="Publică automat alianțele" testId="tickets-alliances-switch"
          hint="După completarea formularului, botul publică automat anunțul în canalul ales. Dacă publicarea eșuează, stafful primește o opțiune de reîncercare."
          checked={on} onChange={(next) => set(["tickets", "allianceOwnerGuildId"], next ? draft.guildId ?? "" : "")}
        />
        <ChannelField
          label="Canalul alianțelor" selectLabel="Canalul alianțelor" value={tickets.alliancePublicChannelId || null} channels={channels}
          hint="Unde apare anunțul public." onChange={(next) => set(["tickets", "alliancePublicChannelId"], next ?? "")}
        />
        {on && !tickets.alliancePublicChannelId ? <NoteRow tone="warn">Alege canalul alianțelor; fără el, publicarea automată nu poate funcționa.</NoteRow> : null}
        <Seg
          label="Forma anunțului" value={tickets.allianceAnnouncementMode === "embed" || tickets.allianceAnnouncementMode === "card" ? tickets.allianceAnnouncementMode : "text"} testId="tickets-alliances-mode"
          hint="Cardul 3D pune sala cu numele și iconița serverului partener, membrii și butonul „Intră pe server”."
          options={[["card", "Card 3D"], ["embed", "Embed"], ["text", "Text simplu"]]} onChange={(next) => set(["tickets", "allianceAnnouncementMode"], next)}
        />
        <ImageUrlField
          label="Imaginea mare a anunțului" hint="Sub anunț. La Card 3D ia locul sălii." value={tickets.allianceAnnouncementImageUrl ?? ""}
          onChange={(next) => { set(["tickets", "allianceAnnouncementImageUrl"], next); set(["tickets", "allianceAnnouncementImageMode"], next ? "large" : "none"); }}
        />
        <ImageUrlField
          label="Imaginea mică a anunțului" hint="În colțul din dreapta sus." value={tickets.allianceAnnouncementThumbnailUrl ?? ""}
          onChange={(next) => set(["tickets", "allianceAnnouncementThumbnailUrl"], next)}
        />
        <Fld label="Tag la publicare" hint="Pe cine anunță botul când publică o alianță. Staff-ul îl poate opri pentru o alianță anume, din tichet.">
          <select
            className="pn-inp" aria-label="Tag la publicare" data-testid="tickets-alliances-mention"
            value={tickets.allianceMention === "everyone" || tickets.allianceMention === "here" ? tickets.allianceMention : tickets.allianceMention ? "role" : ""}
            onChange={(event) => set(["tickets", "allianceMention"], event.target.value === "role" ? (roles[0]?.id ?? "") : event.target.value)}
          >
            <option value="">Fără tag</option>
            <option value="everyone">@everyone (toți membrii)</option>
            <option value="here">@here (cei online)</option>
            <option value="role">Un rol</option>
          </select>
        </Fld>
        {tickets.allianceMention && tickets.allianceMention !== "everyone" && tickets.allianceMention !== "here" ? (
          <Fld label="Rolul pentru tag">
            <select className="pn-inp" aria-label="Rolul pentru tag" value={tickets.allianceMention} onChange={(event) => set(["tickets", "allianceMention"], event.target.value)}>
              {roles.map((role) => <option key={role.id} value={role.id}>@{role.name}</option>)}
            </select>
          </Fld>
        ) : null}
      </Fields>
    </SectionCard>
    <SectionCard title="Regulile alianțelor" small="botul le verifică singur" testId="tickets-alliance-rules">
      <Fields>
        <NumField
          label="Minim membri" hint="Câți membri trebuie să aibă serverul partener. 0 = nu contează." testId="tickets-rules-members"
          value={rules.minMembers} min={0} max={10_000_000} onChange={(next) => setRule("minMembers", next)}
        />
        <NumField
          label="Minim membri online" hint="0 = nu contează." testId="tickets-rules-online"
          value={rules.minOnline} min={0} max={10_000_000} onChange={(next) => setRule("minOnline", next)}
        />
        <SwitchField label="Link de invitație permanent" hint="Un link care expiră strică anunțul după câteva zile." checked={rules.permanentInvite} onChange={(next) => setRule("permanentInvite", next)} />
        <SwitchField label="Fără servere NSFW" hint="Serverele marcate pentru adulți nu trec." checked={rules.noNsfw} onChange={(next) => setRule("noNsfw", next)} />
        <SwitchField label="Doar Server Comunitate" hint="Serverul partener să aibă pornit „Server Comunitate” pe Discord." checked={rules.community} onChange={(next) => setRule("community", next)} />
        <SwitchField label="Să nu fie deja partener" hint="Același link sau același nume ca o alianță publicată." checked={rules.notDuplicate} onChange={(next) => setRule("notDuplicate", next)} />
        <NoteRow tone="plain">
          Când formularul e gata, staff-ul vede în tichet ce reguli trec (✅) și ce nu (❌), plus butonul <b>🔍 Verifică regulile</b>. Botul nu respinge singur: decizia rămâne a staff-ului.
        </NoteRow>
        <NoteRow tone="plain">
          Textul anunțului îl schimbi la <Link href="/config/mesaje/alianta">Personalizare mesaje → Anunțul alianței</Link>.
          Răspunsurile intră în el prin {"{server_name}"}, {"{description}"}, {"{invite}"}, {"{members_total}"} și celelalte.
        </NoteRow>
        <EmojiTextField
          label="Textul de recrutare" max={2_000} multiline rows={5} optional value={String(config.allianceRecruitmentText ?? "")}
          onChange={(next) => set(["allianceRecruitmentText"], next)}
          hint="Textul pe care îl dai serverelor partenere. Botul doar îl păstrează (îl schimbi și cu /setaliantatext); gol înseamnă textul de bază."
        />
      </Fields>
    </SectionCard>
    </>
  );
}

/* ------------------------------------------------------------------ */
/* Încearcă formularul                                                 */
/* ------------------------------------------------------------------ */

const START_TONES = { staff: "good", partnership: "main", help_report: "good", appeal: "bad" } as const;

function TryFlow({ kind }: { kind: FlowKind }) {
  const { flow } = useFlow(kind);
  const draft = useBotDraft();
  const emojis = draft.metadata?.emojis;
  const [step, setStep] = useState<number | null>(null);
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [value, setValue] = useState("");
  const [problem, setProblem] = useState<string | null>(null);
  const total = flow.questions?.length ?? 0;
  const question = step !== null && step < total ? flow.questions[step] : undefined;
  const done = step !== null && step >= total;
  const restart = () => { setStep(null); setAnswers({}); setValue(""); setProblem(null); };
  const submit = () => {
    if (!question) return;
    if (question.required && !value.trim()) { setProblem("Răspunsul e obligatoriu."); return; }
    setAnswers((current) => ({ ...current, [question.key]: value.trim() || "—" }));
    setValue("");
    setProblem(null);
    setStep((current) => (current ?? 0) + 1);
  };
  const text = (content: string) => <DiscordEmojiText emojis={emojis}>{content}</DiscordEmojiText>;
  return (
    <SectionCard title="Încearcă formularul" small="nu se trimite nimic în Discord" testId={`tickets-${kind}-try`}>
      <div className="pn-dc pn-dc-try">
        <DiscordPanel
          color={TICKET_SCENES[kind].color} hall={{ film: kind, title: TICKET_SCENES[kind].title }} foot={PRIVATE_NOTE} image={flow.panelImageUrl || undefined} thumbnail={flow.panelThumbnailUrl || undefined} emojis={emojis}
          title={flow.title || "Titlul panoului"} body={flow.panelDescription ?? ""} blocks={[`${stepsBlock(kind)}\n\n${flow.requirementsText ?? ""}`.trim()]}
          actions={step === null ? [{ label: flow.startButtonLabel.replace(/<a?:\w+:\d+>/g, "").trim() || "Începe", tone: START_TONES[kind], onClick: () => setStep(0), testId: `tickets-${kind}-try-start` }, { label: "📋 Ce îmi trebuie?", tone: "plain" }] : []}
        />
        {question ? (
          <div className="pn-dc-q" data-testid={`tickets-${kind}-try-question`}>
            <p className="pn-dc-k">Pasul {step! + 1} din {total} · {question.required ? "obligatoriu" : "opțional"}</p>
            <p className="pn-dc-title">{text(question.label)}</p>
            <p className="pn-dc-text">{text(question.description)}</p>
            {question.multiline ? (
              <textarea className="pn-dc-input" rows={3} value={value} placeholder={question.placeholder} aria-label={question.label} onChange={(event) => { setValue(event.target.value); setProblem(null); }} />
            ) : (
              <input className="pn-dc-input" value={value} placeholder={question.placeholder} aria-label={question.label} onChange={(event) => { setValue(event.target.value); setProblem(null); }}
                onKeyDown={(event) => { if (event.key === "Enter") { event.preventDefault(); submit(); } }} />
            )}
            {problem ? <p className="pn-err" role="alert">{problem}</p> : null}
            <button type="button" className="pn-dc-btn is-primary" onClick={submit} data-testid={`tickets-${kind}-try-next`}>{step === total - 1 ? "Trimite formularul" : "Răspunde"}</button>
          </div>
        ) : null}
        {done ? (
          <div className="pn-dc-q" data-testid={`tickets-${kind}-try-done`}>
            {kind !== "partnership" && notifiesStaff(flow) ? <p className="pn-dc-mention">@staff {text(flow.staffNotificationMessage ?? "")}</p> : null}
            <div className="pn-dc-embed">
              <p className="pn-dc-title">Formular complet</p>
              <p className="pn-dc-text">{text(flow.completionMessage ?? "")}</p>
              {flow.questions.map((item) => (
                <p key={item.key} className="pn-dc-field"><b>{text(item.label)}</b>{answers[item.key] ?? "—"}</p>
              ))}
            </div>
            {kind === "appeal" ? <p className="pn-dc-btns"><span>Acceptă contestația</span><span>Respinge contestația</span><span>Cere clarificări</span></p> : null}
            {kind === "partnership" ? <p className="pn-dc-mention">Botul publică automat cererea în canalul alianțelor configurat.</p> : null}
          </div>
        ) : null}
        {step !== null ? <button type="button" className="pn-lnk" onClick={restart}>Încearcă din nou</button> : null}
      </div>
    </SectionCard>
  );
}

/* ------------------------------------------------------------------ */
/* Modulul unui flux                                                   */
/* ------------------------------------------------------------------ */

function FlowModule({ kind }: { kind: FlowKind }) {
  const { config } = usePanel();
  const flow = flowOf(config, kind);
  const { change } = useFlow(kind);
  const on = isFlowOn(config, kind);
  const aside = <span className={cx("pn-chipst", on && "on")} data-testid={`tickets-${kind}-state`}>{on ? "Pornit" : "Oprit · fără categorie"}</span>;
  if (!flow) {
    return <ModuleView module={MODULE[kind]} icon={TICKET_ICONS[kind]} aside={aside}><Note tone="bad">Setările fluxului nu au venit de la server; reîncarcă pagina.</Note></ModuleView>;
  }
  return (
    <ModuleView module={MODULE[kind]} icon={TICKET_ICONS[kind]} aside={aside}>
      <ModuleNotes>
        {flow.mode === "legacy" ? (
          <Note tone="plain" testId={`tickets-${kind}-legacy`}>
            <p>Botul folosește încă textele lui de bază pentru acest flux. La prima modificare de aici trece pe textele și întrebările de pe pagină.</p>
            <button type="button" className="pn-lnk" onClick={() => change({})}>Folosește de acum textele de aici</button>
          </Note>
        ) : null}
      </ModuleNotes>
      <OwnChannelCard kind={kind} />
      <CategoryCard kind={kind} />
      <PanelTextsCard kind={kind} />
      <QuestionsCard kind={kind} />
      <FinishCard kind={kind} />
      {kind === "staff" ? <><AcceptRolesCard /><StaffTestCard /></> : null}
      {kind === "partnership" ? <AlliancesCard /> : null}
      <TryFlow key={kind} kind={kind} />
    </ModuleView>
  );
}

/* ------------------------------------------------------------------ */
/* Setări comune                                                       */
/* ------------------------------------------------------------------ */

function CommonModule() {
  const { config, set, roles } = usePanel();
  const tickets = config.tickets;
  const id = useId();
  const roleId = String(tickets.staffReviewRoleId ?? "");
  const options = (roles ?? []).filter((role) => !role.managed).sort((a, b) => (b.position ?? 0) - (a.position ?? 0) || a.name.localeCompare(b.name, "ro"));
  const known = options.some((role) => role.id === roleId);
  const problem = deadlinesProblem(tickets);
  const end = Number(tickets.incompleteTimeoutMinutes) || 60;
  const marks = [
    { at: Number(tickets.firstWarningMinutes), label: "primul avertisment" },
    { at: Number(tickets.secondWarningMinutes), label: "al doilea" },
    { at: end, label: "ticket șters" },
  ];
  return (
    <ModuleView module={MODULE.common} icon={TICKET_ICONS.common}>
      <SectionCard title="Staff-ul tichetelor" testId="tickets-staff-role">
        <Fields>
          <Fld label="Rolul staff-ului" labelId={`${id}-l`} hint="Menționat la finalul formularelor care anunță staff-ul. Vede canalele de contestații, confirmă parteneriatele și decide contestațiile.">
            <select
              className="pn-inp" aria-labelledby={`${id}-l`} value={roleId} data-testid="tickets-staff-role-select"
              onChange={(event) => set(["tickets", "staffReviewRoleId"], event.target.value)}
            >
              {!roleId ? <option value="">Alege rolul</option> : null}
              {roleId && !known ? <option value={roleId}>Rol salvat ({roleId})</option> : null}
              {options.map((role) => <option key={role.id} value={role.id}>@{role.name}</option>)}
            </select>
            {!roleId ? <p className="pn-err" role="alert">Alege rolul staff-ului; fără el nu se poate salva.</p> : null}
          </Fld>
        </Fields>
      </SectionCard>
      <SectionCard title="Tichete neterminate" small="pentru toate fluxurile" testId="tickets-deadlines">
        <Fields>
          {DEADLINES.map((deadline) => (
            <NumField
              key={deadline.key} label={deadline.label} min={deadline.min} max={deadline.max} unit="minute" testId={`tickets-${deadline.key}`}
              value={tickets[deadline.key]} onChange={(next) => set(["tickets", deadline.key], next)}
            />
          ))}
          <Fld wide label="Cum trece timpul" hint="Ceasul pornește când se deschide canalul. Cine termină formularul nu mai primește avertismente, iar ticketul rămâne.">
            <div className="pn-tline" aria-hidden="true">
              <span className="pn-tline-bar" />
              {marks.map((mark) => (
                <span key={mark.label} className={cx("pn-tline-m", mark.label === "ticket șters" && "is-end")} style={{ "--x": `${Math.max(0, Math.min(100, (mark.at / end) * 100))}%` } as React.CSSProperties}>
                  <b>{Number.isFinite(mark.at) ? `${mark.at} min` : "?"}</b><small>{mark.label}</small>
                </span>
              ))}
            </div>
          </Fld>
          {problem ? <NoteRow tone="bad" role="alert">{problem}</NoteRow> : null}
        </Fields>
      </SectionCard>
    </ModuleView>
  );
}

/* ------------------------------------------------------------------ */
/* Tichetele botului                                                   */
/* ------------------------------------------------------------------ */

function SupportCategoryCard({ category, index, count, onChange, onMove, onRemove }: {
  category: SupportCategory; index: number; count: number;
  onChange: (change: Partial<SupportCategory>) => void; onMove: (step: -1 | 1) => void; onRemove: () => void;
}) {
  const { roles } = usePanel();
  const id = useId();
  return (
    <div className="pn-stk-cat" data-testid={`tickets-bot-category-${index}`}>
      <div className="pn-stk-cat-head">
        <input className="pn-inp pn-stk-emoji" value={category.emoji} maxLength={32} aria-label={`Emoji pentru ${category.label}`}
          data-testid={`tickets-bot-category-${index}-emoji`} onChange={(event) => onChange({ emoji: event.target.value })} />
        <input className="pn-inp" value={category.label} maxLength={80} aria-label="Numele categoriei" placeholder="Numele categoriei"
          data-testid={`tickets-bot-category-${index}-label`} onChange={(event) => onChange({ label: event.target.value })} />
        <div className="pn-stk-cat-tools">
          <button type="button" className="pn-btn-ghost pn-btn-sm" disabled={index === 0} onClick={() => onMove(-1)} aria-label="Mută mai sus">↑</button>
          <button type="button" className="pn-btn-ghost pn-btn-sm" disabled={index === count - 1} onClick={() => onMove(1)} aria-label="Mută mai jos">↓</button>
          <button type="button" className="pn-btn-ghost pn-btn-sm" onClick={onRemove} data-testid={`tickets-bot-category-${index}-remove`} aria-label={`Șterge ${category.label}`}>Șterge</button>
        </div>
      </div>
      {!category.label.trim() ? <p className="pn-err" role="alert">Categoria are nevoie de un nume.</p> : null}
      <Fields>
        <Fld wide label="Descrierea din meniu" htmlFor={`${id}-d`} hint="Un rând scurt sub nume, în meniul din Discord.">
          <input id={`${id}-d`} className="pn-inp" maxLength={100} value={category.description} onChange={(event) => onChange({ description: event.target.value })} />
        </Fld>
        <Fld wide label="Primul mesaj din tichet" htmlFor={`${id}-w`} hint="{user} devine mențiunea membrului.">
          <textarea id={`${id}-w`} className="pn-inp" rows={3} maxLength={1_500} value={category.welcome} data-testid={`tickets-bot-category-${index}-welcome`}
            onChange={(event) => onChange({ welcome: event.target.value })} />
        </Fld>
        <SwitchField label="Cere motivul la deschidere" checked={category.askReason} testId={`tickets-bot-category-${index}-reason`}
          hint="Membrul scrie pe scurt despre ce e vorba înainte să se deschidă canalul."
          onChange={(next) => onChange({ askReason: next })} />
        <IdPicker
          label="Staff doar pentru categoria asta" kind="role" testId={`tickets-bot-category-${index}-roles`} options={roleOptions(roles)} max={10}
          hint="Gol: o văd rolurile de staff de mai sus. Ales: doar aceste roluri (de ex. doar adminii pentru rapoarte)."
          selected={category.staffRoleIds} onChange={(next) => onChange({ staffRoleIds: next })}
        />
      </Fields>
    </div>
  );
}

const NEW_PLACE = "nou";

/** Un tabel cu tot: pe ce canal e butonul fiecărui tichet și în ce categorie din Discord se deschide. */
function TicketPlaces({ tickets, onChange, onLog }: { tickets: SupportTickets; onChange: (id: string, change: Partial<SupportCategory>) => void; onLog: (id: string) => void }) {
  const { config, channels } = usePanel();
  const { guildId } = useBotDraft();
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [done, setDone] = useState("");
  const jobs = missingTicketPlaces(tickets);
  // Locurile făcute acum nu sunt încă în lista de canale a paginii.
  const [made, setMade] = useState<Array<{ id: string; name: string; type: number }>>([]);
  const all = [...(channels ?? []), ...made.filter((item) => !(channels ?? []).some((channel) => channel.id === item.id))];
  const texts = all.filter((channel) => channel.type === 0), folders = all.filter((channel) => channel.type === 4);
  const main = texts.find((channel) => channel.id === tickets.panelChannelId);
  const pick = async (category: SupportCategory, kind: "category" | "channel", value: string) => {
    const save = (id: string) => onChange(category.id, kind === "category" ? { parentId: id } : { panelChannelId: id });
    if (value !== NEW_PLACE) return save(value);
    if (!guildId) return;
    setBusy(`${category.id}-${kind}`);
    setError("");
    try {
      const place = await createTicketPlace(guildId, { kind, id: category.id, label: category.label, emoji: category.emoji });
      setMade((current) => [...current.filter((item) => item.id !== place.id), place]);
      save(place.id);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Locul nu s-a putut face.");
    } finally {
      setBusy("");
    }
  };
  // Pe rând, ca Discord să nu refuze; ce s-a făcut rămâne ales chiar dacă următorul pică.
  const makeAll = async () => {
    if (!guildId) return;
    const total = jobs.length;
    setError("");
    setDone("");
    try {
      for (const [index, job] of jobs.entries()) {
        setBusy(`Se face ${index + 1} din ${total}…`);
        const place = await createTicketPlace(guildId, { kind: job.kind, id: job.category?.id ?? "jurnal", label: job.category?.label ?? "Jurnal", emoji: job.category?.emoji ?? "📜" });
        setMade((current) => [...current.filter((item) => item.id !== place.id), place]);
        if (job.category) onChange(job.category.id, job.kind === "category" ? { parentId: place.id } : { panelChannelId: place.id });
        else onLog(place.id);
      }
      setDone("Canalele sunt făcute. Apasă „Salvează” (bara de jos), apoi „Publică panoul”, ca botul să pună butoanele în ele.");
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Canalele nu s-au putut face.");
    } finally {
      setBusy("");
    }
  };
  const list = (category: SupportCategory, kind: "category" | "channel", label: string, value: string, options: Array<{ id: string; name: string }>, empty: string, create: string, locked = false) => (
    <label className="pn-tpl-f">
      <span>{label}</span>
      <select className="pn-inp" value={value} disabled={Boolean(busy) || locked} aria-label={`${label}: ${category.label}`} data-testid={`ticket-place-${category.id}-${kind}`}
        onChange={(event) => void pick(category, kind, event.target.value)}>
        <option value="">{busy === `${category.id}-${kind}` ? "Se face…" : empty}</option>
        <option value={NEW_PLACE} disabled={!category.label.trim()}>{create}</option>
        {value && !options.some((item) => item.id === value) ? <option value={value}>Loc salvat ({value})</option> : null}
        {options.map((item) => <option key={item.id} value={item.id}>{kind === "channel" ? `#${item.name}` : item.name}</option>)}
      </select>
    </label>
  );
  return (
    <SectionCard title="Unde stă fiecare tichet" testId="ticket-places">
      {jobs.length ? (
        <div className="pn-tpl-auto" data-testid="ticket-places-auto">
          <div><b>Lasă botul să facă totul</b><p>Face pe Discord {describeTicketPlaces(jobs)}. Ce ai ales deja rămâne.</p></div>
          <button type="button" className="pn-btn pn-btn-sm" data-testid="ticket-places-make" disabled={Boolean(busy)} onClick={() => void makeAll()}>
            <Ico name="plus" />{busy.startsWith("Se face") ? busy : "Creează canalele"}
          </button>
        </div>
      ) : null}
      {done ? <NoteRow tone="info">{done}</NoteRow> : null}
      <p className="pn-tpl-lede">{jobs.length ? "Sau alegi tu, pentru" : "Pentru"} fiecare tichet: canalul cu butonul și locul în care se deschide.</p>
      <div className="pn-tpl">
        {tickets.categories.map((category) => {
          const form = hasTicketForm(config, category);
          return (
            <div key={category.id} className="pn-tpl-row" data-testid={`ticket-place-${category.id}`}>
              <b><DiscordEmojiText>{`${category.emoji} ${category.label || "Fără nume"}`}</DiscordEmojiText></b>
              {list(category, "channel", "Butonul e pe", category.panelChannelId === tickets.panelChannelId ? "" : category.panelChannelId ?? "", texts.filter((item) => item.id !== tickets.panelChannelId), main ? `Panoul mare (#${main.name})` : "Panoul mare", "＋ Fă un canal nou")}
              {list(category, "category", "Se deschide în", category.parentId, folders, "Lângă buton", "＋ Fă o categorie nouă", form)}
              {form ? <small>Are formular legat de locul ăsta. Îl schimbi din pagina formularului, la „Categoria Discord”.</small> : null}
            </div>
          );
        })}
      </div>
      {error ? <NoteRow tone="bad" role="alert">{error}</NoteRow> : null}
    </SectionCard>
  );
}

const HOW_IT_WORKS = "> 📨 Apeși butonul  ➜  🔓 se deschide tichetul  ➜  💬 vorbim acolo";

/** Panoul cu mai multe feluri de tichet: câte un rând cu butonul lui, sau meniul când sunt prea multe. */
function ManyTickets({ tickets, categories, color }: { tickets: SupportTickets; categories: SupportCategory[]; color?: string }) {
  const many = categories.length > 10;
  return (
    <DiscordPanel
      color={color ?? TICKET_SCENES.general.color} hall={{ film: "general", title: tickets.panelTitle }} foot={PRIVATE_NOTE} body={tickets.panelDescription}
      rows={many ? [] : categories.map((category, index) => ({ id: category.id, title: `${category.emoji} ${category.label || "…"}`, text: category.description, button: { label: openLabel(category.label), tone: ROW_TONES[index % 4]! } }))}
      blocks={[many ? categories.map((category) => `${category.emoji} **${category.label}**${category.description ? ` · ${category.description}` : ""}`).join("\n") : HOW_IT_WORKS]}
      menu={many ? "Alege categoria tichetului" : undefined}
    />
  );
}

function SupportTicketsPreview({ tickets }: { tickets: SupportTickets }) {
  const { channels, config } = usePanel();
  const panels = ticketPanels(tickets).filter((panel) => panel.categories.length);
  const color = /^#[0-9a-f]{6}$/i.test(tickets.color) ? tickets.color : "#b3261e";
  // Cât serverul nu și-a ales culoarea, panoul o ia pe a sălii din imagine.
  const chosen = color.toLowerCase() === "#b3261e" ? undefined : color;
  return (
    <div className="pn-dc" data-testid="tickets-bot-preview">
      <p className="pn-dc-k">{panels.length > 1 ? "Panourile, în Discord" : "Panoul, în Discord"}</p>
      <div className="tkp-list">
        {panels.map((panel) => {
          const single = panel.own && panel.categories.length === 1 ? singlePanel(config, panel.categories[0]!) : null;
          return (
            <div key={panel.own ? panel.channelId : "mare"} data-testid={panel.own ? "tickets-bot-preview-apart" : "tickets-bot-preview-main"}>
              {panels.length > 1 ? <small>#{channels?.find((channel) => channel.id === panel.channelId)?.name ?? "canal nou"}</small> : null}
              {single
                ? <DiscordPanel color={chosen ?? TICKET_SCENES[single.scene].color} hall={{ film: single.scene, title: single.hall }} foot={PRIVATE_NOTE} title={single.title} body={single.body} blocks={single.blocks} actions={[{ label: single.button, tone: single.scene === "appeal" ? "bad" : single.scene === "partnership" ? "main" : "good" }]} />
                : <ManyTickets tickets={tickets} categories={panel.categories} color={chosen} />}
            </div>
          );
        })}
      </div>
      <p className="pn-orc-fine">Animația se pune singură. Culorile ei le schimbi din <Link href="/tema-poze">Tema pozelor</Link>.</p>
      {tickets.rating.enabled ? (
        <>
          <p className="pn-dc-k">După închidere, în privat</p>
          <div className="pn-dc-embed" style={{ borderLeftColor: color }}>
            <p className="pn-dc-title">⭐ {tickets.rating.question}</p>
            <p className="pn-dc-text">Te-a ajutat <span className="pn-dc-mention">@Adina</span>. Alege de la 1 la 5 stele.</p>
            <div className="pn-stk-stars">{[1, 2, 3, 4, 5].map((value) => <span key={value}>⭐ {value}</span>)}</div>
          </div>
        </>
      ) : null}
    </div>
  );
}

function BotTicketsModule() {
  const { config, set, update, channels, roles } = usePanel();
  const draft = useBotDraft();
  const tickets = supportTicketsOf(config);
  const setTickets = (change: Partial<SupportTickets>) => set(["supportTickets"], { ...tickets, ...change });
  const setCategories = (categories: SupportCategory[]) => setTickets({ categories });
  // Dispare după ce formularele sunt deja pe panou.
  const forms = formCategories(config).filter(() => !formCategories(config).every((form) => tickets.categories.some((item) => item.parentId === form.parentId)));
  const problem = supportTicketsProblem({ supportTickets: tickets });
  const [publishing, setPublishing] = useState(false);
  const [published, setPublished] = useState<{ tone: "info" | "bad"; text: string } | null>(null);
  const unsaved = draft.changed.length > 0;
  const publish = async () => {
    if (!draft.guildId) return;
    setPublishing(true);
    setPublished(null);
    try {
      await publishSupportTicketPanel(draft.guildId);
      setPublished({ tone: "info", text: "Panoul e în canal. Membrii pot deschide tichete de acolo." });
    } catch (error) {
      setPublished({ tone: "bad", text: error instanceof Error ? error.message : "Panoul nu s-a putut publica." });
    } finally {
      setPublishing(false);
    }
  };
  const id = useId();
  return (
    <ModuleView module={MODULE.bot} icon={TICKET_ICONS.bot} aside={(
      <SwitchField label="Tichetele botului" checked={tickets.enabled} testId="tickets-bot-switch" onChange={(next) => setTickets({ enabled: next })} />
    )}>
      <ModuleNotes>
        {problem ? <Note tone="bad" role="alert">{problem}</Note> : null}
        <Note tone="plain">E separat de fluxurile de mai jos (Aplicații, Parteneriate…), care pun formulare în canalele create de alt bot. Pot merge amândouă.</Note>
        <Note tone="plain">🤖 În orice tichet, staff-ul poate scrie /analizeaza-ticket: botul spune problema, riscul, sancțiunile membrului, ce să facă și câteva sfaturi. Doar el vede răspunsul.</Note>
      </ModuleNotes>
      <div className="pn-vsplit">
        <div className="pn-vsplit-main">
          <SectionCard title="Panoul și staff-ul" testId="tickets-bot-panel">
            <Fields>
              <ChannelField label="Canalul panoului" selectLabel="Canalul panoului de tichete" value={tickets.panelChannelId || null} channels={channels} wide
                hint="Aici botul pune mesajul cu butoanele." onChange={(next) => setTickets({ panelChannelId: next ?? "" })} />
              <IdPicker label="Rolurile staff-ului" kind="role" testId="tickets-bot-staff" options={roleOptions(roles)} max={10}
                hint="Văd toate tichetele, le pot prelua și închide, și primesc ping la un tichet nou."
                selected={tickets.staffRoleIds} onChange={(next) => setTickets({ staffRoleIds: next })} />
              <ChannelField label="Jurnalul tichetelor" selectLabel="Canalul jurnalului de tichete" value={tickets.logChannelId || null} channels={channels} wide
                hint="Transcrierile, închiderile și evaluările. Un canal doar pentru staff." onChange={(next) => setTickets({ logChannelId: next ?? "" })} />
              <Fld label="Titlul panoului" htmlFor={`${id}-t`}>
                <input id={`${id}-t`} className="pn-inp" maxLength={256} value={tickets.panelTitle} onChange={(event) => setTickets({ panelTitle: event.target.value })} />
              </Fld>
              <Fld label="Culoarea" htmlFor={`${id}-c`}>
                <input id={`${id}-c`} className="pn-inp pn-inp-mono" maxLength={7} value={tickets.color} onChange={(event) => setTickets({ color: event.target.value.trim() })} />
              </Fld>
              <Fld wide label="Textul panoului" htmlFor={`${id}-x`}>
                <textarea id={`${id}-x`} className="pn-inp" rows={2} maxLength={2_000} value={tickets.panelDescription} onChange={(event) => setTickets({ panelDescription: event.target.value })} />
              </Fld>
              <Seg label="Tichete deschise odată de un membru" testId="tickets-bot-max" value={String(tickets.maxOpenPerUser)}
                options={[1, 2, 3, 5].map((value) => [String(value), String(value)] as const)} onChange={(next) => setTickets({ maxOpenPerUser: Number(next) })} />
              <SwitchField label="Staff-ul scrie doar după „Preia”" checked={tickets.staffWriteAfterClaim} testId="tickets-bot-claim-first"
                hint="Până atunci doar citește, iar butoanele de staff nu merg, nici pentru administratori. După „Preia” scrie doar cine a preluat și administratorii; cu „Eliberează” poate trece la altcineva."
                onChange={(next) => setTickets({ staffWriteAfterClaim: next })} />
              <SwitchField label="Șterge canalul după închidere" checked={tickets.deleteAfterClose} testId="tickets-bot-delete"
                hint="După 10 minute, cu numărătoare live în tichet. Transcrierea rămâne în jurnal. Oprit: canalul rămâne închis, doar de citit."
                onChange={(next) => setTickets({ deleteAfterClose: next })} />
              <Fld wide label="Publică panoul" hint={unsaved ? "Salvează întâi (bara de jos), apoi publică." : tickets.panelMessageId ? "Panoul există: publicarea îl actualizează, nu face altul." : "Pune mesajul cu butoanele în canalul ales."}>
                <div>
                  <button type="button" className="pn-btn pn-btn-sm" data-testid="tickets-bot-publish" disabled={publishing || unsaved || !tickets.enabled || (!tickets.panelChannelId && tickets.categories.some((category) => !category.panelChannelId))}
                    onClick={() => void publish()}><Ico name="send" />{publishing ? "Se publică…" : tickets.panelMessageId ? "Actualizează panoul" : "Publică panoul"}</button>
                </div>
              </Fld>
              {published ? <NoteRow tone={published.tone} role={published.tone === "bad" ? "alert" : undefined}>{published.text}</NoteRow> : null}
            </Fields>
          </SectionCard>
          <TicketPlaces tickets={tickets} onLog={(logChannelId) => update(["supportTickets"], (current: Partial<SupportTickets> | undefined) => ({ ...supportTicketsOf({ supportTickets: current }), logChannelId }))} onChange={(target, change) => update(["supportTickets"], (current: Partial<SupportTickets> | undefined) => {
            const now = supportTicketsOf({ supportTickets: current });
            return { ...now, categories: now.categories.map((item) => (item.id === target ? { ...item, ...change } : item)) };
          })} />
          <SectionCard title="Categorii" small={`${tickets.categories.length} din ${MAX_SUPPORT_CATEGORIES}`} testId="tickets-bot-categories">
            {forms.length ? (
              <NoteRow tone="info">
                <span>Vrei formularele tale ({forms.map((item) => item.label).join(", ")}) ca butoane pe panou?{" "}
                  <button type="button" className="pn-btn pn-btn-sm" data-testid="tickets-bot-forms" onClick={() => setCategories(forms)}>Pune-le în locul categoriilor de jos</button></span>
              </NoteRow>
            ) : null}
            <div className="pn-stk-cats">
              {tickets.categories.map((category, index) => (
                <SupportCategoryCard
                  key={category.id} category={category} index={index} count={tickets.categories.length}
                  onChange={(change) => setCategories(tickets.categories.map((item, at) => (at === index ? { ...item, ...change } : item)))}
                  onMove={(step) => {
                    const next = [...tickets.categories];
                    const [moved] = next.splice(index, 1);
                    next.splice(index + step, 0, moved!);
                    setCategories(next);
                  }}
                  onRemove={() => setCategories(tickets.categories.filter((_, at) => at !== index))}
                />
              ))}
              <button type="button" className="pn-btn-ghost pn-btn-sm" data-testid="tickets-bot-add" disabled={tickets.categories.length >= MAX_SUPPORT_CATEGORIES}
                onClick={() => setCategories([...tickets.categories, newSupportCategory(tickets.categories.map((item) => item.id))])}>
                <Ico name="plus" />Adaugă o categorie
              </button>
            </div>
          </SectionCard>
          <SectionCard title="Evaluarea staff-ului" small={tickets.rating.enabled ? "pornită" : "oprită"} testId="tickets-bot-rating">
            <Fields>
              <SwitchField label="Întreabă membrul la închidere" checked={tickets.rating.enabled} testId="tickets-bot-rating-switch"
                hint="Membrul care a deschis tichetul dă 1–5 stele pentru cine l-a ajutat (cine a preluat tichetul sau ultimul din staff care a răspuns), cu comentariu dacă vrea."
                onChange={(next) => setTickets({ rating: { ...tickets.rating, enabled: next } })} />
              {tickets.rating.enabled ? (
                <>
                  <Fld wide label="Întrebarea" htmlFor={`${id}-q`}>
                    <input id={`${id}-q`} className="pn-inp" maxLength={200} value={tickets.rating.question} onChange={(event) => setTickets({ rating: { ...tickets.rating, question: event.target.value } })} />
                  </Fld>
                  <Seg
                    label="Unde întreabă" testId="tickets-bot-rating-where" value={tickets.rating.where} options={RATING_WHERE}
                    onChange={(next) => setTickets({ rating: { ...tickets.rating, where: next as typeof tickets.rating.where } })}
                  />
                  <NoteRow tone="plain">{tickets.rating.where === "dm"
                    ? "Doar în privat. Dacă membrul are mesajele private închise, nu primește întrebarea."
                    : tickets.rating.where === "ticket"
                      ? "În tichet, cu tag la membru, cât timp încă îl vede; dacă nu, în privat."
                      : "În privat; dacă are mesajele private închise, în tichet, cu tag, cât timp încă îl vede."}</NoteRow>
                  <div className="pn-fld pn-wide">
                    <span className="pn-fl">Și la tichetele vechi</span>
                    <p className="pn-fh">Tichetele făcute de celălalt bot (aplicații, parteneriate, ajutor, contestații). Botul ține minte cine l-a deschis și cine din staff a răspuns, iar când tichetul se închide (canalul e șters sau membrul pierde accesul) îl întreabă de stele.</p>
                    <div className="pn-stk-ext" data-testid="tickets-bot-rating-external">
                      {EXTERNAL_KINDS.map(([kind, label, emoji]) => (
                        <label key={kind} className={cx("pn-stk-ext-i", tickets.rating.external[kind] && "is-on")}>
                          <input type="checkbox" checked={tickets.rating.external[kind]} data-testid={`tickets-bot-rating-ext-${kind}`}
                            onChange={(event) => setTickets({ rating: { ...tickets.rating, external: { ...tickets.rating.external, [kind]: event.target.checked } } })} />
                          <span aria-hidden="true">{emoji}</span>{label}
                        </label>
                      ))}
                    </div>
                  </div>
                </>
              ) : null}
            </Fields>
          </SectionCard>
        </div>
        <aside className="pn-vsplit-side" aria-label="Previzualizare"><SupportTicketsPreview tickets={tickets} /></aside>
      </div>
    </ModuleView>
  );
}

const REPUTATION_RANGES = [["7", "7 zile"], ["30", "30 de zile"], ["90", "90 de zile"], ["all", "Tot"]] as const;

function ReputationModule() {
  const draft = useBotDraft();
  const [range, setRange] = useState<"7" | "30" | "90" | "all">("30");
  const { rows, error } = useStaffReputation(draft.guildId ?? null, range);
  return (
    <ModuleView module={MODULE.reputation} icon={TICKET_ICONS.reputation}>
      <SectionCard title="Clasamentul staff-ului" testId="tickets-reputation">
        <Fields>
          <Seg label="Perioada" testId="tickets-reputation-range" value={range} options={REPUTATION_RANGES} onChange={(next) => setRange(next as typeof range)} />
          {error ? <NoteRow tone="bad" role="alert">{error}</NoteRow> : null}
          {!rows && !error ? <NoteRow tone="plain">Se încarcă…</NoteRow> : null}
          {rows && !rows.length ? <NoteRow tone="plain">Încă nicio evaluare în perioada asta. Evaluările vin după tichetele închise din „Tichetele botului”.</NoteRow> : null}
          {rows?.length ? (
            <div className="pn-rep" data-testid="tickets-reputation-rows">
              {rows.map((row, index) => (
                <div key={row.staffId} className="pn-rep-row">
                  <span className="pn-rep-place">{["🥇", "🥈", "🥉"][index] ?? `${index + 1}.`}</span>
                  {row.avatarUrl ? <img className="pn-rep-av" src={row.avatarUrl} alt="" /> : <span className="pn-rep-av" aria-hidden="true" />}
                  <span className="pn-rep-name"><b>{row.name ?? `@${row.staffId}`}</b><small>{row.handled} {row.handled === 1 ? "tichet" : "tichete"} · {row.ratings} {row.ratings === 1 ? "evaluare" : "evaluări"}</small></span>
                  <span className="pn-rep-avg" aria-label={`Media ${row.average.toFixed(1)} din 5`}>{row.average.toFixed(1).replace(".", ",")} ⭐</span>
                  <span className="pn-rep-dist" aria-hidden="true">
                    {[5, 4, 3, 2, 1].map((star) => (
                      <i key={star} style={{ width: `${row.ratings ? (row.distribution[star - 1]! / row.ratings) * 100 : 0}%` }} data-star={star} />
                    ))}
                  </span>
                </div>
              ))}
            </div>
          ) : null}
          <NoteRow tone="plain">Ordinea ține cont și de câte evaluări are fiecare: o singură notă de 5 nu bate douăzeci de 4. În Discord: /topstaff.</NoteRow>
        </Fields>
      </SectionCard>
    </ModuleView>
  );
}

export const TICKET_VIEWS: Record<TicketsModuleId, () => React.JSX.Element> = {
  bot: BotTicketsModule,
  reputation: ReputationModule,
  staff: () => <FlowModule kind="staff" />,
  partnership: () => <FlowModule kind="partnership" />,
  help_report: () => <FlowModule kind="help_report" />,
  appeal: () => <FlowModule kind="appeal" />,
  common: CommonModule,
};
