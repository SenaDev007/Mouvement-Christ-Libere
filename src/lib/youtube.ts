/**
 * lib/youtube.ts — Intégration YouTube Data API v3.
 *
 * Fournit :
 *  - extractYoutubeId(url) : helper partagé (refactorisé depuis 4 copies inline)
 *  - isYouTubeOAuthConfigured() : vérifie si les variables d'env sont présentes
 *  - findLatestBroadcastVideoId(since) : récupère l'ID vidéo du dernier live terminé
 *
 * Variables d'environnement requises (OAuth 2.0) :
 *  - YOUTUBE_CLIENT_ID
 *  - YOUTUBE_CLIENT_SECRET
 *  - YOUTUBE_REFRESH_TOKEN  (obtenu via un one-time OAuth consent flow)
 *  - YOUTUBE_CHANNEL_ID     (optionnel, pour le fallback search.list)
 *
 * Stratégie de coût API :
 *  - liveBroadcasts.list (OAuth) = 1 unité/appel → 10 000 appels/jour
 *  - search.list (API key) = 100 unités/appel → 100 appels/jour seulement
 *  On privilégie liveBroadcasts.list (OAuth) qui est 100x moins cher.
 */

import { google } from "googleapis";

/**
 * Extrait l'ID vidéo YouTube (11 caractères) d'une URL.
 * Accepte les formats :
 *  - https://www.youtube.com/watch?v=XXXXXXXXXXX
 *  - https://youtu.be/XXXXXXXXXXX
 *  - https://www.youtube.com/embed/XXXXXXXXXXX
 *  - https://www.youtube.com/shorts/XXXXXXXXXXX
 */
export function extractYoutubeId(url: string | null | undefined): string | null {
  if (!url) return null;
  const match = url.match(
    /(?:youtube\.com\/(?:watch\?v=|embed\/|shorts\/|live\/)|youtu\.be\/)([A-Za-z0-9_-]{11})/
  );
  return match ? match[1] : null;
}

/**
 * Construit l'URL canonique YouTube d'une vidéo.
 */
export function getYoutubeVideoUrl(videoId: string): string {
  return `https://www.youtube.com/watch?v=${videoId}`;
}

/**
 * Construit l'URL de la miniature haute qualité d'une vidéo YouTube.
 */
export function getYoutubeThumbnailUrl(videoId: string): string {
  return `https://img.youtube.com/vi/${videoId}/hqdefault.jpg`;
}

/**
 * Vérifie si l'OAuth YouTube est configuré.
 */
export function isYouTubeOAuthConfigured(): boolean {
  return !!(
    process.env.YOUTUBE_CLIENT_ID &&
    process.env.YOUTUBE_CLIENT_SECRET &&
    process.env.YOUTUBE_REFRESH_TOKEN
  );
}

/**
 * Crée un client OAuth2 YouTube authentifié.
 * Utilise le refresh token pour obtenir automatiquement un access token.
 * ⭐ V4.24 — exporté pour la synchronisation de la chaîne
 * (src/lib/youtube-sync.ts : import automatique des nouvelles vidéos).
 */
export function getYouTubeOAuthClient() {
  const oauth2Client = new google.auth.OAuth2(
    process.env.YOUTUBE_CLIENT_ID,
    process.env.YOUTUBE_CLIENT_SECRET,
    "urn:ietf:wg:oauth:2.0:oob" // redirect URI pour les tokens hors navigateur
  );

  oauth2Client.setCredentials({
    refresh_token: process.env.YOUTUBE_REFRESH_TOKEN,
  });

  return oauth2Client;
}

