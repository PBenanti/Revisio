"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { ArrowLeft, ArrowRight, ExternalLink } from "lucide-react";
import { readTheme } from "../lib/settings";
import shots from "./guide-shots.json";
import "./guide.css";

type Shot = keyof typeof shots;

// Le schermate vengono dall'app in esecuzione, con dati di prova (scripts/guida-schermate.py):
// lo stesso script misura la posizione dei numeri, così immagini e legende non si disallineano.
function Figure({ name, alt, keys, caption, narrow }: { name: Shot; alt: string; keys?: ReactNode[]; caption?: string; narrow?: boolean }) {
  const shot = shots[name];
  return <figure className="guide-figure">
    <div className={`guide-shot ${narrow ? "narrow" : ""}`}>
      <img src={`/guida/${name}.png`} alt={alt} width={shot.width} height={shot.height} loading="lazy" />
      {keys && shot.marks.slice(0, keys.length).map(([x, y], i) => <span key={i} className="guide-mark" style={{ left: `${x}%`, top: `${y}%` }} aria-hidden>{i + 1}</span>)}
    </div>
    {keys && <ol className="guide-key">{keys.map((key, i) => <li key={i}><span>{key}</span></li>)}</ol>}
    {caption && <figcaption>{caption}</figcaption>}
  </figure>;
}

