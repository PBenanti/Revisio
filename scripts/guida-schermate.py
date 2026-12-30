"""Rigenera le schermate della Guida (public/guida) e le posizioni dei numeri (app/guide-shots.json).

Uso, dalla cartella del progetto:
    NEXT_PUBLIC_TEST_TOKEN=prova npm run build
    python3 -m http.server 3000 --bind 127.0.0.1 -d out &
    python3 scripts/guida-schermate.py
Richiede Playwright per Python e Chrome. Google, Claude e il servizio di scrittura sono simulati:
nessun dato reale entra nelle immagini.
"""
import json, time
from playwright.sync_api import sync_playwright

CHROME = "/usr/bin/google-chrome"
started = int(time.time() * 1000) - 9 * 60 * 1000
doc = {"text": "", "list": []}
def put(dt, kind, text):
    doc["list"].append([started + dt * 1000, kind, len(doc["text"]), 0, text]); doc["text"] += text
def cut(dt, kind, count):
    doc["text"] = doc["text"][:-count]; doc["list"].append([started + dt * 1000, kind, len(doc["text"]), count, ""])
def swap(dt, kind, old, new):
    at = doc["text"].index(old); doc["list"].append([started + dt * 1000, kind, at, len(old), new]); doc["text"] = doc["text"].replace(old, new)
put(5, "scrittura", "Viviamo in un "); put(8, "refuso", "modno "); cut(10, "cancellazione", 6); put(12, "scrittura", "mondo ")
put(16, "scrittura", "che ci chiede di essere sempre più veloci. "); put(22, "bozza", "Rispondiamo ai messaggi appena arrivano")
put(30, "scrittura", ", ascoltiamo podcast mentre cuciniamo e pianifichiamo la giornata di domani.\n\n")
put(95, "sosta", ""); put(140, "scrittura", "Eppure, c’è qualcosa di "); put(150, "bozza", "importante"); cut(153, "cancellazione", 10); put(155, "correzione", "prezioso")
put(160, "scrittura", " che rischiamo di perdere in questa fretta continua"); cut(200, "ripensamento", 15); put(206, "scrittura", "corsa continua: ")
put(215, "refuso", "la capactià "); cut(218, "cancellazione", 12); put(220, "scrittura", "la capacità "); put(240, "scrittura", "di prestare attenzione.")
swap(400, "revisione", "Rispondiamo ai messaggi appena arrivano", "Rispondiamo ai messaggi mentre camminiamo")
events = doc["list"]
state = {"active": False, "n": len(events) - 1}

def status():
    if not state["active"]: return {"state": "none", "version": 4}
    return {"state": "active", "position": 310, "length": 1122, "started": started, "stint": 1, "stints": 2, "waitingUntil": 0, "resumable": False,
            "counts": {"writes": 9, "typos": 2, "rethinks": 1, "fixes": 1, "revisions": 0}, "error": "", "docId": "1AbCdEfGhIjKlMnOpQrStUvWxYz012345",
            "sheetId": "s" * 24, "version": 4, "events": state["n"], "beat": started, "stalled": False}

def service(route):
    body = json.loads(route.request.post_data); name = body["function"]
    if name == "avvia": state["active"] = True
    if name == "avanti": state["n"] = len(events)
    if name == "eventi":
        start = body["parameters"][0]["from"]
        result = {"events": events[start:state["n"]], "next": state["n"], "total": state["n"], "started": started, "stints": []}
    else: result = status()
    route.fulfill(status=200, content_type="application/json", body=json.dumps({"done": True, "response": {"result": result}}))

def model(route):
    edits = [{"final": "mentre camminiamo", "draft": "appena arrivano", "when": "sweep"}, {"final": "prezioso", "draft": "importante", "when": "inline"},
             {"final": "sempre più veloci", "draft": "sempre più rapidi", "when": "sweep"}, {"final": "certa dose di coraggio", "draft": "certa quantità di coraggio", "when": "inline"}]
    route.fulfill(status=200, content_type="application/json", body=json.dumps({"content": [{"type": "text", "text": json.dumps({"edits": edits})}]}))

