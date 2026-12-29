import type { Look } from "../map/growth";
export interface GateScene { progress(value: number): void; open(done: () => void): void; ajar(): void; destroy(): void }
export function createGate(host: HTMLElement, look: Pick<Look, "season" | "holiday"> & { armor?: number }): GateScene;
