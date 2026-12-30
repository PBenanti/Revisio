"use client";

import { useEffect, useRef, useState } from "react";
import {
  CalendarDays, CheckCheck, Download, FilePenLine, FolderOpen, History, Moon,
  Pencil, Plus, Sun, Upload,
} from "lucide-react";
import { limit, newDraft, plainText, sample, snapshot, splitText, type Content, type Draft } from "../lib/document";
import { pushDocument, signOut, watchDocuments, watchUser, type User } from "../lib/firebase";
import { listDrafts, saveDraft } from "../lib/storage";
import Version from "./version";
import { merge, sampleId } from "../lib/sync";
import { ExportForm, GoogleForm, GoogleMark, ImportForm, Modal } from "./dialogs";
import Editor from "./editor";
import Versions, { dateLabel } from "./history";
import Planner, { SessionTimer } from "./planner";
import type { Plan } from "../lib/planning";

const labels = {
  import: "Importa testo", export: "Esporta documento", google: "Connessione Google",
  documents: "Documenti", rename: "Rinomina documento",
};
type Panel = keyof typeof labels;

const build = process.env.NEXT_PUBLIC_BUILD ? new Intl.DateTimeFormat("it-IT", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }).format(new Date(process.env.NEXT_PUBLIC_BUILD)) : "";

