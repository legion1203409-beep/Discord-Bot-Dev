/** Mesajele pe care le șterge botul la curățenia jocurilor: jurnalul și garda nu le iau drept ștergeri suspecte. */
const own = new Map<string, number>();
export function noteOwnDeletes(ids: Iterable<string>): void {
  const now = Date.now();
  for (const [id, at] of own) if (now - at > 10 * 60_000) own.delete(id);
  for (const id of ids) own.set(id, now);
}
export const isOwnDelete = (id: string) => own.has(id);
