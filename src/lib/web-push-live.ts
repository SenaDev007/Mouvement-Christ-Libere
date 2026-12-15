/**
 * ⭐ V4.59 — PUSH WEB (VAPID) AUX UTILISATEURS ABONNÉS — canal « live ».
 * ============================================================================
 *
 * La chaîne push web (web-push + VAPID) existait déjà (routes
 * /api/push/*, cron fetes-notifications) mais n'était utilisée QUE pour
 * les fêtes. Cette lib l'applique aux LIVES : quand un live démarre —
 * programmé au back-office OU lancé directement depuis YouTube (moteur
 * live-youtube-detection.ts) — tous les utilisateurs qui ont une
 * subscription web push et le réglage « notifications de live » reçoivent
 * la notification, même onglet fermé.
 *
 * Sémantique identique à /api/push/send : respect de pushEnabled,
 * notifLive et du mode Ne pas déranger (dndEnabled / dndUntil expiré) ;
 * subscriptions expirées (410/404) purgées automatiquement.
 *
 * SANS les variables VAPID_* → tout est silencieusement ignoré (jamais
 * d'erreur, jamais de ralentissement) : la chaîne se dégrade proprement,
 * comme la chaîne FCM mobile.
 */

import webpush from "web-push";
import { db } from "@/lib/db";

const VAPID_PUBLIC_KEY = process.env.VAPID_PUBLIC_KEY || "";
const VAPID_PRIVATE_KEY = process.env.VAPID_PRIVATE_KEY || "";
const VAPID_SUBJECT = process.env.VAPID_SUBJECT || "mailto:contact@christ-libere.com";

let vapidConfigure = false;

function assurerVapid(): boolean {
  if (vapidConfigure) return true;
  if (!VAPID_PUBLIC_KEY || !VAPID_PRIVATE_KEY) return false;
  try {
    webpush.setVapidDetails(VAPID_SUBJECT, VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY);
    vapidConfigure = true;
    return true;
  } catch (e) {
    console.error("[web-push-live] Configuration VAPID échouée :", e);
    return false;
  }
}

export interface NotificationLivePayload {
  title: string;
  body: string;
  /** Chemin à ouvrir au clic (ex. /live/<id>). */
  url: string;
  /** Tag d'agrégation — les notifications du même tag se remplacent. */
  tag?: string;
}

/**
 * Envoie la notification à TOUS les utilisateurs éligibles
 * (pushEnabled + notifLive + subscription présente + hors NDJ).
 * BEST-EFFORT : n'JETTE JAMAIS — retourne le nombre d'envois réussis.
 */
export async function notifierUtilisateursWebLive(
  payload: NotificationLivePayload,
): Promise<number> {
  try {
    if (!assurerVapid()) return 0;

    const utilisateurs = await db.user.findMany({
      where: {
        pushEnabled: true,
        notifLive: true,
        pushSubscription: { not: null },
        OR: [
          { dndEnabled: false },
          { dndEnabled: true, dndUntil: { lt: new Date() } },
        ],
      },
      select: { id: true, pushSubscription: true },
      take: 500,
    });
    if (utilisateurs.length === 0) return 0;

    const message = JSON.stringify({
      title: payload.title,
      body: payload.body,
      url: payload.url,
      icon: "/icons/icon-192.png",
      badge: "/icons/badge-72.png",
      tag: payload.tag || "live",
    });

    let envoyes = 0;
    await Promise.all(
      utilisateurs.map(async (u) => {
        if (!u.pushSubscription) return;
        try {
          const subscription = JSON.parse(u.pushSubscription);
          await webpush.sendNotification(subscription, message);
          envoyes++;
        } catch (e: unknown) {
          const statusCode = (e as { statusCode?: number })?.statusCode;
          // 410 = subscription expirée, 404 = introuvable → purger.
          if (statusCode === 410 || statusCode === 404) {
            await db.user
              .update({ where: { id: u.id }, data: { pushSubscription: null } })
              .catch(() => {});
          } else {
            console.warn(
              "[web-push-live] envoi échec (non bloquant) :",
              e instanceof Error ? e.message : e,
            );
          }
        }
      }),
    );
    if (envoyes > 0) {
      console.log(`[web-push-live] « ${payload.title} » envoyée à ${envoyes} utilisateur(s)`);
    }
    return envoyes;
  } catch (e) {
    console.warn(
      "[web-push-live] notifierUtilisateursWebLive échec (non bloquant) :",
      e instanceof Error ? e.message : e,
    );
    return 0;
  }
}
