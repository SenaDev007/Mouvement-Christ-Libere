"use client";

/**
 * ⭐ V4.66 — Lecteur PDF intégré à la page de lecture /bibliotheque/[id],
 * agrandi au MAXIMUM de l'espace disponible (retour pasteur : la feuille
 * A4 fixe de V4.65 était trop petite sur PC — « regarde tous les espaces
 * qu'il y a de gauche à droite »).
 *
 * Plus aucune dimension figée : la zone de lecture occupe TOUTE la largeur
 * de la page (colonne de contenu complète, ~1 150 px sur grand écran au
 * lieu de ~520 px) et 88 % de la hauteur de l'écran. Le lecteur PDF du
 * navigateur affiche la page du livre en PORTRAIT ajustée à la largeur de
 * la zone — le livre remplit donc tout l'espace, et on fait défiler
 * DANS la zone pour tourner les pages. Sur mobile web : pleine largeur de
 * l'écran également (l'ajustement est relatif, jamais fixé).
 *
 * Le fichier passe par la route proxy /api/books/<id>/file — l'URL brute
 * raw.githubusercontent.com est bloquée dans les iframes (x-frame-options:
 * deny) et servie en application/octet-stream. Via le proxy
 * (Content-Type: application/pdf, même origine), le lecteur PDF du
 * navigateur s'ouvre toujours.
 *
 * Un voile « Chargement du lecteur… » recouvre la zone tant que le
 * navigateur n'a pas signalé le chargement (onLoad). Repli automatique à
 * 6 secondes : certains navigateurs (Safari/iOS) ne déclenchent pas onLoad
 * sur un PDF — le voile s'efface toujours pour laisser voir le fichier.
 */

import { useEffect, useState } from "react";

export function LecteurPdf({
  fileUrl,
  titre,
}: {
  fileUrl: string;
  titre: string;
}) {
  const [charge, setCharge] = useState(false);

  useEffect(() => {
    const minuterie = setTimeout(() => setCharge(true), 6000);
    return () => clearTimeout(minuterie);
  }, []);

  return (
    <div className="w-full">
      {/* Zone de lecture MAXIMALE : toute la largeur de la colonne de
          contenu + 88 % de la hauteur d'écran (plafond de confort à
          1 300 px, plancher 520 px pour les très petits écrans). Aucune
          largeur ni ratio figé — l'ajustement est 100 % relatif. */}
      <div
        className="relative w-full overflow-hidden rounded-lg bg-white ring-1 ring-[#1e0f2b]/15 shadow-2xl shadow-[#1e0f2b]/25"
        style={{ height: "min(88vh, 1300px)", minHeight: 520 }}
      >
        <iframe
          src={`${fileUrl}#toolbar=1&navpanes=0&view=FitH`}
          className="w-full h-full"
          title={titre}
          onLoad={() => setCharge(true)}
        />
        {!charge && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-4 bg-white">
            <div className="w-10 h-10 rounded-full border-2 border-[#c9a227]/50 border-t-[#C9A227] animate-spin" />
            <p className="text-sm text-[#1e0f2b]/50">Chargement du lecteur…</p>
          </div>
        )}
      </div>
      <p className="mt-3 text-center text-[11px] text-[#1e0f2b]/40">
        Faites défiler dans la zone pour tourner les pages du livre — la page
        du livre s&apos;ajuste à toute la largeur.
      </p>
    </div>
  );
}
