"use client";

/**
 * ⭐ V4.68 — PORTE DE VISIBILITÉ (onglet VISIBLE ?) — parité mobile.
 * ============================================================================
 *
 * Directive pasteur (audit sommeil 2026-12-20) : quand PERSONNE n'utilise la
 * plateforme, Neon ET le backend Railway doivent DORMIR (scale-to-zero activé
 * des deux côtés). Or de nombreux composants web polle l'API en continu
 * (bandeau live 60 s, float 30 s, messagerie 3 s / 10 s, staff 60 s…) :
 * un SEUL onglet laissé ouvert (PC en veille prolongée, téléphone posé, PWA
 * en fond) maintenait la base éveillée 24 h/24 — exactement la fuite que le
 * mobile a déjà corrigée avec `AuPremierPlan` (V2.11 mobile).
 *
 * PRINCIPE : chaque poll consulte [portePollOuverte] en tête de son tick —
 * onglet caché → tick silencieux, ZÉRO requête réseau. Au retour au premier
 * plan, [surRetourVisible] déclenche un rafraîchissement immédiat pour ne
 * rien perdre en fraîcheur (l'utilisateur qui revient voit l'état à jour).
 *
 * Effet de bord assumé (cohérent avec le mobile) : la détection d'appel
 * entrant / direct par POLLING s'arrête quand l'onglet est caché — le
 * navigateur bride de toute façon les timers cachés à ~1/min, le polling
 * caché était déjà inopérant en pratique ; la notification PUSH (sw-push.js)
 * reste la voie fiable pour prévenir un onglet fermé.
 */

/** Vrai si l'onglet est VISIBLE (premier plan) — porte ouverte au poll. */
export function portePollOuverte(): boolean {
  if (typeof document === "undefined") return false;
  return document.visibilityState === "visible";
}

/** S'abonne au RETOUR au premier plan : callback exécuté une fois par
 * transition caché → visible (rafraîchissement immédiat au retour).
 * Retourne la fonction de désabonnement (cleanup useEffect). */
export function surRetourVisible(cb: () => void): () => void {
  if (typeof document === "undefined") return () => {};
  const handler = () => {
    if (document.visibilityState === "visible") cb();
  };
  document.addEventListener("visibilitychange", handler);
  return () => document.removeEventListener("visibilitychange", handler);
}
