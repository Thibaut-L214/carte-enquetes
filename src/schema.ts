/**
 * Contrat de data/enquetes.geojson, le fichier écrit par scripts/geocode.py.
 *
 * Le fichier est vérifié champ par champ au lieu d'être simplement casté :
 * si le script Python change de format, l'erreur dit quoi et où, au build
 * (plugin dans vite.config.ts) comme au chargement de la page.
 * Ce module n'importe rien de Vite ni du DOM, pour être utilisable depuis la config.
 */

const PRECISIONS = ["commune", "departement", "region", "mixte", "aucune"] as const;
export type Precision = (typeof PRECISIONS)[number];

const TEXT_FIELDS = [
  "type", "annee", "date_sortie", "departement", "description", "collaboration",
  "video_youtube", "video_vimeo", "communique", "petition", "revue_presse", "site_enquete", "galerie_photos",
] as const;
const LIST_FIELDS = ["especes", "marques", "labels", "regions"] as const;

export type LngLat = [number, number];

export interface Site {
  nom: string;
  /** Code INSEE de la commune ; null pour un centroïde de département ou de région. */
  insee: string | null;
  source: string;
}

export type Enquete = {
  numero: number;
  nom: string;
  precision: Precision;
  sites: Site[];
  /** Une position par site, dans le même ordre que `sites`. */
  coords: LngLat[];
} & Record<(typeof TEXT_FIELDS)[number], string | null> &
  Record<(typeof LIST_FIELDS)[number], string[]>;

export class DataError extends Error {
  override name = "DataError";
}

type Obj = Record<string, unknown>;

function fail(at: string, expected: string, v: unknown): never {
  throw new DataError(`enquetes.geojson, ${at} : ${expected} attendu, reçu ${JSON.stringify(v) ?? String(v)}`);
}

function obj(v: unknown, at: string): Obj {
  return typeof v === "object" && v !== null && !Array.isArray(v) ? (v as Obj) : fail(at, "objet", v);
}

function arr(v: unknown, at: string): unknown[] {
  return Array.isArray(v) ? v : fail(at, "tableau", v);
}

function str(v: unknown, at: string): string {
  return typeof v === "string" ? v : fail(at, "texte", v);
}

function strOrNull(v: unknown, at: string): string | null {
  return v === null ? null : str(v, at);
}

function int(v: unknown, at: string): number {
  return Number.isInteger(v) ? (v as number) : fail(at, "entier", v);
}

function lngLat(v: unknown, at: string): LngLat {
  const a = arr(v, at);
  if (a.length !== 2 || !a.every((n) => typeof n === "number" && Number.isFinite(n))) fail(at, "[longitude, latitude]", v);
  return [a[0] as number, a[1] as number];
}

function geometry(v: unknown, at: string): LngLat[] {
  if (v === null) return [];
  const g = obj(v, at);
  if (g.type === "Point") return [lngLat(g.coordinates, `${at}.coordinates`)];
  if (g.type === "MultiPoint") return arr(g.coordinates, `${at}.coordinates`).map((c, i) => lngLat(c, `${at}.coordinates[${i}]`));
  return fail(`${at}.type`, "Point, MultiPoint ou géométrie nulle", g.type);
}

function site(v: unknown, at: string): Site {
  const s = obj(v, at);
  return { nom: str(s.nom, `${at}.nom`), insee: strOrNull(s.insee, `${at}.insee`), source: str(s.source, `${at}.source`) };
}

function enquete(v: unknown, index: number): Enquete {
  const f = obj(v, `features[${index}]`);
  const p = obj(f.properties, `features[${index}].properties`);
  const numero = int(p.numero, `features[${index}].properties.numero`);
  const at = `enquête #${numero}`;
  const precision = PRECISIONS.find((x) => x === p.precision) ?? fail(`${at}.precision`, PRECISIONS.join(" | "), p.precision);
  const sites = arr(p.sites, `${at}.sites`).map((s, i) => site(s, `${at}.sites[${i}]`));
  const coords = geometry(f.geometry, `${at}.geometry`);
  if (coords.length !== sites.length) fail(`${at}.geometry`, `${sites.length} position(s), une par site`, coords.length);
  const text = Object.fromEntries(TEXT_FIELDS.map((k) => [k, strOrNull(p[k], `${at}.${k}`)]));
  const lists = Object.fromEntries(
    LIST_FIELDS.map((k) => [k, arr(p[k], `${at}.${k}`).map((x, i) => str(x, `${at}.${k}[${i}]`))]),
  );
  return {
    ...(text as Record<(typeof TEXT_FIELDS)[number], string | null>),
    ...(lists as Record<(typeof LIST_FIELDS)[number], string[]>),
    numero,
    nom: str(p.nom, `${at}.nom`),
    precision,
    sites,
    coords,
  };
}

/** Vérifie le contenu de enquetes.geojson et renvoie les enquêtes, ou lève une DataError. */
export function parseEnquetes(json: unknown): Enquete[] {
  const fc = obj(json, "racine");
  if (fc.type !== "FeatureCollection") fail("type", "FeatureCollection", fc.type);
  const list = arr(fc.features, "features").map(enquete);
  const seen = new Set<number>();
  for (const e of list) {
    if (seen.has(e.numero)) throw new DataError(`enquetes.geojson : numéro ${e.numero} en double`);
    seen.add(e.numero);
  }
  return list;
}
