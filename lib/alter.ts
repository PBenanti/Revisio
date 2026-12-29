import type { Stint } from "./drip";

// Alterazioni della stesura: un modello (Claude o Gemini) indica i punti in cui una prima
// stesura plausibile sarebbe stata diversa dal testo finale. Il servizio scrive prima la bozza
// e poi la corregge, subito oppure nella revisione di fine sessione.
// La chiamata parte dal browser con la chiave dell'utente: il testo viene inviato al fornitore scelto.

export type Provider = "none" | "claude" | "gemini";
export type Model = { provider: Provider; key: string; model: string };
export type Proposal = { final?: unknown; draft?: unknown; when?: unknown };
export type Edit = { at: number; len: number; draft: string; sweep: boolean };

export const defaults = { claude: "claude-sonnet-5-6", gemini: "gemini-helium" };
const unsupported = /[\u0000-\u0008\u000c-\u001f\ue000-\uf8ff]/;

// Circa un'alterazione ogni 70 parole.
export function quota(text: string) {
  const words = text.match(/\S+/g)?.length ?? 0;
  return Math.min(80, Math.max(2, Math.round(words / 70)));
}

export function instructions(text: string, count: number) {
  return `Questo è il testo finale di un autore. Per una dimostrazione didattica sulla cronologia delle versioni devo ricostruire una prima stesura plausibile.

Indica ${count} punti, distribuiti lungo tutto il testo, in cui l'autore avrebbe potuto scrivere di getto qualcosa di diverso da ciò che poi ha lasciato. Per ogni punto restituisci:
- "final": una sottostringa ESATTA del testo, da 1 a 6 parole intere, copiata carattere per carattere, senza a capo;
- "draft": ciò che l'autore avrebbe scritto in prima battuta al suo posto, nella stessa lingua: un sinonimo meno preciso, una ripetizione, un accordo o un tempo verbale sbagliato, una costruzione più goffa. Deve inserirsi nella frase al posto di "final";
- "when": "inline" se l'autore se ne accorge e corregge subito, "sweep" se lo corregge solo rileggendo a fine sessione. Usa "sweep" per circa metà dei punti.

Non proporre due punti che si sovrappongono. Rispondi soltanto con JSON, in questa forma: {"edits":[{"final":"…","draft":"…","when":"inline"}]}

TESTO:
${text}`;
}

export async function propose(settings: Model, text: string, count: number): Promise<Proposal[]> {
  const prompt = instructions(text, count);
  const model = settings.model.trim() || defaults[settings.provider as "claude" | "gemini"];
  const claude = settings.provider === "claude";
  let response: Response;
  try {
    response = claude ? await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: {
        "x-api-key": settings.key.trim(),
        "anthropic-version": "2023-06-01",
        "anthropic-dangerous-direct-browser-access": "true",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ model, max_tokens: 8000, messages: [{ role: "user", content: prompt }] }),
      signal: AbortSignal.timeout(120_000),
    }) : await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`, {
      method: "POST",
      headers: { "x-goog-api-key": settings.key.trim(), "Content-Type": "application/json" },
      body: JSON.stringify({ contents: [{ parts: [{ text: prompt }] }], generationConfig: { responseMimeType: "application/json" } }),
      signal: AbortSignal.timeout(120_000),
    });
  } catch {
    throw new Error(`${claude ? "Claude" : "Gemini"} non è raggiungibile. Controlla la connessione.`);
  }
  const result = await response.json().catch(() => undefined);
  if (!response.ok) {
    throw new Error(`${claude ? "Claude" : "Gemini"}: ${result?.error?.message ?? `errore ${response.status}`}. Controlla chiave e modello.`);
  }
  const blocks: { text?: string }[] = claude ? result?.content ?? [] : result?.candidates?.[0]?.content?.parts ?? [];
  const answer = blocks.map(block => block.text ?? "").join("");
  try {
    const edits = JSON.parse(answer.slice(answer.indexOf("{"), answer.lastIndexOf("}") + 1)).edits;
    if (Array.isArray(edits)) return edits;
  } catch {}
  throw new Error("Il modello non ha restituito alterazioni leggibili. Riprova.");
}

// Colloca le proposte nel testo e scarta quelle che non reggono: testo non trovato, parole
// spezzate, sovrapposizioni, passi a cavallo di due sessioni.
export function locate(text: string, proposals: Proposal[], stints: Stint[]): Edit[] {
  const edits: Edit[] = [];
  for (const proposal of proposals) {
    if (typeof proposal?.final !== "string" || typeof proposal.draft !== "string") continue;
    const final = proposal.final.trim();
    const draft = proposal.draft.trim();
    if (!final || !draft || final === draft || final.length > 120 || draft.length > 120) continue;
    if (/\n/.test(final + draft) || unsupported.test(draft)) continue;
    for (let at = text.indexOf(final); at >= 0; at = text.indexOf(final, at + 1)) {
      const end = at + final.length;
      const whole = (!at || /[\s(«“"'’]/.test(text[at - 1])) && (end === text.length || /[\s.,;:!?)»”"]/.test(text[end]));
      const free = edits.every(edit => end <= edit.at || edit.at + edit.len <= at);
      if (whole && free && stints.some(stint => stint.from <= at && end <= stint.to)) {
        edits.push({ at, len: final.length, draft, sweep: proposal.when === "sweep" });
        break;
      }
    }
  }
  return edits.sort((a, b) => a.at - b.at);
}
