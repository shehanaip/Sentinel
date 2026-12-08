"use client";

import { useEffect, useState } from "react";
import { useAppLanguage } from "@/components/session-provider";

type InstallPromptEvent = Event & {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed"; platform: string }>;
};

export function InstallAppButton() {
  const { t } = useAppLanguage();
  const [installPrompt, setInstallPrompt] = useState<InstallPromptEvent | null>(null);
  const [installed, setInstalled] = useState(false);
  const [showInstructions, setShowInstructions] = useState(false);

  useEffect(() => {
    const standaloneQuery = window.matchMedia("(display-mode: standalone)");
    const isStandalone =
      standaloneQuery.matches ||
      ("standalone" in window.navigator &&
        (window.navigator as Navigator & { standalone?: boolean }).standalone === true);
    setInstalled(isStandalone);

    const handleInstallPrompt = (event: Event) => {
      event.preventDefault();
      setInstallPrompt(event as InstallPromptEvent);
    };
    const handleAppInstalled = () => {
      setInstalled(true);
      setInstallPrompt(null);
      setShowInstructions(false);
    };

    window.addEventListener("beforeinstallprompt", handleInstallPrompt);
    window.addEventListener("appinstalled", handleAppInstalled);
    return () => {
      window.removeEventListener("beforeinstallprompt", handleInstallPrompt);
      window.removeEventListener("appinstalled", handleAppInstalled);
    };
  }, []);

  async function install() {
    if (!installPrompt) {
      setShowInstructions((current) => !current);
      return;
    }

    const prompt = installPrompt;
    setInstallPrompt(null);
    try {
      await prompt.prompt();
      const choice = await prompt.userChoice;
      if (choice.outcome === "accepted") {
        setInstalled(true);
      } else {
        setShowInstructions(true);
      }
    } catch {
      setShowInstructions(true);
    }
  }

  if (installed) return null;

  return (
    <aside className="pwa-install-widget">
      <div
        className="pwa-install-help"
        id="pwa-install-help"
        role="status"
        hidden={!showInstructions}
      >
        <strong>{t("Install Sentinel from your browser")}</strong>
        <p>{t("Desktop Chrome: choose Install Sentinel from the address bar or browser menu.")}</p>
        <p>{t("Android Chrome: open the menu and choose Install app or Add to Home screen.")}</p>
        <p>{t("iPhone or iPad: use the browser Share menu and choose Add to Home Screen when available.")}</p>
        <p>{t("For installation, open Sentinel over a secure HTTPS connection.")}</p>
        <button
          type="button"
          className="pwa-install-dismiss"
          onClick={() => setShowInstructions(false)}
        >
          {t("Close")}
        </button>
      </div>
      <button
        type="button"
        className="pwa-install-trigger"
        onClick={() => void install()}
        aria-expanded={showInstructions}
        aria-controls="pwa-install-help"
      >
        <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <path d="M12 3v12m0 0 4-4m-4 4-4-4M5 17v3h14v-3" />
        </svg>
        {t("Install app")}
      </button>
    </aside>
  );
}
