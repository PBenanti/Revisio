import type { Draft } from "./document";

// Copia di un documento in Firestore: tutto tranne la cronologia, che resta sul dispositivo.
export type Remote = Omit<Draft, "versions">;
export const sampleId = "esempio";

export function remote(draft: Draft): Remote {
  const { versions: _, ...rest } = draft;
  // Firestore rifiuta i campi undefined.
  return JSON.parse(JSON.stringify(rest));
}

// Vince la modifica più recente. Restituisce l'elenco aggiornato (il documento aperto resta
// il primo), i documenti cambiati da salvare in locale e quelli da inviare al cloud.
export function merge(local: Draft[], cloud: Remote[]) {
  const byId = new Map(cloud.map(item => [item.id, item]));
  const changed: Draft[] = [];
  const drafts = local.map(draft => {
    const copy = byId.get(draft.id);
    if (!copy || copy.updated <= draft.updated) return draft;
    const next: Draft = { ...copy, versions: draft.versions };
    changed.push(next);
    return next;
  });
  const known = new Set(local.map(draft => draft.id));
  const added = cloud.filter(item => !known.has(item.id)).sort((a, b) => b.updated - a.updated)
    .map(item => ({ ...item, versions: [{ title: item.title, text: item.paragraphs.map(p => p.text + p.gap).join(""), at: item.updated }] }));
  changed.push(...added);
  const upload = local.filter(draft => {
    const copy = byId.get(draft.id);
    // Il testo di esempio non modificato non va copiato su ogni dispositivo.
    if (draft.id === sampleId && draft.versions.length <= 1) return false;
    return !copy || copy.updated < draft.updated;
  });
  return { drafts: [...drafts, ...added], changed, upload };
}
