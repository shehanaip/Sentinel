"use client";

import { useEffect, useState } from "react";
import { API_URL } from "@/lib/api";
import { RecentUptime } from "@/components/recent-uptime";
import { useAppLanguage } from "@/components/session-provider";

type Website = { id: string; domain: string; display_name: string };

const periods = [
  { hours: 1, label: "Last hour" },
  { hours: 6, label: "Last 6 hours" },
  { hours: 24, label: "Last 24 hours" },
];

export function ActivityPanel() {
  const { t } = useAppLanguage();
  const [websites, setWebsites] = useState<Website[]>([]);
  const [selectedWebsiteId, setSelectedWebsiteId] = useState("");
  const [websitesLoading, setWebsitesLoading] = useState(true);
  const [websitesError, setWebsitesError] = useState("");
  const [rangeHours, setRangeHours] = useState(24);

  useEffect(() => {
    let cancelled = false;

    async function loadWebsites() {
      try {
        const response = await fetch(`${API_URL}/api/websites/`, {
          credentials: "include",
          cache: "no-store",
        });
        if (response.status === 401 || response.status === 403) {
          if (!cancelled) setWebsites([]);
          return;
        }
        if (!response.ok) throw new Error(t("Could not load your websites."));

        const result: unknown = await response.json();
        if (!Array.isArray(result)) throw new Error(t("The API response could not be read."));
        const loadedWebsites = result as Website[];
        if (!cancelled) {
          setWebsites(loadedWebsites);
          setSelectedWebsiteId((current) =>
            loadedWebsites.some((website) => website.id === current)
              ? current
              : loadedWebsites[0]?.id || "",
          );
        }
      } catch (error) {
        if (!cancelled) {
          setWebsitesError(error instanceof Error ? error.message : t("Could not load your websites."));
        }
      } finally {
        if (!cancelled) setWebsitesLoading(false);
      }
    }

    void loadWebsites();
    return () => {
      cancelled = true;
    };
  }, [t]);

  return <section className="surface-card activity-panel" id="activity">
    <div className="section-heading"><div><h2>{t("Monitoring activity")}</h2><p>{t("Uptime response time and recent checks")}</p></div>
      <div className="activity-filters">
        {!websitesLoading && websites.length > 0 && (
          <label className="period-select-wrap activity-site-select-wrap">
            <span className="visually-hidden">{t("Select website")}</span>
            <select
              className="period-select"
              value={selectedWebsiteId}
              aria-label={t("Select website")}
              onChange={(event) => setSelectedWebsiteId(event.target.value)}
            >
              {websites.map((website) => (
                <option key={website.id} value={website.id}>
                  {website.display_name && website.display_name !== website.domain
                    ? `${website.display_name} — ${website.domain}`
                    : website.domain}
                </option>
              ))}
            </select>
            <svg className="period-select-icon" viewBox="0 0 20 20" aria-hidden="true"><path d="m5.5 7.5 4.5 4.5 4.5-4.5"/></svg>
          </label>
        )}
        <label className="period-select-wrap"><span className="visually-hidden">{t("Activity time range")}</span><select className="period-select" value={rangeHours} aria-label={t("Activity time range")} onChange={(event) => setRangeHours(Number(event.target.value))}>{periods.map((period) => <option key={period.hours} value={period.hours}>{t(period.label)}</option>)}</select><svg className="period-select-icon" viewBox="0 0 20 20" aria-hidden="true"><path d="m5.5 7.5 4.5 4.5 4.5-4.5"/></svg></label>
      </div>
    </div>
    {websitesLoading ? (
      <div className="uptime-empty">{t("Loading your websites...")}</div>
    ) : websitesError ? (
      <div className="uptime-empty" role="alert">{websitesError}</div>
    ) : websites.length === 0 ? (
      <div className="uptime-empty">
        <strong>{t("No websites to show")}</strong>
        <p>{t("Add a website to view its monitoring activity.")}</p>
        <a href="/websites">{t("Go to websites")}</a>
      </div>
    ) : selectedWebsiteId ? (
      <>
        <RecentUptime key={selectedWebsiteId} websiteId={selectedWebsiteId} limit={5} rangeHours={rangeHours}/>
        <a className="history-more" href="/history">{t("View full check history")}</a>
      </>
    ) : null}
  </section>;
}
