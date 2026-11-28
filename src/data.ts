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

export const enquetes: Enquete[] = collection.features
  .map((f) => ({ ...f.properties, coords: coordsOf(f.geometry) }))
  .sort((a, b) => (b.date_sortie ?? b.annee ?? "").localeCompare(a.date_sortie ?? a.annee ?? "") || b.numero - a.numero);

export const byNumero = new Map(enquetes.map((e) => [e.numero, e]));

/** Un site est précis s'il est une commune ; sinon c'est un centroïde de département ou de région. */
export function isApproximate(e: Enquete): boolean {
  return e.sites.some((s) => !s.insee);
}

/** Un point par site : supercluster ne gère pas les MultiPoint. Les coordonnées suivent l'ordre des sites. */
export function toPointCollection(list: Enquete[]): FeatureCollection<Point> {
  const features: Feature<Point>[] = [];
  for (const e of list) {
    e.coords.forEach((c, i) => {
      features.push({
        type: "Feature",
        geometry: { type: "Point", coordinates: c },
        properties: { numero: e.numero, nom: e.nom, precise: !!e.sites[i]?.insee },
      });
    });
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

/** Les noms de sites arrivent prêts à afficher depuis scripts/geocode.py. */
export function placeLabel(e: Enquete): string {
  if (e.precision === "aucune") return "Localisation non précisée";
  const names = e.sites.map((s) => s.nom).join(", ");
  if (e.precision === "commune" || e.precision === "mixte") {
    return e.departement ? `${names} · ${e.departement.split(" – ")[1] ?? e.departement}` : names;
  }
  if (e.precision === "departement") return names;
  return e.regions.join(", ") || names;
}

export const esc = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

/** Titre sans le préfixe « 123 - ». */
export function cleanTitle(e: Enquete): string {
  return e.nom.replace(/^\s*\d+\s*-\s*/, "");
}
