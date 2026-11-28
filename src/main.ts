import "@fontsource-variable/source-sans-3";
import "./style.css";
import { byNumero, cleanTitle, enquetes, esc, formatDate, placeLabel, toPointCollection, uniqueSorted, type Enquete } from "./data";
import { renderDetail, wireVideo } from "./detail";
import type { MapApi } from "./map";

// FatFrank : fichier du design system L214 (web214/lib-design-system). Graisse unique, déclarée 100–900 comme dans le DS.
new FontFace("FatFrank", `url(${import.meta.env.BASE_URL}fonts/FatFrank-Regular.woff2) format("woff2")`, {
  weight: "100 900",
  display: "swap",
})
  .load()
  .then((f) => document.fonts.add(f))
  .catch(() => {});

const $ = <T extends HTMLElement>(sel: string) => document.querySelector<T>(sel)!;

const els = {
  form: $<HTMLFormElement>("#filters"),
  search: $<HTMLInputElement>("#f-search"),
  types: $<HTMLDivElement>("#f-types"),
  espece: $<HTMLSelectElement>("#f-espece"),
  marque: $<HTMLSelectElement>("#f-marque"),
  from: $<HTMLSelectElement>("#f-from"),
  to: $<HTMLSelectElement>("#f-to"),
  count: $<HTMLParagraphElement>("#count"),
  list: $<HTMLOListElement>("#liste"),
  detail: $<HTMLElement>("#detail"),
  panel: $<HTMLElement>("#panel"),
  toggle: $<HTMLButtonElement>("#toggle-panel"),
};

$("#count-total").textContent = String(enquetes.length);

// ---------- Options des filtres ----------
const years = uniqueSorted(enquetes.map((e) => e.annee));
const option = (v: string) => new Option(v, v);
// defaultSelected : la réinitialisation native du formulaire remet la période complète.
const yearOption = (v: string, isDefault: boolean) => new Option(v, v, isDefault, isDefault);
els.espece.append(...uniqueSorted(enquetes.flatMap((e) => e.especes)).map(option));
els.marque.append(...uniqueSorted(enquetes.flatMap((e) => e.marques)).map(option));
els.from.append(...years.map((v, i) => yearOption(v, i === 0)));
els.to.append(...years.map((v, i) => yearOption(v, i === years.length - 1)));

const typeCounts = new Map<string, number>();
for (const e of enquetes) if (e.type) typeCounts.set(e.type, (typeCounts.get(e.type) ?? 0) + 1);
els.types.innerHTML = [...typeCounts]
  .sort((a, b) => b[1] - a[1])
  .map(
    ([t, n]) =>
      `<label class="chip"><input type="checkbox" name="type" value="${esc(t)}" /><span>${esc(t)} <small>${n}</small></span></label>`,
  )
  .join("");

// ---------- Filtrage ----------
const norm = (s: string) => s.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase();
const haystack = new Map(
  enquetes.map((e) => [
    e.numero,
    norm([e.nom, e.type, e.description, e.collaboration, placeLabel(e), e.departement, ...e.especes, ...e.marques, ...e.labels].join(" ")),
  ]),
);

function filtered(): Enquete[] {
  const q = norm(els.search.value.trim());
  const words = q ? q.split(/\s+/) : [];
  const types = new Set([...els.types.querySelectorAll<HTMLInputElement>("input:checked")].map((i) => i.value));
  const espece = els.espece.value;
  const marque = els.marque.value;
  const from = Number(els.from.value);
  const to = Number(els.to.value);
  const [lo, hi] = from <= to ? [from, to] : [to, from];
  return enquetes.filter((e) => {
    const y = Number(e.annee);
    return (
      words.every((w) => haystack.get(e.numero)!.includes(w)) &&
      (!types.size || (e.type !== null && types.has(e.type))) &&
      (!espece || e.especes.includes(espece)) &&
      (!marque || e.marques.includes(marque)) &&
      (!e.annee || (y >= lo && y <= hi))
    );
  });
}

// ---------- Liste ----------
let selected: number | null = null;
let current: Enquete[] = enquetes;

function markCurrent() {
  els.list.querySelectorAll("[aria-current]").forEach((n) => n.removeAttribute("aria-current"));
  if (selected !== null) els.list.querySelector(`[data-num="${selected}"]`)?.setAttribute("aria-current", "true");
}

