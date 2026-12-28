import type { Look } from "./growth";
export interface LivePlace { id: string; channel: string; messages: number; people: number; lastAt: number | null }
export interface KingdomWorld {
  update(live: readonly LivePlace[]): void;
  choose(id: string | null): void;
  follow(on: boolean): void;
  zoom(step: number): void;
  setHour(hour: number): void;
  celebrate(): void;
  destroy(): void;
}
export function createWorld(host: HTMLElement, pins: HTMLElement, hooks: { onChoose: (id: string | null) => void; onFollow: (on: boolean) => void }, look: Look): KingdomWorld;
