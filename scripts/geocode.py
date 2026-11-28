"""Géocode data/private/enquetes.raw.json -> data/enquetes.geojson.

Chaîne de résolution par enquête :
  1. communes listées dans data/lieux.csv  -> geo.api.gouv.fr, repli api-adresse (anciennes communes)
  2. dept:/region: listés dans data/lieux.csv
  3. propriété Notion « Département »
  4. propriété Notion « Région » (si une seule)
  5. aucune géométrie

Centroïde département/région = moyenne des centres de ses communes.
Les réponses API sont mises en cache dans data/geocache.json.
"""
import csv
import json
import time
import unicodedata
import urllib.parse
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DATA = ROOT / "data"
CACHE_PATH = DATA / "geocache.json"

REGIONS = {
    "Auvergne-Rhône-Alpes": "84", "Bourgogne-Franche-Comté": "27", "Bretagne": "53",
    "Centre-Val de Loire": "24", "Corse": "94", "Grand Est": "44", "Hauts-de-France": "32",
    "Île-de-France": "11", "Normandie": "28", "Nouvelle-Aquitaine": "75", "Occitanie": "76",
    "Pays de la Loire": "52", "Provence-Alpes-Côte d Azur": "93",
}

# Champs Notion publiés dans le GeoJSON. Exclus : liens internes (vidéos non floutées,
# Drive, images brutes…) et « Lieu » brut, qui peut citer des personnes.
PUBLIC_FIELDS = {
    "Numéro": "numero", "Nom": "nom", "Type": "type", "Année": "annee",
    "Date de sortie": "date_sortie", "Espèces": "especes", "Marque / Enseigne": "marques",
    "Labels / Certifications": "labels", "Région": "regions", "Département": "departement",
    "Description": "description", "Collaboration": "collaboration",
    "Vidéo YouTube": "video_youtube", "Vidéo Vimeo": "video_vimeo",
    "Communiqué de presse": "communique", "Pétition": "petition",
    "Revue de presse": "revue_presse", "Site de l enquête": "site_enquete",
    "Galerie photos": "galerie_photos",
}

cache = json.loads(CACHE_PATH.read_text()) if CACHE_PATH.exists() else {}


def get_json(url):
    if url in cache:
        return cache[url]
    req = urllib.request.Request(url, headers={"User-Agent": "carte-enquetes/1.0"})
    with urllib.request.urlopen(req, timeout=30) as r:
        data = json.load(r)
    cache[url] = data
    time.sleep(0.1)
    return data


def norm(s):
    s = unicodedata.normalize("NFKD", s.lower().replace("’", "'"))
    return "".join(c for c in s if c.isalnum())


def q(params):
    return urllib.parse.urlencode(params)


def commune(nom, dep):
    hits = get_json("https://geo.api.gouv.fr/communes?" + q(
        {"nom": nom, "codeDepartement": dep, "fields": "nom,code,centre", "limit": 1}))
    if hits and hits[0].get("centre") and (
            hits[0].get("_score", 0) >= 0.6 or norm(hits[0]["nom"]) == norm(nom)):
        h = hits[0]
        return {"nom": h["nom"], "insee": h["code"], "coords": h["centre"]["coordinates"], "source": "geo.api.gouv.fr"}
    # Ancienne commune (fusionnée) : la BAN la connaît encore.
    res = get_json("https://api-adresse.data.gouv.fr/search/?" + q(
        {"q": nom, "type": "municipality", "limit": 5}))
    for f in res.get("features", []):
        p = f["properties"]
        if p.get("depcode") == dep and p.get("score", 0) >= 0.6:
            return {"nom": p["name"], "insee": p["citycode"], "coords": f["geometry"]["coordinates"], "source": "api-adresse"}
    return None


def centroid(kind, code):
    pts = [c["centre"]["coordinates"] for c in get_json(
        f"https://geo.api.gouv.fr/communes?{kind}={code}&fields=centre") if c.get("centre")]
    return [round(sum(p[0] for p in pts) / len(pts), 5), round(sum(p[1] for p in pts) / len(pts), 5)]


def load_overrides():
    out = {}
    with open(DATA / "lieux.csv", newline="") as f:
        for row in csv.DictReader(f):
            out[int(row["numero"])] = row
    return out


