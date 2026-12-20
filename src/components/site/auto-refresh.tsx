"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef } from "react";
import { portePollOuverte, surRetourVisible } from "@/lib/poll-porte";

/**
 * AutoRefresh — rafraîchit automatiquement la page côté serveur
 * sans recharger entièrement le navigateur.
 *
 * Utilise router.refresh() de Next.js qui régénère les Server Components
 * sans perdre l'état client.
 *
 * ⭐ V4.68 — PORTE DE VISIBILITÉ : onglet caché → AUCUN router.refresh()
 * (chaque refresh régénère les Server Components = requêtes Neon ; la base
 * doit dormir quand personne n'utilise la page). Retour au premier plan →
 * rafraîchissement immédiat.
 *
 * @param intervalMs - intervalle en millisecondes (défaut: 30s)
 */
export function AutoRefresh({ intervalMs = 30000 }: { intervalMs?: number }) {
  const router = useRouter();
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);

  useEffect(() => {
    // Rafraîchir immédiatement au montage (pour capter les changements récents)
    router.refresh();

    // Puis à intervalle régulier — uniquement si l'onglet est visible
    timerRef.current = setInterval(() => {
      if (portePollOuverte()) router.refresh();
    }, intervalMs);

    // Retour au premier plan → rafraîchissement immédiat
    const porte = surRetourVisible(() => router.refresh());

    return () => {
      if (timerRef.current) clearInterval(timerRef.current);
      porte();
    };
  }, [router, intervalMs]);

  return null;
}
