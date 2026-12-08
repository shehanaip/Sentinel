"use client";

import { useEffect, useState } from "react";
import { loadUptimeRecords, UptimeRecord } from "@/lib/uptime-data";
import { useAppLanguage } from "@/components/session-provider";

type Check = UptimeRecord;

export function RecentUptime({ websiteId, limit = 5, rangeHours = 24 }: { websiteId: string; limit?: number; rangeHours?: number }) {
  const { language, t } = useAppLanguage();
  const [checks, setChecks] = useState<Check[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [loadError, setLoadError] = useState(false);
  useEffect(() => {
    let cancelled = false;
    setLoaded(false);
    setLoadError(false);
    void loadUptimeRecords(websiteId)
      .then((items) => { if (!cancelled) setChecks(items); })
      .catch(() => {
        if (!cancelled) {
          setChecks([]);
          setLoadError(true);
        }
      })
      .finally(() => { if (!cancelled) setLoaded(true); });
    return () => { cancelled = true; };
  }, [websiteId]);
  if (!loaded) return <div className="uptime-empty">{t("Loading check history...")}</div>;
  if (loadError) return <div className="uptime-empty" role="alert">{t("Could not load check history.")}</div>;
  const websiteChecks = checks.filter((check) => check.website_id === websiteId);
  if (websiteChecks.length === 0) return <div className="uptime-empty"><strong>{t("No uptime checks for this website yet")}</strong><p>{t("Run a check for this website or start the monitoring worker to see its graph.")}</p><a href="/websites">{t("Go to websites")}</a></div>;

  const now = Date.now();
  const rangeMs = rangeHours * 60 * 60 * 1000;
  const chartChecks = websiteChecks.filter((check) => new Date(check.checked_at).getTime() >= now - rangeMs).slice().reverse();
  const maxDuration = Math.max(1000, ...chartChecks.map((check) => check.duration_ms)) * 1.15;
  const points = chartChecks.map((check) => {
    const timestamp = new Date(check.checked_at).getTime();
    const x = 42 + ((timestamp - (now - rangeMs)) / rangeMs) * 680;
    const y = 174 - Math.min(check.duration_ms / maxDuration, 1) * 126;
    return { check, x, y };
  });
  const line = points.map((point) => `${point.x.toFixed(1)},${point.y.toFixed(1)}`).join(" ");
  const area = points.length ? `M ${points[0].x.toFixed(1)} 184 L ${line.replaceAll(" ", " L ")} L ${points[points.length - 1].x.toFixed(1)} 184 Z` : "";
  const locale = language === "bn" ? "bn-BD" : "en-US";
  const rangeLabel = t(rangeHours === 1 ? "Last hour" : rangeHours === 6 ? "Last 6 hours" : "Last 24 hours");
  return <div className="uptime-visual"><div className="graph-meta"><span>{t("HTTPS response time")} <small>{rangeLabel}</small></span><span className="graph-legend"><i/> {t("Up")} <i className="down-dot"/> {t("Down")}</span></div>
    {chartChecks.length === 0 ? <div className="uptime-empty graph-empty"><strong>{t(rangeHours === 1 ? "No checks in the last hour" : rangeHours === 6 ? "No checks in the last 6 hours" : "No checks in the last 24 hours")}</strong><p>{t("Choose a wider range or view the full saved history.")}</p></div> : <svg className="uptime-chart" viewBox="0 0 760 232" role="img" aria-label={`${t("HTTPS response time")} — ${rangeLabel}`}><defs><linearGradient id="uptime-area" x1="0" x2="0" y1="0" y2="1"><stop offset="0%" stopColor="var(--accent)" stopOpacity=".22"/><stop offset="100%" stopColor="var(--accent)" stopOpacity="0"/></linearGradient></defs>{[48, 90, 132, 174].map((y) => <g key={y}><line x1="42" x2="722" y1={y} y2={y} className="graph-grid-line"/><text x="4" y={y + 3} className="graph-axis-text">{Math.round(((174 - y) / 126) * maxDuration)} ms</text></g>)}<path d={area} fill="url(#uptime-area)"/><polyline points={line} className="graph-line"/>{points.map(({ check, x, y }) => <circle key={check.id} cx={x} cy={y} r={check.status === "up" ? 4 : 5} className={`graph-point ${check.status}`}><title>{`${check.domain}: ${t(check.status === "up" ? "Up" : "Down")}, ${check.duration_ms} ms, ${new Date(check.checked_at).toLocaleString(locale)}`}</title></circle>)}{[0, 1, 2, 3, 4].map((step) => { const hoursAgo = Math.round(rangeHours * (4 - step) / 4); const text = step === 4 ? t("Now") : rangeHours === 1 ? `${hoursAgo * 60}m` : `${hoursAgo}h`; return <text key={step} x={42 + (step / 4) * 680} y="215" textAnchor={step === 0 ? "start" : step === 4 ? "end" : "middle"} className="graph-axis-text">{text}</text>; })}</svg>}
    <div className="uptime-list">{websiteChecks.slice(0, limit).map((check) => <div className="uptime-row" key={check.id}><span className={`uptime-state ${check.status}`}>{t(check.status === "up" ? "UP" : "DOWN")}</span><span className="uptime-site"><strong>{check.display_name || check.domain}</strong><small>{check.domain}</small></span><span className="uptime-code">{check.http_status ?? check.error_category.replaceAll("_", " ")}</span><span className="uptime-latency">{check.duration_ms} ms</span><time dateTime={check.checked_at}>{new Date(check.checked_at).toLocaleString(locale)}</time></div>)}</div>
  </div>;
}
