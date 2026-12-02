/**
 * components/annonces/texte-riche.tsx — ⭐ V4.61
 *
 * RENDU PUBLIC d'un contenu de publication pouvant être mis en forme.
 *
 *   · contenu HTML (créé par l'éditeur V4.61) → SANITISÉ puis injecté :
 *     gras, italique, souligné, puces, titres… se voient sur le site ;
 *   · contenu texte brut (publications historiques) → affiché tel quel,
 *     retours à la ligne conservés (comportement d'avant V4.61).
 *
 * Composant volontairement sans état (compatible Server et Client).
 */

import { estHtmlRiche, sanitiserHtmlRiche } from "@/lib/staff-space/texte-riche";

/* Styles du contenu rendu (listes, titres, citations). */
const CSS_RENDU = `
.tr-contenu h3 { font-size: 1.05rem; font-weight: 700; margin: 0.7rem 0 0.3rem; }
.tr-contenu h4 { font-size: 0.95rem; font-weight: 700; margin: 0.55rem 0 0.25rem; }
.tr-contenu ul { list-style: disc; padding-left: 1.4rem; margin: 0.4rem 0; }
.tr-contenu ol { list-style: decimal; padding-left: 1.4rem; margin: 0.4rem 0; }
.tr-contenu li { margin: 0.15rem 0; }
.tr-contenu p { margin: 0.4rem 0; }
.tr-contenu blockquote {
  border-left: 3px solid #C9A227;
  padding-left: 0.7rem;
  margin: 0.5rem 0;
  font-style: italic;
}
`;

export function TexteRichePublic({
  html,
  className = "",
}: {
  html: string;
  className?: string;
}) {
  const contenu = (html || "").trim();
  if (!contenu) return null;

  // Publications historiques en texte brut : affichage inchangé.
  if (!estHtmlRiche(contenu)) {
    return (
      <div className={`whitespace-pre-wrap ${className}`}>{contenu}</div>
    );
  }

  // Contenu riche : SANITISÉ au rendu (défense en profondeur — l'API
  // sanitise déjà à l'enregistrement).
  return (
    <>
      <div
        className={`tr-contenu ${className}`}
        dangerouslySetInnerHTML={{ __html: sanitiserHtmlRiche(contenu) }}
      />
      <style dangerouslySetInnerHTML={{ __html: CSS_RENDU }} />
    </>
  );
}
