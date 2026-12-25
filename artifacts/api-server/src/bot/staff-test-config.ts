/** Testul de staff din tichetul de aplicare: setările și situațiile de bază. */
export interface StaffTestConfig {
  enabled: boolean;
  /** Câte situații primește un candidat, alese la întâmplare. */
  count: number;
  scenarios: string[];
}

export const STAFF_TEST_LIMITS = { minCount: 3, maxCount: 8, maxScenarios: 30, scenarioLength: 400 } as const;

export const DEFAULT_STAFF_TEST: StaffTestConfig = {
  enabled: true,
  count: 5,
  scenarios: [
    "Doi membri se ceartă pe #general și încep să se jignească. Ceilalți se bagă și ei. Ce faci, pas cu pas?",
    "Un prieten bun de-al tău încalcă regulile: face spam și jignește pe cineva. Îți scrie în privat să închizi ochii. Ce faci?",
    "Un membru îți trimite în privat o captură și zice că altcineva l-a amenințat. Persoana acuzată spune că poza e falsă. Cum procedezi?",
    "Cineva postează pe chat un link cu „Nitro gratis”. Doi membri au apucat să dea click. Ce faci întâi și ce faci după?",
    "Un coleg din staff dă mute cuiva fără motiv, doar pentru că s-a supărat pe el. Membrul îți cere ajutorul. Ce faci?",
    "Un membru scrie pe chat că se simte foarte rău și că nu mai are chef de nimic. Cum reacționezi?",
    "Un membru contestă un warn dat de tine și spune că ai greșit. Recitești și vezi că are dreptate. Ce faci?",
    "Intră pe server 15 conturi noi în două minute și încep toate să scrie același mesaj. Ești singurul din staff online. Ce faci?",
    "Cineva publică pe chat numele real și adresa altui membru. Ce faci?",
    "Un membru vechi și iubit de toată lumea face glume care îi deranjează pe cei noi. Când îi spui, zice că „așa e el”. Ce faci?",
    "Pe voice, cineva țipă și pune muzică tare ca să-i deranjeze pe ceilalți. După ce îl rogi să se oprească, râde de tine. Ce faci?",
    "Ai un tichet deschis de un membru nervos, care te jignește din primul mesaj, dar problema lui e reală. Cum răspunzi?",
  ],
};

export function normalizeStaffTest(value: unknown): StaffTestConfig {
  const raw = value && typeof value === "object" ? value as Partial<StaffTestConfig> : {};
  const scenarios = Array.isArray(raw.scenarios)
    ? [...new Set(raw.scenarios.filter((item): item is string => typeof item === "string")
      .map((item) => item.trim().slice(0, STAFF_TEST_LIMITS.scenarioLength)).filter(Boolean))].slice(0, STAFF_TEST_LIMITS.maxScenarios)
    : [];
  return {
    enabled: raw.enabled !== false,
    count: typeof raw.count === "number" && Number.isInteger(raw.count) && raw.count >= STAFF_TEST_LIMITS.minCount && raw.count <= STAFF_TEST_LIMITS.maxCount
      ? raw.count : DEFAULT_STAFF_TEST.count,
    scenarios: scenarios.length ? scenarios : DEFAULT_STAFF_TEST.scenarios,
  };
}
