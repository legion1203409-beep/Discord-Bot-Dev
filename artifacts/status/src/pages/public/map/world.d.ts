import type { Look } from "./growth";
import type { MapHome } from "./homes";
export interface LivePlace { id: string; channel: string; messages: number; people: number; lastAt: number | null }
export type MapMode = "map" | "walk" | "ride";
/** Zborul, spus de vreo zece ori pe secundă: aștepți primul inel, ești în cursă sau ai terminat. */
export interface RideNews { at: "wait" | "race" | "done"; ring: number; ms: number; /** Cât avânt mai ai, 0–1. */ power: number }
export interface KingdomWorld {
  update(live: readonly LivePlace[]): void;
  choose(id: string | null): void;
  follow(on: boolean): void;
  /** Omulețul cu felinar: merge unde apeși, din săgeți sau tras cu degetul. */
  walk(on: boolean): void;
  /** Conduci dragonul prin inele. */
  ride(on: boolean): void;
  /** Omulețul merge singur până la un loc. */
  goTo(id: string): void;
  /** Merge pe jos până la o casă; `false` = nu se poate ajunge. */
  goHome(home: number): boolean;
  /** Ceilalți oameni de pe hartă. */
  crowd(list: readonly { id: string; name: string; x: number; z: number; wave: boolean }[]): void;
  /** Unde ești cât te plimbi; `null` = nu te plimbi. */
  where(): readonly [number, number] | null;
  /** Faci cu mâna. */
  wave(): void;
  /** Avântul dragonului, cât ții apăsat. */
  boost(on: boolean): void;
  fire(): void;
  /** Învârte harta: -1 sau 1. */
  turn(step: number): void;
  /** Scânteile zilei și cele adunate deja; `null` = fără joc. */
  quest(day: string, got: readonly number[] | null): void;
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
export interface WorldHooks {
  onChoose: (id: string | null) => void;
  onFollow: (on: boolean) => void;
  onHome?: (home: number | null, isle: number) => void;
  onTreasure?: () => void;
  onMode?: (mode: MapMode) => void;
  /** Lângă ce loc a ajuns omulețul. */
  onNear?: (id: string | null) => void;
  /** La ușa cui a ajuns omulețul. */
  onDoor?: (home: number | null) => void;
  onSpark?: (index: number) => void;
  onRide?: (news: RideNews) => void;
}
export function createWorld(host: HTMLElement, pins: HTMLElement, hooks: WorldHooks, look: Look): KingdomWorld;
