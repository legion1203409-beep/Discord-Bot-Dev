/**
 * Ghidul staff-ului (/moderare/ghid-staff): mesajul care arată ce poate fiecare
 * grad. Comenzile vin din drepturi; textele, ce face fiecare și poza se schimbă aici.
 */
import "./panel.css";
import React from "react";
import { MessageToolsContext, useMessageTools } from "./bot-draft";
import { PanelContext, usePanel } from "./context";
import { DiscordPanel } from "./discord-panel";
import { PageHead, PanelState, SaveBar, useConfigDraft } from "./draft";
import { Fields, Fld, Ico, Note, SectionCard, Spinner } from "./fields";
import { PublishRow, useKeptPanel } from "./kept-panel";
import { EmojiTextField, ImageUrlField } from "./message-fields";
import { ChannelRow } from "./rules";
import { PageReset } from "./reset";
import { GUIDE_COLOR, GUIDE_COMMANDS, GUIDE_DUTIES, GUIDE_HALL, GUIDE_TEXTS, guideBlocks } from "./staff-guide-text";
import { staffGuideProblem, type Settings } from "./staff-guide-model";
import { isMessageImageUrl } from "./verification-model";

const SECTIONS = [{ key: "staffGuide", label: "Ghidul staff-ului" }] as const;
function Module() {
  const { config, set, roles } = usePanel();
  const { metadata } = useMessageTools();
  const kept = useKeptPanel("staff-guide");
  const settings: Settings = config?.staffGuide ?? {};
  const ranks = kept.info?.ranks ?? [];
  const title = settings.title ?? GUIDE_TEXTS.title, text = settings.text ?? GUIDE_TEXTS.text, tips = settings.tips ?? GUIDE_TEXTS.tips, image = (settings.imageUrl ?? "").trim();
  const write = (key: "title" | "text" | "tips", next: string) => set(["staffGuide", key], next === GUIDE_TEXTS[key] ? null : next);
  const duty = (id: string, next: string) => {
    const { [id]: _old, ...rest } = settings.duties ?? {};
    set(["staffGuide", "duties"], next === (GUIDE_DUTIES[id] ?? "") ? rest : { ...rest, [id]: next });
  };
  const climb = (id: string, how: string, next: string) => {
    const { [id]: _old, ...rest } = settings.climb ?? {};
    set(["staffGuide", "climb"], next === how ? rest : { ...rest, [id]: next });
  };
  const off = kept.info?.disabled === null ? GUIDE_COMMANDS.map(([name]) => name) : kept.info?.disabled ?? [];
  return (
    <>
      <SectionCard title="Unde apare" testId="staff-guide-main">
        <Fields>
          <ChannelRow label="Canalul ghidului" destination="staffGuide.channel" path={["staffGuide", "channelId"]} hint="Apasă Creează și botul face un canal pe care îl vede doar staff-ul." />
        </Fields>
        <PublishRow kind="staff-guide" section="staffGuide" channelId={settings.channelId} kept={kept} />
      </SectionCard>
      <SectionCard title="Textele" testId="staff-guide-texts">
        <Fields>
          <EmojiTextField label="Titlul" value={title} onChange={(next) => write("title", next)} max={200} testId="staff-guide-title" />
          <EmojiTextField label="Textul de sus" value={text} onChange={(next) => write("text", next)} max={1_000} multiline rows={3} testId="staff-guide-text" />
          <EmojiTextField label="Cum lucrăm" hint="Câte o regulă pe rând. Gol = nu apare." optional value={tips} onChange={(next) => write("tips", next)} max={700} multiline rows={4} testId="staff-guide-tips" />
          <ImageUrlField label="Imaginea" hint="Apare sus, în locul animației. Goală înseamnă animația." value={settings.imageUrl ?? ""} onChange={(next) => set(["staffGuide", "imageUrl"], next)} testId="staff-guide-image" />
        </Fields>
      </SectionCard>
      <SectionCard title="Ce face fiecare grad" small="numele și rolurile vin din Staff Hall" testId="staff-guide-duties">
        {kept.failed ? <Note tone="bad" role="alert">Nu am putut citi gradele. Reîncarcă pagina.</Note>
          : !kept.info ? <p className="pn-fh"><Spinner /> Se citesc gradele…</p>
          : ranks.length ? (
            <Fields>{ranks.map((rank) => (
              <Fld key={rank.id} wide label={`${rank.icon} ${rank.name}`} htmlFor={`guide-${rank.id}`}>
                <input id={`guide-${rank.id}`} className="pn-inp" maxLength={200} value={settings.duties?.[rank.id] ?? GUIDE_DUTIES[rank.id] ?? ""} onChange={(event) => duty(rank.id, event.target.value)} />
              </Fld>
            ))}</Fields>
          ) : <Note tone="warn">Niciun grad nu are roluri. Alege-le în Staff Hall, apoi revino aici.</Note>}
        <Note tone="plain">Ce comenzi are fiecare se schimbă la Sancțiuni → Comenzi. Ghidul postat se actualizează singur după aceea.</Note>
      </SectionCard>
      {ranks.length ? (
        <SectionCard title="Cum urci în grad" small="la sfârșitul ghidului" testId="staff-guide-climb">
          <Fields>{ranks.slice().reverse().map((rank) => (
            <Fld key={rank.id} wide label={`${rank.icon} ${rank.name}`} htmlFor={`climb-${rank.id}`}>
              <input id={`climb-${rank.id}`} className="pn-inp" maxLength={200} value={settings.climb?.[rank.id] ?? rank.how ?? ""} onChange={(event) => climb(rank.id, rank.how ?? "", event.target.value)} />
            </Fld>
          ))}</Fields>
          <Note tone="plain">Cifrele vin din Activitatea staff-ului și se schimbă singure odată cu ea. Dacă scrii tu alt text aici, rămâne al tău. Gol = gradul nu apare în listă.</Note>
        </SectionCard>
      ) : null}
      <div className="pn-dc pn-rec-prev" data-testid="staff-guide-preview">
        <p className="pn-dc-k">Așa apare în Discord</p>
        <DiscordPanel
          color={GUIDE_COLOR} hall={{ film: GUIDE_HALL.scene, title: GUIDE_HALL.title }} image={isMessageImageUrl(image) ? image : undefined} emojis={metadata?.emojis}
          title={title || "Titlul ghidului"} body={text || "Textul ghidului"}
          blocks={guideBlocks(ranks, settings.duties ?? {}, tips, off, (id) => `**@${roles?.find((role) => role.id === id)?.name ?? "rol"}**`, settings.climb ?? {})}
          foot="✦ Se schimbă singur când se schimbă drepturile din panou."
        />
      </div>
    </>
  );
}

export function StaffGuidePage() {
  const draft = useConfigDraft({ sections: SECTIONS, validate: (value) => staffGuideProblem(value?.staffGuide) || null });
  const { api, config } = draft;
  if (draft.status !== "ready" || !api || !config) {
    return <PanelState status={draft.status === "ready" ? "loading" : draft.status} error={draft.error} onRetry={() => void draft.refetch()} loadingText="Se încarcă ghidul…" />;
  }
  return (
    <MessageToolsContext.Provider value={draft.tools}>
    <PanelContext.Provider value={api}>
      <div className="pn" data-testid="staff-guide-page" style={{ "--tc": "#C8372D" } as React.CSSProperties}>
        <PageHead icon={<Ico name="scroll" />} guildName={draft.guildName} title="Ghidul staff-ului" lede="Un mesaj care îi arată fiecăruia din staff ce poate, ce e blocat și cum se scriu comenzile." />
        <Module />
        <PageReset name="Ghidul staff-ului" api={api} source="config" paths={["staffGuide"]} />
        <SaveBar changed={draft.changed} saving={draft.saving} onSave={() => void draft.save()} onDiscard={draft.discard} testId="staff-guide" />
      </div>
    </PanelContext.Provider>
    </MessageToolsContext.Provider>
  );
}
