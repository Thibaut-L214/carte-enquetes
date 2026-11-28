import {
  LngLatBounds,
  Map as MapLibre,
  NavigationControl,
  Popup,
  type GeoJSONSource,
  type LngLatLike,
  type MapGeoJSONFeature,
  setWorkerUrl,
  type StyleSpecification,
} from "maplibre-gl";
import workerUrl from "maplibre-gl/dist/maplibre-gl-worker.mjs?url";
import "maplibre-gl/dist/maplibre-gl.css";
import type { FeatureCollection, Point } from "geojson";
import type { PointProps } from "./data";

/** MapLibre type les propriétés des features rendues en `any` : on les relit ici, une seule fois. */
const pointOf = (f: MapGeoJSONFeature) => ({ ...(f.properties as PointProps), coords: (f.geometry as Point).coordinates as LngLatLike });
const clusterOf = (f: MapGeoJSONFeature) => ({ id: f.properties.cluster_id as number, coords: (f.geometry as Point).coordinates as LngLatLike });

// Le pré-bundling de Vite casse la résolution relative du worker.
setWorkerUrl(workerUrl);

const STYLE_URL = "https://tiles.openfreemap.org/styles/positron";
const FRANCE: [[number, number], [number, number]] = [[-5.4, 41.2], [9.8, 51.2]];

const C = {
  cream: "#FBF4E9",
  land2: "#F4EADA",
  building: "#EDE0CC",
  water: "#D3E0E1",
  waterLine: "#C2D3D5",
  road: "#FFFFFF",
  roadCasing: "#E9DAC3",
  border: "#E2A866",
  label: "#6B5E52",
  labelStrong: "#2E2925",
  orange: "#FF6028",
  ink: "#212121",
};

/** Recolore le style Positron d'OpenFreeMap aux couleurs L214. */
function brandStyle(style: StyleSpecification): StyleSpecification {
  for (const layer of style.layers) {
    const id = layer.id.toLowerCase();
    const paint = ((layer as { paint?: Record<string, unknown> }).paint ??= {});
    switch (layer.type) {
      case "background":
        paint["background-color"] = C.cream;
        break;
      case "fill":
        if (id.includes("water")) paint["fill-color"] = C.water;
        else if (id.includes("building")) paint["fill-color"] = C.building;
        else {
          paint["fill-color"] = C.land2;
          paint["fill-opacity"] = 0.5;
        }
        break;
      case "line":
        if (id.includes("water")) paint["line-color"] = C.waterLine;
        else if (id.includes("boundary") || id.includes("admin")) paint["line-color"] = C.border;
        else if (id.includes("casing")) paint["line-color"] = C.roadCasing;
        else if (/(road|highway|tunnel|bridge|transport|path|rail)/.test(id)) paint["line-color"] = C.road;
        break;
      case "symbol": {
        const layout = ((layer as { layout?: Record<string, unknown> }).layout ??= {});
        if (JSON.stringify(layout["text-field"] ?? "").includes("name")) {
          layout["text-field"] = ["coalesce", ["get", "name:fr"], ["get", "name:latin"], ["get", "name"]];
        }
        paint["text-color"] = /(country|state|city|capital)/.test(id) ? C.labelStrong : C.label;
        paint["text-halo-color"] = C.cream;
        paint["text-halo-width"] = 1.4;
        break;
      }
    }
  }
  return style;
}

export interface MapApi {
  setData(fc: FeatureCollection<Point, PointProps>): void;
  /** Sites de l'enquête sélectionnée (null pour désélectionner) ; fly recentre la carte dessus. */
  select(sites: FeatureCollection<Point, PointProps> | null, fly: boolean): void;
  setPadding(p: { right?: number; bottom?: number }): void;
}

