# Revisio

Editor di testo semplice in italiano, con revisione paragrafo per paragrafo.
Richiede Node.js 24 o superiore e npm. Dalla cartella del progetto, in PowerShell:

```powershell
npm.cmd ci
npm.cmd run dev
```

Apri [http://127.0.0.1:3000](http://127.0.0.1:3000). Usa sempre la stessa origine e lo stesso profilo del browser per ritrovare i tuoi documenti.

## Installare l’app

Revisio è una web app installabile. Per installarla usa la build di produzione:

```powershell
npm.cmd run build
npm.cmd run start
```

Apri [http://127.0.0.1:3000](http://127.0.0.1:3000) in Chrome o Edge e scegli **Installa Revisio** nella barra degli indirizzi. L’app si apre in una finestra propria, con la sua icona. Dopo la prima apertura l’interfaccia resta disponibile anche a server fermo o senza rete; per ricevere gli aggiornamenti e per usare Google il server deve essere avviato. I documenti restano legati all’origine `127.0.0.1:3000` e a questo profilo del browser.

## Pubblicazione online

A ogni aggiornamento di `main` il flusso `.github/workflows/pages.yml` esegue i test e pubblica Revisio su GitHub Pages come sito statico, installabile anche da telefono. Da fare una volta:

1. Nel repository, **Settings → Pages → Source**: scegli **GitHub Actions**. Il sito è pubblico anche se il repository è privato; con un repository privato Pages richiede un piano GitHub a pagamento.
2. In **Settings → Secrets and variables → Actions → Variables** crea `GOOGLE_CLIENT_ID` con l’ID client OAuth.
3. Nel client OAuth aggiungi `https://pbenanti.github.io` alle origini JavaScript autorizzate.

L’indirizzo sarà `https://pbenanti.github.io/Revisio/`. I documenti restano nel browser in cui vengono scritti: la versione online e quella locale non li condividono.

## Uso e conservazione dei dati

- **Importa testo** crea un nuovo documento da testo incollato o da un file UTF-8 `.txt` o `.md`. Il Markdown resta testo semplice. Limiti: 100.000 caratteri UTF-16 e 500 paragrafi.
- **Documenti** riapre un testo salvato o crea una pagina vuota. Ogni modifica viene salvata in IndexedDB. Non lavorare sulla stessa bozza in più schede contemporaneamente.
- **Conferma e avanza** (`Ctrl+Invio` o `⌘+Invio`) segna il paragrafo come rivisto. Una nuova modifica annulla la conferma di quel paragrafo.
- **Cronologia** conserva fino a 100 versioni locali per documento, raggruppando la digitazione dopo una pausa di 1,5 secondi. Per confrontare, scegli una versione precedente: le eliminazioni sono barrate e le aggiunte sottolineate. Il ripristino crea una nuova versione se il contenuto cambia.
- **Esporta** scarica un file di testo, copia il contenuto o lo invia a Google Docs. La formattazione a schermo serve solo per la lettura. Cancella i dati del sito solo dopo aver esportato i documenti: cancellandoli si perdono anche le cronologie locali.

## Pianificazione

1. Apri **Pianificazione** e scegli l’inizio in ora locale e la durata complessiva (30 minuti–7 giorni). La durata include le ore non lavorative. Imposta sessioni di 5–120 minuti e una pausa minima di 0–60 minuti.
2. Seleziona i giorni ammessi ed eventualmente una fascia oraria nella stessa giornata. Il calendario include solo sessioni intere. Se non ce ne sono, amplia la finestra o riduci la durata della sessione.
3. Premi **Salva piano**. Ogni blocco contiene uno o più paragrafi non vuoti, senza spezzarli. I blocchi si adattano se aggiungi o rimuovi paragrafi. Seleziona una sessione per aprire il primo paragrafo ancora da rivedere. La percentuale dipende dalle conferme nell’editor, non dai minuti trascorsi.
4. **Avvia timer** in Pianificazione o nell’editor. Il conto alla rovescia continua anche chiudendo la scheda; usa **Sospendi** per conservarne il tempo residuo. A fine sessione puoi avviare la pausa manualmente. Le fasce regolano il calendario, non bloccano l’editor.

Il piano e il timer sono salvati per documento nello stesso browser. Aggiornare il piano reimposta il timer. Rimuoverlo non elimina testo, versioni o conferme. La pianificazione, da sola, non invia dati a Google e non effettua modifiche automatiche: lo fa soltanto la scrittura programmata, quando la avvii.

## Scrittura programmata (dimostratore didattico)

Revisio può far «scrivere» un testo già pronto in un documento Google a piccoli frammenti, seguendo le sessioni del piano. La cronologia delle versioni del documento mostrerà una stesura graduale che non è mai avvenuta: serve a mostrare, in aula o in un saggio, quanto quella cronologia sia fragile come prova di autorialità, e a mettere alla prova i sistemi di rilevamento. Non usarla per presentare come stesura progressiva un testo che non lo è.

La scrittura è eseguita da un servizio Google Apps Script installato nel tuo account (cartella `apps-script`), attivato ogni minuto dai server di Google: dopo l’avvio il computer può restare spento.

### Installare il servizio (una volta)

Revisio chiama il servizio con l’API di Apps Script (`scripts.run`) e il tuo accesso Google: il servizio non ha indirizzi pubblici né chiavi. Perché Google accetti la chiamata, lo script e il client OAuth di Revisio devono appartenere allo stesso progetto Google Cloud. Configura prima il client OAuth come indicato in «Attivare Google Docs».

1. Nel progetto Google Cloud attiva anche [Apps Script API](https://console.cloud.google.com/apis/library/script.googleapis.com). In Google Auth Platform → **Accesso ai dati** aggiungi gli ambiti `…/auth/documents`, `…/auth/spreadsheets` e `…/auth/script.scriptapp`. Dalla pagina iniziale della console copia il **numero del progetto**.
2. Su [script.google.com](https://script.google.com) crea un nuovo progetto. In **Impostazioni progetto** attiva «Mostra il file manifest appsscript.json nell’editor» e, in **Progetto Google Cloud Platform (GCP)**, scegli **Cambia progetto** e inserisci il numero copiato.
3. Sostituisci il contenuto di `Code.gs` e di `appsscript.json` con i file omonimi della cartella `apps-script`.
4. Nell’editor esegui una volta la funzione `autorizza` e concedi i permessi: servono al trigger che scrive quando Revisio è chiuso.
5. **Esegui il deployment → Nuovo deployment → Eseguibile API**, con accesso «Solo io». Copia l’URL dell’eseguibile API (o l’ID del deployment).
6. In Revisio apri **Pianificazione**, salva un piano, incolla l’URL in **Servizio di scrittura** e premi **Connetti Google per la scrittura**.

Per la scrittura Revisio chiede a Google gli stessi tre ambiti dello script, più ampi di `drive.file`: è una condizione di `scripts.run`. Il token resta in memoria e scade dopo circa un’ora; la scrittura avviata prosegue comunque, e ricollegando Google si torna a vederne lo stato. Per spegnere il servizio archivia il deployment.

### Uso

1. Importa il testo, imposta il piano e salvalo. L’inizio non può essere trascorso da più di cinque minuti: usa il pulsante **Ora**.
2. Regola il ritmo: velocità di battitura, irregolarità, percentuale di refusi poi corretti e di ripensamenti (le ultime parole di una frase cancellate e riscritte). Revisio indica le parole al minuto che ogni sessione richiede e segnala i piani non credibili.
3. Premi **Avvia scrittura**. Il servizio crea un nuovo documento su Drive e, se richiesto, un foglio con il registro di ogni scrittura (istante, evento, caratteri, posizione), utile come riferimento per i test. La prima scrittura arriva entro un minuto. **Ferma** interrompe la scrittura.

### Limiti

- Il servizio scrive una o più parole per volta, non singoli tasti, perché l’API di Google Docs ammette circa una scrittura al secondo per utente. La dimensione delle revisioni è quindi un indizio rilevabile.
- I ripensamenti riscrivono le stesse parole cancellate. I refusi sono inversioni, doppie e lettere saltate.
- Il servizio esegue una scrittura per volta: un nuovo avvio interrompe quella in corso. Apps Script limita il tempo giornaliero di esecuzione dei trigger; le pause tra le sessioni non lo consumano.
- Il testo inviato è quello presente all’avvio. Le modifiche successive nell’editor non raggiungono il documento.

## Attivare Google Docs (facoltativo)

1. Crea o scegli un progetto in [Google Cloud](https://console.cloud.google.com/) e [attiva Google Docs API](https://console.cloud.google.com/apis/library/docs.googleapis.com).
2. Configura la schermata di consenso in Google Auth Platform. In modalità di test aggiungi il tuo account agli utenti di prova. Per l’esportazione l’app richiede solo `https://www.googleapis.com/auth/drive.file`.
3. In [Client](https://console.cloud.google.com/auth/clients) crea un ID client OAuth di tipo **Applicazione web**. Aggiungi `http://127.0.0.1:3000` alle origini JavaScript autorizzate, senza barra finale. Se usi un’altra origine registrala esattamente, inclusa la porta.
4. Crea `.env.local` nella cartella del progetto, seguendo `.env.example`. Dopo `NEXT_PUBLIC_GOOGLE_CLIENT_ID=` incolla solo l’ID client che termina con `.apps.googleusercontent.com`. Non inserire segreti client, chiavi private o token.
5. Riavvia il server (`Ctrl+C`, poi `npm.cmd run dev`). Premi **Connetti Google**, autorizza l’app e scegli **Esporta → Crea in Google Docs**.

Il token di accesso rimane in memoria e si perde al ricaricamento. Per revocare il consenso usa le [connessioni del tuo account Google](https://myaccount.google.com/connections).

L’esportazione è manuale e unidirezionale. La prima crea un documento, le successive possono aggiornarne il testo o collegare una nuova copia. Il nome su Drive non viene modificato dagli aggiornamenti. Revisio usa `requiredRevisionId`: se la revisione non è più valida, ad esempio dopo modifiche online, l’aggiornamento viene rifiutato. Controlla la versione online prima di procedere. Non viene trasferita la cronologia locale.

## Verifica

`npm.cmd test` esegue i test locali con risposte Google simulate, compreso il servizio di scrittura, eseguito con un orologio virtuale. `npm.cmd run build` genera la build di produzione. Per verificare OAuth e le scritture reali occorre un account autorizzato nel progetto configurato.
