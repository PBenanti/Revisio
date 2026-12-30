// Google Drive dal browser: sfogliare le cartelle, crearne, e rinominare, spostare o cestinare i file.
// Serve l'accesso completo a Drive: con i permessi ridotti l'app potrebbe toccare solo ciò che ha creato.
export const driveScope = "https://www.googleapis.com/auth/drive";

export const kinds = {
  folder: "application/vnd.google-apps.folder",
  document: "application/vnd.google-apps.document",
  sheet: "application/vnd.google-apps.spreadsheet",
};
export type Item = { id: string; name: string; mimeType: string; modifiedTime: string; parents?: string[] };
export type Folder = { id: string; name: string };
export const root: Folder = { id: "root", name: "Il mio Drive" };

const quote = (value: string) => value.replace(/[\\']/g, "\\$&");

/** La ricerca per titolo attraversa tutto Drive; senza ricerca si elenca il contenuto della cartella. */
export function query(folder: string, search: string) {
  const types = Object.values(kinds).map(kind => `mimeType = '${kind}'`).join(" or ");
  const where = search.trim() ? `name contains '${quote(search.trim())}'` : `'${quote(folder)}' in parents`;
  return `${where} and trashed = false and (${types})`;
}

async function request<T>(token: string, path: string, init?: RequestInit): Promise<T> {
  let response: Response;
  try {
    response = await fetch(`https://www.googleapis.com/drive/v3/${path}`, {
      ...init, headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" }, signal: AbortSignal.timeout(30_000),
    });
  } catch {
    throw new Error("Google Drive non è raggiungibile. Controlla la connessione.");
  }
  if (response.status === 401) throw new Error("Sessione scaduta. Ricollega Google.");
  if (response.status === 403) throw new Error("Google Drive ha rifiutato la richiesta. Ricollega Google da Impostazioni per concedere l’accesso a Drive, e controlla che l’API di Google Drive sia attiva nel progetto (README). Puoi sempre incollare l’indirizzo del documento.");
  if (response.status === 404) throw new Error("Il file o la cartella non esiste più.");
  if (!response.ok) throw new Error(`Google Drive: errore ${response.status}.`);
  return response.json();
}

const fields = "id,name,mimeType,modifiedTime,parents";

export async function list(token: string, folder: string, search = ""): Promise<Item[]> {
  const params = new URLSearchParams({ q: query(folder, search), orderBy: search.trim() ? "folder,modifiedTime desc" : "folder,name", pageSize: "100", fields: `files(${fields})` });
  return (await request<{ files?: Item[] }>(token, `files?${params}`)).files ?? [];
}

function create(token: string, parent: string, name: string, mimeType: string) {
  return request<Item>(token, `files?fields=${fields}`, { method: "POST", body: JSON.stringify({ name: name.trim(), mimeType, parents: [parent] }) });
}
export const createFolder = (token: string, parent: string, name: string) => create(token, parent, name, kinds.folder);
/** Un documento Google vuoto nella cartella scelta: il servizio di scrittura lo riceve come documento esistente. */
export const createDocument = (token: string, parent: string, name: string) => create(token, parent, name, kinds.document);

const patch = (token: string, id: string, params: string, body: object) =>
  request<Item>(token, `files/${encodeURIComponent(id)}?fields=${fields}${params}`, { method: "PATCH", body: JSON.stringify(body) });

export const rename = (token: string, id: string, name: string) => patch(token, id, "", { name: name.trim() });
/** Nel cestino di Drive, da cui si può ripristinare per trenta giorni: nulla viene eliminato in modo definitivo. */
export const trash = (token: string, id: string) => patch(token, id, "", { trashed: true });

export async function move(token: string, id: string, to: string) {
  const { parents = [] } = await request<Item>(token, `files/${encodeURIComponent(id)}?fields=parents`);
  const params = new URLSearchParams({ addParents: to });
  if (parents.length) params.set("removeParents", parents.join(","));
  return patch(token, id, `&${params}`, {});
}

export const link = (item: Item) => item.mimeType === kinds.folder ? `https://drive.google.com/drive/folders/${item.id}`
  : `https://docs.google.com/${item.mimeType === kinds.sheet ? "spreadsheets" : "document"}/d/${item.id}/edit`;
