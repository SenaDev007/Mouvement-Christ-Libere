/**
 * lib/staff-space/texte-riche.ts — ⭐ V4.61
 *
 * ============================================================================
 * MISE EN FORME RICHE DES PUBLICATIONS (gras, italique, souligné, listes)
 * ============================================================================
 * Le contenu des annonces/actualités peut désormais être du HTML LÉGER mis
 * en forme depuis l'éditeur du back-office. Deux exigences :
 *
 *  1. SÉCURITÉ : le HTML provient d'un navigateur → JAMAIS affiché tel quel.
 *     sanitiserHtmlRiche() ne conserve que les balises de mise en forme
 *     (whitelist stricte, AUCUN attribut : pas de style, pas de on*...).
 *     Appelée côté serveur (à l'enregistrement, POST/PATCH) ET côté rendu
 *     (défense en profondeur, y compris pour les contenus historiques).
 *  2. COMPATIBILITÉ : les publications créées avant V4.61 sont du TEXTE BRUT
 *     (retours à la ligne). texteBrute() retire les balises (extraits du
 *     Hero, relais Yeshua Connect, compte de caractères) et estHtmlRiche()
 *     permet au rendu public de choisir le bon mode d'affichage.
 * ============================================================================
 */

/** Balises de mise en forme autorisées — tout le reste est retiré. */
const BALISES_AUTORISEES = new Set([
  "strong",
  "b",
  "em",
  "i",
  "u",
  "ul",
  "ol",
  "li",
  "p",
  "br",
  "h3",
  "h4",
  "blockquote",
]);

/** Plafond du contenu HTML stocké (les balises comptent dedans). */
export const TAILLE_MAX_CONTENU_RICHE = 20_000;

/**
 * Ne conserve que les balises de la whitelist, SANS aucun attribut.
 * Supprime scripts/styles/commentaires avec leur contenu.
 */
export function sanitiserHtmlRiche(html: string): string {
  if (!html) return "";
  let s = String(html);

  // ① Blocs dangereux entiers (avec leur contenu) + commentaires.
  s = s.replace(/<script[\s\S]*?<\/script\s*>/gi, "");
  s = s.replace(/<style[\s\S]*?<\/style\s*>/gi, "");
  s = s.replace(/<!--[\s\S]*?-->/g, "");

  // ② Balises ouvrantes/autonomes : whitelist + suppression de TOUT attribut.
  s = s.replace(
    /<\s*([a-zA-Z][a-zA-Z0-9]*)[^>]*?>/g,
    (balise, tag: string) => {
      const t = tag.toLowerCase();
      if (!BALISES_AUTORISEES.has(t)) return "";
      if (/\/\s*$/.test(balise) && t !== "br") return ""; // auto-fermantes non sensées ici
      return `<${t}>`;
    }
  );

  // ③ Balises fermantes : whitelist uniquement.
  s = s.replace(/<\s*\/\s*([a-zA-Z][a-zA-Z0-9]*)[^>]*>/g, (_b, tag: string) => {
    const t = tag.toLowerCase();
    return BALISES_AUTORISEES.has(t) ? `</${t}>` : "";
  });

  // ④ Plafond de taille (fin de balise non coupée : on recoupe propre).
  if (s.length > TAILLE_MAX_CONTENU_RICHE) {
    s = s.slice(0, TAILLE_MAX_CONTENU_RICHE);
    const derniereBalise = s.lastIndexOf(">");
    if (derniereBalise > 0) s = s.slice(0, derniereBalise + 1);
  }
  return s;
}

/** Texte lisible sans balises (extraits, relais, compte de caractères). */
export function texteBrute(html: string): string {
  if (!html) return "";
  let s = String(html);
  // Séparations visuelles → retours à la ligne.
  s = s.replace(/<br\s*\/?\s*>/gi, "\n");
  s = s.replace(/<\/(p|h3|h4|blockquote|li|div)\s*>/gi, "\n");
  s = s.replace(/<li[^>]*>/gi, "• ");
  s = s.replace(/<\/(ul|ol)\s*>/gi, "\n");
  // Balises restantes → retirées.
  s = s.replace(/<[^>]+>/g, "");
  // Entités courantes.
  s = s
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'");
  // Espaces en fin de ligne + retours multiples.
  s = s.replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n");
  return s.trim();
}

/** Le contenu contient-il de la mise en forme (vs texte brut historique) ? */
export function estHtmlRiche(s: string): boolean {
  return /<\s*(strong|b|em|i|u|ul|ol|li|p|br|h3|h4|blockquote)\b/i.test(s || "");
}
