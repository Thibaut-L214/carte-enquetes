# Carte des enquêtes L214

Carte interactive de toutes les enquêtes publiées par L214 depuis 2001. Les données viennent de la base Notion « Enquêtes L214 - The list ! ».

Stack : Vite, TypeScript, MapLibre GL JS. Le fond de carte OpenFreeMap (Positron) est recoloré aux couleurs L214. Déploiement sur GitHub Pages via GitHub Actions.

## Développer

```bash
npm install
npm run dev      # http://localhost:5173/carte-enquetes/
npm run build    # vérifie les types puis génère dist/
```

## Mettre à jour les données

1. Exporter la base Notion en JSON avec le connecteur Notion : requête SQL `SELECT *`, par pages de 100 lignes.
2. `python3 scripts/normalize.py export1.json export2.json` produit `data/private/enquetes.raw.json`. Ce fichier n'est pas versionné, car il contient des liens internes.
3. Si une nouvelle enquête a un lieu précis, l'ajouter dans `data/lieux.csv` au format `numero,Commune|code_dept` (plusieurs communes séparées par `;`, la note est alors un simple commentaire). Sans commune, la note doit être `dept:CODE` ou `region:CODE` (codes séparés par `;`) : le script refuse toute autre valeur.
4. `python3 scripts/geocode.py` produit `data/enquetes.geojson`, le seul fichier publié.

Avant d'écrire le GeoJSON, `geocode.py` retire les noms de personnes des champs publiés. Les règles sont dans `data/private/anonymisation.csv` (colonnes `numero,champ,chercher,remplacer,nom`). Ce fichier n'est pas versionné, car le versionner republierait les noms. Le script refuse de publier si le fichier manque, si une règle ne trouve plus son texte, si le texte cherché subsiste dans le résultat, ou si le nom de la colonne `nom` (le nom seul, facultatif mais conseillé) apparaît n'importe où dans les champs publiés, en mot entier et sans tenir compte de la casse. Après chaque nouvel export Notion, relire les nouvelles descriptions et compléter ces règles.

`scripts/geocode.py` choisit les champs publiés (`PUBLIC_FIELDS`). Ne sont jamais publiés : les vidéos non floutées, les images brutes, le Drive, le stockage froid, l'espace média Notion, « Demandes et suites » et le texte brut de « Lieu ».

## Police FatFrank

`public/fonts/FatFrank-Regular.woff2` est copié du design system L214 (`web214/lib-design-system`, `assets/fonts/`).

## Déploiement

Chaque push sur `main` déclenche le workflow `.github/workflows/deploy.yml`. Dans les réglages du dépôt, choisir **Settings → Pages → Source : GitHub Actions**.