export async function createMap(container: HTMLElement, onSelect: (numero: number) => void): Promise<MapApi> {
  const style = brandStyle(await (await fetch(STYLE_URL)).json());
  const map = new MapLibre({
    container,
    style,
    bounds: FRANCE,
    fitBoundsOptions: { padding: 24 },
    maxZoom: 14,
    attributionControl: { compact: true },
    cooperativeGestures: false,
  });
  if (import.meta.env.DEV) Object.assign(window, { __map: map });
  map.on("error", (e) => console.error("[map]", e.error?.message ?? e));
  map.addControl(new NavigationControl({ showCompass: false }), "bottom-right");
  map.dragRotate.disable();
  map.touchZoomRotate.disableRotation();

  await map.once("load");

  map.addSource("enquetes", {
    type: "geojson",
    data: { type: "FeatureCollection", features: [] },
    cluster: true,
    clusterRadius: 42,
    clusterMaxZoom: 10,
  });

  map.addLayer({
    id: "clusters",
    type: "circle",
    source: "enquetes",
    filter: ["has", "point_count"],
    paint: {
      "circle-color": C.ink,
      "circle-radius": ["step", ["get", "point_count"], 15, 5, 19, 15, 24],
      "circle-stroke-color": C.orange,
      "circle-stroke-width": 3,
    },
  });
  map.addLayer({
    id: "cluster-count",
    type: "symbol",
    source: "enquetes",
    filter: ["has", "point_count"],
    layout: {
      "text-field": ["get", "point_count_abbreviated"],
      "text-font": ["Noto Sans Bold"],
      "text-size": 13,
      "text-allow-overlap": true,
    },
    paint: { "text-color": "#FFFFFF" },
  });
  map.addLayer({
    id: "approx-halo",
    type: "circle",
    source: "enquetes",
    filter: ["all", ["!", ["has", "point_count"]], ["!", ["get", "precise"]]],
    paint: {
      "circle-color": C.orange,
      "circle-opacity": 0.16,
      "circle-radius": ["interpolate", ["linear"], ["zoom"], 4, 12, 9, 28],
      "circle-stroke-color": C.orange,
      "circle-stroke-opacity": 0.55,
      "circle-stroke-width": 1.5,
    },
  });
  map.addLayer({
    id: "points",
    type: "circle",
    source: "enquetes",
    filter: ["!", ["has", "point_count"]],
    paint: {
      "circle-color": C.orange,
      "circle-radius": ["case", ["get", "precise"], 7, 5],
      "circle-stroke-color": "#FFFFFF",
      "circle-stroke-width": 2,
    },
  });
  // Source à part, sans regroupement : la sélection reste visible même quand son point est dans un cluster.
  map.addSource("selection", { type: "geojson", data: { type: "FeatureCollection", features: [] } });
  map.addLayer({
    id: "selected-halo",
    type: "circle",
    source: "selection",
    filter: ["!", ["get", "precise"]],
    paint: {
      "circle-color": C.orange,
      "circle-opacity": 0.22,
      "circle-radius": ["interpolate", ["linear"], ["zoom"], 4, 16, 9, 36],
      "circle-stroke-color": C.ink,
      "circle-stroke-opacity": 0.6,
      "circle-stroke-width": 1.5,
    },
  });
  map.addLayer({
    id: "selected",
    type: "circle",
    source: "selection",
    paint: {
      "circle-color": C.orange,
      "circle-radius": 11,
      "circle-stroke-color": C.ink,
      "circle-stroke-width": 3,
    },
  });

  const tooltip = new Popup({ closeButton: false, closeOnClick: false, offset: 12, className: "tip" });

  const hoverable = ["points", "approx-halo", "clusters", "selected"];
  let hovered: number | null = null;
  map.on("mouseenter", hoverable, () => (map.getCanvas().style.cursor = "pointer"));
  map.on("mouseleave", hoverable, () => {
    map.getCanvas().style.cursor = "";
    tooltip.remove();
    hovered = null;
  });
  map.on("mousemove", ["points", "selected"], (e) => {
    const f = e.features?.[0];
    if (!f) return;
    const p = pointOf(f);
    if (p.numero === hovered) return;
    hovered = p.numero;
    tooltip.setLngLat(p.coords).setText(p.nom).addTo(map);
  });

  map.on("click", "clusters", async (e) => {
    const f = e.features?.[0];
    if (!f) return;
    const c = clusterOf(f);
    const zoom = await (map.getSource("enquetes") as GeoJSONSource).getClusterExpansionZoom(c.id);
    map.easeTo({ center: c.coords, zoom });
  });
  map.on("click", ["points", "approx-halo"], (e) => {
    const f = e.features?.[0];
    if (f) onSelect(pointOf(f).numero);
  });

  // Place occupée par la fiche ; flyTo/fitBounds la reprennent dans leur propre padding.
  let pad = { right: 0, bottom: 0 };

  return {
    setData(fc) {
      (map.getSource("enquetes") as GeoJSONSource).setData(fc);
    },
    select(sites, fly) {
      (map.getSource("selection") as GeoJSONSource).setData(sites ?? { type: "FeatureCollection", features: [] });
      const coords = (sites?.features ?? []).map((f) => f.geometry.coordinates as [number, number]);
      if (!fly || !coords.length) return;
      // Le padding accompagne le mouvement : un easeTo séparé serait annulé par flyTo/fitBounds.
      if (coords.length === 1) {
        map.flyTo({ center: coords[0], zoom: Math.max(map.getZoom(), 8), speed: 1.4, padding: { top: 0, left: 0, ...pad } });
      } else {
        const b = coords.reduce((acc, c) => acc.extend(c), new LngLatBounds(coords[0], coords[0]));
        map.fitBounds(b, {
          padding: { top: 60, left: 60, right: 60 + pad.right, bottom: 60 + pad.bottom },
          maxZoom: 9,
        });
      }
    },
    setPadding({ right = 0, bottom = 0 }) {
      pad = { right, bottom };
      map.easeTo({ padding: { top: 0, left: 0, ...pad }, duration: 300 });
    },
  };
}