const chapters: { title: string; lead: string; body: ReactNode }[] = [
  {
    title: "Che cos’è Revisio",
    lead: "Un dimostratore didattico: fa comparire poco per volta, in un documento Google, un testo che è già finito.",
    body: <>
      <p>La cronologia delle versioni di Google Docs viene spesso trattata come prova che un testo sia stato scritto da chi lo consegna: mostra le sessioni di lavoro, i refusi corretti, i ripensamenti. Revisio produce quella stessa cronologia senza che nessuno scriva. Prende un testo concluso, lo consegna a un servizio che gira sui server di Google e lo fa arrivare nel documento a frammenti, con pause, errori e correzioni, secondo i tempi che scegli.</p>
      <p>Serve a due cose: mostrare in aula quanto quella cronologia sia fragile come prova di autorialità, e mettere alla prova gli strumenti che dichiarano di riconoscere una stesura autentica. Ogni gesto simulato viene annotato in un registro, così ciò che è accaduto davvero resta sempre confrontabile con ciò che la cronologia racconta.</p>
      <div className="note"><p>Revisio è fatto per dimostrazioni dichiarate, su testi tuoi. Non usarlo per presentare come stesura progressiva un testo che non lo è.</p></div>
      <Figure name="panoramica" alt="La schermata Testi con un testo aperto" keys={[
        <><strong>Le sezioni.</strong> Testi, Scrittura programmata, Aula, Guida e Impostazioni. Su telefono stanno in basso.</>,
        <><strong>Lo stato.</strong> Dice se Google è collegato e se la versione dell’app è aggiornata.</>,
        <><strong>Il testo aperto.</strong> Le schede portano al testo, alle versioni salvate sul dispositivo e al calendario di revisione.</>,
        <><strong>Importa ed Esporta.</strong> Per portare dentro un testo già scritto, o farne un documento Google in un colpo solo.</>,
      ]} />
      <h3>Le parole usate nell’app</h3>
      <ul className="points">
        <li><strong>Scrittura programmata:</strong> la comparsa graduale del testo nel documento.</li>
        <li><strong>Servizio di scrittura:</strong> il programma, installato nel tuo account Google, che scrive anche quando Revisio è chiuso e il computer è spento.</li>
        <li><strong>Gesto:</strong> una singola modifica al documento (un inserimento, un refuso, una cancellazione, una correzione).</li>
        <li><strong>Registro di scrittura:</strong> il foglio Google con una riga per gesto.</li>
        <li><strong>Prima stesura:</strong> i passi che un modello linguistico propone di scrivere «peggio», per poi correggerli.</li>
      </ul>
    </>,
  },
  {
    title: "Prima configurazione",
    lead: "Si fa una volta sola: l’accesso a Google, il servizio di scrittura e, se vuoi le alterazioni, la chiave di un modello.",
    body: <>
      <h3>Collegare Google</h3>
      <p>In <strong>Impostazioni → Account Google</strong> premi <strong>Collega Google</strong> e concedi i permessi. L’accesso è uno solo per tutta l’app. Il permesso con cui Revisio dà comandi a Google dura circa un’ora. In Scrittura programmata e in Aula Revisio lo rinnova da sé al primo clic, quando mancano meno di cinque minuti alla scadenza: compare una finestra di Google che si chiude da sola. Una scrittura già avviata non ne dipende.</p>
      <h3>Installare il servizio di scrittura</h3>
      <ol className="steps-list">
        <li>Nella console Google Cloud del progetto, in Google Auth Platform → <strong>Accesso ai dati</strong>, aggiungi gli ambiti <code>…/auth/documents</code>, <code>…/auth/spreadsheets</code> e <code>…/auth/script.scriptapp</code>.</li>
        <li>Su <a href="https://script.google.com" target="_blank" rel="noreferrer">script.google.com</a> crea un nuovo progetto. In <strong>Impostazioni progetto</strong> attiva la visualizzazione del file <code>appsscript.json</code> e, alla voce <strong>Progetto Google Cloud Platform</strong>, inserisci il numero del progetto Firebase.</li>
        <li>Sostituisci il contenuto di <code>Code.gs</code> e di <code>appsscript.json</code> con i file della cartella <code>apps-script</code> del progetto.</li>
        <li>Nell’editor esegui una volta la funzione <code>autorizza</code> e concedi i permessi.</li>
        <li><strong>Esegui il deployment → Nuovo deployment → Eseguibile API</strong>, con accesso «Solo io». Copia l’indirizzo dell’eseguibile.</li>
        <li>In Revisio incolla l’indirizzo in <strong>Impostazioni → Servizio di scrittura</strong> e premi <strong>Prova il collegamento</strong>.</li>
      </ol>
      <Figure name="impostazioni" alt="Le Impostazioni: servizio di scrittura, modelli, aspetto" keys={[
        <><strong>Indirizzo dell’eseguibile API.</strong> Non è un segreto: il servizio risponde solo al tuo accesso Google.</>,
        <><strong>Prova il collegamento.</strong> Conferma che il servizio risponde e avvisa se in Apps Script gira una versione vecchia.</>,
        <><strong>Chiavi dei modelli.</strong> Restano in questo browser: non vengono sincronizzate né inviate al servizio.</>,
        <><strong>Aspetto e versione.</strong> Tema chiaro o scuro; a destra, se l’app è aggiornata.</>,
      ]} />
      <div className="note"><p>Quando il file <code>Code.gs</code> cambia, incollalo di nuovo e pubblica una nuova versione: <strong>Gestisci deployment → Modifica → Nuova versione</strong>. L’indirizzo resta lo stesso.</p></div>
    </>,
  },
  {
    title: "Preparare una scrittura",
    lead: "Cinque passi, con un riepilogo sempre visibile. Le scelte restano salvate insieme al testo.",
    body: <>
      <h3>1. Testo</h3>
      <p>È il testo aperto in quel momento, già finito. Per partire da un file Word, in <strong>Testi → Importa testo</strong> carica il <code>.docx</code> e scegli <strong>Crea e programma la scrittura</strong>: passa il solo testo, senza formattazione. Il servizio riceve quello presente all’avvio: le modifiche fatte dopo non arrivano al documento.</p>
      <h3>2. Destinazione</h3>
      <Figure name="destinazione" alt="Il passo Destinazione" keys={[
        <><strong>Nuovo o esistente.</strong> Un documento nuovo nasce nella cartella aperta in quel momento; uno esistente si sceglie dall’elenco.</>,
        <><strong>Percorso e nuova cartella.</strong> Le voci del percorso riportano alle cartelle superiori. La ricerca per titolo attraversa tutto Drive.</>,
        <><strong>Cartelle, documenti e fogli.</strong> Un clic apre la cartella o sceglie il documento. I fogli, come i registri di scrittura, si possono solo gestire.</>,
        <><strong>Le azioni.</strong> Dai tre puntini: rinomina, sposta, cestina, apri in Google. Per spostare, apri la cartella di destinazione e premi «Sposta qui».</>,
        <><strong>Riepilogo.</strong> Testo, documento, inizio, durata e profilo, con la striscia delle sessioni.</>,
      ]} caption="In un documento che contiene già del testo la scrittura comincia in fondo, da un nuovo capoverso." />
      <p>«Cestina» sposta nel cestino di Drive, da cui si può ripristinare: Revisio non elimina nulla in modo definitivo. Se il documento nuovo viene creato in una cartella, anche il registro di scrittura finisce lì.</p>
      <h3>3. Tempi</h3>
      <Figure name="tempi" alt="Il passo Tempi" keys={[
        <><strong>Subito o programmata.</strong> Con «Avvia subito» la prima scrittura arriva entro un minuto.</>,
        <><strong>Durata, sessioni, pause.</strong> Da dieci minuti, per una dimostrazione, a una settimana.</>,
        <><strong>Giorni e fascia oraria.</strong> Fuori da questi il servizio non scrive nulla.</>,
        <><strong>Anteprima.</strong> Le sessioni nel tempo e le parole al minuto richieste; un piano non credibile viene segnalato.</>,
      ]} />
      <h3>4. Stesura</h3>
      <Figure name="stesura" alt="Il passo Stesura con l’anteprima delle alterazioni" keys={[
        <><strong>Quattro profili.</strong> Demo dal vivo, Lineare (solo aggiunte, per confronto), Naturale, Tormentata.</>,
        <><strong>I dettagli.</strong> Velocità, regolarità, refusi, ripensamenti, parole per inserimento, revisione di fine sessione.</>,
        <><strong>Il modello.</strong> Nessuno, Claude o Gemini. Il modello legge il testo una sola volta.</>,
        <><strong>Le alterazioni proposte.</strong> La bozza barrata e la versione finale. Togli la spunta a quelle che non vuoi.</>,
      ]} caption="Ogni alterazione viene scritta prima in bozza e poi corretta: subito, oppure nella revisione di fine sessione." />
      <h3>5. Avvio</h3>
      <Figure name="avvio" alt="Il passo Avvio con la lista dei controlli" keys={[
        <><strong>I controlli.</strong> Se qualcosa manca, la riga indica che cosa e porta al punto in cui rimediare.</>,
        <><strong>Avvia adesso.</strong> Da qui il testo è in coda sul servizio e Revisio si può chiudere.</>,
      ]} />
    </>,
  },
  {
    title: "Seguire la scrittura",
    lead: "Dopo l’avvio la sezione mostra il Monitor. Si può chiudere l’app e riaprirla: lo stato si ritrova.",
    body: <>
      <Figure name="monitor" alt="Il Monitor di una scrittura in corso" keys={[
        <><strong>Stato e avanzamento.</strong> In corso, in pausa tra due sessioni, ferma, conclusa.</>,
        <><strong>I comandi.</strong> Prossimo gesto adesso, Ferma, Mostra in aula, il documento e il registro.</>,
        <><strong>Che cosa accade nel documento.</strong> I gesti, dal più recente, con l’ora e il testo interessato.</>,
        <><strong>I conteggi.</strong> Inserimenti, refusi, correzioni, ripensamenti, revisioni di fine sessione.</>,
      ]} />
      <ul className="points">
        <li><strong>Prossimo gesto adesso</strong> salta la sosta o la pausa in corso. Risponde in pochi secondi.</li>
        <li><strong>Ferma</strong> sospende la scrittura. <strong>Riprendi dal punto raggiunto</strong> continua nello stesso documento per il testo che resta, purché il testo non sia cambiato dopo l’avvio.</li>
        <li><strong>Apri il registro</strong> mostra il foglio Google con una riga per gesto: istante, tipo, posizione, caratteri cancellati, testo inserito.</li>
        <li><strong>Nuova scrittura</strong> riapre il percorso. Il servizio esegue una scrittura per volta: un nuovo avvio interrompe quella in corso.</li>
      </ul>
      <div className="note"><p>Durante la scrittura non modificare il documento a mano: cancellazioni e revisioni lavorano sulle posizioni, e finirebbero nel punto sbagliato.</p></div>
      <p>Se il servizio non dà segnali da più di cinque minuti mentre la scrittura risulta attiva, il Monitor lo segnala. Di solito basta fermare e riprendere.</p>
    </>,
  },
  {
    title: "In aula",
    lead: "L’Aula è la vista da proiettare: il documento che si scrive da solo e, accanto, che cosa è accaduto davvero.",
    body: <>
      <Figure name="aula" alt="L’Aula dal vivo, tema scuro" keys={[
        <><strong>Il documento, adesso.</strong> Ricostruito dal registro, con il punto di scrittura.</>,
        <><strong>La legenda dei segni.</strong> Refuso corretto, correzione immediata, bozza in attesa, passo rivisto, testo appena cancellato.</>,
        <><strong>Sembra / In realtà.</strong> Ciò che la cronologia fa credere e ciò che è successo, con i numeri della scrittura.</>,
        <><strong>I comandi.</strong> Dal vivo o riproduzione, grandezza del testo, tema, schermo intero, uscita.</>,
        <><strong>Prossimo gesto adesso.</strong> Anche con la barra spaziatrice.</>,
      ]} caption="L’Aula non mostra account, chiavi né dati tecnici." />
      <h3>La revisione di fine sessione</h3>
      <Figure name="aula-revisione" alt="L’Aula subito dopo una revisione di fine sessione" keys={[
        <><strong>Il passo rivisto.</strong> Il servizio è tornato indietro nel documento e ha sostituito la bozza con il testo finale.</>,
      ]} caption="Dal vivo, il testo tolto resta visibile, barrato, per qualche secondo." />
      <h3>Rivedere dall’inizio</h3>
      <Figure name="aula-riproduzione" alt="L’Aula in riproduzione" keys={[
        <><strong>Riproduzione.</strong> Avvio e pausa (barra spaziatrice), cursore, velocità 1×, 5× o 20×. Le attese lunghe sono accorciate.</>,
        <><strong>Una bozza in attesa.</strong> Fermati qui per mostrare che la «prima stesura» era già decisa prima dell’avvio.</>,
      ]} />
      <h3>Una traccia per la lezione</h3>
      <ol className="steps-list">
        <li>Prima della lezione prepara una scrittura con il profilo <strong>Demo dal vivo</strong> e dieci minuti di durata, su un documento nuovo.</li>
        <li>Apri il documento Google e la sua cronologia delle versioni in una metà dello schermo, l’Aula nell’altra.</li>
        <li>Mostra per prima la sola cronologia e chiedi agli studenti che cosa prova.</li>
        <li>Passa all’Aula: fai scattare qualche gesto con la barra spaziatrice e leggi il riquadro «In realtà».</li>
        <li>Con <strong>Rivedi dall’inizio</strong> torna su un refuso e su una bozza, poi apri il registro di scrittura.</li>
        <li>Chiudi con il confronto tra il profilo Lineare e quello Naturale: quale dei due passerebbe per autentico, e perché.</li>
      </ol>
      <Figure name="aula-chiara" narrow alt="L’Aula a mezza larghezza, tema chiaro" caption="A mezza larghezza la vista si dispone su una colonna. Il tema chiaro serve nelle aule luminose." />
    </>,
  },
  {
    title: "Limiti, e che cosa può notare un rilevatore",
    lead: "La simulazione non è perfetta, e in aula conviene dirlo: gli indizi che lascia fanno parte della lezione.",
    body: <>
      <h3>Gli indizi nel documento</h3>
      <ul className="points">
        <li><strong>Parole intere, non tasti.</strong> Il servizio inserisce una o più parole per volta, perché Google Docs ammette circa una scrittura al secondo. La grana delle modifiche è più grossa di quella di chi batte sulla tastiera.</li>
        <li><strong>Sempre in fondo.</strong> Il testo cresce dalla fine. Solo la revisione di fine sessione torna indietro, e lo fa in ordine, dall’alto in basso.</li>
        <li><strong>Errori di pochi tipi.</strong> I refusi sono inversioni, doppie e lettere saltate; i ripensamenti riscrivono le stesse parole. Solo le alterazioni proposte da un modello cambiano davvero le parole.</li>
        <li><strong>Nessuna tastiera.</strong> Le modifiche arrivano dai server di Google, non da un browser. Uno strumento che registra la digitazione nel browser non vede nulla: la dimostrazione riguarda la cronologia delle versioni, non quegli strumenti.</li>
      </ul>
      <h3>Le tracce nell’account</h3>
      <ul className="points">
        <li>Il progetto Apps Script e il suo attivatore a tempo.</li>
        <li>Il registro di scrittura, un foglio Google creato a ogni avvio.</li>
        <li>Se usi un modello, la richiesta inviata ad Anthropic o a Google con la tua chiave.</li>
      </ul>
      <h3>I limiti d’uso</h3>
      <ul className="points">
        <li>Per gestire cartelle e file Revisio chiede a Google l’accesso completo a Drive. Lo usa solo per ciò che fai nel selettore.</li>
        <li>Il permesso verso Google scade dopo circa un’ora e si rinnova al primo clic, con una finestra che si chiude da sola. In aula conviene rinnovarlo da Impostazioni prima di proiettare. La scrittura prosegue comunque.</li>
        <li>Apps Script limita il tempo giornaliero di esecuzione degli attivatori. Le pause tra le sessioni non lo consumano.</li>
        <li>Con Claude o Gemini il testo viene inviato dal browser al fornitore del modello, a consumo sulla tua chiave.</li>
        <li>I testi si sincronizzano tra i dispositivi; le versioni locali e le chiavi no.</li>
      </ul>
      <div className="note"><p>Per un test di rilevamento, il registro di scrittura è il riferimento: dice con esattezza che cosa è stato simulato, e permette di verificare che cosa lo strumento ha riconosciuto.</p></div>
    </>,
  },
];