export default function Page() {
  const [drafts, setDrafts] = useState<Draft[]>([]);
  const [dark, setDark] = useState(false);
  const [view, setView] = useState<"editor" | "history" | "planner">("editor");
  const [startAt, setStartAt] = useState<number>();
  const [panel, setPanel] = useState<Panel | null>(null);
  const [busy, setBusy] = useState(false);
  const [token, setToken] = useState("");
  const [fromExport, setFromExport] = useState(false);
  const [saved, setSaved] = useState<"saving" | "saved" | "error">("saving");
  const [warning, setWarning] = useState("");
  const [serviceToken, setServiceToken] = useState("");
  const [user, setUser] = useState<User | null>(null);
  const [cloud, setCloud] = useState<"off" | "on" | "error">("off");
  const latest = useRef<Draft[]>([]);
  const expiration = useRef<number>(0);
  const serviceExpiration = useRef<number>(0);
  const past = useRef<Content[]>([]);
  const future = useRef<Content[]>([]);
  const doc = drafts[0];

  useEffect(() => {
    let live = true;
    try { setDark(localStorage.getItem("revisio-theme") === "dark"); } catch {}
    listDrafts().then(items => {
      if (live) setDrafts(items.length ? [snapshot(items[0]), ...items.slice(1)] : [sample()]);
    }).catch(() => {
      if (live) { setSaved("error"); setDrafts([sample()]); }
    });
    return () => { live = false; clearTimeout(expiration.current); clearTimeout(serviceExpiration.current); };
  }, []);

  useEffect(() => {
    if (!doc) return;
    let live = true;
    setSaved("saving");
    saveDraft(doc).then(() => { if (live) setSaved("saved"); })
      .catch(() => { if (live) setSaved("error"); });
    const timer = window.setTimeout(() => {
      const next = snapshot(doc);
      if (next !== doc) setDrafts(items => items[0] === doc ? [next, ...items.slice(1)] : items);
    }, 1500);
    return () => { live = false; clearTimeout(timer); };
  }, [doc]);

  useEffect(() => { latest.current = drafts; }, [drafts]);
  useEffect(() => watchUser(setUser), []);

  // Sincronizzazione: parte dopo la lettura dei documenti locali e solo con un utente collegato.
  const loaded = drafts.length > 0;
  const uid = user?.uid;
  useEffect(() => {
    if (!uid || !loaded) { setCloud("off"); return; }
    return watchDocuments(uid, documents => {
      const result = merge(latest.current, documents);
      if (result.changed.length) {
        latest.current = result.drafts;
        setDrafts(result.drafts);
        for (const draft of result.changed) saveDraft(draft).catch(() => setSaved("error"));
      }
      Promise.all(result.upload.map(draft => pushDocument(uid, draft)))
        .then(() => setCloud("on")).catch(() => setCloud("error"));
    }, () => setCloud("error"));
  }, [uid, loaded]);

  useEffect(() => {
    if (!uid || !doc || (doc.id === sampleId && doc.versions.length <= 1)) return;
    const timer = window.setTimeout(() => {
      pushDocument(uid, doc).then(() => setCloud("on")).catch(() => setCloud("error"));
    }, 2000);
    return () => clearTimeout(timer);
  }, [uid, doc]);

  if (!doc) return <main className="loading">Apertura dell’editor…</main>;

  function put(next: Draft) {
    setDrafts(items => [next, ...items.slice(1)]);
  }

  function savePlan(plan?: Plan) {
    put({ ...snapshot(doc), plan, updated: Date.now() });
  }

  function saveDrip(id: string, drip: Draft["drip"]) {
    // Arriva dopo una chiamata di rete: aggiorna il documento giusto senza perdere modifiche recenti.
    setDrafts(items => items.map(d => d.id === id ? { ...d, drip } : d));
  }

  function connectService(access: string, seconds: number) {
    clearTimeout(serviceExpiration.current);
    setServiceToken(access);
    serviceExpiration.current = window.setTimeout(() => setServiceToken(""), Math.max(0, seconds - 60) * 1000);
  }

  function edit(index?: number) {
    setStartAt(index);
    setView("editor");
  }

  function open(next: Draft) {
    past.current = [];
    future.current = [];
    edit();
    setWarning("");
    setDrafts([{ ...snapshot(next), updated: Date.now() }, ...drafts.filter(d => d.id !== next.id).map(d => snapshot(d))]);
    setPanel(null);
  }

  function change(next: Content, commit = false) {
    if (next.paragraphs.length > 500 || plainText(next).length > limit) {
      setWarning("Limite raggiunto: massimo 500 paragrafi e 100.000 caratteri.");
      return false;
    }
    setWarning("");
    past.current = [...past.current.slice(-79), { title: doc.title, paragraphs: doc.paragraphs }];
    future.current = [];
    const updated = { ...doc, ...next, updated: Date.now() };
    put(commit ? snapshot(updated) : updated);
    return true;
  }

  function travel(source: Content[], destination: Content[]) {
    const next = source.pop();
    if (!next) return;
    destination.push({ title: doc.title, paragraphs: doc.paragraphs });
    put({ ...doc, ...next, updated: Date.now() });
  }

  function show(next: Panel) {
    put(snapshot(doc));
    setPanel(next);
  }

  const text = plainText(doc);
  const words = text.match(/\S+/g)?.length ?? 0;
  const status = saved === "saved" ? "Salvato in locale" : saved === "saving" ? "Salvataggio…" : "Non salvato: esporta una copia";

  return <div className={`app ${dark ? "dark" : ""}`}>
    <header>
      <div className="shell topbar flex items-center">
        <div className="brand flex items-center gap-2.5"><span><svg viewBox="0 0 512 512" width="35" height="35" fill="#fff" aria-hidden>
          <rect x="112" y="236" width="288" height="34" rx="17" />
          <rect x="112" y="304" width="288" height="34" rx="17" opacity=".72" />
          <rect x="112" y="372" width="150" height="34" rx="17" opacity=".5" />
          <path d="M318,347.3 C332.3,369.4 344,383.7 344,398 A26,26 0 1 1 292,398 C292,383.7 303.7,369.4 318,347.3Z" />
        </svg></span>Revisio</div>
        <nav className="flex items-center">
          <button aria-current={view === "editor" ? "page" : undefined} onClick={() => edit()}><FilePenLine />Editor</button>
          <button aria-current={view === "planner" ? "page" : undefined} onClick={() => { put(snapshot(doc)); setView("planner"); }}><CalendarDays />Pianificazione</button>
          <button aria-current={view === "history" ? "page" : undefined} onClick={() => { put(snapshot(doc)); setView("history"); }}><History />Cronologia</button>
          <button onClick={() => show("documents")}><FolderOpen />Documenti</button>
        </nav>
        <div className="ml-auto flex items-center gap-3">
          <Version />
          <button className="icon" title={dark ? "Tema chiaro" : "Tema scuro"} onClick={() => {
            setDark(!dark);
            try { localStorage.setItem("revisio-theme", dark ? "light" : "dark"); } catch {}
          }}>{dark ? <Sun /> : <Moon />}</button>
          <span className="line" />
          <button className="secondary google" onClick={() => show("google")}><GoogleMark />{user ? "Google connesso" : "Connetti Google"}</button>
        </div>
      </div>
    </header>
    <main className="shell">
      <div className="heading flex justify-between items-center">
        <div className="min-w-0">
          <div className="flex gap-2 items-center">
            <h1 className="truncate" title={doc.title}>{doc.title}</h1>
            {view !== "history" && <button className="icon" title="Rinomina documento" onClick={() => show("rename")}><Pencil size={16} /></button>}
          </div>
          <div className="metadata flex items-center">
            <span className={saved === "error" ? "danger" : ""}>{saved !== "error" && <CheckCheck className="success" size={17} />}{status}</span>
            {cloud !== "off" && <span className={cloud === "error" ? "danger" : ""}>{cloud === "on" ? "Sincronizzato" : "Sincronizzazione non riuscita"}</span>}
            <span>{words} {words === 1 ? "parola" : "parole"}</span>
            {build && <span title="Versione dell’app in uso">Versione {build}</span>}
            <span>{Math.max(1, Math.ceil(words / 200))} min di lettura</span>
          </div>
        </div>
        <div className="actions flex gap-3">
          <button className="secondary" onClick={() => show("import")}><Upload /> Importa testo</button>
          <button className="primary" onClick={() => show("export")}><Download /> Esporta</button>
        </div>
      </div>
      {warning && <p role="alert">{warning}</p>}
      {view === "editor" && doc.plan && <SessionTimer plan={doc.plan} save={savePlan} />}
      {view === "planner" ? <Planner key={doc.id} doc={doc} save={savePlan} saveDrip={saveDrip}
        serviceToken={serviceToken} connectService={connectService} edit={edit} /> :
      view === "history" ? <Versions versions={doc.versions} restore={v => {
        change({ title: v.title, paragraphs: splitText(v.text) }, true);
        edit();
      }} /> :
        <Editor key={doc.id} doc={doc} change={change} startAt={startAt}
          undo={past.current.length ? () => travel(past.current, future.current) : undefined}
          redo={future.current.length ? () => travel(future.current, past.current) : undefined}
          onReview={next => change(next, true)} />}
    </main>
    {panel && <Modal key={panel} title={labels[panel]} busy={busy} close={() => { setPanel(null); setFromExport(false); }}>
      {panel === "import" && <ImportForm open={open} />}
      {panel === "rename" && <form className="stack" onSubmit={e => {
        e.preventDefault();
        const title = String(new FormData(e.currentTarget).get("title")).trim();
        change({ title: title || "Senza titolo", paragraphs: doc.paragraphs }, true);
        setPanel(null);
      }}>
        <label>Titolo<input name="title" defaultValue={doc.title} maxLength={120} required /></label>
        <button className="primary">Salva titolo</button>
      </form>}
      {panel === "documents" && <>
        <button className="primary" onClick={() => open(newDraft("", ""))}><Plus /> Nuovo documento</button>
        {drafts.map(d => <button key={d.id} className={`version ${d.id === doc.id ? "selected" : ""}`} onClick={() => open(d)}>
          {d.title}<small>{dateLabel(d.updated)}</small>
        </button>)}
      </>}
      {panel === "google" && <GoogleForm token={token} user={user} close={() => { setPanel(null); setFromExport(false); }} connect={(access, seconds) => {
        clearTimeout(expiration.current);
        setToken(access);
        if (!access) { connectService("", 0); void signOut(); }
        if (access) expiration.current = window.setTimeout(() => setToken(""), Math.max(0, seconds - 60) * 1000);
        setPanel(fromExport && access ? "export" : null);
        setFromExport(false);
      }} />}
      {panel === "export" && <ExportForm doc={doc} token={token} busy={busy} setBusy={setBusy}
        login={() => { setFromExport(true); setPanel("google"); }} update={google => put({ ...doc, google })} />}
    </Modal>}
  </div>;
}
