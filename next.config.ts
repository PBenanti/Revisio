import { writeFileSync } from "node:fs";
import { join } from "node:path";
import type { NextConfig } from "next";

// Identificativo della build: è incorporato nell’app e pubblicato in /version.json, così l’app
// aperta può confrontarsi con quella online. La variabile lo tiene uguale in tutti i processi.
const build = process.env.REVISIO_BUILD ??= new Date().toISOString();
writeFileSync(join(process.cwd(), "public", "version.json"), JSON.stringify({ build }));

// Revisio è un sito statico (cartella out), pubblicato su Firebase Hosting.
const config: NextConfig = {
  output: "export",
  env: { NEXT_PUBLIC_BUILD: build },
  devIndicators: false,
  turbopack: { root: process.cwd() },
};

export default config;
