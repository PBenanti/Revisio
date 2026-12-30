"use client";

import { useEffect, useRef, useState } from "react";
import { Copy, Download, ExternalLink, FileText, Plus, Upload, X } from "lucide-react";
import { limit, newDraft, paragraphLimit, plainText, type Draft } from "../lib/document";
import { readDocx } from "../lib/docx";
import { publish } from "../lib/google";

export function GoogleMark() {
  return <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden>
    <path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92a5.06 5.06 0 0 1-2.2 3.32v2.76h3.56c2.08-1.92 3.28-4.74 3.28-8.09Z"/>
    <path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.56-2.76c-.98.66-2.22 1.06-3.72 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84A11 11 0 0 0 12 23Z"/>
    <path fill="#FBBC05" d="M5.84 14.11a6.62 6.62 0 0 1 0-4.22V7.05H2.18a11.01 11.01 0 0 0 0 9.9Z"/>
    <path fill="#EA4335" d="M12 5.36c1.62 0 3.06.56 4.2 1.64l3.15-3.15A10.55 10.55 0 0 0 12 1a11 11 0 0 0-9.82 6.05l3.66 2.84C6.71 7.29 9.14 5.36 12 5.36Z"/>
  </svg>;
}

export function Modal({ title, close, children, busy = false }: {
  title: string; close: () => void; children: React.ReactNode; busy?: boolean;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current!;
    dialog.showModal();
    return () => dialog.close();
  }, []);
  return <dialog ref={ref} aria-label={title} onCancel={e => { e.preventDefault(); if (!busy) close(); }}
    onClick={e => { if (!busy && e.target === ref.current) close(); }}>
    <div className="modal-body">
      <div className="flex items-center justify-between">
        <h2>{title}</h2><button title="Chiudi" className="icon" disabled={busy} onClick={close}><X /></button>
      </div>
      {children}
    </div>
  </dialog>;
}

export function ImportForm({ open }: { open: (draft: Draft, section?: "scrittura") => void }) {
  const [title, setTitle] = useState("");
  const [text, setText] = useState("");
  const [error, setError] = useState("");
  const [reading, setReading] = useState(false);
  const [note, setNote] = useState("");
  const invalid = text.length > limit || text.split(/\n+/).length > paragraphLimit;

  async function read(file: File) {
    setError("");
    const word = /\.docx$/i.test(file.name);
    if (/\.doc$/i.test(file.name)) {
      setError("Il vecchio formato .doc non è leggibile: in Word salva il file come .docx.");
      return;
    }
    if (!/\.(txt|md|docx)$/i.test(file.name) || file.size > (word ? 25_000_000 : limit * 4)) {
      setError("Scegli un file .docx, .txt o .md di massimo 600.000 caratteri.");
      return;
    }
    setReading(true);
    setNote("");
    try {
      const source = word ? await readDocx(await file.arrayBuffer()) : new TextDecoder("utf-8", { fatal: true }).decode(await file.arrayBuffer());
      if (!source.trim()) throw new Error("Il documento non contiene testo.");
      setText(source.replace(/\r\n?/g, "\n"));
      setTitle(file.name.replace(/\.[^.]+$/, "").slice(0, 120));
      if (word) setNote("Importato il solo testo: formattazione, numeri degli elenchi, note e immagini non passano.");
    } catch (e) {
      setError(word ? (e as Error).message : "File non leggibile. Usa la codifica UTF-8.");
    } finally {
      setReading(false);
    }
  }
  return <form className="stack" onSubmit={e => {
    e.preventDefault();
    if (!invalid && !reading && text.trim()) open(newDraft(title, text));
  }}>
    <p>Il testo verrà aperto in un nuovo documento. Troverai quello attuale in Documenti.</p>
    <label className="drop" onDragOver={e => e.preventDefault()} onDrop={e => {
      e.preventDefault();
      if (e.dataTransfer.files[0]) void read(e.dataTransfer.files[0]);
    }}>
      <Upload size={21} /> Carica o trascina un file .docx, .txt o .md
      <input type="file" className="sr-only" accept=".docx,.txt,.md,application/vnd.openxmlformats-officedocument.wordprocessingml.document" disabled={reading} onChange={e => {
        if (e.target.files?.[0]) void read(e.target.files[0]);
        e.target.value = "";
      }} />
    </label>
    <label>Titolo<input maxLength={120} value={title} onChange={e => setTitle(e.target.value)} placeholder="Senza titolo" /></label>
    <label>Testo<textarea value={text} onChange={e => setText(e.target.value)} rows={6} placeholder="Incolla il testo qui…" /></label>
    {(invalid || error) && <p role="alert">{invalid ? "Massimo 600.000 caratteri e 3.000 paragrafi." : error}</p>}
    {note && <small>{note}</small>}
    <div className="flex flex-wrap gap-3">
      <button className="primary" disabled={!text.trim() || invalid || reading}><Plus />Crea documento</button>
      <button type="button" className="secondary" disabled={!text.trim() || invalid || reading} onClick={() => open(newDraft(title, text), "scrittura")}>Crea e programma la scrittura</button>
    </div>
  </form>;
}

export function ExportForm({ doc, token, login, update, busy, setBusy }: {
  doc: Draft; token: string; login: () => void; update: (link: Draft["google"]) => void;
  busy: boolean; setBusy: (busy: boolean) => void;
}) {
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const text = plainText(doc);
  async function send(copy: boolean) {
    setError("");
    setMessage("");
    setBusy(true);
    try {
      const link = await publish(token, doc.title, text, copy ? undefined : doc.google);
      update(link);
      setMessage("Testo salvato in Google Docs.");
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return <>
    <p>Esporta il testo semplice della versione corrente. Le impostazioni di lettura restano nell’editor.</p>
    <button className="secondary" disabled={busy} onClick={() => {
      const url = URL.createObjectURL(new Blob([text], { type: "text/plain;charset=utf-8" }));
      const a = document.createElement("a");
      a.download = `${doc.title.replace(/[\\/:*?"<>|]/g, "_")}.txt`;
      a.href = url;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    }}><Download />Scarica file .txt</button>
    <button className="secondary" disabled={busy} onClick={async () => {
      try {
        await navigator.clipboard.writeText(text);
        setMessage("Testo copiato.");
        setError("");
      } catch { setError("Accesso agli appunti non disponibile."); }
    }}><Copy />Copia testo</button>
    <hr />
    {doc.google && <a className="flex items-center gap-2" target="_blank" rel="noreferrer" href={`https://docs.google.com/document/d/${encodeURIComponent(doc.google.id)}/edit`}><FileText size={17}/>Apri il documento collegato <ExternalLink size={15}/></a>}
    <button className="secondary" disabled={busy || !text.trim()} onClick={() => token ? send(false) : login()}>
      <GoogleMark />{busy ? "Salvataggio…" : !token ? "Collega Google per esportare" : doc.google ? "Aggiorna il testo in Google Docs" : "Crea in Google Docs"}
    </button>
    {token && doc.google && <button className="secondary" disabled={busy || !text.trim()} onClick={() => send(true)}>Crea e collega una nuova copia</button>}
    {error ? <p role="alert">{error}</p> : message && <p role="status" className="success">{message}</p>}
  </>;
}
