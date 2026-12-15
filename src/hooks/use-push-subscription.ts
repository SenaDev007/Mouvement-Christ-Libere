"use client";

import { useEffect, useState, useCallback } from "react";
import { useSession } from "next-auth/react";
import { api } from "@/lib/api-client";

/**
 * usePushSubscription — Hook pour gérer l'abonnement aux notifications push WEB.
 *
 * ⭐ V4.59 — RESTAURATION DU PUSH WEB. Le service worker était supprimé en
 * V4.55 avec la PWA ; la demande du pasteur (« des push notifications au
 * niveau du web pour que les utilisateurs sachent qu'il y a un live en
 * cours ») le réintroduit sous forme MINIMALISTE : /sw-push.js ne gère que
 * push + notificationclick — aucun cache, aucune interception réseau.
 *
 * - Récupère la clé publique VAPID depuis /api/push/vapid
 * - Enregistre le service worker /sw-push.js (push uniquement)
 * - Subscribe l'utilisateur via PushManager (permission demandée
 *   automatiquement pour un utilisateur CONNECTÉ, une seule fois —
 *   après un refus, plus jamais de relance)
 * - Envoie la subscription au backend via /api/push/subscribe (rôles :
 *   les préférences notifLive / NDJ sont respectées au moment de l'envoi)
 *
 * Usage :
 *   usePushSubscription();          // auto-abonnement silencieux (montage site)
 *   const { subscribe } = usePushSubscription({ auto: false });
 */

/** Mémoire locale : ne plus jamais relancer après un refus utilisateur. */
const CLE_REFUS = "push_web_refuse";

export function usePushSubscription(options?: { auto?: boolean }) {
  const auto = options?.auto !== false; // auto par défaut
  const { data: session } = useSession();
  const [isSubscribed, setIsSubscribed] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const checkSubscription = useCallback(async () => {
    if (!session?.user?.id || typeof window === "undefined") return;
    if (!("serviceWorker" in navigator) || !("PushManager" in window)) return;

    try {
      const reg = await navigator.serviceWorker.getRegistration("/sw-push.js");
      if (!reg) return;
      const sub = await reg.pushManager.getSubscription();
      setIsSubscribed(!!sub);
    } catch {
      // SW not supported
    }
  }, [session]);

  const subscribe = useCallback(async () => {
    if (!session?.user?.id || typeof window === "undefined") return false;
    if (!("serviceWorker" in navigator) || !("PushManager" in window)) return false;
    setLoading(true);
    setError(null);

    try {
      // 1. Clé VAPID publique (si absente → push web non configuré : silence).
      const vapidRes = await fetch(api.url("/api/push/vapid"));
      const vapidData = await vapidRes.json();
      if (!vapidData?.publicKey || !vapidData?.configured) {
        throw new Error("Notifications web non configurées");
      }

      // 2. Service worker minimal push (aucun cache réseau).
      const reg = await navigator.serviceWorker.register("/sw-push.js", {
        scope: "/",
      });
      await navigator.serviceWorker.ready;

      // 3. Permission (demande navigateur — ignorée si déjà accordée).
      const permission = await Notification.requestPermission();
      if (permission !== "granted") {
        // Refus → ne plus jamais relancer spontanément.
        try {
          localStorage.setItem(CLE_REFUS, "1");
        } catch {}
        throw new Error("Permission refusée");
      }

      // 4. Abonnement PushManager.
      // (cast BufferSource : le helper retourne Uint8Array — libellé DOM
      //  TS 5.7 exige ArrayBufferView<ArrayBuffer> strict)
      const sub = await reg.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: urlBase64ToUint8Array(
          vapidData.publicKey,
        ) as unknown as BufferSource,
      });

      // 5. Enregistrement backend (route NextAuth — utilisateur connecté).
      const res = await fetch(api.url("/api/push/subscribe"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ subscription: sub }),
      });
      if (!res.ok) throw new Error("Échec de l'enregistrement");

      setIsSubscribed(true);
      return true;
    } catch (e: unknown) {
      const message = e instanceof Error ? e.message : "Erreur lors de l'abonnement";
      setError(message);
      return false;
    } finally {
      setLoading(false);
    }
  }, [session]);

  const unsubscribe = useCallback(async () => {
    setLoading(true);
    try {
      const reg = await navigator.serviceWorker.getRegistration("/sw-push.js");
      if (reg) {
        const sub = await reg.pushManager.getSubscription();
        if (sub) await sub.unsubscribe();
      }
      await fetch(api.url("/api/push/subscribe"), { method: "DELETE" });
      setIsSubscribed(false);
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : "Erreur");
    } finally {
      setLoading(false);
    }
  }, []);

  // ── AUTO-ABONNEMENT (une seule tentative par navigateur) ────────────────
  // Utilisateur connecté + permission « default » ou « granted » sans
  // subscription → tenter. Refus passé (localStorage) → jamais relancer.
  useEffect(() => {
    if (!auto) return;
    if (!session?.user?.id || typeof window === "undefined") return;
    if (!("serviceWorker" in navigator) || !("PushManager" in window)) return;
    if (typeof Notification === "undefined") return;

    let annule = false;
    (async () => {
      try {
        if (localStorage.getItem(CLE_REFUS) === "1") return;
        const permission = Notification.permission;
        if (permission === "denied") {
          try {
            localStorage.setItem(CLE_REFUS, "1");
          } catch {}
          return;
        }
        const reg = await navigator.serviceWorker.getRegistration("/sw-push.js");
        const existante = reg ? await reg.pushManager.getSubscription() : null;
        if (existante) {
          setIsSubscribed(true);
          return;
        }
        if (permission === "granted") {
          // Permission déjà accordée (ex. ancien sw-app.js) → re-souscrire
          // silencieusement, SANS nouvelle demande.
          if (annule) return;
          await subscribe();
        }
        // permission === "default" : UNE demande. Si l'utilisateur ignore
        // la boîte (la ferme sans répondre), le navigateur la réaffichera
        // au prochain chargement — comportement navigateur standard.
        if (permission === "default" && !annule) {
          // Petit délai : ne pas gêner la navigation à l'arrivée.
          setTimeout(() => {
            if (!annule) void subscribe();
          }, 6000);
        }
      } catch {
        /* silencieux */
      }
    })();

    return () => {
      annule = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session?.user?.id, auto]);

  useEffect(() => {
    checkSubscription();
  }, [checkSubscription]);

  return { isSubscribed, loading, error, subscribe, unsubscribe };
}

// Helper: convert base64 VAPID key to Uint8Array
function urlBase64ToUint8Array(base64String: string): Uint8Array {
  const padding = "=".repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, "+").replace(/_/g, "/");
  const rawData = atob(base64);
  const outputArray = new Uint8Array(rawData.length);
  for (let i = 0; i < rawData.length; ++i) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}
