import type { Paragraph } from "./document";
import type { Session } from "./planning";

// Scrittura programmata: il testo viene inviato al servizio Apps Script (cartella
// apps-script), che lo scrive a frammenti in un documento Google secondo il piano.
// Revisio lo chiama con l'API di Apps Script e l'accesso OAuth dell'utente.

export type Rhythm = { speed: number; jitter: number; typos: number; rethinks: number; words: number; sweep: boolean };
export type Stint = { start: number; end: number; from: number; to: number };
export type Status = {
  state: "none" | "active" | "done" | "stopped" | "failed";
  position: number; length: number; started: number; stint: number; stints: number;
  waitingUntil: number; counts: { writes: number; typos: number; rethinks: number; fixes?: number; revisions?: number };
  error: string; docId: string; sheetId: string;
};

export const rhythmDefaults: Rhythm = { speed: 35, jitter: 0.45, typos: 0.04, rethinks: 0.05, words: 1, sweep: true };
export const plausible = 70; // parole al minuto oltre le quali una stesura non è credibile
export const grace = 5 * 60_000; // ritardo ammesso sull'inizio del piano

// Ogni sessione scrive i propri paragrafi e gli stacchi che li seguono, in unità UTF-16.
export function stints(sessions: Session[], paragraphs: Paragraph[]): Stint[] {
  const offsets = [0];
  for (const p of paragraphs) offsets.push(offsets.at(-1)! + p.text.length + p.gap.length);
  return sessions.map((session, i) => ({
    start: session.start,
    end: session.end,
    from: i ? offsets[session.indices[0]] : 0,
    to: i + 1 < sessions.length ? offsets[sessions[i + 1].indices[0]] : offsets.at(-1)!,
  }));
}

// Parole al minuto necessarie per chiudere il blocco nella sessione (5,5 caratteri per parola).
export function pace(stint: Stint) {
  return (stint.to - stint.from) / 5.5 / ((stint.end - stint.start) / 60_000);
}

// Lo script usa questi permessi: il token deve comprenderli tutti perché scripts.run lo accetti.
export const serviceScope = [
  "https://www.googleapis.com/auth/documents",
  "https://www.googleapis.com/auth/spreadsheets",
  "https://www.googleapis.com/auth/script.scriptapp",
].join(" ");

// Accetta l'ID del deployment o l'URL dell'eseguibile API mostrato da Apps Script.
export function deploymentId(input: string) {
  const value = input.trim();
  const id = value.match(/\/scripts\/([\w-]+):run/)?.[1] ?? value;
  return /^[\w-]{20,}$/.test(id) ? id : "";
}

// Accetta l'indirizzo di un documento Google o il suo ID.
export function documentId(input: string) {
  const value = input.trim();
  const id = value.match(/\/document\/d\/([\w-]+)/)?.[1] ?? value;
  return /^[\w-]{20,}$/.test(id) ? id : "";
}

export async function call(token: string, deployment: string, name: "avvia" | "ferma" | "stato", request?: Record<string, unknown>): Promise<Status> {
  let response: Response;
  try {
    response = await fetch(`https://script.googleapis.com/v1/scripts/${encodeURIComponent(deploymentId(deployment))}:run`, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify({ function: name, parameters: request ? [request] : [] }),
      signal: AbortSignal.timeout(90_000),
    });
  } catch {
    throw new Error("Servizio non raggiungibile. Controlla la connessione.");
  }
  if (response.status === 401) throw new Error("Sessione scaduta. Ricollega Google.");
  if (response.status === 403) throw new Error("Accesso negato. Verifica che l’API di Apps Script sia attiva e che script e client OAuth usino lo stesso progetto Google Cloud.");
  if (response.status === 404) throw new Error("Eseguibile API non trovato. Controlla l’ID del deployment.");
  const result = await response.json().catch(() => undefined);
  const failure = result?.error?.details?.[0]?.errorMessage ?? result?.error?.message;
  if (failure) throw new Error(String(failure).replace(/^Error: /, ""));
  if (!response.ok || !result?.response?.result) throw new Error(`Apps Script: errore ${response.status}.`);
  return result.response.result;
}
