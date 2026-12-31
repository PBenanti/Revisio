# Revisio

Editor di testo semplice in italiano, con revisione paragrafo per paragrafo e scrittura programmata su Google Docs. È una web app installabile, pubblicata su Firebase Hosting all’indirizzo [revisio-67f8f.web.app](https://revisio-67f8f.web.app): l’accesso Google e la sincronizzazione dei documenti passano da Firebase.

Per lo sviluppo in locale servono Node.js 24 o superiore e npm. Dalla cartella del progetto, in PowerShell:

```powershell
npm.cmd ci
npm.cmd run dev
```

Apri [http://127.0.0.1:3000](http://127.0.0.1:3000). Senza configurazione Firebase l’app funziona solo in locale, senza accesso Google.

## Pubblicare su Firebase (una volta)

1. Nella [console Firebase](https://console.firebase.google.com/) crea un progetto. In **Authentication → Metodo di accesso** attiva il provider **Google**.
2. Apri [Google Cloud Shell](https://shell.cloud.google.com/) e lancia lo script, con l’ID del progetto e il tuo indirizzo Google:

   ```bash
   git clone https://github.com/PBenanti/Revisio.git && cd Revisio
   bash scripts/firebase-setup.sh ID_PROGETTO tuo.indirizzo@esempio.it
   ```

   Lo script attiva le API necessarie, crea il database Firestore in Europa e l’app web, riserva l’accesso ai documenti al tuo indirizzo, esegue la build e pubblica. Alla fine stampa l’indirizzo del sito (`https://ID_PROGETTO.web.app`) e il numero del progetto, che serve per la scrittura programmata.
3. Per pubblicare gli aggiornamenti successivi, sempre da Cloud Shell: `git pull`, `npm ci` e poi `npm run deploy -- --project ID_PROGETTO`.

Non c’è alcun ID client da copiare: Firebase crea da sé il client OAuth, autorizza i domini del sito e consegna la configurazione all’app. Il client vive nel progetto Google Cloud che ha lo stesso ID del progetto Firebase.

Per usare l’accesso Google anche in locale, aggiungi `127.0.0.1` in **Authentication → Impostazioni → Domini autorizzati** e crea `.env.local` seguendo `.env.example`, con la configurazione dell’app web (Impostazioni progetto → Le tue app) in JSON su una riga. La configurazione non è un segreto.

In alto a destra un segnalatore confronta la versione aperta con quella pubblicata, all’apertura, ogni cinque minuti e quando si torna sull’app: **Aggiornata** se coincidono, il pulsante **Aggiorna l’app** se online c’è una versione più recente, **Versione non verificata** senza rete. Il pulsante aggiorna il service worker, svuota le copie salvate dell’interfaccia e ricarica; i documenti non vengono toccati. Sotto il titolo del documento resta indicata la **Versione** in uso, con data e ora della build.

## Installare l’app

Apri l’indirizzo pubblicato in Chrome o Edge e scegli **Installa Revisio** nella barra degli indirizzi; su iPhone, da Safari, **Condividi → Aggiungi alla schermata Home**. L’app si apre in una finestra propria, con la sua icona, e dopo la prima apertura l’interfaccia resta disponibile anche senza rete.

## Accesso Google e sincronizzazione

L’app ha cinque sezioni, nella barra laterale (in basso su telefono): **Testi**, **Scrittura programmata**, **Aula**, **Guida** e **Impostazioni**. La **Guida** spiega l’app in sei capitoli, con le schermate numerate di ogni passo: su computer si può aprire in una finestra separata, da tenere accanto all’app; su telefono si legge un capitolo per volta.

L’accesso a Google si fa in **Impostazioni → Account Google**, ed è uno solo per tutta l’app. Da quel momento i testi si sincronizzano in Firestore tra i dispositivi su cui accedi con lo stesso account: vince la modifica più recente, quindi non lavorare sulla stessa bozza su due dispositivi insieme. La cronologia delle versioni non viene sincronizzata e resta su ciascun dispositivo. Il testo di esempio viene caricato solo dopo che lo hai modificato.

Le regole di Firestore (`firestore.rules`) consentono a ogni utente i soli propri documenti, e soltanto all’indirizzo indicato allo script. Firebase ricorda l’utente, ma il permesso con cui Revisio dà comandi a Google dura circa un’ora: serve per esportare, scegliere il documento di destinazione, avviare, fermare e seguire una scrittura, e Revisio lo rinnova da sé. In Scrittura programmata e in Aula, quando mancano meno di cinque minuti alla scadenza o il permesso è già scaduto, il primo clic riapre la finestra di Google con l’indirizzo già collegato: se i permessi sono stati concessi si chiude da sola. Il rinnovo parte da un clic perché il browser non apre finestre senza un gesto, e non parte nei Testi, dove interromperebbe la scrittura. Se la finestra viene chiusa o bloccata Revisio non insiste: resta il pulsante **Rinnova**. In Impostazioni è indicato il tempo che resta. Una scrittura già avviata non ne dipende: il servizio scrive con l’autorizzazione propria, concessa in Apps Script. In fondo alla barra laterale è sempre visibile lo stato del collegamento. **Esci** ferma la sincronizzazione su quel dispositivo; i testi restano in locale.

In **Impostazioni** si trovano anche l’indirizzo del servizio di scrittura, con **Prova il collegamento**, le chiavi API di Claude e di Gemini e il tema (chiaro, scuro, come il sistema).

## Uso e conservazione dei dati

- **Importa testo** crea un nuovo documento da testo incollato, da un file Word `.docx` o da un file UTF-8 `.txt` o `.md`. Di un `.docx` viene letto il solo testo, capoverso per capoverso, nel browser: formattazione, numeri degli elenchi, note a piè di pagina e immagini non passano, e il testo cancellato nelle revisioni resta fuori. **Crea e programma la scrittura** apre subito il percorso della scrittura programmata. Il Markdown resta testo semplice. Limiti: 600.000 caratteri UTF-16 e 3.000 paragrafi.
- **Testi** mostra il testo aperto in tre schede: **Testo** (l’editor), **Versioni locali** e **Revisione**. **Tutti i testi** porta all’elenco, da cui si riapre un testo salvato o se ne crea uno nuovo. Ogni modifica viene salvata in IndexedDB e, con l’accesso Google, in Firestore. Non lavorare sulla stessa bozza in più schede contemporaneamente.
- Nella scheda **Revisione**, **Conferma e avanza** (`Ctrl+Invio` o `⌘+Invio`) segna il paragrafo come rivisto. Una nuova modifica annulla la conferma di quel paragrafo.
- **Versioni locali** conserva fino a 100 versioni per testo (da non confondere con la cronologia delle versioni di Google Docs), raggruppando la digitazione dopo una pausa di 1,5 secondi. Per confrontare, scegli una versione precedente: le eliminazioni sono barrate e le aggiunte sottolineate. Il ripristino crea una nuova versione se il contenuto cambia.
- **Esporta** scarica un file di testo, copia il contenuto o lo invia a Google Docs. La formattazione a schermo serve solo per la lettura. Cancellando i dati del sito si perdono le cronologie locali e, senza accesso Google, anche i documenti.

## Calendario di revisione e tempi

Il calendario di revisione sta nella scheda **Revisione**, in fondo. È indipendente dai tempi della scrittura programmata.

1. Apri il piano e scegli l’inizio in ora locale e la durata complessiva (30 minuti–7 giorni). La durata include le ore non lavorative. Imposta sessioni di 5–120 minuti e una pausa minima di 0–60 minuti.
2. Seleziona i giorni ammessi ed eventualmente una fascia oraria nella stessa giornata. Il calendario include solo sessioni intere. Se non ce ne sono, amplia la finestra o riduci la durata della sessione.
3. Premi **Salva piano**. Ogni blocco contiene uno o più paragrafi non vuoti, senza spezzarli. I blocchi si adattano se aggiungi o rimuovi paragrafi. Seleziona una sessione per aprire il primo paragrafo ancora da rivedere. La percentuale dipende dalle conferme nell’editor, non dai minuti trascorsi.
4. **Avvia timer** nella scheda Revisione. Il conto alla rovescia continua anche chiudendo la scheda; usa **Sospendi** per conservarne il tempo residuo. A fine sessione puoi avviare la pausa manualmente. Le fasce regolano il calendario, non bloccano l’editor.

Il piano e il timer sono salvati con il documento. Aggiornare il piano reimposta il timer. Rimuoverlo non elimina testo, versioni o conferme. La pianificazione, da sola, non invia dati a Google e non effettua modifiche automatiche: lo fa soltanto la scrittura programmata, quando la avvii.

## Scrittura programmata (dimostratore didattico)

Revisio può far «scrivere» un testo già pronto in un documento Google a piccoli frammenti, seguendo le sessioni del piano. La cronologia delle versioni del documento mostrerà una stesura graduale che non è mai avvenuta: serve a mostrare, in aula o in un saggio, quanto quella cronologia sia fragile come prova di autorialità, e a mettere alla prova i sistemi di rilevamento. Non usarla per presentare come stesura progressiva un testo che non lo è.

### Come funziona

- **Accesso e documento.** Revisio si collega al tuo account Google con OAuth (tramite Firebase) e la scrittura opera su un solo documento: quello di cui incolli l’indirizzo o l’ID (`documentId`), oppure uno nuovo creato per l’occasione. Le modifiche passano dall’API di Google Docs (`documents.batchUpdate`).
- **Coda remota e scheduler.** All’avvio il testo e il piano vengono accodati su un servizio Google Apps Script installato nel tuo account (cartella `apps-script`). Un trigger a tempo lo attiva ogni minuto dai server di Google: dopo l’avvio il computer può restare spento.
- **Unità e durata.** La bozza già pronta viene divisa in sessioni secondo i tempi scelti, su una durata complessiva da 10 minuti a una settimana; dentro ogni sessione il servizio inserisce parole singole o blocchi di parole, fino al numero massimo che indichi.
- **Non solo accodamenti.** La scrittura non è una sequenza lineare di aggiunte. Il servizio inserisce sequenze intermedie: refusi cancellati e riscritti, piccole correzioni (una parola o un giro di frase scritto in un modo e subito sostituito), ripensamenti a fine frase. A fine sessione esegue una revisione: torna indietro nel documento, dall’alto in basso, e corregge i passi lasciati in bozza e i refusi sfuggiti.
- **Pause e fasce orarie.** Tra un inserimento e l’altro passano pause variabili: l’irregolarità del ritmo, le soste tra una raffica e la successiva, le attese a fine frase e a fine capoverso. Le sessioni cadono solo nei giorni e nella fascia oraria scelti nel piano, e fuori da quelle non viene scritto nulla.

### Installare il servizio (una volta)

Revisio chiama il servizio con l’API di Apps Script (`scripts.run`) e il tuo accesso Google: il servizio non ha indirizzi pubblici né chiavi. Perché Google accetti la chiamata, lo script deve appartenere allo stesso progetto Google Cloud del progetto Firebase.

1. Nella console Google Cloud del progetto, in Google Auth Platform → **Accesso ai dati**, aggiungi gli ambiti `…/auth/documents`, `…/auth/spreadsheets`, `…/auth/script.scriptapp` e `…/auth/drive`. Le API sono già attive: le ha attivate lo script di pubblicazione.
2. Su [script.google.com](https://script.google.com) crea un nuovo progetto. In **Impostazioni progetto** attiva «Mostra il file manifest appsscript.json nell’editor» e, in **Progetto Google Cloud Platform (GCP)**, scegli **Cambia progetto** e inserisci il numero stampato dallo script di pubblicazione.
3. Sostituisci il contenuto di `Code.gs` e di `appsscript.json` con i file omonimi della cartella `apps-script`.
4. Nell’editor esegui una volta la funzione `autorizza` e concedi i permessi: servono al trigger che scrive quando Revisio è chiuso.
5. **Esegui il deployment → Nuovo deployment → Eseguibile API**, con accesso «Solo io». Copia l’URL dell’eseguibile API (o l’ID del deployment).
6. In Revisio apri **Impostazioni**, collega Google, incolla l’URL in **Servizio di scrittura** e premi **Prova il collegamento**.

All’accesso Revisio chiede a Google gli stessi tre ambiti dello script (è una condizione di `scripts.run`) e l’accesso a Drive. Il token resta in memoria e scade dopo circa un’ora; la scrittura avviata prosegue comunque, e al rinnovo del permesso, che avviene al primo clic, si torna a vederne lo stato. Per spegnere il servizio archivia il deployment.

Il selettore dei file usa l’API di Google Drive con l’ambito `drive`, cioè l’accesso completo: serve per sfogliare le cartelle e per rinominare, spostare e cestinare anche i file che non ha creato Revisio. Revisio lo usa solo per le azioni che compi nel selettore, per creare il documento nuovo nella cartella scelta e per portarvi il registro di scrittura. Chi ha già collegato Google deve collegarlo di nuovo da Impostazioni per concedere il permesso. Lo script di pubblicazione attiva l’API; su un progetto già configurato basta, da Cloud Shell, `gcloud services enable drive.googleapis.com --project ID_PROGETTO`. Se il selettore non è disponibile, incollare l’indirizzo funziona comunque.

Revisio conosce la versione del servizio che si aspetta: **Prova il collegamento**, in Impostazioni, e il pannello della scrittura avvisano quando in Apps Script gira una versione precedente.

Quando `Code.gs` cambia, incolla la nuova versione nell’editor e pubblica: **Esegui il deployment → Gestisci deployment → Modifica → Versione: Nuova versione → Esegui il deployment**. L’URL resta lo stesso.

### Uso

**Scrittura programmata** è un percorso in cinque passi, con un riepilogo sempre visibile. Le scelte restano salvate con il testo.

1. **Testo.** Il testo aperto, già finito, che il servizio farà comparire nel documento.
2. **Destinazione.** Un documento nuovo, creato nella cartella di Drive che apri nel selettore, oppure uno esistente, scelto sfogliando le cartelle, cercando per titolo in tutto Drive o incollandone l’indirizzo. Nel selettore si crea una cartella (**Nuova cartella**) e, dai tre puntini di ogni riga, si rinomina, si sposta (apri la cartella di destinazione e premi **Sposta qui**) o si mette nel cestino di Drive una cartella, un documento o un foglio. Nulla viene eliminato in modo definitivo. Se il documento nuovo nasce in una cartella, vi viene portato anche il registro di scrittura. In un documento che contiene già del testo la scrittura comincia in fondo, da un nuovo capoverso.
3. **Tempi.** **Avvia subito** oppure un inizio programmato; durata complessiva da 10 minuti (per una dimostrazione) a una settimana; durata delle sessioni e delle pause; giorni e fascia oraria. L’anteprima mostra le sessioni e le parole al minuto richieste, e segnala i piani non credibili. Questi tempi sono indipendenti dal calendario di revisione.
4. **Stesura.** Quattro profili: **Demo dal vivo** (un gesto ogni pochi secondi, senza soste), **Lineare** (solo aggiunte in coda, per confronto), **Naturale** (raffiche e soste, refusi, revisione di fine sessione), **Tormentata** (molti ripensamenti). **Regola i dettagli** apre i cursori: velocità, regolarità, refusi, ripensamenti, parole per inserimento, ritmo uniforme, revisione di fine sessione. Qui si sceglie anche il modello per la prima stesura (nessuno, Claude, Gemini; chiavi in Impostazioni): **Genera l’anteprima delle alterazioni** interroga il modello una sola volta e mostra l’elenco, con la bozza barrata e la versione finale; togliendo la spunta se ne escludono alcune. All’avvio l’anteprima viene riusata.
5. **Avvio.** Una lista di controlli (testo, Google, servizio e sua versione, tempi, destinazione, chiave del modello) indica che cosa manca, con il collegamento per rimediare. Poi **Avvia adesso** o **Programma la scrittura**.

Dopo l’avvio la sezione mostra il **Monitor**: stato e avanzamento, l’elenco dei gesti man mano che avvengono (scrittura, refuso, cancellazione, bozza, correzione, ripensamento, revisione, sosta), i conteggi e i comandi.

- **Prossimo gesto adesso** fa scattare subito il gesto successivo, saltando la sosta o la pausa in corso: serve in aula. Risponde in pochi secondi.
- **Ferma** sospende; **Riprendi dal punto raggiunto** continua nello stesso documento, con i tempi impostati, per il solo testo che resta, e alla prima fine di sessione rivede anche i passi rimasti in bozza. La ripresa richiede che il testo non sia cambiato dopo l’avvio.
- **Nuova scrittura** riapre il percorso. **Tutte le scritture** elenca i testi con lo stato della loro scrittura.
- A ogni avvio il servizio crea un foglio Google, il **registro di scrittura**, con una riga per gesto: istante, tipo, posizione, caratteri cancellati e testo inserito. Applicando le righe in ordine si ricostruisce il documento in ogni istante: è il riferimento per i test di rilevamento e la fonte da cui Revisio legge i gesti.

Puoi chiudere Revisio a scrittura avviata: prosegue dai server di Google.

### Aula

**Aula** (o **Mostra in aula** dal Monitor) apre la vista da proiettare. Occupa tutta la finestra e non mostra account, chiavi né dati tecnici.

- A sinistra il documento com’è in questo momento, ricostruito dal registro: i segni distinguono il refuso corretto, la correzione immediata, la bozza in attesa di revisione e il passo rivisto a fine sessione; il testo appena cancellato resta visibile, barrato, per qualche secondo. I segni differiscono per colore e per tratto.
- A destra **Che cosa racconta la cronologia** mette a confronto ciò che la cronologia di Google fa credere («Sembra») e ciò che è accaduto («In realtà»), con i conteggi e gli ultimi gesti.
- **Dal vivo** segue la scrittura in corso; **Prossimo gesto adesso**, o la barra spaziatrice, fa scattare subito il gesto successivo.
- **Rivedi dall’inizio** riproduce la scrittura, anche conclusa: avvio e pausa (barra spaziatrice), cursore per tornare su un passaggio, velocità 1×, 5× o 20×. Le attese lunghe sono accorciate a quindici secondi.
- Il tema è scuro; il pulsante con il sole passa a un tema chiaro ad alto contrasto, per le aule luminose. **A−** e **A+** regolano la grandezza del testo. A mezza larghezza la vista si dispone su una colonna, per affiancarla alla cronologia delle versioni aperta in Google Docs.

### Limiti

- Il servizio scrive una o più parole per volta, non singoli tasti, perché l’API di Google Docs ammette circa una scrittura al secondo per utente. La dimensione delle revisioni è quindi un indizio rilevabile.
- Il testo viene sempre aggiunto in fondo al documento. Durante la scrittura non modificare il documento a mano: le cancellazioni dei refusi e dei ripensamenti agiscono sulle ultime battute.
- I ripensamenti riscrivono le stesse parole cancellate. I refusi sono inversioni, doppie e lettere saltate. Solo le alterazioni proposte da Claude o Gemini cambiano davvero le parole tra bozza e testo finale.
- Con Claude o Gemini il testo viene inviato dal browser ad Anthropic o a Google, a consumo sulla tua chiave. La chiave resta nel `localStorage` di quel browser: non viene sincronizzata né inviata al servizio di scrittura.
- La revisione di fine sessione usa le posizioni nel documento: se il documento viene modificato a mano durante la scrittura, le correzioni finiscono nel punto sbagliato.
- Se il servizio non dà segnali da più di cinque minuti mentre una scrittura risulta attiva, Revisio lo segnala: di solito basta fermare e riprendere.
- Il servizio esegue una scrittura per volta: un nuovo avvio interrompe quella in corso. Apps Script limita il tempo giornaliero di esecuzione dei trigger a circa 90 minuti con un account Google personale e a 6 ore con un account Workspace; le pause tra le sessioni non lo consumano. Il passo **Tempi** avvisa quando il giorno più carico del piano supera questi valori: oltre il limite la scrittura si ferma fino al giorno dopo.
- Un testo può arrivare a 600.000 caratteri. Fino a 100.000 il servizio lo conserva nelle proprie proprietà; oltre, in un secondo foglio (`testo`) del registro di scrittura, e lo rilegge subito per verificare che sia identico. Non cancellare quel foglio a scrittura in corso.
- Il testo inviato è quello presente all’avvio. Le modifiche successive nell’editor non raggiungono il documento.

## Struttura del progetto

- `app/` — interfaccia: struttura e navigazione (`page.tsx`), editor, versioni locali, calendario e tempi (`planner.tsx`), percorso guidato e Monitor della scrittura programmata (`writing.tsx`), vista per l’aula (`aula.tsx`), guida illustrata (`guide.tsx`, immagini in `public/guida`), impostazioni (`settings.tsx`), manifest e icone dell’app installabile.
- `lib/` — logica: documenti e versioni (`document.ts`), piano e timer (`planning.ts`), chiamata al servizio (`drip.ts`), alterazioni con Claude o Gemini (`alter.ts`), ricostruzione del documento dagli eventi (`replay.ts`), cartelle e file di Google Drive (`drive.ts`, `app/drive.tsx`), lettura dei file Word (`docx.ts`), Firebase (`firebase.ts`), fusione dei documenti sincronizzati (`sync.ts`), esportazione (`google.ts`), impostazioni del browser (`settings.ts`), archivio locale (`storage.ts`).
- `apps-script/` — il servizio di scrittura da installare in Google Apps Script.
- `scripts/firebase-setup.sh`, `firebase.json`, `firestore.rules` — pubblicazione e regole di accesso.
- `public/` — icone e service worker. `tests/` — test eseguiti con `npm test`.

## Esportare in Google Docs

L’esportazione usa l’ambito `drive.file` e agisce soltanto sui file creati con l’app. Per revocare il consenso usa le [connessioni del tuo account Google](https://myaccount.google.com/connections).

L’esportazione è manuale e unidirezionale. La prima crea un documento, le successive possono aggiornarne il testo o collegare una nuova copia. Il nome su Drive non viene modificato dagli aggiornamenti. Revisio usa `requiredRevisionId`: se la revisione non è più valida, ad esempio dopo modifiche online, l’aggiornamento viene rifiutato. Controlla la versione online prima di procedere. Non viene trasferita la cronologia locale.

## Aggiornare le schermate della Guida

Le immagini della Guida vengono dall’app in esecuzione, con Google, il servizio e il modello simulati: nessun dato reale vi entra. Quando l’interfaccia cambia si rigenerano, insieme alle posizioni dei numeri (`app/guide-shots.json`). Servono Playwright per Python e Chrome.

```
NEXT_PUBLIC_TEST_TOKEN=prova npm run build
python3 -m http.server 3000 --bind 127.0.0.1 -d out &
python3 scripts/guida-schermate.py
```

Poi si ricompila senza la variabile di prova, che serve solo a questo script.

## Verifica

`npm.cmd test` esegue i test locali con risposte simulate di Google, Claude e Gemini, compresi il servizio di scrittura, eseguito con un orologio virtuale, e la fusione dei documenti sincronizzati. `npm.cmd run build` genera il sito statico nella cartella `out`. L’accesso, Firestore e le scritture reali si verificano solo sul progetto Firebase configurato.
