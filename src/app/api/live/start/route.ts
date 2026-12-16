import { NextRequest, NextResponse, after } from "next/server";
import { db } from "@/lib/db";
import { cookies } from "next/headers";
import { verifySessionToken, SESSION_COOKIE_NAME } from "@/lib/auth";
import { ensureLiveYoutubeIngestColumn } from "@/lib/ensure-schema";
// ⭐ V4.72 — push « le live est en cours » à tous les fidèles qui suivent
// les lives (FCM — l'app mobile ouvre la page du live au tap).
import { annoncerLiveEnCours } from "@/lib/live-announcement-relay";
// ⭐ V4.59 — push web (VAPID) « live en cours » — parité avec le mobile.
import { notifierUtilisateursWebLive } from "@/lib/web-push-live";

/**
 * POST /api/live/start
 *
 * Démarre un live : change le statut à LIVE, remplit startedAt,
 * crée la room LiveKit et démarre le multistreaming RTMP si activé.
 *
 * Body: { liveId }
 *
 * Réservé aux admins authentifiés (cookie admin_session).
 */

export async function POST(req: NextRequest) {
  try {
    // Vérifier l'authentification admin
    const cookieStore = await cookies();
    const sessionToken = cookieStore.get(SESSION_COOKIE_NAME)?.value;

    if (!sessionToken || !verifySessionToken(sessionToken)) {
      return NextResponse.json(
        { error: "Non authentifié" },
        { status: 401 }
      );
    }

    const { liveId } = await req.json();
    if (!liveId) {
      return NextResponse.json({ error: "liveId requis" }, { status: 400 });
    }

    // Récupérer le live
    const live = await db.liveStream.findUnique({
      where: { id: liveId },
      include: {
        servant: {
          include: { streamConfig: true },
        },
      },
    });

    if (!live) {
      return NextResponse.json({ error: "Live introuvable" }, { status: 404 });
    }

    if (live.status === "LIVE") {
      return NextResponse.json({ error: "Le live est déjà en cours" }, { status: 400 });
    }

    // Générer le nom de la room LiveKit si pas déjà fait
    const roomName = live.livekitRoomName || `live-${live.id}`;

    // ─── Tier C : Pré-créer le broadcast YouTube si streamToYoutube ───
    // On crée le broadcast AVANT le démarrage du live pour connaître le
    // video ID à l'avance. L'URL YouTube est stockée dans LiveStream.youtubeUrl
    // immédiatement → le replay sera disponible instantanément à la fin du live
    // sans lookup post-live (économie d'API + latence zéro).
    let youtubeBroadcastInfo: { videoId: string; url: string; ingestAddress?: string } | null = null;
    if (live.streamToYoutube && !live.youtubeUrl) {
      try {
        const { createBroadcast, isYouTubeOAuthConfigured } = await import("@/lib/youtube");
        if (isYouTubeOAuthConfigured()) {
          console.log("[live/start] Pré-création du broadcast YouTube...");
          const broadcast = await createBroadcast(
            live.title,
            live.scheduledAt,
            live.description
          );
          if (broadcast) {
            youtubeBroadcastInfo = {
              videoId: broadcast.videoId,
              url: broadcast.url,
              ingestAddress: broadcast.ingestAddress,
            };
            console.log(`[live/start] Broadcast YouTube pré-créé: ${broadcast.url}`);
          }
        }
      } catch (ytError) {
        console.error("[live/start] Erreur pré-création broadcast YouTube:", ytError);
        // Ne pas faire échouer le démarrage — fallback Tier B au stop
      }
    }

    // Mettre à jour le live : statut LIVE + startedAt + roomName + youtubeUrl (Tier C)
    // (YT-pause) Réinitialiser l'état de pause au cas où le live aurait été
    // arrêté puis redémarré sans passage par /stop (rare mais possible).
    // ⭐ V3.26 — startedAt capturé et RENVOYÉ : le studio ancre sa minuterie
    // dessus (elle démarre à la STABILISATION de la chaîne de diffusion —
    // connexion + egress — et non plus au clic « Go Live »).
    const startedAt = new Date();
    await db.liveStream.update({
      where: { id: liveId },
      data: {
        status: "LIVE",
        startedAt,
        livekitRoomName: roomName,
        isPaused: false,
        pausedAt: null,
        // Tier C : si un broadcast a été pré-créé, on stocke l'URL YouTube
        ...(youtubeBroadcastInfo ? { youtubeUrl: youtubeBroadcastInfo.url } : {}),
      },
    });

    // ─── ⭐ V4.72 — PUSH « LE LIVE EST EN COURS » ───
    // Tous les fidèles abonnés aux lives (User.notifLive) reçoivent la
    // notification FCM dès le démarrage du direct ; sur l'app mobile, le
    // tap ouvre directement la page du live. Best-effort (after la réponse).
    // ⭐ V4.59 — PUSH WEB AUSSI : les utilisateurs abonnés sur le site
    // (VAPID) reçoivent la même notification — même comportement que les
    // lives YouTube détectés automatiquement.
    after(async () => {
      try {
        await annoncerLiveEnCours({
          liveId,
          titre: live.title,
          servantNom: live.servant?.shortName ?? "Serviteur de Dieu",
        });
      } catch (e) {
        console.warn(
          "[live/start] Push « en cours » échec (non bloquant) :",
          e instanceof Error ? e.message : e,
        );
      }
      try {
        await notifierUtilisateursWebLive({
          title: "🔴 Un live est en cours",
          body: `${live.servant?.shortName ?? "Serviteur de Dieu"} — ${live.title} — touchez pour rejoindre`,
          url: `/live/${liveId}`,
          tag: "live_en_cours",
        });
      } catch (e) {
        console.warn(
          "[live/start] Push web échec (non bloquant) :",
          e instanceof Error ? e.message : e,
        );
      }
    });

    // ─── ⭐ V3.36 — PERSISTER L'ADRESSE RTMP DU BROADCAST TIER C ───
    // Anomalie « vidéo supprimée par l'utilisateur » pendant le direct :
    // le broadcast était pré-créé (youtubeUrl connu) mais l'egress poussait
    // le flux vers la clé RTMP du SERVITEUR → le broadcast API restait
    // vide (zombie) et la vraie vidéo avait un AUTRE ID. On stocke
    // désormais l'adresse d'ingest du broadcast : /api/live/[id]/egress
    // l'utilisera comme destination YouTube (le flux part VERS le
    // broadcast pré-créé → ID connu, embed viewer + replay + stats
    // cohérents).
    // ⚠️ Colonne RUNTIME posée hors Prisma → SQL brut uniquement.
    try {
      await ensureLiveYoutubeIngestColumn();
      if (youtubeBroadcastInfo?.ingestAddress) {
        await db.$executeRawUnsafe(
          `UPDATE "LiveStream" SET "youtubeIngestUrl" = $1 WHERE "id" = $2`,
          youtubeBroadcastInfo.ingestAddress,
          liveId
        );
        console.log("[live/start] Ingest Tier C persisté (l'egress YouTube l'utilisera)");
      } else {
        // Pas de nouveau broadcast (redémarrage, ou URL déjà connue) →
        // nettoyer un éventuel ingest PÉRIMÉ (clé à usage unique, déjà
        // consommée par une session précédente) pour que l'egress retombe
        // proprement sur la clé du serviteur.
        await db.$executeRawUnsafe(
          `UPDATE "LiveStream" SET "youtubeIngestUrl" = NULL WHERE "id" = $1`,
          liveId
        );
      }
    } catch (ingestErr) {
      console.warn("[live/start] Persistance ingest Tier C impossible (non bloquant) :", ingestErr instanceof Error ? ingestErr.message : ingestErr);
    }

    // Nettoyer les messages de chat du live précédent + réinitialiser le
    // compteur de viewers — ⭐ V4.66 : étapes NON CRITIQUES enveloppées :
    // un échec ici (instance froide, table momentanément indisponible)
    // faisait échouer TOUT le démarrage en 500 « Erreur lors du démarrage
    // du live » ALORS QUE le statut LIVE était déjà posé en base — le
    // studio affichait un message d'erreur à chaque lancement.
    try {
      await db.liveChatMessage.deleteMany({
        where: { liveId },
      });
      await db.liveViewer.updateMany({
        where: { liveId, isActive: true },
        data: { isActive: false, leftAt: new Date() },
      });
    } catch (cleanErr) {
      console.warn(
        "[live/start] Nettoyage chat/viewers impossible (non bloquant) :",
        cleanErr instanceof Error ? cleanErr.message : cleanErr,
      );
    }

    // ─── Multistreaming RTMP ───
    // NOTE : L'egress RTMP est démarré par /api/live/[id]/egress APRES que le studio
    // s'est connecté à LiveKit et publie un track. L'egress nécessite une room active
    // avec un participant qui publie — sinon il n'y a rien à streamer vers YouTube.
    const egressIds: string[] = [];

    return NextResponse.json({
      success: true,
      liveId,
      roomName,
      status: "LIVE",
      // ⭐ V3.26 — ancrage de la minuterie studio (début RÉEL du direct).
      startedAt: startedAt.toISOString(),
      multistream: {
        enabled: live.multistreamEnabled,
        destinations: egressIds,
      },
      // Tier C : info du broadcast YouTube pré-créé
      youtubeBroadcast: youtubeBroadcastInfo,
    });
  } catch (error) {
    console.error("[live/start] Error:", error);
    return NextResponse.json(
      { error: "Erreur lors du démarrage du live" },
      { status: 500 }
    );
  }
}
