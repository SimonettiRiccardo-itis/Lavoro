var xhr = new XMLHttpRequest();
xhr.open("GET", "dati_2.json", true);

xhr.onload = function () {
  if (xhr.status === 200 || xhr.status === 0) {
    try {
      var dati = JSON.parse(xhr.responseText);
      if (dati && dati.length > 0) {
        var colonne = Object.keys(dati[0]);

        var html = "<table border='1'><tr>";
        for (var i = 0; i < colonne.length; i++) {
          html += "<th>" + colonne[i] + "</th>";
        }
        html += "</tr>";

        for (var r = 0; r < dati.length; r++) {
          html += "<tr>";
          for (var c = 0; c < colonne.length; c++) {
            var valore = dati[r][colonne[c]] !== null ? dati[r][colonne[c]] : "";
            html += "<td>" + valore + "</td>";
          }
          html += "</tr>";
        }

        html += "</table>";
        
        var tabellaDiv = document.getElementById("tabella");
        if (tabellaDiv) {
          tabellaDiv.innerHTML = html;
        } else {
          console.error("Elemento con id 'tabella' non trovato nel documento HTML.");
        }
      }
    } catch (e) {
      console.error("Errore nel parsing del JSON:", e);
    }
  } else {
    console.error("Errore nel caricamento del file dati. Stato: " + xhr.status);
  }
};

xhr.send();

html
<!DOCTYPE html>
<html lang="it">
<head>
    <meta charset="UTF-8">
    <title>Visualizza Dati</title>
</head>
<body>
    <h2>Tabella Dati COVID-19</h2>
    <!-- Contenitore in cui verrà inserita la tabella -->
    <div id="tabella"></div>

    <script src="script_2.js"></script>
</body>
</html>
