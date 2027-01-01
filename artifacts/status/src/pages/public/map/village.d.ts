export interface IslandSpot { x: number; y: number; z: number; r: number; from: number }
export const MODEL_IDS: readonly string[];
export const HOMES_MAX: number;
export const YARD: Readonly<Record<string, readonly [number, number, number]>>;
export const ISLANDS_MAX: number;
export const ISLAND_NAMES: readonly string[];
export const HOME_STEPS: ReadonlyArray<{ id: string; name: string; level: number }>;
export function homeStep(level: number): number;
export function islandSpots(count: number): IslandSpot[];
