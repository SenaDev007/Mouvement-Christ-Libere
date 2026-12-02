"use client";

/**
 * ⭐ V4.65 — Lecteur PDF intégré à la page de lecture /bibliotheque/[id],
 * au FORMAT A4 PORTRAIT (retour pasteur : « c'est un livre »).
 *
 * Fini le grand cadre plein écran (paysage, pas professionnel) : le fichier
 * s'affiche désormais dans une FEUILLE A4 centrée (ratio 210 × 297, hauteur
 * bornée à 82 % de l'écran) posée sur le fond de la page, comme sur une
 * plateforme de lecture en ligne. On fait défiler DANS la feuille pour lire
 * la suite du livre.
 *
 * Le fichier passe par la route proxy /api/books/<id>/file — l'URL brute
 * raw.githubusercontent.com est bloquée dans les iframes (x-frame-options:
 * deny) et servie en application/octet-stream : c'est pourquoi le cadre
 * restait vide auparavant. Via le proxy (Content-Type: application/pdf,
 * même origine), le lecteur PDF du navigateur s'ouvre toujours.
 *
 * Un voile « Chargement du lecteur… » recouvre la feuille tant que le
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
    <div className="flex flex-col items-center">
      {/* Feuille A4 portrait : hauteur bornée, largeur déduite du ratio
          210/297 ; sur écran étroit la largeur est plafonnée à 100 % et la
          feuille reste portrait (plus haute que large). */}
      <div
        className="relative overflow-hidden rounded-lg bg-white ring-1 ring-[#1e0f2b]/15 shadow-2xl shadow-[#1e0f2b]/25"
        style={{
          height: "min(82vh, 1080px)",
          aspectRatio: "210 / 297",
          maxWidth: "100%",
        }}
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
        Faites défiler dans la feuille pour tourner les pages du livre.
      </p>
    </div>
  );
}
