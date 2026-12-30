import type { Provider } from "./alter";

// Impostazioni dell'app, conservate in questo browser: non vengono sincronizzate.
export type Theme = "light" | "dark" | "system";
export type Models = { provider: Provider; keys: { claude: string; gemini: string }; models: { claude: string; gemini: string } };
export const noModels: Models = { provider: "none", keys: { claude: "", gemini: "" }, models: { claude: "", gemini: "" } };

const keys = { deployment: "revisio-service", models: "revisio-model", theme: "revisio-theme" };

function read(key: string) {
  try { return localStorage.getItem(key); } catch { return null; }
}
function write(key: string, value: string) {
  try { localStorage.setItem(key, value); } catch {}
}

export const readDeployment = () => read(keys.deployment) ?? "";
export const writeDeployment = (value: string) => write(keys.deployment, value);

export function readModels(): Models {
  try {
    const saved = JSON.parse(read(keys.models) ?? "null");
    if (saved) return { provider: saved.provider ?? "none", keys: { ...noModels.keys, ...saved.keys }, models: { ...noModels.models, ...saved.models } };
  } catch {}
  return noModels;
}
export const writeModels = (value: Models) => write(keys.models, JSON.stringify(value));

export function readTheme(): Theme {
  const saved = read(keys.theme);
  return saved === "dark" || saved === "light" ? saved : "system";
}
export const writeTheme = (value: Theme) => write(keys.theme, value);