def resolve(e, ov, failures):
    num = e["Numéro"]
    if ov and ov["communes"]:
        sites = []
        for item in ov["communes"].split(";"):
            nom, dep = item.split("|")
            hit = commune(nom, dep)
            if hit:
                sites.append(hit)
            else:
                failures.append(f"#{num} commune introuvable : {nom} ({dep})")
                sites.append({"nom": f"{nom} (centre dépt.)", "insee": None,
                              "coords": centroid("codeDepartement", dep), "source": "centroïde département"})
        prec = "commune" if all(s["insee"] for s in sites) else "mixte"
        return sites, prec
    note = (ov or {}).get("note", "")
    if note.startswith("dept:"):
        return [{"nom": f"Département {d}", "insee": None, "coords": centroid("codeDepartement", d),
                 "source": "centroïde département"} for d in note[5:].split(";")], "departement"
    if note.startswith("region:"):
        return [{"nom": f"Région {r}", "insee": None, "coords": centroid("codeRegion", r),
                 "source": "centroïde région"} for r in note[7:].split(";")], "region"
    if e["Département"]:
        d = e["Département"].split(" – ")[0]
        return [{"nom": e["Département"], "insee": None, "coords": centroid("codeDepartement", d),
                 "source": "centroïde département"}], "departement"
    regs = [r for r in e["Région"] if r in REGIONS]
    if len(regs) == 1:
        return [{"nom": regs[0], "insee": None, "coords": centroid("codeRegion", REGIONS[regs[0]]),
                 "source": "centroïde région"}], "region"
    return [], "aucune"


ANONYMISATION = DATA / "private" / "anonymisation.csv"


def anonymise(raw):
    """Retire les noms de personnes des champs publiés.

    Les règles vivent dans data/private/anonymisation.csv (non versionné : le
    versionner republierait les noms). Colonnes : numero, champ, chercher, remplacer.
    Échoue si le fichier manque, si une règle ne s'applique plus, ou si un nom
    subsiste ailleurs dans les champs publiés.
    """
    if not ANONYMISATION.exists():
        raise SystemExit(f"{ANONYMISATION} manquant : publication refusée.")
    by_num = {e["Numéro"]: e for e in raw}
    with open(ANONYMISATION, newline="") as f:
        rules = list(csv.DictReader(f))
    for r in rules:
        e = by_num.get(int(r["numero"]))
        val = (e or {}).get(r["champ"]) or ""
        if r["chercher"] not in val:
            raise SystemExit(f"Règle d'anonymisation #{r['numero']} sans effet : texte introuvable dans « {r['champ']} ».")
        e[r["champ"]] = " ".join(val.replace(r["chercher"], r["remplacer"]).split())
    return [r["chercher"] for r in rules]


def main():
    raw = json.loads((DATA / "private" / "enquetes.raw.json").read_text())
    removed = anonymise(raw)
    overrides = load_overrides()
    features, failures, stats = [], [], {}
    try:
        for e in raw:
            sites, prec = resolve(e, overrides.get(e["Numéro"]), failures)
            stats[prec] = stats.get(prec, 0) + 1
            props = {v: e.get(k) for k, v in PUBLIC_FIELDS.items()}
            props.update(precision=prec, sites=[{k: s[k] for k in ("nom", "insee", "source")} for s in sites])
            if not sites:
                geom = None
            elif len(sites) == 1:
                geom = {"type": "Point", "coordinates": sites[0]["coords"]}
            else:
                geom = {"type": "MultiPoint", "coordinates": [s["coords"] for s in sites]}
            features.append({"type": "Feature", "id": e["Numéro"], "geometry": geom, "properties": props})
    finally:
        CACHE_PATH.write_text(json.dumps(cache, ensure_ascii=False))
    out = DATA / "enquetes.geojson"
    text = json.dumps({"type": "FeatureCollection", "features": features}, ensure_ascii=False, indent=2)
    leaks = [s for s in removed if s in text]
    if leaks:
        raise SystemExit(f"Anonymisation incomplète, {len(leaks)} occurrence(s) restante(s) : publication refusée.")
    out.write_text(text)
    print(f"{len(features)} features -> {out}")
    print("précision :", stats)
    for f in failures:
        print("ÉCHEC", f)


if __name__ == "__main__":
    main()
