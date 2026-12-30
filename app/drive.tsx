"use client";

import { useEffect, useRef, useState } from "react";
import { ChevronRight, ExternalLink, FileText, Folder as FolderIcon, FolderInput, FolderPlus, MoreHorizontal, Pencil, Table, Trash2 } from "lucide-react";
import { createFolder, kinds, link, list, move, rename, root, trash, type Folder, type Item } from "../lib/drive";
import "./drive.css";

const day = new Intl.DateTimeFormat("it-IT", { day: "numeric", month: "short", year: "numeric" });

type DriveProps = {
  token: string;
  login: () => Promise<string | undefined>;
  /** Con `choose` i documenti si possono scegliere come destinazione; senza, si sceglie solo la cartella. */
  choose: boolean;
  picked: string;
  folder: Folder;
  onFolder: (folder: Folder) => void;
  onPick: (item: Item) => void;
  /** Un file rinominato, spostato o cestinato: chi usa il selettore aggiorna la propria scelta. */
  onChange: (item: Item, gone: boolean) => void;
};

export default function Drive({ token, login, choose, picked, folder, onFolder, onPick, onChange }: DriveProps) {
  const [path, setPath] = useState<Folder[]>(() => folder.id === root.id ? [root] : [root, folder]);
  const [search, setSearch] = useState("");
  const [items, setItems] = useState<Item[]>();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [open, setOpen] = useState("");                    // riga con le azioni aperte
  const [editing, setEditing] = useState<{ id: string; name: string }>();
  const [removing, setRemoving] = useState("");
  const [moving, setMoving] = useState<Item>();
  const [naming, setNaming] = useState<string>();          // nome della cartella nuova
  const request = useRef(0);
  const here = path[path.length - 1];

  async function load(access = token) {
    if (!access) return;
    const turn = ++request.current;
    setError(""); setItems(undefined);
    try {
      const found = await list(access, here.id, search);
      if (turn === request.current) setItems(found);
    } catch (e) {
      if (turn === request.current) setError((e as Error).message);
    }
  }
  useEffect(() => {
    const timer = window.setTimeout(() => void load(), search ? 300 : 0);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token, here.id, search]);

  function enter(next: Folder[]) {
    setPath(next); setSearch(""); setOpen(""); setEditing(undefined); setRemoving(""); setNaming(undefined);
    onFolder(next[next.length - 1]);
  }

  async function run(work: () => Promise<void>) {
    setBusy(true); setError("");
    try { await work(); await load(); } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  }

  const addFolder = () => run(async () => {
    if (!naming?.trim()) return;
    await createFolder(token, here.id, naming);
    setNaming(undefined);
  });
  const saveName = (item: Item) => run(async () => {
    if (!editing?.name.trim() || editing.name.trim() === item.name) { setEditing(undefined); return; }
    onChange(await rename(token, item.id, editing.name), false);
    setEditing(undefined); setOpen("");
  });
  const remove = (item: Item) => run(async () => {
    await trash(token, item.id);
    onChange(item, true);
    setRemoving(""); setOpen("");
  });
  const drop = () => run(async () => {
    if (!moving) return;
    onChange(await move(token, moving.id, here.id), false);
    setMoving(undefined);
  });

  if (!token) return <div className="drive"><p className="drive-empty">Per vedere le cartelle e i documenti serve il collegamento a Google.</p>
    <div><button className="secondary" onClick={() => void login()}>Collega Google</button></div></div>;

  // Una cartella non si sposta dentro sé stessa, né un file dove si trova già.
  const blocked = moving && (path.some(step => step.id === moving.id) || moving.parents?.includes(here.id) || Boolean(search));

  return <div className="drive">
    <div className="drive-top">
      <nav className="crumbs" aria-label="Percorso">
        {path.map((step, index) => <span key={step.id}>
          {index > 0 && <ChevronRight size={14} aria-hidden />}
          {index < path.length - 1 || search ? <button className="link" onClick={() => enter(path.slice(0, index + 1))}>{step.name}</button> : <strong aria-current="location">{step.name}</strong>}
        </span>)}
      </nav>
      <button className="secondary small" disabled={busy || Boolean(search)} onClick={() => setNaming(naming === undefined ? "" : undefined)}><FolderPlus size={16} />Nuova cartella</button>
    </div>

    {moving && <div className="drive-move" role="status">
      <span>Sposta «{moving.name}»: apri la cartella di destinazione.</span>
      <span><button className="primary small" disabled={busy || Boolean(blocked)} onClick={drop}>Sposta qui</button>
        <button className="link" onClick={() => setMoving(undefined)}>Annulla</button></span>
    </div>}

    {naming !== undefined && <form className="drive-line" onSubmit={e => { e.preventDefault(); void addFolder(); }}>
      <input autoFocus aria-label="Nome della nuova cartella" placeholder="Nome della cartella" value={naming} maxLength={120} onChange={e => setNaming(e.target.value)} />
      <button className="primary small" disabled={busy || !naming.trim()}>Crea in «{here.name}»</button>
      <button type="button" className="link" onClick={() => setNaming(undefined)}>Annulla</button>
    </form>}

    <input className="drive-search" aria-label="Cerca per titolo in tutto Drive" placeholder="Cerca per titolo in tutto Drive" value={search} onChange={e => setSearch(e.target.value)} />

    {error && <small className="danger" role="alert">{error}</small>}
    {!error && !items && <small>Caricamento…</small>}
    {items && !items.length && <p className="drive-empty">{search ? "Nessun risultato." : "Questa cartella non contiene cartelle, documenti o fogli Google."}</p>}
    {items && items.length > 0 && <ul>
      {items.map(item => {
        const isFolder = item.mimeType === kinds.folder, isDoc = item.mimeType === kinds.document;
        const Icon = isFolder ? FolderIcon : isDoc ? FileText : Table;
        return <li key={item.id} className={open === item.id ? "open" : ""}>
          {editing?.id === item.id ? <form className="drive-line" onSubmit={e => { e.preventDefault(); void saveName(item); }}>
            <input autoFocus aria-label="Nuovo nome" value={editing.name} maxLength={200} onChange={e => setEditing({ id: item.id, name: e.target.value })} />
            <button className="primary small" disabled={busy || !editing.name.trim()}>Salva</button>
            <button type="button" className="link" onClick={() => setEditing(undefined)}>Annulla</button>
          </form> : <div className="drive-row">
            <button className="drive-item" aria-pressed={isDoc && choose ? picked === item.id : undefined} disabled={!isFolder && !(isDoc && choose)}
              title={isFolder ? "Apri la cartella" : isDoc && choose ? "Scrivi in questo documento" : undefined}
              onClick={() => isFolder ? enter(search ? [root, { id: item.id, name: item.name }] : [...path, { id: item.id, name: item.name }]) : onPick(item)}>
              <Icon size={17} className={isFolder ? "accent" : ""} /><span>{item.name}</span><small>{isFolder ? "Cartella" : day.format(new Date(item.modifiedTime))}</small>
            </button>
            <button className="icon" aria-label={`Azioni per ${item.name}`} aria-expanded={open === item.id} onClick={() => { setOpen(open === item.id ? "" : item.id); setRemoving(""); }}><MoreHorizontal size={18} /></button>
          </div>}
          {open === item.id && editing?.id !== item.id && <div className="drive-actions">
            {removing === item.id ? <>
              <span>Mettere «{item.name}» nel cestino di Drive?{isFolder ? " Vale anche per ciò che contiene." : ""}</span>
              <button className="secondary small danger-outline" disabled={busy} onClick={() => remove(item)}>Sì, nel cestino</button>
              <button className="link" onClick={() => setRemoving("")}>Annulla</button>
            </> : <>
              <button className="link" onClick={() => setEditing({ id: item.id, name: item.name })}><Pencil size={15} />Rinomina</button>
              <button className="link" onClick={() => { setMoving(item); setOpen(""); }}><FolderInput size={15} />Sposta</button>
              <button className="link danger" onClick={() => setRemoving(item.id)}><Trash2 size={15} />Cestina</button>
              <a className="link" target="_blank" rel="noreferrer" href={link(item)}>Apri in Google <ExternalLink size={13} /></a>
            </>}
          </div>}
        </li>;
      })}
    </ul>}
  </div>;
}
