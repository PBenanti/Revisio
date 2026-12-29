import type { Paragraph } from "./document";
import type { Session } from "./planning";

// Scrittura programmata: il testo viene inviato al servizio Apps Script (cartella
// apps-script), che lo scrive a frammenti in un documento Google secondo il piano.

export type Rhythm = { speed: number; jitter: number; typos: number; rethinks: number };
export type Stint = { start: number; end: number; from: number; to: number };
export type Service = { url: string; key: string };
export type Status = {
  state: "none" | "active" | "done" | "stopped" | "failed";
  position: number; length: number; started: number; stint: number; stints: number;
  waitingUntil: number; counts: { writes: number; typos: number; rethinks: number };
  error: string; docId: string; sheetId: string;
};

export const rhythmDefaults: Rhythm = { speed: 35, jitter: 0.45, typos: 0.04, rethinks: 0.05 };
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

export function validService(service: Service) {
  return /^https:\/\/script\.google\.com\/macros\/s\/[\w-]+\/exec$/.test(service.url.trim()) && service.key.trim().length >= 32;
}

export async function call(service: Service, request: Record<string, unknown>): Promise<Status> {
  let response: Response;
  try {
    // text/plain evita il preflight CORS, che le web app di Apps Script non gestiscono.
    response = await fetch(service.url.trim(), {
      method: "POST",
      headers: { "Content-Type": "text/plain;charset=utf-8" },
      body: JSON.stringify({ ...request, key: service.key.trim() }),
      redirect: "follow",
      signal: AbortSignal.timeout(90_000),
    });
  } catch {
    throw new Error("Servizio non raggiungibile. Controlla l’indirizzo e la connessione.");
  }
  let result: Status & { error?: string };
  try {
    result = await response.json();
  } catch {
    throw new Error("Risposta non valida. Verifica che la web app sia pubblicata con accesso «Chiunque».");
  }
  if (result.error) throw new Error(result.error);
  return result;
}