DOC, SHEET, FOLDER = ("application/vnd.google-apps." + kind for kind in ("document", "spreadsheet", "folder"))
files = [
    {"id": "f-corso", "name": "Corso di Ethics of AI", "mimeType": FOLDER, "modifiedTime": "2026-12-20T08:00:00Z", "parents": ["root"]},
    {"id": "f-saggi", "name": "Saggi", "mimeType": FOLDER, "modifiedTime": "2026-12-10T08:00:00Z", "parents": ["root"]},
    {"id": "1AbCdEfGhIjKlMnOpQrStUvWxYz012345", "name": "Saggio di prova", "mimeType": DOC, "modifiedTime": "2026-12-30T08:00:00Z", "parents": ["root"]},
    {"id": "1BbCdEfGhIjKlMnOpQrStUvWxYz012345", "name": "Saggio sulla cronologia delle versioni", "mimeType": DOC, "modifiedTime": "2026-12-27T08:00:00Z", "parents": ["root"]},
    {"id": "1CbCdEfGhIjKlMnOpQrStUvWxYz012345", "name": "Registro di scrittura", "mimeType": SHEET, "modifiedTime": "2026-12-12T08:00:00Z", "parents": ["root"]},
    {"id": "1DbCdEfGhIjKlMnOpQrStUvWxYz012345", "name": "Dimostrazione in aula", "mimeType": DOC, "modifiedTime": "2026-12-18T08:00:00Z", "parents": ["f-corso"]},
]
def drive(route):
    """Un Drive in memoria: elenco per cartella o per titolo, creazione, rinomina, spostamento, cestino."""
    from urllib.parse import urlparse, parse_qs
    request = route.request; url = urlparse(request.url); params = parse_qs(url.query); body = json.loads(request.post_data or "{}")
    answer = {}
    if request.method == "GET" and url.path.endswith("/files"):
        q = params["q"][0]
        if q.startswith("name contains"):
            word = q.split("'")[1].lower(); found = [f for f in files if word in f["name"].lower()]
        else:
            parent = q.split("'")[1]; found = [f for f in files if parent in f["parents"]]
        answer = {"files": sorted([f for f in found if not f.get("trashed")], key=lambda f: (f["mimeType"] != FOLDER, f["name"]))}
    elif request.method == "POST":
        answer = {"id": f"nuovo-{len(files)}", "modifiedTime": "2026-12-30T09:00:00Z", **body}; files.append(answer)
    else:
        answer = next(f for f in files if f["id"] == url.path.split("/")[-1])
        if request.method == "PATCH":
            answer.update(body)
            if "addParents" in params: answer["parents"] = params["addParents"]
    route.fulfill(status=200, content_type="application/json", body=json.dumps(answer))

shots = {}
def shoot(page, name, marks, area=None, pad=0):
    """Salva la schermata e, per ogni selettore, la posizione del numero in percentuale."""
    view = page.viewport_size
    clip = {"x": 0, "y": 0, "width": view["width"], "height": view["height"]}
    if area:
        box = page.locator(area).first.bounding_box()
        clip = {"x": max(0, box["x"] - pad), "y": max(0, box["y"] - pad), "width": min(view["width"], box["width"] + 2 * pad), "height": min(view["height"] - max(0, box["y"] - pad), box["height"] + 2 * pad)}
    page.screenshot(path=f"public/guida/{name}.png", clip=clip)
    points = []
    for selector in marks:
        box = page.locator(selector).first.bounding_box()
        # i blocchi portano il numero sull'angolo, le parole nel testo lo portano a sinistra, per non coprirle
        x, y = (box["x"] - 15, box["y"] + box["height"] / 2) if box["height"] < 40 and box["width"] < 600 else (box["x"] + 2, box["y"] + 2)
        points.append([round(min(98, max(2, (x - clip["x"]) / clip["width"] * 100)), 1), round(min(97, max(2, (y - clip["y"]) / clip["height"] * 100)), 1)])
    shots[name] = {"width": round(clip["width"]), "height": round(clip["height"]), "marks": points}

