import type { NextConfig } from "next";

// Revisio è un sito statico (cartella out), pubblicato su Firebase Hosting.
const config: NextConfig = {
  output: "export",
  // Data della build, mostrata nell’app per capire quale versione è in uso.
  env: { NEXT_PUBLIC_BUILD: new Date().toISOString() },
  devIndicators: false,
  turbopack: { root: process.cwd() },
};

export default config;