// ─────────────────────────────────────────────────────────────────────
// ⭐ V4.26 — MULTI-COMPTES YOUTUBE (Afrika + Pasteur Kongo)
// ─────────────────────────────────────────────────────────────────────
// Le back-office peut lier une chaîne YouTube DISTINCTE par serviteur.
// Les credentials (refresh token chiffré AES-256-GCM) sont persistés dans
// la table `YoutubeAccount`. La fonction ci-dessous résout le bon client
// OAuth pour un serviteur donné, avec repli sur les variables d'environnement
// YOUTUBE_* (mono-compte historique) si aucun compte en base.
//
// Ordre de résolution :
//   1. Si un YoutubeAccount actif existe en base pour ce servantCode → on
//      l'utilise (client_id + secret + refresh_token déchiffré).
//   2. Sinon, si YOUTUBE_* env vars sont présentes → on les utilise
//      (compat ascendante — un seul compte pour tout le ministère).
//   3. Sinon → retourne null (l'appelant décide quoi faire).
// ─────────────────────────────────────────────────────────────────────

import { db } from "@/lib/db";
import { chiffrerSecret, dechiffrerSecret } from "@/lib/chiffrement";

/** Usage de chiffrement pour les refresh tokens YouTube. */
export const USAGE_CHIFFREMENT_YOUTUBE = "youtube-account";

/** Usage de chiffrement pour les client secrets YouTube. */
export const USAGE_CHIFFREMENT_YOUTUBE_SECRET = "youtube-client-secret";

/** Structure retournée par `getCompteYoutube`. */
export interface CompteYoutube {
  /** Source des credentials : base (multi-compte) ou env (mono-compte). */
  source: "db" | "env";
  /** ID du compte en base (null si source = env). */
  compteId: string | null;
  /** ID Prisma du serviteur lié (null si source = env et serviteur non résolu). */
  servantId: string | null;
  /** Channel ID YouTube (UC…), si connu. */
  channelId: string | null;
  /** Nom affichable de la chaîne, si connu. */
  channelTitle: string | null;
}

/**
 * Charge un client OAuth2 YouTube authentifié pour un serviteur donné.
 *
 * @param servantCode  code du serviteur ("afrika" | "kongo" | …) ou null
 *                     pour récupérer le compte ENV (mono-compte historique).
 * @returns  { client, compte } ou null si aucun credential disponible.
 */
export async function getYouTubeOAuthClientForServant(servantCode: string | null): Promise<{
  client: ReturnType<typeof getYouTubeOAuthClient>;
  compte: CompteYoutube;
} | null> {
  // ① Multi-comptes : recherche en base
  if (servantCode) {
    try {
      const compte = await db.youtubeAccount.findFirst({
        where: {
          actif: true,
          servant: { code: { equals: servantCode, mode: "insensitive" } },
        },
        include: { servant: { select: { id: true } } },
      });
      if (compte) {
        const clientSecret = dechiffrerSecret(compte.clientSecret, USAGE_CHIFFREMENT_YOUTUBE_SECRET);
        const refreshToken = dechiffrerSecret(compte.refreshToken, USAGE_CHIFFREMENT_YOUTUBE);
        if (!clientSecret || !refreshToken) {
          console.warn(`[youtube] Compte ${compte.id} (${servantCode}) : échec de déchiffrement — secret corrompu ?`);
        } else {
          const oauth2Client = new google.auth.OAuth2(
            compte.clientId,
            clientSecret,
            "urn:ietf:wg:oauth:2.0:oob"
          );
          oauth2Client.setCredentials({ refresh_token: refreshToken });
          return {
            client: oauth2Client,
            compte: {
              source: "db",
              compteId: compte.id,
              servantId: compte.servant.id,
              channelId: compte.channelId,
              channelTitle: compte.channelTitle,
            },
          };
        }
      }
    } catch (e) {
      console.warn(`[youtube] Erreur lecture YoutubeAccount pour ${servantCode} :`, e);
    }
  }

  // ② Repli mono-compte via variables d'environnement
  if (isYouTubeOAuthConfigured()) {
    return {
      client: getYouTubeOAuthClient(),
      compte: {
        source: "env",
        compteId: null,
        servantId: null,
        channelId: process.env.YOUTUBE_CHANNEL_ID || null,
        channelTitle: null,
      },
    };
  }

  return null;
}

/**
 * Récupère la liste de tous les comptes YouTube actifs en base.
 * Utilisé par le cron /api/cron/sync-youtube pour synchroniser tous les
 * comptes en une seule passe.
 */
