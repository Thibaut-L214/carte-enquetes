import { cleanTitle, formatDate, placeLabel, type Enquete } from "./data";

const esc = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

const safeUrl = (u: string | null): string | null => {
  if (!u) return null;
  try {
    const url = new URL(u);
    return url.protocol === "https:" || url.protocol === "http:" ? url.href : null;
  } catch {
    return null;
  }
};

function youtubeId(u: string | null): string | null {
  const url = safeUrl(u);
  if (!url) return null;
  const m = url.match(/(?:youtu\.be\/|v=|\/embed\/|\/shorts\/)([\w-]{11})/);
  return m ? m[1] : null;
}

function vimeoId(u: string | null): string | null {
  const url = safeUrl(u);
  const m = url?.match(/vimeo\.com\/(?:video\/)?(\d+)/);
  return m ? m[1] : null;
}

/** Façade : aucune requête vers YouTube/Vimeo avant le clic. */
function videoBlock(e: Enquete): string {
  const yt = youtubeId(e.video_youtube);
  const vm = vimeoId(e.video_vimeo);
  const src = yt
    ? `https://www.youtube-nocookie.com/embed/${yt}?autoplay=1&rel=0`
    : vm
      ? `https://player.vimeo.com/video/${vm}?autoplay=1&dnt=1`
      : null;
  if (!src) return "";
  return `
    <div class="video" data-src="${esc(src)}">
      <button type="button" class="video__play">
        <span class="video__icon" aria-hidden="true"></span>
        <span>Regarder la vidéo</span>
        <small>Lecture sur ${yt ? "YouTube" : "Vimeo"} (contenu pouvant heurter)</small>
      </button>
    </div>`;
}

function tags(label: string, values: string[], cls = ""): string {
  if (!values.length) return "";
  return `
    <div class="detail__group">
      <h3>${label}</h3>
      <ul class="tags ${cls}">${values.map((v) => `<li>${esc(v)}</li>`).join("")}</ul>
    </div>`;
}

function link(url: string | null, label: string, cls = "btn btn--ghost"): string {
  const u = safeUrl(url);
  return u ? `<a class="${cls}" href="${esc(u)}" target="_blank" rel="noopener">${label}<span class="sr-only"> (nouvel onglet)</span></a>` : "";
}

export function renderDetail(e: Enquete): string {
  const paragraphs = (e.description ?? "")
    .split(/\n+/)
    .map((p) => p.trim())
    .filter(Boolean)
    .map((p) => `<p>${esc(p)}</p>`)
    .join("");
  const approx =
    e.precision === "departement" || e.precision === "region"
      ? `<span class="detail__approx">position approximative</span>`
      : "";
  const actions = [
    link(e.site_enquete, "Voir l'enquête", "btn btn--primary"),
    link(e.petition, "Signer la pétition", "btn btn--accent"),
    link(e.communique, "Communiqué de presse"),
    link(e.revue_presse, "Revue de presse"),
    link(e.galerie_photos, "Photos"),
  ].join("");

  return `
    <div class="detail__inner">
      <header class="detail__head">
        <div class="detail__meta">
          ${e.type ? `<span class="badge">${esc(e.type)}</span>` : ""}
          <span class="detail__num">Enquête n°${e.numero}</span>
        </div>
        <button type="button" class="detail__close" data-close aria-label="Fermer la fiche">
          <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/></svg>
        </button>
      </header>
      <h2 id="detail-title" class="detail__title">${esc(cleanTitle(e))}</h2>
      <dl class="facts">
        <div><dt>Diffusion</dt><dd>${esc(formatDate(e))}</dd></div>
        <div><dt>Lieu</dt><dd>${esc(placeLabel(e))} ${approx}</dd></div>
      </dl>
      ${videoBlock(e)}
      ${paragraphs ? `<div class="detail__text">${paragraphs}</div>` : ""}
      ${tags("Espèces", e.especes)}
      ${tags("Marques et enseignes", e.marques, "tags--strong")}
      ${tags("Labels et certifications", e.labels)}
      ${e.collaboration ? `<div class="detail__group"><h3>En collaboration avec</h3><p>${esc(e.collaboration)}</p></div>` : ""}
      ${actions ? `<div class="detail__actions">${actions}</div>` : ""}
    </div>`;
}

export function wireVideo(root: HTMLElement): void {
  root.querySelector<HTMLButtonElement>(".video__play")?.addEventListener("click", (ev) => {
    const box = (ev.currentTarget as HTMLElement).closest<HTMLElement>(".video")!;
    const iframe = document.createElement("iframe");
    iframe.src = box.dataset.src!;
    iframe.title = "Vidéo de l'enquête";
    iframe.allow = "autoplay; fullscreen; picture-in-picture; encrypted-media";
    iframe.allowFullscreen = true;
    iframe.referrerPolicy = "strict-origin-when-cross-origin";
    box.replaceChildren(iframe);
    box.classList.add("video--playing");
  });
}
