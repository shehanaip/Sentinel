import type { Metadata } from "next";
import "bootstrap/dist/css/bootstrap.min.css";
import "./globals.css";
import { ThemeProvider } from "@/components/theme-provider";
import { SessionProvider } from "@/components/session-provider";
import { InstallAppButton } from "@/components/install-app-button";

const themeInitScript = `try { var t = localStorage.getItem("sentinel-theme"); var a = localStorage.getItem("sentinel-accent"); document.documentElement.dataset.theme = t === "dark" ? "dark" : "light"; document.documentElement.dataset.accent = ["emerald", "blue", "violet", "rose"].includes(a) ? a : "emerald"; } catch (_) {}`;

export const metadata: Metadata = {
  title: "Sentinel | Website monitoring",
  description: "A clear view of your website monitoring status.",
  manifest: "/manifest.webmanifest",
  icons: {
    icon: "/icons/sentinel.svg",
    apple: "/icons/apple-touch-icon.png",
  },
  appleWebApp: {
    capable: true,
    statusBarStyle: "default",
    title: "Sentinel",
  },
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="en" suppressHydrationWarning><head><meta name="theme-color" content="#122b3a"/><script dangerouslySetInnerHTML={{ __html: themeInitScript }}/></head><body><ThemeProvider><SessionProvider>{children}<InstallAppButton /></SessionProvider></ThemeProvider></body></html>;
}
