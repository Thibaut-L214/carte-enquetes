import raw from "../data/enquetes.geojson?raw";
import type { Feature, FeatureCollection, Geometry, Point } from "geojson";

export type Precision = "commune" | "departement" | "region" | "mixte" | "aucune";

export interface Site {
  nom: string;
  insee: string | null;
  source: string;
}

export interface Enquete {
  numero: number;
  nom: string;
  type: string | null;
  annee: string | null;
  date_sortie: string | null;
  especes: string[];
  marques: string[];
  labels: string[];
  regions: string[];
  departement: string | null;
  description: string | null;
  collaboration: string | null;
  video_youtube: string | null;
  video_vimeo: string | null;
  communique: string | null;
  petition: string | null;
  revue_presse: string | null;
  site_enquete: string | null;
  galerie_photos: string | null;
  precision: Precision;
  sites: Site[];
  coords: [number, number][];
}

type RawProps = Omit<Enquete, "coords">;

const collection = JSON.parse(raw) as FeatureCollection<Geometry | null, RawProps>;

function coordsOf(g: Geometry | null): [number, number][] {
  if (!g) return [];
  if (g.type === "Point") return [g.coordinates as [number, number]];
  if (g.type === "MultiPoint") return g.coordinates as [number, number][];
  return [];
}

/** Notion contient des valeurs de remplissage (« – », « - ») : on les traite comme vides. */
function blankToNull<T extends object>(o: T): T {
  const out = { ...o } as Record<string, unknown>;
  for (const [k, v] of Object.entries(out)) if (typeof v === "string" && /^[\s\-–—]*$/.test(v)) out[k] = null;
  return out as T;
}

export const enquetes: Enquete[] = collection.features
  .map((f) => ({ ...blankToNull(f.properties), coords: coordsOf(f.geometry) }))
  .sort((a, b) => (b.date_sortie ?? b.annee ?? "").localeCompare(a.date_sortie ?? a.annee ?? "") || b.numero - a.numero);

export const byNumero = new Map(enquetes.map((e) => [e.numero, e]));

export function isPrecise(e: Enquete): boolean {
  return e.precision === "commune";
}

/** Un point par site : supercluster ne gère pas les MultiPoint. */
export function toPointCollection(list: Enquete[]): FeatureCollection<Point> {
  const features: Feature<Point>[] = [];
  for (const e of list) {
    for (const c of e.coords) {
      features.push({
        type: "Feature",
        geometry: { type: "Point", coordinates: c },
        properties: { numero: e.numero, nom: e.nom, type: e.type ?? "", precise: isPrecise(e) },
      });
    }
  }
  return { type: "FeatureCollection", features };
}

export function uniqueSorted(values: Iterable<string | null | undefined>): string[] {
  return [...new Set([...values].filter((v): v is string => !!v))].sort((a, b) => a.localeCompare(b, "fr"));
}

const fmt = new Intl.DateTimeFormat("fr-FR", { day: "numeric", month: "long", year: "numeric" });

export function formatDate(e: Enquete): string {
  if (e.date_sortie) return fmt.format(new Date(e.date_sortie + "T12:00:00"));
  return e.annee ?? "Date inconnue";
}

export function placeLabel(e: Enquete): string {
  if (e.precision === "aucune") return "Localisation non précisée";
  const names = e.sites.map((s) => s.nom.replace(/ \(centre dépt\.\)$/, ""));
  if (e.precision === "commune" || e.precision === "mixte") {
    const dept = e.departement ? ` · ${e.departement.split(" – ")[1] ?? e.departement}` : "";
    return names.join(", ") + dept;
  }
  if (e.precision === "departement") return names.map((n) => n.replace(/^Département /, "Dépt. ")).join(", ");
  return e.regions.join(", ") || names.map((n) => REGION_NAMES[n.replace(/^Région /, "")] ?? n).join(", ");
}

const REGION_NAMES: Record<string, string> = {
  "52": "Pays de la Loire", "53": "Bretagne", "75": "Nouvelle-Aquitaine",
};

/** Titre sans le préfixe « 123 - ». */
export function cleanTitle(e: Enquete): string {
  return e.nom.replace(/^\s*\d+\s*-\s*/, "");
}
