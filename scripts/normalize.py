"""Normalise les exports SQL Notion (JSON) en data/private/enquetes.raw.json.

Usage: python3 scripts/normalize.py export1.json [export2.json ...]
"""
import json
import sys
from pathlib import Path

MULTI = ["Espèces", "Marque / Enseigne", "Labels / Certifications", "Région",
         "Corpus éditorial L214 — Communiqués de presse"]


def parse_multi(v):
    if not v:
        return []
    try:
        return json.loads(v)
    except (TypeError, json.JSONDecodeError):
        return [v]


def clean(v):
    return v.strip() if isinstance(v, str) and v.strip() else (None if isinstance(v, str) else v)


def normalize(r):
    out = {}
    for k, v in r.items():
        if k.startswith("date:"):
            continue
        out[k] = parse_multi(v) if k in MULTI else clean(v)
    out["Numéro"] = int(r["Numéro"]) if r.get("Numéro") is not None else None
    out["Date de sortie"] = r.get("date:Date de sortie:start")
    out["Date de sortie fin"] = r.get("date:Date de sortie:end")
    return out


def main(paths):
    rows = {}
    for p in paths:
        for r in json.load(open(p))["results"]:
            rows[r["url"]] = normalize(r)
    data = sorted(rows.values(), key=lambda r: (r["Numéro"] is None, r["Numéro"]))
    dest = Path(__file__).resolve().parent.parent / "data" / "private" / "enquetes.raw.json"
    dest.write_text(json.dumps(data, ensure_ascii=False, indent=2))
    print(f"{len(data)} enquêtes -> {dest}")


if __name__ == "__main__":
    main(sys.argv[1:])