export async function listerComptesYouTubeActifs(): Promise<
  ReadonlyArray<{
    id: string;
    servantId: string;
    servantCode: string;
    channelId: string | null;
    channelTitle: string | null;
  }>
> {
  try {
    const comptes = await db.youtubeAccount.findMany({
      where: { actif: true },
      include: { servant: { select: { code: true } } },
    });
    return comptes
      .filter((c) => c.servant?.code)
      .map((c) => ({
        id: c.id,
        servantId: c.servantId,
        servantCode: c.servant.code,
        channelId: c.channelId,
        channelTitle: c.channelTitle,
      }));
  } catch (e) {
    console.warn("[youtube] Erreur listage comptes YouTube actifs :", e);
    return [];
  }
}

/**
 * Récupère l'ID vidéo YouTube du dernier live terminé.
 *
 * Utilise liveBroadcasts.list (OAuth, 1 unité/appel) pour lister les
 * broadcasts du canal, filtre ceux dont le lifeCycleStatus est "complete"
 * et dont la date de fin est après `since`.
 *
 * @param since Date minimale de fin du broadcast (typiquement: live.startedAt)
 * @returns { videoId, url } ou null si aucun broadcast trouvé
 */
export async function findLatestBroadcastVideoId(
  since: Date
): Promise<{ videoId: string; url: string } | null> {
  if (!isYouTubeOAuthConfigured()) {
    console.warn("[youtube] OAuth non configuré — impossible de récupérer le video ID");
    return null;
  }

  try {
    const auth = getYouTubeOAuthClient();
    const youtube = google.youtube({ version: "v3", auth });

    // Lister les broadcasts (max 50, triés par date de fin décroissante)
    const response = await youtube.liveBroadcasts.list({
      part: ["snippet,status"],
      broadcastType: "all",
      mine: true,
      maxResults: 50,
    });

    const broadcasts = response.data.items || [];
    if (broadcasts.length === 0) {
      console.log("[youtube] Aucun broadcast trouvé");
      return null;
    }

    // Filtrer : broadcasts terminés après la date `since`
    const sinceMs = since.getTime();
    const completedBroadcasts = broadcasts.filter((b) => {
      const status = b.status;
      const snippet = b.snippet;
      const isComplete =
        status?.lifeCycleStatus === "complete" ||
        status?.recordingStatus === "stopped";
      // actualEndTime est dans snippet, pas dans status
      const endTime = snippet?.actualEndTime
        ? new Date(snippet.actualEndTime).getTime()
        : 0;
      return isComplete && endTime >= sinceMs;
    });

    if (completedBroadcasts.length === 0) {
      console.log("[youtube] Aucun broadcast terminé trouvé après", since.toISOString());
      return null;
    }

    // ⭐ V3.35 — liveBroadcasts.list NE GARANTIT AUCUN tri par date de fin :
    // l'ordre de retour est celui du backend YouTube (souvent par création).
    // Prendre completedBroadcasts[0] pouvait donc retourner un VIEUX replay
    // plutôt que celui du live qui vient de se terminer → l'ID récupéré ne
    // correspondait pas au live → « l'identifiant YouTube n'est pas
    // disponible » (ou pire : le mauvais replay était associé). On trie
    // désormais explicitement par actualEndTime décroissante.
    const tri = completedBroadcasts
      .slice()
      .sort((a, b) => {
        const ea = a.snippet?.actualEndTime
          ? new Date(a.snippet.actualEndTime).getTime()
          : 0;
        const eb = b.snippet?.actualEndTime
          ? new Date(b.snippet.actualEndTime).getTime()
          : 0;
        return eb - ea;
      });

    // Prendre le plus récent (fin la plus tardive)
    const latest = tri[0];
    const videoId = latest.id;
    if (!videoId) {
      console.warn("[youtube] Broadcast trouvé sans ID vidéo");
      return null;
    }

    console.log(`[youtube] Broadcast trouvé: ${latest.snippet?.title} → videoId=${videoId}`);
    return {
      videoId,
      url: getYoutubeVideoUrl(videoId),
    };
  } catch (error) {
    console.error("[youtube] Erreur findLatestBroadcastVideoId:", error);
    return null;
  }
}

