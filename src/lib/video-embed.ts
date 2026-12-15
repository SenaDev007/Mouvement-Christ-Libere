/**
 * ⭐ V4.57 — Analyse des LIENS VIDÉO (YouTube / TikTok) dans les
 * publications du ministère (annonces & actualités).
 *
 * Demande du pasteur : « au lieu que ça soit forcément obligatoirement
 * uploader une vidéo qui accompagne l'annonce, au cas où il y a un lien
 * YouTube ou TikTok, il faut qu'on puisse joindre ce lien-là qui va
 * s'auto-jouer, qui va jouer exactement comme on a l'habitude de le faire. »
 *
 * Le même champ `videoUrl` porte soit l'URL d'un FICHIER stocké (GitHub),
 * soit le LIEN d'une plateforme — la détection se fait ici, et le rendu
 * (back-office, site public, sync mobile) choisit l'embed en conséquence.
 */

export interface LienVideoAnalyse {
  genre: "youtube" | "tiktok";
  /** ID plateforme : 11 caractères YouTube, numérique TikTok. */
  id: string;
  /** URL d'iframe prêt à intégrer (16:9 pour YouTube). */
  embedUrl: string;
  /** Lien canonique conservé tel quel dans videoUrl. */
  lienCanonique: string;
}

/** ID YouTube : 11 caractères [A-Za-z0-9_-] (formats watch, youtu.be, shorts, embed, live). */
const ID_YOUTUBE = "([a-zA-Z0-9_-]{11})";

/**
 * Analyse une URL : renvoie les infos d'embed si c'est un lien YouTube ou
 * TikTok, sinon null (URL de fichier stocké, lien d'un autre site, vide…).
 */
export function analyserLienVideo(
  url: string | null | undefined
): LienVideoAnalyse | null {
  const lien = (url || "").trim();
  if (!lien || !/^https?:\/\//i.test(lien)) return null;

  let m: RegExpMatchArray | null;

  // ─── YouTube ───
  m =
    lien.match(new RegExp(`youtube\\.com/watch\\?(?:[^#]*&)?v=${ID_YOUTUBE}`, "i")) ||
    lien.match(new RegExp(`youtu\\.be/${ID_YOUTUBE}`, "i")) ||
    lien.match(new RegExp(`youtube\\.com/shorts/${ID_YOUTUBE}`, "i")) ||
    lien.match(new RegExp(`youtube\\.com/embed/${ID_YOUTUBE}`, "i")) ||
    lien.match(new RegExp(`youtube\\.com/live/${ID_YOUTUBE}`, "i")) ||
    lien.match(new RegExp(`m\\.youtube\\.com/watch\\?(?:[^#]*&)?v=${ID_YOUTUBE}`, "i"));
  if (m) {
    return {
      genre: "youtube",
      id: m[1],
      embedUrl: `https://www.youtube.com/embed/${m[1]}?autoplay=1&rel=0`,
      lienCanonique: lien,
    };
  }

  // ─── TikTok ───
  m =
    lien.match(/tiktok\.com\/@[^/]+\/video\/(\d{6,})/i) ||
    lien.match(/tiktok\.com\/.*[?&]item_id=(\d{6,})/i);
  if (m) {
    return {
      genre: "tiktok",
      id: m[1],
      embedUrl: `https://www.tiktok.com/embed/v2/${m[1]}`,
      lienCanonique: lien,
    };
  }

  return null;
}

/**
 * Le champ videoUrl porte-t-il un LIEN de plateforme (plutôt qu'un fichier
 * stocké) ? Utilisé pour choisir entre l'embed et le lecteur <video>.
 */
export function estLienVideoPlateforme(url: string | null | undefined): boolean {
  return analyserLienVideo(url) !== null;
}
