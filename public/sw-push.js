/* ⭐ V4.59 — SERVICE WORKER PUSH (minimaliste — notifications uniquement).
 * ============================================================================
 * Le sw-app.js (push + mode hors ligne) avait été supprimé en V4.55 avec la
 * PWA. La demande du pasteur réintroduit le BESOIN de push web : « qu'il y
 * ait des push notifications au niveau du web … pour que les utilisateurs
 * sachent qu'il y a un live qui est en cours ».
 *
 * Ce worker est VOLONTAIREMENT minimal : il ne gère QUE push +
 * notificationclick. AUCUN cache, AUCUNE interception de fetch — aucune
 * régression possible sur le réseau (la suppression V4.55 de la PWA est
 * respectée : le site reste 100 % en ligne).
 *
 * Enregistré par src/hooks/use-push-subscription.ts (scope racine « / »).
 */

self.addEventListener("install", () => {
  // Pas de précache : le worker est actif immédiatement.
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(self.clients.claim());
});

/** Charge utile attendue : { title, body, url?, icon?, badge?, tag? } */
self.addEventListener("push", (event) => {
  let data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch (e) {
    data = { title: "Mouvement Christ Libéré", body: event.data ? event.data.text() : "" };
  }
  if (!data.title && !data.body) return;

  event.waitUntil(
    self.registration.showNotification(data.title || "Mouvement Christ Libéré", {
      body: data.body || "",
      icon: data.icon || "/icons/icon-192.png",
      badge: data.badge || "/icons/badge-72.png",
      tag: data.tag || undefined,
      renotify: !!data.tag,
      data: { url: data.url || "/" },
      // Android : vibration discrète pour un live en cours.
      vibrate: [120, 60, 120],
    }),
  );
});

/** Clic → ouvrir/focaliser la page cible (page du live, communauté…). */
self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const cible = (event.notification.data && event.notification.data.url) || "/";

  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((clients) => {
      // 1. Un onglet du site affiche déjà l'URL cible → focus.
      for (const client of clients) {
        if (client.url && client.url.includes(cible)) return client.focus();
      }
      // 2. Un onglet du même site existe → naviguer + focus.
      for (const client of clients) {
        if ("focus" in client) {
          client.navigate(cible).catch(() => {});
          return client.focus();
        }
      }
      // 3. Aucun onglet → ouvrir.
      return self.clients.openWindow(cible);
    }),
  );
});