/**
 * Récupère l'ID vidéo YouTube en utilisant search.list (fallback, API key).
 *
 * ATTENTION : coûte 100 unités/appel (quota = 10 000/jour = 100 appels max).
 * À utiliser uniquement si OAuth échoue.
 */
export async function findVideoIdBySearch(
  title: string,
  since: Date
): Promise<{ videoId: string; url: string } | null> {
  const apiKey = process.env.YOUTUBE_API_KEY;
  const channelId = process.env.YOUTUBE_CHANNEL_ID;

  if (!apiKey || !channelId) {
    console.warn("[youtube] API key ou channel ID manquant pour search.list");
    return null;
  }

  try {
    const auth = getYouTubeOAuthClient();
    const youtube = google.youtube({ version: "v3", auth });

    const response = await youtube.search.list({
      part: ["snippet"],
      channelId,
      type: ["video"],
      q: title,
      publishedAfter: since.toISOString(),
      maxResults: 5,
      order: "date",
    });

    const items = response.data.items || [];
    if (items.length === 0) {
      console.log("[youtube] Aucune vidéo trouvée via search.list");
      return null;
    }

    const videoId = items[0].id?.videoId;
    if (!videoId) return null;

    return {
      videoId,
      url: getYoutubeVideoUrl(videoId),
    };
  } catch (error) {
    console.error("[youtube] Erreur findVideoIdBySearch:", error);
    return null;
  }
}

/**
 * Tente de récupérer l'URL YouTube du replay d'un live.
 *
 * Stratégie :
 *  1. Si l'URL YouTube est déjà connue (définie manuellement), la retourner
 *  2. Sinon, utiliser findLatestBroadcastVideoId (OAuth, 1 unité)
 *  3. En fallback, utiliser findVideoIdBySearch (API key, 100 unités)
 *
 * @param liveStartedAt Date de début du live
 * @param existingYoutubeUrl URL YouTube déjà connue (optionnel)
 * @param liveTitle Titre du live (pour le fallback search)
 */
export async function resolveYoutubeReplayUrl(
  liveStartedAt: Date,
  existingYoutubeUrl?: string | null,
  liveTitle?: string
): Promise<{ videoId: string; url: string; source: "existing" | "oauth" | "search" } | null> {
  // 1. URL déjà connue
  if (existingYoutubeUrl) {
    const videoId = extractYoutubeId(existingYoutubeUrl);
    if (videoId) {
      return { videoId, url: existingYoutubeUrl, source: "existing" };
    }
  }

  // 2. OAuth liveBroadcasts.list (préféré : 1 unité)
  const oauthResult = await findLatestBroadcastVideoId(liveStartedAt);
  if (oauthResult) {
    return { ...oauthResult, source: "oauth" };
  }

  // 3. Fallback search.list (100 unités — utilisé uniquement si OAuth échoue)
  if (liveTitle) {
    const searchResult = await findVideoIdBySearch(liveTitle, liveStartedAt);
    if (searchResult) {
      return { ...searchResult, source: "search" };
    }
  }

  return null;
}

// ═══════════════════════════════════════════════════════════════════════════
// TIER C — Broadcast pré-créé
// ═══════════════════════════════════════════════════════════════════════════
//
// Au lieu de chercher l'ID vidéo APRÈS la fin du live (Tier B), le Tier C
// crée le broadcast YouTube AVANT que le live démarre. L'ID vidéo est donc
// connu à l'avance et stocké dans LiveStream.youtubeUrl.
//
// Workflow Tier C :
//  1. /api/live/start → createBroadcast(title, scheduledAt)
//     → YouTube crée un broadcast "upcoming" avec un video ID
//     → On stocke l'URL dans LiveStream.youtubeUrl immédiatement
//  2. Le studio se connecte à LiveKit + démarre l'egress RTMP vers YouTube
//     → YouTube détecte le flux RTMP et fait transition "testing" → "live"
//  3. /api/live/stop → transitionBroadcastToComplete(videoId)
//     → YouTube fait transition "live" → "complete"
//     → YouTube convertit automatiquement le broadcast en vidéo publique
//  4. Le replay est immédiatement disponible à LiveStream.youtubeUrl
//     → Aucun lookup post-live nécessaire
//
// Coût API : ~3 unités par live (insert + bind + transition)
// vs Tier B : 1-100 unités par live (list ou search)
//
// Prérequis : OAuth configuré (YOUTUBE_CLIENT_ID/SECRET/REFRESH_TOKEN)

