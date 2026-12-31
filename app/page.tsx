"use client";

import { useEffect, useRef, useState } from "react";
import {
  ArrowLeft, BookOpen, CheckCheck, Download, FileText, Pencil, Plus, Presentation, Settings as Cog, Timer, Upload,
} from "lucide-react";
import { limit, newDraft, paragraphLimit, plainText, sample, snapshot, splitText, type Content, type Draft } from "../lib/document";
import { driveScope } from "../lib/drive";
import { serviceScope } from "../lib/drip";
import { exportScope, pushDocument, signIn, signOut, watchDocuments, watchUser, type User } from "../lib/firebase";
import type { Plan } from "../lib/planning";
import { readTheme, writeTheme, type Theme } from "../lib/settings";
import { listDrafts, saveDraft } from "../lib/storage";
import { merge, sampleId } from "../lib/sync";
import { ExportForm, ImportForm, Modal } from "./dialogs";
import Aula from "./aula";
import Editor from "./editor";
import Guide from "./guide";
import Versions, { dateLabel } from "./history";
import Planner, { SessionTimer } from "./planner";
import Settings from "./settings";
import Version from "./version";
import Writing, { states } from "./writing";

const labels = { import: "Importa testo", export: "Esporta il testo", rename: "Rinomina il testo" };
type Panel = keyof typeof labels;
type Section = "testi" | "scrittura" | "aula" | "guida" | "impostazioni";
type Tab = "testo" | "versioni" | "revisione";

const sections: [Section, string, typeof FileText][] = [
  ["testi", "Testi", FileText], ["scrittura", "Scrittura programmata", Timer], ["aula", "Aula", Presentation],
  ["guida", "Guida", BookOpen], ["impostazioni", "Impostazioni", Cog],
];
const tabs: [Tab, string][] = [["testo", "Testo"], ["versioni", "Versioni locali"], ["revisione", "Revisione"]];
const build = process.env.NEXT_PUBLIC_BUILD ? new Intl.DateTimeFormat("it-IT", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }).format(new Date(process.env.NEXT_PUBLIC_BUILD)) : "";
const count = (draft: Draft) => plainText(draft).match(/\S+/g)?.length ?? 0;