function renderList(list: Enquete[]) {
  els.count.textContent =
    list.length === enquetes.length ? `${list.length} enquêtes` : `${list.length} enquête${list.length > 1 ? "s" : ""} sur ${enquetes.length}`;
  els.list.innerHTML = list.length
    ? list
        .map(
          (e) => `
      <li>
        <button type="button" class="card" data-num="${e.numero}" ${e.numero === selected ? 'aria-current="true"' : ""}>
          <span class="card__top">
            ${e.type ? `<span class="badge badge--sm">${esc(e.type)}</span>` : ""}
            <span class="card__date">${formatDate(e)}</span>
          </span>
          <span class="card__title">${esc(cleanTitle(e))}</span>
          <span class="card__place${e.precision === "aucune" ? " card__place--none" : ""}">${esc(placeLabel(e))}</span>
        </button>
      </li>`,
        )
        .join("")
    : `<li class="list__empty">Aucune enquête ne correspond à ces filtres.</li>`;
}

// ---------- Fiche ----------
let map: MapApi | null = null;
let lastFocus: HTMLElement | null = null;
const desktop = window.matchMedia("(min-width: 900px)");

function open(numero: number, { fly = true, focus = true } = {}) {
  const e = byNumero.get(numero);
  if (!e) return;
  if (selected === null) lastFocus = document.activeElement as HTMLElement | null;
  selected = numero;
  els.detail.innerHTML = renderDetail(e);
  els.detail.hidden = false;
  els.detail.scrollTop = 0;
  requestAnimationFrame(() => els.detail.classList.add("is-open"));
  wireVideo(els.detail);
  markCurrent();
  history.replaceState(null, "", `#enquete-${numero}`);
  showOnMap(e, fly);
  if (focus) els.detail.querySelector<HTMLElement>("[data-close]")?.focus();
}

function showOnMap(e: Enquete, fly: boolean) {
  map?.setPadding(desktop.matches ? { right: els.detail.offsetWidth + 12 } : { bottom: els.detail.offsetHeight });
  map?.select(e.numero, fly ? e.coords : undefined);
}

function close() {
  if (selected === null) return;
  selected = null;
  els.detail.classList.remove("is-open");
  setTimeout(() => {
    if (selected === null) {
      els.detail.hidden = true;
      els.detail.innerHTML = "";
    }
  }, 250);
  markCurrent();
  history.replaceState(null, "", location.pathname + location.search);
  map?.setPadding({});
  map?.select(null);
  lastFocus?.focus?.();
}

els.detail.addEventListener("click", (ev) => {
  if ((ev.target as HTMLElement).closest("[data-close]")) close();
});
document.addEventListener("keydown", (ev) => {
  if (ev.key === "Escape" && selected !== null) close();
});
els.list.addEventListener("click", (ev) => {
  const btn = (ev.target as HTMLElement).closest<HTMLButtonElement>("[data-num]");
  if (!btn) return;
  if (!desktop.matches) setPanel(false);
  open(Number(btn.dataset.num));
});

// ---------- Panneau mobile ----------
function setPanel(openPanel: boolean) {
  els.panel.classList.toggle("is-open", openPanel);
  els.toggle.setAttribute("aria-expanded", String(openPanel));
  els.toggle.textContent = openPanel ? "Carte" : "Liste";
}
els.toggle.addEventListener("click", () => setPanel(!els.panel.classList.contains("is-open")));

// ---------- Mise à jour ----------
function update() {
  current = filtered();
  renderList(current);
  map?.setData(toPointCollection(current));
}
els.form.addEventListener("input", update);
// Les champs ne sont remis à zéro qu'après l'événement reset.
els.form.addEventListener("reset", () => setTimeout(update));
els.form.addEventListener("submit", (ev) => ev.preventDefault());

update();

// Lien direct #enquete-123 : la fiche s'ouvre sans attendre la carte.
function openFromHash() {
  const m = location.hash.match(/^#enquete-(\d+)$/);
  if (m && Number(m[1]) !== selected) open(Number(m[1]), { focus: false });
}
openFromHash();
window.addEventListener("hashchange", openFromHash);

// Import dynamique : MapLibre (le gros du bundle) ne retarde pas l'affichage de la liste.
import("./map")
  .then(({ createMap }) => createMap($("#map"), (n) => open(n, { fly: false, focus: false })))
  .then((m) => {
    map = m;
    m.setData(toPointCollection(current));
    if (selected !== null) showOnMap(byNumero.get(selected)!, true);
  })
  .catch((err) => {
    console.error(err);
    $("#map").innerHTML = `<p class="map-error">La carte n'a pas pu se charger. La liste des enquêtes reste disponible.</p>`;
  });
