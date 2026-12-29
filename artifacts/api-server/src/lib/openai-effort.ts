/**
 * Cât „gândește” modelul. „minimal” e doar la primele gpt-5; de la gpt-5.1 cel mai mic e „none”.
 * O valoare pe care modelul nu o știe strică toată cererea, deci se alege aici, după model.
 */
export type Effort = "none" | "minimal" | "low" | "medium" | "high";

export function effortFor(model: string, wanted: Effort): { reasoning_effort?: Effort } {
  if (!/^gpt-5/.test(model)) return {};
  const newer = /^gpt-5\.\d/.test(model);
  if (wanted === "minimal" && newer) return { reasoning_effort: "none" };
  if (wanted === "none" && !newer) return { reasoning_effort: "minimal" };
  return { reasoning_effort: wanted };
}

export const lowestEffort = (model: string) => effortFor(model, "minimal");