/**
 * Crée un broadcast YouTube à l'avance (avant le démarrage du live).
 *
 * Étapes :
 *  1. liveBroadcasts.insert → crée le broadcast avec un video ID
 *  2. liveStreams.insert → crée un stream RTMP de liaison
 *  3. liveBroadcasts.bind → lie le stream au broadcast
 *
 * @param title Titre du live (deviendra le titre de la vidéo YouTube)
 * @param scheduledAt Date de début prévue
 * @param description Description (optionnelle)
 * @returns { videoId, url, streamId, streamName } ou null si échec
 */
export async function createBroadcast(
  title: string,
  scheduledAt: Date,
  description?: string
): Promise<{
  videoId: string;
  url: string;
  streamId: string;
  streamName: string;
  ingestAddress: string;
} | null> {
  if (!isYouTubeOAuthConfigured()) {
    console.warn("[youtube] OAuth non configuré — impossible de créer le broadcast");
    return null;
  }

  try {
    const auth = getYouTubeOAuthClient();
    const youtube = google.youtube({ version: "v3", auth });

    // ─── 1. Créer le broadcast ───
    const broadcastResponse = await youtube.liveBroadcasts.insert({
      part: ["snippet,status,contentDetails"],
      requestBody: {
        snippet: {
          title,
          description: description || `Live du ${scheduledAt.toLocaleDateString("fr-FR")}`,
          scheduledStartTime: scheduledAt.toISOString(),
        },
        status: {
          privacyStatus: "public",
          selfDeclaredMadeForKids: false,
        },
        contentDetails: {
          enableAutoStart: true,  // YouTube démarre le broadcast quand le flux RTMP arrive
          enableAutoStop: true,   // YouTube arrête le broadcast quand le flux RTMP s'arrête
          recordFromStart: true,
          enableDvr: true,        // Active le DVR (replay immédiat)
          monitorStream: {
            enableMonitorStream: false, // Pas de stream de monitoring (délai inutile)
          },
        },
      },
    });

    const broadcastId = broadcastResponse.data.id;
    if (!broadcastId) {
      console.error("[youtube] Broadcast créé sans ID");
      return null;
    }

    console.log(`[youtube] Broadcast créé: ${broadcastId} (${title})`);

    // ─── 2. Créer le stream RTMP de liaison ───
    const streamName = `live-${broadcastId}-${Date.now()}`;
    const streamResponse = await youtube.liveStreams.insert({
      part: ["snippet,cdn,contentDetails"],
      requestBody: {
        snippet: {
          title: streamName,
        },
        cdn: {
          ingestionType: "rtmp",
          resolution: "variable",
          frameRate: "30fps",
        },
        contentDetails: {
          isReusable: false, // Stream unique pour ce live
        },
      },
    });

    const streamId = streamResponse.data.id;
    if (!streamId) {
      console.error("[youtube] Stream créé sans ID");
      return null;
    }

    const ingestAddress = streamResponse.data.cdn?.ingestionInfo?.ingestionAddress || "";
    const streamKey = streamResponse.data.cdn?.ingestionInfo?.streamName || "";

    console.log(`[youtube] Stream créé: ${streamId} (ingestion: ${ingestAddress})`);

    // ─── 3. Lier le stream au broadcast ───
    await youtube.liveBroadcasts.bind({
      id: broadcastId,
      part: ["id,contentDetails"],
      streamId: streamId,
    });

    console.log(`[youtube] Stream ${streamId} lié au broadcast ${broadcastId}`);

    return {
      videoId: broadcastId,
      url: getYoutubeVideoUrl(broadcastId),
      streamId,
      streamName,
      ingestAddress: `${ingestAddress}/${streamKey}`,
    };
  } catch (error) {
    console.error("[youtube] Erreur createBroadcast:", error);
    return null;
  }
}