with sync_playwright() as p:
    browser = p.chromium.launch(executable_path=CHROME, args=["--no-sandbox"])
    page = browser.new_page(viewport={"width": 1280, "height": 800})
    page.route("https://script.googleapis.com/**", service); page.route("https://api.anthropic.com/**", model); page.route("https://www.googleapis.com/drive/**", drive)
    page.add_init_script("localStorage.setItem('revisio-service','https://script.googleapis.com/v1/scripts/AKfycb_deployment-0123456789:run'); localStorage.setItem('revisio-model', JSON.stringify({provider:'claude',keys:{claude:'sk-ant-prova-0000',gemini:''},models:{claude:'',gemini:''}})); localStorage.setItem('revisio-theme','light');")
    page.goto("http://127.0.0.1:3000"); page.wait_for_selector(".side nav"); page.wait_for_timeout(800)
    shoot(page, "panoramica", [".side nav", ".side-status", ".tabs", ".actions"])

    page.click(".side nav >> text=Impostazioni"); page.wait_for_selector(".settings-page"); page.set_viewport_size({"width": 1280, "height": 1300}); page.wait_for_timeout(300)
    top = page.locator(".settings-page section >> nth=1").bounding_box(); bottom = page.locator(".settings-page section >> nth=3").bounding_box()
    page.evaluate("document.querySelector('.settings-page').dataset.shot = '1'")
    view = {"x": top["x"] - 12, "y": top["y"] - 12, "width": top["width"] + 24, "height": bottom["y"] + bottom["height"] - top["y"] + 24}
    page.screenshot(path="public/guida/impostazioni.png", clip=view)
    def at(selector):
        box = page.locator(selector).first.bounding_box()
        return [round((box["x"] - view["x"] + 2) / view["width"] * 100, 1), round((box["y"] - view["y"] + 2) / view["height"] * 100, 1)]
    shots["impostazioni"] = {"width": round(view["width"]), "height": round(view["height"]), "marks": [at(".settings-page section >> nth=1 >> input"), at("text=Prova il collegamento"), at(".panel-grid"), at(".choices")]}
    page.set_viewport_size({"width": 1280, "height": 800})

    page.click(".side nav >> text=Scrittura programmata"); page.wait_for_selector(".steps")
    page.click("text=Continua: Destinazione"); page.click("text=Un documento esistente"); page.wait_for_selector(".drive li"); page.click(".drive-item >> text=Saggio di prova")
    page.click("[aria-label='Azioni per Saggio sulla cronologia delle versioni']"); page.wait_for_timeout(200)
    page.set_viewport_size({"width": 1280, "height": 1020})
    shoot(page, "destinazione", [".options", ".crumbs", ".drive ul", ".drive-actions", ".rail"], area="main.content")
    page.click("[aria-label='Azioni per Saggio sulla cronologia delle versioni']")
    page.click("text=Continua: Tempi"); page.wait_for_timeout(200)
    shoot(page, "tempi", [".options", ".panel-grid", ".weekdays", ".timeline"], area="main.content")
    page.click("text=Continua: Stesura"); page.click("text=Regola i dettagli"); page.click("text=Genera l’anteprima delle alterazioni"); page.wait_for_selector(".edit-list"); page.uncheck(".edit-list input >> nth=2")
    page.set_viewport_size({"width": 1280, "height": 1240}); page.wait_for_timeout(200)
    shoot(page, "stesura", [".options.four", ".sliders", ".choices", ".edit-list"], area="main.content")
    page.set_viewport_size({"width": 1280, "height": 760})
    page.click("text=Continua: Avvio"); page.wait_for_timeout(300)
    shoot(page, "avvio", [".checks", ".big"], area="main.content")
    page.click("text=Avvia adesso"); page.wait_for_selector(".feed li"); page.set_viewport_size({"width": 1280, "height": 980}); page.wait_for_timeout(400)
    shoot(page, "monitor", [".state", ".wz-actions", ".feed", ".counters"], area="main.content")

    page.set_viewport_size({"width": 1280, "height": 900})
    top = "document.querySelector('.aula').scrollTo(0, 0)"
    page.click("text=Mostra in aula"); page.wait_for_selector(".aula-page span"); page.wait_for_timeout(1200); page.evaluate(top)
    shoot(page, "aula", [".aula-page", ".aula-legend", ".aula-compare", ".aula-tools", ".aula-bar"])
    page.keyboard.press("Space"); page.wait_for_selector(".aula-page .m-revised"); page.wait_for_timeout(300); page.evaluate(top)
    shoot(page, "aula-revisione", [".aula-page .m-revised"])
    page.click("text=Rivedi dall’inizio"); page.wait_for_timeout(5200); page.click("[aria-label=Pausa]"); page.wait_for_timeout(200); page.evaluate(top)
    shoot(page, "aula-riproduzione", [".aula-bar", ".aula-page .m-draft"])
    page.click("[title^='Tema chiaro']"); page.set_viewport_size({"width": 700, "height": 800}); page.wait_for_timeout(300); page.evaluate(top)
    shoot(page, "aula-chiara", [])
    browser.close()

json.dump(shots, open("app/guide-shots.json", "w"), indent=1)
print("schermate:", ", ".join(shots))