export default function Page() {
  const [drafts, setDrafts] = useState<Draft[]>([]);
  const [theme, setTheme] = useState<Theme>("system");
  const [systemDark, setSystemDark] = useState(false);
  const [section, setSection] = useState<Section>("testi");
  const [alone, setAlone] = useState(false); // la Guida aperta in una finestra a parte
  useEffect(() => { setAlone(new URLSearchParams(location.search).has("guida")); }, []);
  const [listing, setListing] = useState(false);
  const [tab, setTab] = useState<Tab>("testo");
  const [choosing, setChoosing] = useState(false);
  const [startAt, setStartAt] = useState<number>();
  const [panel, setPanel] = useState<Panel | null>(null);
  const [busy, setBusy] = useState(false);
  // NEXT_PUBLIC_TEST_TOKEN esiste solo nelle prove automatiche dell’interfaccia, con Google simulato.
  const [token, setToken] = useState(process.env.NEXT_PUBLIC_TEST_TOKEN ?? "");
  const [expires, setExpires] = useState(0);
  const [saved, setSaved] = useState<"saving" | "saved" | "error">("saving");
  const [warning, setWarning] = useState("");
  const [user, setUser] = useState<User | null>(null);
  const [cloud, setCloud] = useState<"off" | "on" | "error">("off");
  const latest = useRef<Draft[]>([]);
  const expiration = useRef<number>(0);
  const pending = useRef<Promise<string | undefined>>(undefined);
  const loud = useRef(false);
  const [refused, setRefused] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  const past = useRef<Content[]>([]);
  const future = useRef<Content[]>([]);
  const doc = drafts[0];

  useEffect(() => {
    let live = true;
    setTheme(readTheme());
    const media = window.matchMedia("(prefers-color-scheme: dark)");
    const system = () => setSystemDark(media.matches);
    system();
    media.addEventListener("change", system);
    listDrafts().then(items => {
      if (live) setDrafts(items.length ? [snapshot(items[0]), ...items.slice(1)] : [sample()]);
    }).catch(() => {
      if (live) { setSaved("error"); setDrafts([sample()]); }
    });
    return () => { live = false; clearTimeout(expiration.current); media.removeEventListener("change", system); };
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

  // Sincronizzazione: parte dopo la lettura dei testi locali e solo con un utente collegato.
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

  const quietly = useRef(() => {});
  // Google non rinnova il permesso da solo e il browser apre finestre solo dopo un gesto: il rinnovo
  // parte quindi al primo clic, quando mancano meno di cinque minuti alla scadenza o è già scaduto,
  // e solo nelle sezioni che parlano con Google. Nei Testi nessuna finestra interrompe la scrittura.
  const renewable = Boolean(user) && !refused && (section === "scrittura" || section === "aula") && (token ? expires > 0 && expires - now < 5 * 60_000 : true);
  useEffect(() => {
    if (!user || !expires) return;
    const timer = window.setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(timer);
  }, [user, expires]);
  useEffect(() => {
    if (!renewable) return;
    const renew = () => quietly.current();
    window.addEventListener("click", renew, true);
    return () => window.removeEventListener("click", renew, true);
  }, [renewable]);

  if (alone) return <Guide alone />;
  if (!doc) return <main className="loading">Apertura di Revisio…</main>;

  function put(next: Draft) {
    setDrafts(items => [next, ...items.slice(1)]);
  }

  function savePlan(plan?: Plan) {
    put({ ...snapshot(doc), plan, updated: Date.now() });
  }

  function saveDrip(id: string, drip: Draft["drip"]) {
    // Arriva dopo una chiamata di rete: aggiorna il testo giusto senza perdere modifiche recenti.
    setDrafts(items => items.map(d => d.id === id ? { ...d, drip } : d));
  }

  // Un solo accesso a Google per tutta l'app: esportazione, elenco dei documenti e comandi al
  // servizio di scrittura. Il permesso dura circa un'ora; una scrittura già avviata non ne dipende.
  // `quiet` è il rinnovo automatico: se non riesce non mostra errori e non riprova da solo.
  function connect(quiet: boolean): Promise<string | undefined> {
    if (!quiet) loud.current = true; // un clic su «Collega» durante un rinnovo automatico: l’errore va mostrato
    return pending.current ??= (async () => {
      try {
        const auth = await signIn(`${exportScope} ${serviceScope} ${driveScope}`, user?.email ?? undefined);
        clearTimeout(expiration.current);
        setToken(auth.access_token);
        setExpires(Date.now() + auth.expires_in * 1000);
        expiration.current = window.setTimeout(() => setToken(""), Math.max(0, auth.expires_in - 60) * 1000);
        setWarning("");
        setRefused(false);
        return auth.access_token;
      } catch (e) {
        if (loud.current) setWarning((e as Error).message); else setRefused(true);
      } finally {
        pending.current = undefined;
        loud.current = false;
      }
    })();
  }
  const login = () => connect(false);

  quietly.current = () => { void connect(true); };

  function logout() {
    clearTimeout(expiration.current);
    setToken("");
    setExpires(0);
    setRefused(false);
    void signOut();
  }

  function go(next: Section) {
    put(snapshot(doc));
    setWarning("");
    setListing(next === "testi" && section === "testi" && !listing);
    setSection(next);
  }

  function edit(index?: number) {
    setStartAt(index);
    setSection("testi");
    setListing(false);
    setTab(index === undefined ? "testo" : "revisione");
  }

  function open(next: Draft, target: Section = "testi") {
    past.current = [];
    future.current = [];
    if (target === "testi") edit();
    setWarning("");
    setDrafts([{ ...snapshot(next), updated: Date.now() }, ...drafts.filter(d => d.id !== next.id).map(d => snapshot(d))]);
    setPanel(null);
  }

  function change(next: Content, commit = false) {
    if (next.paragraphs.length > paragraphLimit || plainText(next).length > limit) {
      setWarning("Limite raggiunto: massimo 3.000 paragrafi e 600.000 caratteri.");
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

  function choose(next: Theme) {
    setTheme(next);
    writeTheme(next);
  }

  const dark = theme === "dark" || (theme === "system" && systemDark);
  const words = count(doc);
  const status = saved === "saved" ? "Salvato su questo dispositivo" : saved === "saving" ? "Salvataggio…" : "Non salvato: esporta una copia";
  const account = !user ? "Google non collegato" : token ? "Google collegato" : refused ? "Permesso scaduto: rinnova" : "Permesso da rinnovare";
  const editor = (review: boolean) => <Editor key={`${doc.id}-${review}`} doc={doc} change={change} startAt={startAt} review={review}
    undo={past.current.length ? () => travel(past.current, future.current) : undefined}
    redo={future.current.length ? () => travel(future.current, past.current) : undefined}
    onReview={next => change(next, true)} />;
  const title = <div className="min-w-0">
    <div className="flex gap-2 items-center">
      <h1 className="truncate" title={doc.title}>{doc.title}</h1>
      <button className="icon" title="Rinomina il testo" onClick={() => show("rename")}><Pencil size={16} /></button>
    </div>
    <div className="metadata flex items-center">
      <span className={saved === "error" ? "danger" : ""}>{saved !== "error" && <CheckCheck className="success" size={17} />}{status}</span>
      {cloud !== "off" && <span className={cloud === "error" ? "danger" : ""}>{cloud === "on" ? "Sincronizzato" : "Sincronizzazione non riuscita"}</span>}
      <span>{words} {words === 1 ? "parola" : "parole"}</span>
    </div>
  </div>;

  return <div className={`app ${dark ? "dark" : ""}`}>
    <aside className="side">
      <div className="brand flex items-center gap-2.5"><span><svg viewBox="0 0 512 512" width="35" height="35" fill="#fff" aria-hidden>
        <rect x="112" y="236" width="288" height="34" rx="17" />
        <rect x="112" y="304" width="288" height="34" rx="17" opacity=".72" />
        <rect x="112" y="372" width="150" height="34" rx="17" opacity=".5" />
        <path d="M318,347.3 C332.3,369.4 344,383.7 344,398 A26,26 0 1 1 292,398 C292,383.7 303.7,369.4 318,347.3Z" />
      </svg></span>Revisio</div>
      <nav aria-label="Sezioni">
        {sections.map(([id, label, Icon]) => <button key={id} aria-current={section === id ? "page" : undefined} onClick={() => go(id)}>
          <Icon /><span>{label}</span>
        </button>)}
      </nav>
      <div className="side-status">
        <button className={`account ${user && token ? "ok" : ""}`} onClick={() => go("impostazioni")} title="Apri Impostazioni">
          <i aria-hidden />{account}{user && <small>{user.email}</small>}
        </button>
        <Version />
      </div>
    </aside>

    <main className="content">
      <div className="mobile-status">
        <button className={`account ${user && token ? "ok" : ""}`} onClick={() => go("impostazioni")}><i aria-hidden />{account}</button>
        <Version />
      </div>
      {warning && <p role="alert" className="banner">{warning}</p>}

      {section === "testi" && listing && <>
        <div className="heading flex justify-between items-center">
          <h1>Testi</h1>
          <div className="actions flex gap-3">
            <button className="secondary" onClick={() => show("import")}><Upload /> Importa testo</button>
            <button className="primary" onClick={() => open(newDraft("", ""))}><Plus /> Nuovo testo</button>
          </div>
        </div>
        <ul className="texts">
          {drafts.map(d => <li key={d.id}><button className="card" onClick={() => open(d)}>
            <strong>{d.title}</strong>
            <span>{d.paragraphs.find(p => p.text.trim())?.text ?? "Testo vuoto"}</span>
            <small>{count(d)} parole · {dateLabel(d.updated)}{d.id === doc.id ? " · aperto" : ""}{d.drip?.started ? " · scrittura avviata" : ""}</small>
          </button></li>)}
        </ul>
      </>}

      {section === "testi" && !listing && <>
        <button className="back" onClick={() => { put(snapshot(doc)); setListing(true); }}><ArrowLeft size={16} />Tutti i testi</button>
        <div className="heading flex justify-between items-center">
          {title}
          <div className="actions flex gap-3">
            <button className="secondary" onClick={() => show("import")}><Upload /> Importa testo</button>
            <button className="primary" onClick={() => show("export")}><Download /> Esporta</button>
          </div>
        </div>
        <div className="tabs" role="tablist" aria-label="Viste del testo">
          {tabs.map(([id, label]) => <button key={id} role="tab" aria-selected={tab === id} onClick={() => { put(snapshot(doc)); setStartAt(undefined); setTab(id); }}>{label}</button>)}
        </div>
        {tab === "testo" && editor(false)}
        {tab === "versioni" && <Versions versions={doc.versions} restore={v => {
          change({ title: v.title, paragraphs: splitText(v.text) }, true);
          edit();
        }} />}
        {tab === "revisione" && <>
          {doc.plan && <SessionTimer plan={doc.plan} save={savePlan} />}
          {editor(true)}
          <details className="calendar" open={!doc.plan}>
            <summary>Calendario e timer di revisione</summary>
            <Planner key={doc.id} doc={doc} save={savePlan} edit={edit} />
          </details>
        </>}
      </>}

      {section === "scrittura" && <>
        <div className="heading flex justify-between items-center">
          <div className="min-w-0">
            <h1>Scrittura programmata</h1>
            <div className="metadata flex items-center"><span>Testo: <strong>{doc.title}</strong></span><span>{words} parole</span>
              {drafts.length > 1 && <span><button className="link" onClick={() => setChoosing(!choosing)}>{choosing ? "Chiudi l’elenco" : "Tutte le scritture"}</button></span>}</div>
          </div>
        </div>
        {choosing && <ul className="texts">
          {drafts.map(d => <li key={d.id}><button className="card" onClick={() => { setChoosing(false); if (d.id !== doc.id) open(d, "scrittura"); }}>
            <strong>{d.title}</strong>
            <span>{states[d.drip?.started ? d.drip.state ?? "active" : "none"]}{d.drip?.started ? ` · avviata ${dateLabel(d.drip.started)}` : ""}</span>
            <small>{count(d)} parole{d.id === doc.id ? " · aperto" : ""}</small>
          </button></li>)}
        </ul>}
        {!choosing && <Writing key={doc.id} doc={doc} token={token} login={login} go={go} save={saveDrip} />}
      </>}

      {section === "aula" && <Aula token={token} texts={drafts.map(d => ({ title: d.title, started: d.drip?.started }))} login={login} go={go} />}

      {section === "guida" && <Guide />}

      {section === "impostazioni" && <>
        <div className="heading"><h1>Impostazioni</h1></div>
        <Settings user={user} token={token} expires={expires} build={build} login={login} logout={logout} theme={theme} setTheme={choose} />
      </>}
    </main>

    {panel && <Modal key={panel} title={labels[panel]} busy={busy} close={() => setPanel(null)}>
      {panel === "import" && <ImportForm open={(draft, target) => { open(draft, target); if (target) setSection(target); }} />}
      {panel === "rename" && <form className="stack" onSubmit={e => {
        e.preventDefault();
        const name = String(new FormData(e.currentTarget).get("title")).trim();
        change({ title: name || "Senza titolo", paragraphs: doc.paragraphs }, true);
        setPanel(null);
      }}>
        <label>Titolo<input name="title" defaultValue={doc.title} maxLength={120} required /></label>
        <button className="primary">Salva titolo</button>
      </form>}
      {panel === "export" && <ExportForm doc={doc} token={token} busy={busy} setBusy={setBusy}
        login={login} update={google => put({ ...doc, google })} />}
    </Modal>}
  </div>;
}
