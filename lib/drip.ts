import type { Paragraph } from "./document";
import type { Session } from "./planning";

// Scrittura programmata: il testo viene inviato al servizio Apps Script (cartella
// apps-script), che lo scrive a frammenti in un documento Google secondo il piano.
// Revisio lo chiama con l'API di Apps Script e l'accesso OAuth dell'utente.

export type Rhythm = { speed: number; jitter: number; typos: number; rethinks: number; words: number; sweep: boolean; steady?: boolean };
export type Stint = { start: number; end: number; from: number; to: number };
export type Status = {
  state: "none" | "active" | "done" | "stopped" | "failed";
  position: number; length: number; started: number; stint: number; stints: number;
  waitingUntil: number; counts: { writes: number; typos: number; rethinks: number; fixes?: number; revisions?: number };
  error: string; docId: string; sheetId: string; resumable?: boolean;
  version?: number; events?: number; beat?: number; stalled?: boolean;
};

// Profili di stesura: punti di partenza che i cursori possono poi modificare.
export const profiles = {
  demo: { label: "Demo dal vivo", note: "Un gesto ogni pochi secondi, senza soste: per far vedere subito qualcosa in aula.",
    rhythm: { speed: 45, jitter: 0.3, typos: 0.08, rethinks: 0.12, words: 1, sweep: true, steady: true } },
  lineare: { label: "Lineare", note: "Solo aggiunte in coda, ritmo regolare, nessun errore. Serve da confronto.",
    rhythm: { speed: 35, jitter: 0.1, typos: 0, rethinks: 0, words: 3, sweep: false, steady: true } },
  naturale: { label: "Naturale", note: "Raffiche e soste, refusi corretti, revisione a fine sessione.",
    rhythm: { speed: 35, jitter: 0.45, typos: 0.04, rethinks: 0.05, words: 1, sweep: true, steady: false } },
  tormentata: { label: "Tormentata", note: "Molti ripensamenti e riscritture, come una prima stesura difficile.",
    rhythm: { speed: 28, jitter: 0.75, typos: 0.07, rethinks: 0.25, words: 1, sweep: true, steady: false } },
} satisfies Record<string, { label: string; note: string; rhythm: Rhythm }>;
export type Profile = keyof typeof profiles;

// Versione di apps-script/Code.gs che questa app si aspetta.
export const serviceVersion = 5;

// Un evento della scrittura: [millisecondi, tipo, posizione, caratteri cancellati, testo inserito].
export type Event = [number, string, number, number, string];
export type Log = { events: Event[]; next: number; total: number; started?: number; stints: { start: number; end: number }[] };

// Applica un evento al testo scritto fin lì: così si ricostruisce il documento in ogni istante.
export function apply(text: string, event: Event) {
  return text.slice(0, event[2]) + event[4] + text.slice(event[2] + event[3]);
}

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

// Apps Script concede ai trigger un tempo di esecuzione al giorno: circa 90 minuti agli account
// personali, 6 ore a quelli Workspace. Durante una sessione il servizio lavora quasi senza sosta.
export const dailyBudget = { personal: 90, workspace: 360 };

/** Minuti di scrittura nel giorno più carico del piano. */
export function busiest(plan: Stint[]) {
  const days = new Map<string, number>();
  for (const stint of plan) {
    const day = new Date(stint.start).toDateString();
    days.set(day, (days.get(day) ?? 0) + (stint.end - stint.start) / 60_000);
  }
  return Math.round(Math.max(0, ...days.values()));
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

// Piano per riprendere una scrittura: le sessioni coprono solo il testo che resta.
export function shift(plan: Stint[], position: number): Stint[] {
  return plan.map(stint => ({ ...stint, from: stint.from + position, to: stint.to + position }));
}

// Accetta l'indirizzo di un documento Google o il suo ID.
export function documentId(input: string) {
  const value = input.trim();
  const id = value.match(/\/document\/d\/([\w-]+)/)?.[1] ?? value;
  return /^[\w-]{20,}$/.test(id) ? id : "";
}

export function call(token: string, deployment: string, name: "avvia" | "riprendi" | "ferma" | "avanti" | "stato", request?: Record<string, unknown>) {
  return run<Status>(token, deployment, name, request);
}

export function events(token: string, deployment: string, from: number) {
  return run<Log>(token, deployment, "eventi", { from });
}

async function run<T>(token: string, deployment: string, name: string, request?: Record<string, unknown>): Promise<T> {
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