/** `alone` è la Guida in una finestra a parte, senza il resto dell’app. */
export default function Guide({ alone = false }: { alone?: boolean }) {
  const [open, setOpen] = useState(0);
  const [reading, setReading] = useState(false);
  const [dark, setDark] = useState(false);
  const top = useRef<HTMLElement>(null);
  useEffect(() => {
    if (!alone) return;
    const theme = readTheme();
    setDark(theme === "dark" || (theme === "system" && matchMedia("(prefers-color-scheme: dark)").matches));
    document.title = "Guida di Revisio";
  }, [alone]);
  function show(index: number) {
    setOpen(index); setReading(true);
    requestAnimationFrame(() => top.current?.scrollIntoView({ block: "start" }));
  }
  const chapter = chapters[open];
  const content = <>
    <div className="heading"><h1>{alone ? "Guida di Revisio" : "Guida"}</h1></div>
    <div className={`guide ${reading ? "reading" : ""}`}>
      <nav className="guide-index" aria-label="Capitoli della guida">
        {chapters.map((c, i) => <button key={c.title} aria-current={i === open} onClick={() => show(i)}><span>{i + 1}</span>{c.title}</button>)}
        {!alone && <button className="window" onClick={() => window.open(`${location.pathname}?guida`, "revisio-guida", "popup,width=620,height=900")}>
          <ExternalLink size={15} />Apri in una finestra separata
        </button>}
      </nav>
      <article className="guide-chapter" ref={top}>
        <button className="back" onClick={() => setReading(false)}><ArrowLeft size={16} />Tutti i capitoli</button>
        <h2>{open + 1}. {chapter.title}</h2>
        <p className="lead">{chapter.lead}</p>
        {chapter.body}
        <div className="guide-next">
          {open > 0 ? <button onClick={() => show(open - 1)}><ArrowLeft size={16} />{chapters[open - 1].title}</button> : <span />}
          {open < chapters.length - 1 && <button onClick={() => show(open + 1)}>{chapters[open + 1].title}<ArrowRight size={16} /></button>}
        </div>
      </article>
    </div>
  </>;
  return alone ? <div className={`app guide-window ${dark ? "dark" : ""}`}>{content}</div> : content;
}
