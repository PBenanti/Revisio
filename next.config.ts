import type { NextConfig } from "next";

// La pubblicazione su GitHub Pages (variabile PAGES) genera un sito statico nella cartella out,
// servito sotto il percorso del repository; in locale nulla cambia.
const config: NextConfig = {
  ...(process.env.PAGES ? { output: "export" as const, basePath: process.env.NEXT_PUBLIC_BASE_PATH || undefined } : {}),
  devIndicators: false,
  turbopack: { root: process.cwd() },
};

export default config;
