"use client";

/**
 * components/staff-space/editeur-riche.tsx — ⭐ V4.61
 *
 * ÉDITEUR DE TEXTE RICHE du module Annonce (directive : « que la mise en
 * forme — gras, souligné, italique, puces et autres — se voie dans le
 * back-office ET reste mise en forme sur le site public »).
 *
 *   · Barre d'outils : Gras, Italique, Souligné, Titre (H3), puces,
 *     listes numérotées, Annuler, Rétablir, Effacer la mise en forme ;
 *   · contentEditable + document.execCommand — le contenu est du HTML
 *     léger, SANITISÉ à l'enregistrement (texte-riche.ts) puis rendu
 *     tel quel sur les pages publiques ;
 *   · le collage insère du TEXTE SIMPLE (pas de styles importés) : la
 *     mise en forme se fait dans l'éditeur ;
 *   · tous les boutons sont type="button" + onMouseDown preventDefault
 *     pour préserver la sélection (et ne jamais soumettre le formulaire).
 */

import { useEffect, useRef } from "react";

interface EditeurRicheProps {
  /** HTML de mise en forme (valeur à l'ouverture de l'éditeur). */
  value: string;
  /** Appelé à chaque frappe avec le HTML courant. */
  onChange: (html: string) => void;
  placeholder?: string;
}

/* Styles de la zone éditable (placeholder, listes, titres). */
const CSS_EDITEUR = `
.ce-zone:focus { outline: none; }
.ce-zone:empty:before {
  content: attr(data-placeholder);
  color: #8a8378;
  pointer-events: none;
}
.ce-zone h3 { font-size: 1.02rem; font-weight: 700; margin: 0.65rem 0 0.3rem; }
.ce-zone ul { list-style: disc; padding-left: 1.4rem; margin: 0.4rem 0; }
.ce-zone ol { list-style: decimal; padding-left: 1.4rem; margin: 0.4rem 0; }
.ce-zone li { margin: 0.15rem 0; }
.ce-zone p { margin: 0.35rem 0; }
.ce-zone blockquote {
  border-left: 3px solid #C9A227;
  padding-left: 0.7rem;
  margin: 0.5rem 0;
  font-style: italic;
  color: #6b4480;
}
`;

/** Bouton de la barre d'outils. */
function BoutonOutil({
  libelle,
  titre,
  activer,
}: {
  libelle: React.ReactNode;
  titre: string;
  activer: () => void;
}) {
  return (
    <button
      type="button"
      title={titre}
      onMouseDown={(e) => e.preventDefault()}
      onClick={activer}
      className="h-7 min-w-7 px-1.5 rounded-md text-xs font-semibold text-[#1e0f2b] hover:bg-[#C9A227]/25 transition-colors"
    >
      {libelle}
    </button>
  );
}

export function EditeurRiche({ value, onChange, placeholder }: EditeurRicheProps) {
  const refZone = useRef<HTMLDivElement>(null);
  const refValeurOuverture = useRef(value);

  // Le HTML est injecté UNE FOIS à l'ouverture (React ne gère pas
  // contentEditable de façon contrôlée — ça casserait le curseur).
  useEffect(() => {
    if (refZone.current) {
      refZone.current.innerHTML = refValeurOuverture.current || "";
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const lancer = (commande: string, argument?: string) => {
    refZone.current?.focus();
    document.execCommand(commande, false, argument);
    onChange(refZone.current?.innerHTML || "");
  };

  const titreToggle = () => {
    const bloc = document.queryCommandValue("formatBlock").toLowerCase();
    lancer("formatBlock", bloc === "h3" ? "p" : "h3");
  };

  const separer = <span className="w-px h-5 bg-[#c9a227]/40 mx-0.5" aria-hidden />;

  return (
    <div className="rounded-lg border border-[#c9a227]/50 bg-[#faf6ef] overflow-hidden focus-within:border-[#C9A227] focus-within:ring-1 focus-within:ring-[#C9A227]/40">
      {/* ── Barre d'outils ── */}
      <div className="flex flex-wrap items-center gap-0.5 px-2 py-1.5 border-b border-[#c9a227]/30 bg-[#f5efe0]">
        <BoutonOutil
          libelle={<span className="font-bold">B</span>}
          titre="Gras"
          activer={() => lancer("bold")}
        />
        <BoutonOutil
          libelle={<span className="italic font-serif">I</span>}
          titre="Italique"
          activer={() => lancer("italic")}
        />
        <BoutonOutil
          libelle={<span className="underline">U</span>}
          titre="Souligné"
          activer={() => lancer("underline")}
        />
        <BoutonOutil
          libelle={<span className="font-bold text-[#6b4480]">H3</span>}
          titre="Titre de section"
          activer={titreToggle}
        />
        {separer}
        <BoutonOutil
          libelle={
            <span className="inline-flex items-baseline gap-0.5">
              <span className="text-[13px] leading-none">•</span>
              <span className="text-[13px] leading-none">•</span>
              <span className="text-[13px] leading-none">•</span>
            </span>
          }
          titre="Liste à puces"
          activer={() => lancer("insertUnorderedList")}
        />
        <BoutonOutil
          libelle={<span className="text-[11px] font-bold">1. 2. 3.</span>}
          titre="Liste numérotée"
          activer={() => lancer("insertOrderedList")}
        />
        <BoutonOutil
          libelle={<span className="font-serif text-[13px] leading-none">&ldquo;</span>}
          titre="Citation"
          activer={() => lancer("formatBlock", "blockquote")}
        />
        {separer}
        <BoutonOutil libelle={<span className="text-[13px]">↶</span>} titre="Annuler" activer={() => lancer("undo")} />
        <BoutonOutil libelle={<span className="text-[13px]">↷</span>} titre="Rétablir" activer={() => lancer("redo")} />
        <BoutonOutil
          libelle={<span className="text-[10px] font-bold">⌫a</span>}
          titre="Effacer la mise en forme"
          activer={() => lancer("removeFormat")}
        />
      </div>

      {/* ── Zone éditable ── */}
      <div
        ref={refZone}
        contentEditable
        suppressContentEditableWarning
        role="textbox"
        aria-multiline="true"
        data-placeholder={placeholder || "Rédigez ici…"}
        onInput={(e) => onChange((e.target as HTMLDivElement).innerHTML || "")}
        onBlur={(e) => onChange((e.target as HTMLDivElement).innerHTML || "")}
        onPaste={(e) => {
          // Collage en TEXTE SIMPLE : pas de styles/h balises importés.
          e.preventDefault();
          const texte = e.clipboardData.getData("text/plain");
          document.execCommand("insertText", false, texte);
          onChange(refZone.current?.innerHTML || "");
        }}
        className="ce-zone px-3 py-2.5 text-sm text-[#1e0f2b] leading-relaxed min-h-[300px] max-h-[420px] overflow-y-auto"
      />
      <style dangerouslySetInnerHTML={{ __html: CSS_EDITEUR }} />
    </div>
  );
}
