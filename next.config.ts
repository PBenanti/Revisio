import type { NextConfig } from "next";

// Revisio è un sito statico (cartella out), pubblicato su Firebase Hosting.
const config: NextConfig = {
  output: "export",
  devIndicators: false,
  turbopack: { root: process.cwd() },
};

export default config;
