import type { Look } from "./growth";
import type { MapHome } from "./homes";
export interface LivePlace { id: string; channel: string; messages: number; people: number; lastAt: number | null }
export interface KingdomWorld {
  update(live: readonly LivePlace[]): void;
  choose(id: string | null): void;
  follow(on: boolean): void;
  /** Mergi pe insulele membrilor: cu `home` la casa lui (numărul din lista dată), altfel pe insula `isle`. */
  visit(go: true, home: number | null, isle?: number): void;
  /** Schimbă o casă pe loc. */
  restyle(home: number, patch: Partial<MapHome>): void;
  /** Pune cufărul la [x, z] sau îl ia; `true` la final îl deschide cu scântei. */
  treasure(at: readonly [number, number] | null, won?: boolean): void;
  /** Ce scrie lângă dragon; null = nimic. */
  dragonTag(text: string | null): void;
  zoom(step: number): void;
  setHour(hour: number): void;
  celebrate(): void;
  destroy(): void;
}
export function createWorld(host: HTMLElement, pins: HTMLElement, hooks: { onChoose: (id: string | null) => void; onFollow: (on: boolean) => void; onHome?: (home: number | null, isle: number) => void; onTreasure?: () => void }, look: Look): KingdomWorld;
