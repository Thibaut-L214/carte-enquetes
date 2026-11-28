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
import re
import statistics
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
REGION_NAMES = {code: nom for nom, code in REGIONS.items()}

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


def commune(nom, dep):
    hits = get_json("https://geo.api.gouv.fr/communes?" + urllib.parse.urlencode(
        {"nom": nom, "codeDepartement": dep, "fields": "nom,code,centre", "limit": 1}))
    if hits and hits[0].get("centre") and (
            hits[0].get("_score", 0) >= 0.6 or norm(hits[0]["nom"]) == norm(nom)):
        h = hits[0]
        return {"nom": h["nom"], "insee": h["code"], "coords": h["centre"]["coordinates"], "source": "geo.api.gouv.fr"}
    # Ancienne commune (fusionnée) : la BAN la connaît encore.
    res = get_json("https://api-adresse.data.gouv.fr/search/?" + urllib.parse.urlencode(
        {"q": nom, "type": "municipality", "limit": 5}))
    for f in res.get("features", []):
        p = f["properties"]
        if p.get("depcode") == dep and p.get("score", 0) >= 0.6:
            return {"nom": p["name"], "insee": p["citycode"], "coords": f["geometry"]["coordinates"], "source": "api-adresse"}
    return None


def centroid(kind, code):
    pts = [c["centre"]["coordinates"] for c in get_json(
        f"https://geo.api.gouv.fr/communes?{kind}={code}&fields=centre") if c.get("centre")]
    return [round(statistics.fmean(p[0] for p in pts), 5), round(statistics.fmean(p[1] for p in pts), 5)]


def area(nom, kind, code):
    """Site approximatif : centroïde d'un département (kind=codeDepartement) ou d'une région."""
    source = "centroïde département" if kind == "codeDepartement" else "centroïde région"
    return {"nom": nom, "insee": None, "coords": centroid(kind, code), "source": source}


def load_overrides():
    """data/lieux.csv : sans communes, « note » doit être dept:CODE[;CODE] ou region:CODE[;CODE].

    Avec des communes, « note » n'est qu'un commentaire.
    """
    out = {}
    with open(DATA / "lieux.csv", newline="", encoding="utf-8") as f:
        for line, row in enumerate(csv.DictReader(f), start=2):
            note = row["note"] or ""
            if not row["communes"] and not re.fullmatch(r"(dept|region):\w+(;\w+)*", note):
                raise SystemExit(f"lieux.csv, ligne {line} : sans commune, la note « {note} » doit être dept:CODE ou region:CODE.")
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
                sites.append(area(nom, "codeDepartement", dep))
        prec = "commune" if all(s["insee"] for s in sites) else "mixte"
        return sites, prec
    note = (ov or {}).get("note", "")
    if note.startswith("dept:"):
        return [area(f"Dépt. {d}", "codeDepartement", d) for d in note[5:].split(";")], "departement"
    if note.startswith("region:"):
        return [area(REGION_NAMES.get(r, f"Région {r}"), "codeRegion", r) for r in note[7:].split(";")], "region"
    if e["Département"]:
        d = e["Département"].split(" – ")[0]
        return [area(e["Département"], "codeDepartement", d)], "departement"
    regs = [r for r in e["Région"] if r in REGIONS]
    if len(regs) == 1:
        return [area(regs[0], "codeRegion", REGIONS[regs[0]])], "region"
    return [], "aucune"


PLACEHOLDER = re.compile(r"[\s\-–—]*")


def drop_placeholders(e):
    """Notion contient des valeurs de remplissage (« – », « - ») : on les traite comme vides."""
    return {k: None if isinstance(v, str) and PLACEHOLDER.fullmatch(v) else v for k, v in e.items()}


ANONYMISATION = DATA / "private" / "anonymisation.csv"


def anonymise(raw):
    """Retire les noms de personnes des champs publiés.

    Les règles vivent dans data/private/anonymisation.csv (non versionné : le
    versionner republierait les noms). Colonnes : numero, champ, chercher, remplacer,
    nom (facultatif : le nom seul, cherché ensuite dans tout ce qui est publié).
    Échoue si le fichier manque, si une règle est invalide ou ne s'applique plus.
    Renvoie les règles, pour vérifier ensuite qu'aucun texte cherché ne subsiste.
    """
    if not ANONYMISATION.exists():
        raise SystemExit(f"{ANONYMISATION} manquant : publication refusée.")
    by_num = {e["Numéro"]: e for e in raw}
    with open(ANONYMISATION, newline="", encoding="utf-8-sig") as f:
        rules = list(csv.DictReader(f))
    for line, r in enumerate(rules, start=2):
        num, champ, chercher = (r.get("numero") or "").strip(), r.get("champ"), r.get("chercher")
        where = f"{ANONYMISATION.name}, ligne {line}"
        if not chercher:
            raise SystemExit(f"{where} : colonne « chercher » vide.")
        if not num.isdigit() or int(num) not in by_num:
            raise SystemExit(f"{where} : enquête « {num} » inconnue.")
        if champ not in PUBLIC_FIELDS:
            raise SystemExit(f"{where} : champ « {champ} » inconnu ou non publié.")
        e = by_num[int(num)]
        val = e.get(champ) or ""
        if not isinstance(val, str):
            raise SystemExit(f"{where} : le champ « {champ} » n'est pas un texte.")
        if chercher not in val:
            raise SystemExit(f"Règle d'anonymisation #{num} sans effet : texte introuvable dans « {champ} ».")
        # Resserre les espaces laissés par le retrait, sans toucher aux retours à la ligne.
        e[champ] = re.sub(r"[^\S\n]+", " ", val.replace(chercher, r.get("remplacer") or "")).strip()
    return rules


def strings(o):
    if isinstance(o, str):
        yield o
    elif isinstance(o, dict):
        for v in o.values():
            yield from strings(v)
    elif isinstance(o, list):
        for v in o:
            yield from strings(v)


def main():
    raw = [drop_placeholders(e) for e in json.loads((DATA / "private" / "enquetes.raw.json").read_text(encoding="utf-8"))]
    rules = anonymise(raw)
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
    # Cherche dans les valeurs décodées : dans le JSON sérialisé, « " » et « \\ » sont échappés.
    # Le texte exact de chaque règle, et le nom seul (mot entier, sans casse) partout ailleurs.
    checks = [(r, lambda s, c=r["chercher"]: c in s) for r in rules]
    checks += [(r, re.compile(rf"\b{re.escape(r['nom'].strip())}\b", re.I).search)
               for r in rules if (r.get("nom") or "").strip()]
    leaks = sorted({f"règle #{r['numero'].strip()} → enquête #{f['id']} ({k})"
                    for r, found in checks for f in features for k, v in f["properties"].items()
                    if any(found(s) for s in strings(v))})
    if leaks:
        raise SystemExit("Anonymisation incomplète, texte retrouvé : " + "; ".join(leaks) + ". Publication refusée.")
    text = json.dumps({"type": "FeatureCollection", "features": features}, ensure_ascii=False, indent=2)
    out.write_text(text, encoding="utf-8")
    print(f"{len(features)} features -> {out}")
    print("précision :", stats)
    for f in failures:
        print("ÉCHEC", f)


if __name__ == "__main__":
    main()
