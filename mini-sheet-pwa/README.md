# Mini-Foglio di Calcolo (PWA)

**Sito pubblicato:** https://TUO-USERNAME.github.io/mini-sheet-pwa/ (oppure https://mini-sheet-pwa.vercel.app)

Foglio di calcolo 100 x 100 (A1:CV100) con motore di formule scritto da zero, installabile come PWA e utilizzabile offline. Nessun dato lascia il dispositivo: il contenuto viene salvato solo nel `localStorage` del browser.

## Avvio in locale

Il service worker richiede un server HTTP (non `file://`):

```bash
python -m http.server 8000
```

Poi aprire http://localhost:8000/

## Deploy

### GitHub Pages
1. Creare un repository pubblico `mini-sheet-pwa` e caricare il contenuto di questa cartella nella root.
2. `git init`, `git add .`, `git commit -m "Prima versione"`, `git branch -M main`, `git remote add origin https://github.com/TUO-USERNAME/mini-sheet-pwa.git`, `git push -u origin main`.
3. Settings, Pages, Source: Deploy from a branch, branch `main`, cartella `/ (root)`, Save.
4. Dopo 1-2 minuti il sito e' su `https://TUO-USERNAME.github.io/mini-sheet-pwa/`.

Tutti i percorsi sono relativi (`./js/app.js`, `./sw.js`), `start_url` e `scope` del manifest sono `./`, quindi la PWA funziona nel sottopercorso del repository.

### Vercel
1. Add New, Project, scegliere il repository `mini-sheet-pwa`.
2. Framework Preset: Other. Build Command, Output Directory e Install Command vuoti. Deploy.
3. Ogni `git push` su `main` ripubblica automaticamente.

## Funzioni implementate

| Funzione | Esempio |
|---|---|
| SOMMA | `=SOMMA(A1:A5)` |
| MEDIA | `=MEDIA(A1:A5)` |
| CONTA | `=CONTA(A1:A5)` |
| CONTA.VALORI | `=CONTA.VALORI(A1:A5)` |
| SOMMA.SE | `=SOMMA.SE(A1:A10;">5")` |
| CONTA.SE | `=CONTA.SE(A1:A10;">5")` |
| MEDIA.SE | `=MEDIA.SE(A1:A10;">5")` |
| MAX, MIN | `=MAX(A1:A5)` |
| SE (extra) | `=SE(A1>3;"alto";"basso")` |
| CONCAT (extra) | `=CONCAT(A1;" ";B1)` |
| ARROTONDA (extra) | `=ARROTONDA(3,14159;2)` |

- Riferimenti singoli (`A1`, `$A$1`) e intervalli (`A1:B5`, anche su piu' colonne).
- Operatori `+ - * / ^ &`, confronti `= <> < > <= >=` e parentesi con precedenza corretta.
- Criteri nelle funzioni condizionali: `">5"`, `"<=3"`, `"<>0"`, `"testo"`, numeri, caratteri jolly `*` e `?`.
- Errori: `#DIV/0!`, `#VALORE!`, `#RIF!`, `#NOME?`, `#CIRC!` (riferimento circolare). Passando il mouse su una cella in errore o selezionandola, la barra di stato mostra il messaggio esteso.
- Separatore degli argomenti: `;` (accettata anche `,`). Decimali con `.` o `,`.

Un intervallo che contiene la cella della formula stessa (es. `E1` = `=SOMMA(A1:CV100)`) ignora quella cella invece di segnalare un errore: serve a rispettare il caso di test 5. I cicli reali (`A1`=`=B1`, `B1`=`=A1` oppure `C1`=`=C1`) sono rilevati e segnalati.

### Tastiera e interfaccia
Frecce, Tab / Shift+Tab, Invio / Shift+Invio, PageUp / PageDown, Home, Ctrl+Home, End, Ctrl+End, F2 per modificare, digitazione diretta per sovrascrivere, Canc per svuotare, Esc per annullare. Doppio clic (o secondo tocco su mobile) per modificare. Barra della formula con il contenuto grezzo, riga e colonna correnti evidenziate.

## Strategia di virtualizzazione

Nel DOM esistono solo le celle visibili piu' un margine di 4 righe/colonne (circa 500 elementi invece di 10.000). Un contenitore (`.sizer`) ha le dimensioni dell'intero foglio, cosi' la scrollbar nativa rappresenta tutte le 100 x 100 celle. A ogni evento `scroll` (aggregato con `requestAnimationFrame`) si calcolano le righe/colonne visibili da `scrollTop` / `scrollLeft`: le celle uscite dal viewport vengono rimosse e riciclate da un pool, quelle nuove vengono posizionate con `transform: translate`. Intestazioni, riga e colonna correnti seguono la stessa logica, con intestazioni `position: sticky`.

Alternative considerate: `content-visibility: auto` (piu' semplice ma lascia 10.000 nodi nel DOM) e canvas (piu' veloce ma richiede di reimplementare editing e accessibilita').

## Ricalcolo e dipendenze

Ogni formula viene analizzata una sola volta in un albero sintattico. Il motore mantiene un indice inverso `cella -> formule che la usano` e, per gli intervalli, una lista di formule con range (verificata per contenimento, senza espandere 10.000 riferimenti). Quando una cella cambia si raccolgono solo le celle dipendenti (direttamente o indirettamente) e le si ricalcola in ordine topologico; le celle che restano bloccate in un ciclo ricevono `#CIRC!`.

## Casi di test

Eseguiti sul motore con Node.js e sull'interfaccia con un browser Chromium automatizzato (locale).

| # | Caso | Atteso | Risultato |
|---|---|---|---|
| 1 | A1=5, A2=10, A3=`=SOMMA(A1:A2)` | 15 | 15 |
| 2 | B1=0, B2=`=A1/B1` | #DIV/0! | #DIV/0! |
| 3 | C1=`=C1` | errore circolare | #CIRC! |
| 4 | D1=`=CONTA.SE(A1:A10;">5")` con valori misti | 4 | 4 |
| 5 | E1=`=SOMMA(A1:CV100)` su griglia vuota | 0 | 0 |
| 6 | Scorrimento riga 1-100 e ritorno | senza lag | nessun errore, ~500 nodi DOM; da riverificare sul dispositivo reale |
| 7 | Modifica di una cella con 100 dipendenze | < 300 ms | circa 3 ms (102 celle ricalcolate) |
| 8 | Rete disattivata e ricarica | app funzionante | verificato in locale: ricarica da cache con i dati intatti |
| 9 | URL pubblico in incognito, installazione, offline | funzionante | da eseguire dopo il deploy |
| 10 | Nessun 404 in console sull'URL pubblico | nessun 404 | da eseguire dopo il deploy |

Ricalcolo completo di 10.000 celle (di cui ~3.300 formule): circa 18 ms.

## Funzionalita' extra

Salvataggio automatico su `localStorage`, esportazione CSV (separatore `;`), funzioni SE / CONCAT / ARROTONDA, pulsante Installa, tooltip degli errori.

## Note tecniche

- Bootstrap 5.3.3 (solo CSS) e' caricato da CDN e messo in cache dal service worker; se non fosse raggiungibile, l'app resta utilizzabile perche' griglia e layout sono definiti in `css/style.css`.
- Il service worker usa la strategia "cache first con aggiornamento in background": dopo un nuovo deploy la versione aggiornata appare al secondo caricamento. Cambiando i file, incrementare `CACHE` in `sw.js`.
- Dopo la prima visita il service worker puo' richiedere un secondo caricamento per controllare la pagina.
