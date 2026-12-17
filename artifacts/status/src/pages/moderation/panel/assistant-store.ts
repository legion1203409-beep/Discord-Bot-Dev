/**
 * Conversația cu asistentul AI, aceeași pe toate paginile panoului: ochiul
 * plutitor și pagina /asistent-ai citesc și scriu aici. Se păstrează cât e
 * deschis tab-ul (sessionStorage), separat pe server.
 */
import { useSyncExternalStore } from "react";
import { apiFetchWithMeta } from "../../../hooks/use-moderation-api";

export type AssistantRun = {
  id: string; request: string; reply: string; lines: string[]; createdRoles: { id: string; name: string }[];
  createdAt: string; undoneAt: string | null; undoNotes: string[];
};
export type Bubble = { role: "user" | "assistant"; content: string; run?: AssistantRun | null };
export type PageContext = { path: string; title: string; recent: string[] };
type State = { guildId: string | null; chat: Bubble[]; thinking: boolean; undoing: string | null; error: string; changedAt: number };

const KEY = (guildId: string) => `oracle.assistant.chat.${guildId}`;
let state: State = { guildId: null, chat: [], thinking: false, undoing: null, error: "", changedAt: 0 };
const listeners = new Set<() => void>();

function emit(patch: Partial<State>) {
  state = { ...state, ...patch };
  if (state.guildId && ("chat" in patch)) {
    try { sessionStorage.setItem(KEY(state.guildId), JSON.stringify(state.chat.slice(-30))); } catch { /* fără stocare */ }
  }
  listeners.forEach((listener) => listener());
}

function load(guildId: string): Bubble[] {
  try {
    const parsed = JSON.parse(sessionStorage.getItem(KEY(guildId)) ?? "[]");
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

/** Trece conversația pe serverul ales (fiecare server are conversația lui). */
export function useAssistant(guildId: string | null | undefined) {
  const snapshot = useSyncExternalStore((listener) => { listeners.add(listener); return () => listeners.delete(listener); }, () => state, () => state);
  if (guildId && state.guildId !== guildId) {
    state = { ...state, guildId, chat: load(guildId), error: "", undoing: null, thinking: false };
  }
  return state.guildId === snapshot.guildId ? snapshot : state;
}

export async function sendToAssistant(text: string, context?: PageContext) {
  const content = text.trim();
  const guildId = state.guildId;
  if (!guildId || content.length < 2 || state.thinking) return false;
  const before = state.chat;
  const next: Bubble[] = [...before, { role: "user", content }];
  emit({ chat: next, thinking: true, error: "" });
  try {
    const { data } = await apiFetchWithMeta<{ reply: string; run: AssistantRun | null }>(`/guilds/${guildId}/assistant/chat`, {
      method: "POST",
      body: JSON.stringify({ messages: next.slice(-16).map(({ role, content: body }) => ({ role, content: body })), ...(context ? { context } : {}) }),
    });
    if (state.guildId !== guildId) return true;
    emit({ chat: [...next, { role: "assistant", content: data.reply, run: data.run }], thinking: false, ...(data.run ? { changedAt: Date.now() } : {}) });
    return true;
  } catch (failure) {
    if (state.guildId === guildId) emit({ chat: before, thinking: false, error: failure instanceof Error ? failure.message : "Asistentul n-a răspuns." });
    return false;
  }
}

export async function undoAssistantRun(id: string) {
  const guildId = state.guildId;
  if (!guildId) return null;
  emit({ undoing: id, error: "" });
  try {
    const { data } = await apiFetchWithMeta<{ run: AssistantRun }>(`/guilds/${guildId}/assistant/runs/${id}/undo`, { method: "POST", body: "{}" });
    emit({ undoing: null, changedAt: Date.now(), chat: state.chat.map((item) => (item.run?.id === id ? { ...item, run: data.run } : item)) });
    return data.run;
  } catch (failure) {
    emit({ undoing: null, error: failure instanceof Error ? failure.message : "Nu am putut anula." });
    return null;
  }
}

export function resetAssistant() {
  emit({ chat: [], error: "" });
}
