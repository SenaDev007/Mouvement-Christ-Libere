"use client";

/**
 * ⭐ V4.64 — Lecteur PDF intégré à la page de lecture /bibliotheque/[id] :
 * le fichier se charge dans un grand cadre (82 % de la hauteur de l'écran)
 * que l'on fait défiler pour lire le livre directement — plus de modal.
 *
 * Un voile « Chargement du lecteur… » recouvre le cadre tant que le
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
    <div
      className="relative w-full bg-gray-900 rounded-2xl overflow-hidden ring-1 ring-[#1e0f2b]/10 shadow-2xl shadow-[#C9A227]/10"
      style={{ height: "82vh", minHeight: 520 }}
    >
      <iframe
        src={`${fileUrl}#toolbar=1&navpanes=0&view=FitH`}
        className="w-full h-full"
        title={titre}
        onLoad={() => setCharge(true)}
      />
      {!charge && (
        <div className="absolute inset-0 flex flex-col items-center justify-center gap-4 bg-[#1A0826]">
          <div className="w-10 h-10 rounded-full border-2 border-[#c9a227]/50 border-t-[#C9A227] animate-spin" />
          <p className="text-sm text-white/50">Chargement du lecteur…</p>
        </div>
      )}
    </div>
  );
}
