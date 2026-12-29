import type { Metadata, Viewport } from "next";
import "@fontsource-variable/dm-sans";
import "@fontsource-variable/source-serif-4";
import "./globals.css";
import Install from "./install";

export const metadata: Metadata = {
  title: "Revisio · Editor",
  description: "Rivedi i tuoi testi, confronta le versioni ed esporta in Google Docs.",
  applicationName: "Revisio",
  appleWebApp: { capable: true, title: "Revisio", statusBarStyle: "default" },
};

export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#f3f5f8" },
    { media: "(prefers-color-scheme: dark)", color: "#12161c" },
  ],
};

export default function Layout({ children }: { children: React.ReactNode }) {
  return <html lang="it"><body>{children}<Install /></body></html>;
}