/**
 * Transitionne un broadcast vers l'état "complete" (fin du live).
 *
 * YouTube convertit alors automatiquement le broadcast en vidéo publique.
 * Le replay est immédiatement disponible à l'URL stockée.
 *
 * @param broadcastId L'ID du broadcast (= video ID)
 */
export async function transitionBroadcastToComplete(
  broadcastId: string
): Promise<boolean> {
  if (!isYouTubeOAuthConfigured()) {
    return false;
  }

  try {
    const auth = getYouTubeOAuthClient();
    const youtube = google.youtube({ version: "v3", auth });

    await youtube.liveBroadcasts.transition({
      id: broadcastId,
      broadcastStatus: "complete",
      part: ["id,status"],
    });

    console.log(`[youtube] Broadcast ${broadcastId} → complete`);
    return true;
  } catch (error) {
    console.error("[youtube] Erreur transitionBroadcastToComplete:", error);
    return false;
  }
}

/**
 * ⭐ V4.57 — Transitionne un broadcast vers l'état "live" (démarrage RÉEL).
 *
 * Anomalie remontée par le pasteur : « les clés de stream sont paramétrées
 * et le live démarre, mais le live n'est pas réellement lancé du côté de
 * YouTube ». Cause : le broadcast Tier C est créé avec enableAutoStart, mais
 * YouTube ne déclenche PAS toujours l'auto-démarrage quand l'egress RTMP
 * LiveKit commence à pousser (le broadcast reste en "ready"/"testing") —
 * la chaîne affiche HORS LIGNE pendant que le flux coule réellement.
 *
 * Cette transition explicite force le passage en "live" dès que le flux
 * RTMP est actif. À appeler quelques secondes après le démarrage de
 * l'egress YouTube (le broadcast doit être "ready" et le stream actif).
 * Best-effort : en cas d'échec (transition prématurée…), le studio
 * réessaie automatiquement (2ᵉ tentative différée).
 *
 * @param broadcastId L'ID du broadcast (= video ID, live.youtubeUrl)
 */
export async function transitionBroadcastToLive(
  broadcastId: string
): Promise<{ ok: boolean; status?: string; error?: string }> {
  if (!isYouTubeOAuthConfigured()) {
    return { ok: false, error: "OAuth YouTube non configuré" };
  }

  try {
    const auth = getYouTubeOAuthClient();
    const youtube = google.youtube({ version: "v3", auth });

    const response = await youtube.liveBroadcasts.transition({
      id: broadcastId,
      broadcastStatus: "live",
      part: ["id", "status"],
    });

    const status = response.data.status?.lifeCycleStatus || "unknown";
    console.log(`[youtube] Broadcast ${broadcastId} → live (lifeCycleStatus: ${status})`);
    return { ok: true, status };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    // « redundant transition » / « already live » : le broadcast EST déjà
    // en live → c'est un succès fonctionnel, pas une erreur.
    if (/redundant|already|inactive/i.test(message)) {
      console.log(`[youtube] Transition live redondante pour ${broadcastId} (${message.slice(0, 120)})`);
      return { ok: true, status: "live (déjà)" };
    }
    console.error("[youtube] Erreur transitionBroadcastToLive:", message);
    return { ok: false, error: message };
  }
}

/**
 * ⭐ V3.36 — Trouve l'ID vidéo du broadcast ACTUELLEMENT en direct sur la
 * chaîne (lifeCycleStatus "live").
 *
 * Contexte (anomalie pasteur) : le viewer public affichait « Cette vidéo a
 * été supprimée par l'utilisateur » pendant un direct pourtant bien lancé
 * sur YouTube. Cause racine : le broadcast pré-créé par l'API (Tier C) était
 * archivé comme youtubeUrl, mais l'egress RTMP poussait vers la clé du
 * SERVITEUR → la VRAIE vidéo live (créée par YouTube Studio) avait un
 * autre ID, et l'ID stocké pointait sur un broadcast jamais alimenté
 * (zombie → « supprimée »).
 *
 * Cette fonction permet la RÉCONCILIATION pendant le direct : interroger
 * liveBroadcasts.list (1 unité), trouver le broadcast dont le cycle est
 * "live", et corriger LiveStream.youtubeUrl → le viewer bascule
 * automatiquement sur le VRAI direct (poll /stats, logique V3.33).
 *
 * @returns le videoId du broadcast en direct, ou null.
 */
