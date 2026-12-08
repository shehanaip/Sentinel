import { API_URL } from "@/lib/api";

export type UptimeRecord = { id: string; website_id: string; domain: string; display_name?: string; status: "up" | "down"; http_status: number | null; duration_ms: number; error_category: string; checked_at: string };

const recordsRequests = new Map<string, { request: Promise<UptimeRecord[]>; expiresAt: number }>();

export function loadUptimeRecords(websiteId?: string): Promise<UptimeRecord[]> {
  const cacheKey = websiteId || "all";
  const cached = recordsRequests.get(cacheKey);
  if (cached && Date.now() < cached.expiresAt) return cached.request;

  const params = new URLSearchParams({ limit: "100" });
  if (websiteId) params.set("website_id", websiteId);
  const request = fetch(`${API_URL}/api/monitoring/checks/?${params}`, {
    credentials: "include",
    cache: "no-store",
  }).then(async (response) => {
    if (response.status === 401 || response.status === 403) return [];
    if (!response.ok) throw new Error("Could not load check history.");

    const records: unknown = await response.json();
    if (!Array.isArray(records)) throw new Error("The API response could not be read.");
    return records as UptimeRecord[];
  }).catch((error: unknown) => {
    recordsRequests.delete(cacheKey);
    throw error;
  });

  recordsRequests.set(cacheKey, { request, expiresAt: Date.now() + 5000 });
  return request;
}
