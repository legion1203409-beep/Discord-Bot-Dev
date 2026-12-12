import { useCallback, useEffect, useState } from "react";
import { API_BASE } from "../../lib/public-constants";

export type StaffStatus = "online" | "idle" | "dnd" | "offline" | "unknown";
export interface PublicStaffMember { name: string; avatarUrl: string | null; status: StaffStatus; role: string; line: string; detail: string }
export interface PublicStaffCategory { name: string; icon: string; color: string; online: number; members: PublicStaffMember[] }
export type PublicStaffResponse =
  | { visible: false }
  | {
      visible: true;
      title: string;
      availability: string;
      totals: { online: number; idle: number; dnd: number; offline: number; unknown: number; present: number; all: number };
      categories: PublicStaffCategory[];
      updatedAt: string;
    };

/** Staff-ul serverului și statusul lui; se reîmprospătează la 30 de secunde. */
export function useStaff() {
  const [data, setData] = useState<PublicStaffResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(async () => {
    try {
      const response = await fetch(`${API_BASE}/api/discord/staff`);
      if (!response.ok) throw new Error("Lista staff-ului nu este disponibilă momentan.");
      setData(await response.json() as PublicStaffResponse);
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Lista staff-ului nu este disponibilă momentan.");
    }
  }, []);
  useEffect(() => {
    void load();
    const id = window.setInterval(() => void load(), 30_000);
    return () => window.clearInterval(id);
  }, [load]);
  return { data, error, retry: load };
}