export async function findActiveBroadcastVideoId(): Promise<string | null> {
  if (!isYouTubeOAuthConfigured()) return null;

  try {
    const auth = getYouTubeOAuthClient();
    const youtube = google.youtube({ version: "v3", auth });

    const response = await youtube.liveBroadcasts.list({
      part: ["snippet,status"],
      broadcastType: "all",
      mine: true,
      maxResults: 25,
    });

    const broadcasts = response.data.items || [];
    const enDirect = broadcasts.filter(
      (b) => b.status?.lifeCycleStatus === "live" || b.status?.lifeCycleStatus === "testing",
    );
    if (enDirect.length === 0) return null;

    // Le plus récemment démarré (plusieurs streams simultanés = rare).
    const trie = enDirect.sort((a, b) => {
      const da = a.snippet?.actualStartTime
        ? new Date(a.snippet.actualStartTime).getTime()
        : 0;
      const dbb = b.snippet?.actualStartTime
        ? new Date(b.snippet.actualStartTime).getTime()
        : 0;
      return dbb - da;
    });

    const videoId = trie[0].id;
    if (!videoId) return null;
    console.log(`[youtube] Broadcast EN DIRECT trouvé: ${trie[0].snippet?.title} → ${videoId}`);
    return videoId;
  } catch (error) {
    console.error("[youtube] Erreur findActiveBroadcastVideoId:", error);
    return null;
  }
}

/**
 * ⭐ V3.36 — Supprime un broadcast jamais alimenté (zombie) créé par erreur
 * via l'API Tier C. Best-effort : un broadcast déjà supprimé ou en cours
 * renvoie une erreur 404/400 qui est simplement logguée.
 *
 * Utilisé au /stop quand la réconciliation a montré que l'URL stockée ne
 * pointait pas sur la vraie vidéo : on nettoie la chaîne YouTube pour ne
 * pas accumuler des broadcasts fantômes (qui polluent aussi
 * findLatestBroadcastVideoId).
 */
export async function deleteBroadcast(broadcastId: string): Promise<boolean> {
  if (!isYouTubeOAuthConfigured()) return false;

  try {
    const auth = getYouTubeOAuthClient();
    const youtube = google.youtube({ version: "v3", auth });
    await youtube.liveBroadcasts.delete({ id: broadcastId });
    console.log(`[youtube] Broadcast zombie supprimé: ${broadcastId}`);
    return true;
  } catch (error) {
    console.warn(
      "[youtube] deleteBroadcast (ignoré, broadcast probablement déjà parti) :",
      error instanceof Error ? error.message : error,
    );
    return false;
  }
}

/**
 * Transitionne un broadcast vers l'état "testing" (démarrage du live).
 *
 * Note : avec enableAutoStart=true, YouTube fait cette transition
 * automatiquement quand le flux RTMP arrive. Cette fonction n'est donc
 * utile que si enableAutoStart=false.
 */
export async function transitionBroadcastToTesting(
  broadcastId: string
): Promise<boolean> {
  if (!isYouTubeOAuthConfigured()) {
    return false;
  }

  try {
    const auth = getYouTubeOAuthClient();
    const youtube = google.youtube({ version: "v3", auth });

    await youtube.liveBroadcasts.transition({
      id: broadcastId,
      broadcastStatus: "testing",
      part: ["id,status"],
    });

    console.log(`[youtube] Broadcast ${broadcastId} → testing`);
    return true;
  } catch (error) {
    console.error("[youtube] Erreur transitionBroadcastToTesting:", error);
    return false;
  }
}
