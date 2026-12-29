import type { Metadata } from "next";
import "@fontsource-variable/dm-sans";
import "@fontsource-variable/source-serif-4";
import "./globals.css";

export const metadata: Metadata = {
  title: "Revisio · Editor",
  description: "Rivedi i tuoi testi, confronta le versioni ed esporta in Google Docs.",
};

export default function Layout({ children }: { children: React.ReactNode }) {
  return <html lang="it"><body>{children}</body></html>;
}
