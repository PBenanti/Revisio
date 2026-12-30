import type { Rhythm } from "./drip";
import type { Plan, Settings } from "./planning";

export type Paragraph = { text: string; gap: string; reviewed: boolean };
export type Version = { title: string; text: string; at: number };
export type Content = { title: string; paragraphs: Paragraph[] };
export type Draft = Content & {
  id: string;
  versions: Version[];
  updated: number;
  plan?: Plan;
  google?: { id: string; revision: string; length: number };
  drip?: {
    rhythm: Rhythm; log: boolean; target?: string; started?: number; docId?: string; sheetId?: string;
    // scelte del percorso guidato e ultimo stato noto della scrittura
    profile?: string; targetName?: string; folderId?: string; folderName?: string; times?: Settings; immediate?: boolean; provider?: "none" | "claude" | "gemini";
    state?: "none" | "active" | "done" | "stopped" | "failed";
  };
};

export const limit = 600_000;       // caratteri: come il servizio di scrittura
export const paragraphLimit = 3000;

export function splitText(input: string): Paragraph[] {
  const parts = input.replace(/\r\n?/g, "\n").split(/(\n+)/);
  const result: Paragraph[] = [];
  for (let i = 0; i < parts.length; i += 2) {
    result.push({ text: parts[i], gap: parts[i + 1] ?? "", reviewed: false });
  }
  return result;
}

export function plainText(doc: Content) {
  return doc.paragraphs.map(p => p.text + p.gap).join("");
}

export function replaceParagraph(doc: Content, index: number, input: string): Content {
  const paragraphs = doc.paragraphs.slice();
  const replacement = splitText(input);
  replacement[replacement.length - 1].gap = paragraphs[index].gap;
  paragraphs.splice(index, 1, ...replacement);
  return { title: doc.title, paragraphs };
}

export function snapshot(doc: Draft): Draft {
  const text = plainText(doc);
  const last = doc.versions[0];
  if (last?.title === doc.title && last.text === text) return doc;
  const version = { title: doc.title, text, at: doc.updated };
  return { ...doc, versions: [version, ...doc.versions].slice(0, 100) };
}

export function newDraft(title: string, text: string): Draft {
  return snapshot({
    title: title.trim() || "Senza titolo",
    paragraphs: splitText(text),
    id: crypto.randomUUID(),
    versions: [],
    updated: Date.now(),
  });
}

export function sample(): Draft {
  // Id fisso: con la sincronizzazione l’esempio non si moltiplica a ogni nuovo dispositivo.
  return { ...newDraft("L’arte di rallentare", `Viviamo in un mondo che ci chiede di essere sempre più veloci. Rispondiamo ai messaggi mentre camminiamo, ascoltiamo podcast mentre cuciniamo e pianifichiamo la giornata di domani prima ancora che finisca quella di oggi.

Eppure, c’è qualcosa di prezioso che rischiamo di perdere in questa corsa continua: la capacità di prestare attenzione a ciò che abbiamo davanti.

Rallentare non significa fare meno. Significa scegliere con più cura a cosa dedicare il nostro tempo. È un gesto semplice, ma richiede una certa dose di coraggio.

La prima volta che ho provato a cambiare ritmo, ho iniziato dalla colazione. Per dieci minuti ho lasciato il telefono in un’altra stanza. Dalla finestra ho visto il panettiere alzare la serranda e due bambini rincorrersi sul marciapiede.

Con il tempo, quelle piccole pause sono diventate parte della mia giornata. Ho riscoperto il piacere di leggere qualche pagina senza interruzioni, di fare una passeggiata senza una meta precisa e di ascoltare una persona senza preparare già la risposta.

Forse è proprio da qui che possiamo cominciare: da un momento qualunque, vissuto fino in fondo.`), id: "esempio" };
}
