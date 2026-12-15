import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { cookies } from "next/headers";
import { verifySessionToken, SESSION_COOKIE_NAME } from "@/lib/auth";
import { ensureLiveYoutubeIngestColumn } from "@/lib/ensure-schema";
import {
  EgressClient,
  StreamOutput,
  EncodedFileOutput,
  EncodedFileType, // ⭐ V4.62 — FileType n'existe plus dans livekit-server-sdk 2.18.0 (build Turbopack échouait : « Export FileType doesn't exist ») — l'enum s'appelle EncodedFileType
  EncodingOptions,
  AudioCodec,
  VideoCodec,
} from "livekit-server-sdk";
import { getLiveKitConfig } from "@/lib/livekit-config";
import { extractYoutubeId, transitionBroadcastToLive } from "@/lib/youtube";

/**
 * POST /api/live/[id]/egress
 *
 * Démarre les egress LiveKit de la room :
 *  1. ⭐ V4.57 — ENREGISTREMENT SERVEUR (RoomCompositeFileEgress MP4) —
 *     TOUJOURS, indépendamment du multistreaming : le replay ne dépend
 *     plus du seul MediaRecorder du navigateur (studio fermé/crashé =
 *     replay perdu). Le fichier part dans LiveKit Storage ; le webhook
 *     /api/live/webhook (egress_ended → fileResults) le télécharge et le
 *     pousse dans le STOCKAGE GITHUB, puis pose LiveStream.recordingUrl
 *     et archive l'entrée Vidéo (Replay) — le replay joue même quand le
 *     lien YouTube n'est pas disponible.
 *  2. Multistreaming RTMP vers YouTube/Facebook/TikTok/Instagram (si
 *     configuré sur le serviteur) — inchangé.
 *
 * Doit être appelé APRÈS que le studio s'est connecté à LiveKit et publie
 * un track. Idempotent : les egress actifs sont réutilisés (jamais doublés).
 *
 * ⭐ V2.6.2 — Idempotent et économe en quota :
 *  1. NETTOYAGE GLOBAL : arrête les egress « zombies » — les egress
 *     encore actifs dont le live correspondant n'est PLUS en statut LIVE
 *     (studio fermé sans /stop, onglet crashé…). Ce sont eux qui épuisent
 *     le quota de minutes d'egress LiveKit Cloud et provoquent l'erreur
 *     « egress minutes exceeded ».
 *  2. DÉDUPLICATION : si un egress ACTIF existe déjà pour cette room et
 *     cette URL de destination (ou pour l'enregistrement), on le
 *     RÉUTILISE au lieu d'en démarrer un second.
 *  3. ERREURS CLAIRES : l'erreur quota LiveKit est traduite en français
 *     avec un plan d'action (upgrade du plan / reset mensuel / mode OBS).
 *
 * Body: { } (utilise les clés RTMP configurées sur le serviteur)
 */

/** Traduit les erreurs LiveKit Cloud (quota) en message français actionnable. */
function translateEgressError(errMsg: string): string {
  if (/egress minutes exceeded|egress minutes|minutes? exceeded/i.test(errMsg)) {
    return (
      "Quota d'egress LiveKit Cloud dépassé (minutes de streaming sortant épuisées). " +
      "Le stream ne peut pas partir vers YouTube. Solutions : " +
      "1) patientez jusqu'à la réinitialisation mensuelle du quota ; " +
      "2) passez à un plan supérieur sur livekit.io (Dashboard → Billing → Usage) ; " +
      "3) en attendant, utilisez le mode « Encodeur externe (OBS) » du studio, " +
      "qui pousse le RTMP directement vers YouTube sans consommer d'egress LiveKit."
    );
  }
  if (/not found|room.*not/i.test(errMsg) && /permission|denied/i.test(errMsg)) {
    return `Accès LiveKit refusé : ${errMsg}`;
  }
  return errMsg;
}

export async function POST(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  // ⭐ V3.19 — clés lues au RUNTIME (bascule Plan B sans rebuild)
  const { url: LIVEKIT_URL, apiKey: LIVEKIT_API_KEY, apiSecret: LIVEKIT_API_SECRET } = getLiveKitConfig();
  try {
    const cookieStore = await cookies();
    const sessionToken = cookieStore.get(SESSION_COOKIE_NAME)?.value;
    if (!sessionToken || !verifySessionToken(sessionToken)) {
      return NextResponse.json({ error: "Non authentifié" }, { status: 401 });
    }

    const { id } = await params;
    const live = await db.liveStream.findUnique({
      where: { id },
      include: {
        servant: { include: { streamConfig: true } },
      },
    });

    if (!live) {
      return NextResponse.json({ error: "Live introuvable" }, { status: 404 });
    }

    const roomName = (live as Record<string, unknown>).livekitRoomName as string || `live-${id}`;
    const egressClient = new EgressClient(LIVEKIT_URL, LIVEKIT_API_KEY, LIVEKIT_API_SECRET);

    // ─── ⭐ V2.6.2 — 1. NETTOYAGE GLOBAL des egress zombies (best effort) ───
    // Les egress encore actifs dont le live n'est PLUS « LIVE » consomment
    // du quota LiveKit Cloud pour rien (studio fermé sans passer par /stop).
    try {
      const allEgresses = await egressClient.listEgress({ active: true });
      for (const eg of allEgresses) {
        const egRoom = (eg as unknown as { roomName?: string }).roomName;
        if (!egRoom || egRoom === roomName) continue; // notre room : traitée au point 2
        const relatedLive = await db.liveStream.findFirst({
          where: { livekitRoomName: egRoom },
          select: { id: true, status: true },
        });
        if (!relatedLive || relatedLive.status !== "LIVE") {
          try {
            await egressClient.stopEgress(eg.egressId);
            console.log(`[egress] Zombie arrêté (${egRoom}, live ${
              relatedLive ? relatedLive.status : "introuvable"
            }) : ${eg.egressId}`);
          } catch { /* déjà arrêté */ }
        }
      }
    } catch (e) {
      console.warn("[egress] Nettoyage global impossible (non bloquant):", e instanceof Error ? e.message : e);
    }

    // ─── ⭐ V2.6.2 — 2. DÉDUPLICATION : réutiliser les egress actifs de CETTE room ───
    interface ActiveEgress { egressId: string; url?: string; status: number; filepath?: string }
    let existing: ActiveEgress[] = [];
    try {
      const roomEgresses = await egressClient.listEgress({ roomName });
      existing = roomEgresses.flatMap((eg) => {
        const status = (eg as unknown as { status: number }).status;
        const streamResults = (eg as unknown as { streamResults?: Array<{ url?: string }> }).streamResults || [];
        const fileResults = (eg as unknown as { fileResults?: Array<{ filepath?: string; filename?: string }> }).fileResults || [];
        const streams = streamResults
          .filter((r) => r.url)
          .map((r) => ({ egressId: eg.egressId, url: r.url as string, status }));
        const files = fileResults
          .filter((r) => r.filepath || r.filename)
          .map((r) => ({ egressId: eg.egressId, filepath: (r.filepath || r.filename) as string, status }));
        return [...streams, ...files];
      });
    } catch (e) {
      console.warn("[egress] listEgress impossible (non bloquant):", e instanceof Error ? e.message : e);
    }
    // Statuts LiveKit : 0 = STARTING, 1 = ACTIVE, 2 = ENDED/COMPLETE…
    const isReusable = (status: number) => status === 0 || status === 1;

    // ─── ⭐ V4.57 — 3. ENREGISTREMENT SERVEUR (MP4) — TOUJOURS ───
    // Secours au MediaRecorder navigateur : si le studio est fermé/crashé
    // ou si l'upload navigateur échoue, le fichier egress LiveKit alimente
    // quand même le replay (webhook → GitHub → recordingUrl → Vidéo).
    const recording: { started: boolean; reused?: boolean; egressId?: string | null; error?: string } = { started: false };
    const filepathReplay = `replays/${live.id}.mp4`;
    try {
      const dejaActif = existing.find(
        (e) => e.filepath === filepathReplay && isReusable(e.status)
      );
      if (dejaActif) {
        recording.started = true;
        recording.reused = true;
        recording.egressId = dejaActif.egressId;
        console.log(`[egress] Enregistrement serveur déjà actif : ${dejaActif.egressId}`);
      } else {
        const encoding = new EncodingOptions({
          audioCodec: AudioCodec.AAC,
          audioBitrate: 128_000,
          videoCodec: VideoCodec.H264_MAIN,
          videoBitrate: 4_500_000,
          framerate: 30,
          width: 1280,
          height: 720,
        });
        const fileOutput = new EncodedFileOutput({
          fileType: EncodedFileType.MP4,
          filepath: filepathReplay,
        });
        const egressInfo = await egressClient.startRoomCompositeEgress(
          roomName,
          fileOutput,
          { layout: "speaker", encodingOptions: encoding },
        );
        recording.started = true;
        recording.egressId = egressInfo.egressId || null;
        console.log(`[egress] Enregistrement serveur démarré (${filepathReplay}) : ${egressInfo.egressId}`);
      }
    } catch (err) {
      const rawMsg = err instanceof Error ? err.message : "Erreur inconnue";
      recording.error = translateEgressError(rawMsg);
      console.error("[egress] Enregistrement serveur impossible :", rawMsg);
    }

    // ─── ⭐ V3.36 — 4. MULTISTREAMING RTMP (YouTube/Facebook/TikTok/IG) ───
    const config = live.servant.streamConfig;
    const destinations: { url: string; name: string }[] = [];
    let rtmpSkippedReason: string | null = null;
    // ⭐ V4.62 — tierCIngestUrl hissé au niveau fonction : il était déclaré
    // dans le bloc « else » (multistream actif) mais AUSSI utilisé dans la
    // boucle RTMP plus bas (transition broadcast + repli clé serviteur) →
    // TS2304 « Cannot find name 'tierCIngestUrl' » à la compilation et
    // ReferenceError à l'exécution dès qu'un egress YouTube échouait.
    let tierCIngestUrl: string | null = null;

    const streamToYoutube = (live as Record<string, unknown>).streamToYoutube as boolean;
    const streamToFacebook = (live as Record<string, unknown>).streamToFacebook as boolean;
    const streamToTiktok = (live as Record<string, unknown>).streamToTiktok as boolean;
    const streamToInstagram = (live as Record<string, unknown>).streamToInstagram as boolean;

    if (!live.multistreamEnabled || !config) {
      // ⭐ V4.57 — ANOMALIE « le live n'est pas lancé sur YouTube » :
      // l'ancien code s'arrêtait ICI avec un 400 bloquant, donc le studio
      // n'avait AUCUN retour exploitable et le live ne partait nulle part.
      // Désormais l'enregistrement serveur (ci-dessus) démarre quand même,
      // et la raison du skip est rapportée au studio (bandeau + bouton).
      rtmpSkippedReason = !live.multistreamEnabled
        ? "Multistreaming désactivé sur ce live (case « Diffuser sur YouTube » ou « Multistreaming » non cochée à la programmation)"
        : "Aucune configuration RTMP sur le serviteur (module /admin/servants → clés de stream)";
      console.log(`[egress] RTMP ignoré : ${rtmpSkippedReason}`);
    } else {
      // ─── YOUTUBE : BROADCAST TIER C D'ABORD ───
      // Si un ingest Tier C est disponible, c'est LUI la destination
      // YouTube : le flux alimente le broadcast pré-créé → viewer, replay
      // et stats tombent juste. Sinon on garde la clé du serviteur.
      // (tierCIngestUrl déclaré au niveau fonction — V4.62)
      if (streamToYoutube) {
        try {
          await ensureLiveYoutubeIngestColumn();
          const rows = await db.$queryRawUnsafe<Array<{ youtubeIngestUrl: string | null }>>(
            `SELECT "youtubeIngestUrl" FROM "LiveStream" WHERE "id" = $1 LIMIT 1`,
            id
          );
          tierCIngestUrl = rows[0]?.youtubeIngestUrl ?? null;
          if (tierCIngestUrl) {
            console.log("[egress] Destination YouTube = ingest Tier C (broadcast pré-créé)");
          }
        } catch (e) {
          console.warn("[egress] Lecture ingest Tier C impossible (repli clé serviteur) :", e instanceof Error ? e.message : e);
        }
      }

      if (streamToYoutube) {
        if (tierCIngestUrl) {
          destinations.push({ url: tierCIngestUrl, name: "youtube" });
        } else if (config.youtubeRtmpUrl && config.youtubeRtmpKey) {
          destinations.push({ url: `${config.youtubeRtmpUrl}/${config.youtubeRtmpKey}`, name: "youtube" });
        }
      }
      if (streamToFacebook && config.facebookRtmpUrl && config.facebookRtmpKey) {
        destinations.push({ url: `${config.facebookRtmpUrl}/${config.facebookRtmpKey}`, name: "facebook" });
      }
      if (streamToTiktok && config.tiktokRtmpUrl && config.tiktokRtmpKey) {
        destinations.push({ url: `${config.tiktokRtmpUrl}/${config.tiktokRtmpKey}`, name: "tiktok" });
      }
      if (streamToInstagram && config.instagramRtmpUrl && config.instagramRtmpKey) {
        destinations.push({ url: `${config.instagramRtmpUrl}/${config.instagramRtmpKey}`, name: "instagram" });
      }
    }

    const results: { name: string; egressId: string | null; error?: string; reused?: boolean; quotaExceeded?: boolean }[] = [];
    let youtubeTransition: { attempted: boolean; ok?: boolean; status?: string; error?: string } = { attempted: false };

    if (rtmpSkippedReason) {
      // Pas de RTMP : le résultat reflète uniquement l'enregistrement.
    } else if (destinations.length === 0) {
      // Multistream activé mais AUCUNE destination configurée : diagnostic
      // clair renvoyé dans results (plus de 400 bloquant qui masquait
      // aussi l'enregistrement).
      const diag: string[] = [];
      if (streamToYoutube) {
        diag.push(`YouTube: RTMP URL=${config!.youtubeRtmpUrl ? "✓" : "✗ (manquant)"}, Key=${config!.youtubeRtmpKey ? "✓" : "✗ (manquant)"}`);
      } else { diag.push("YouTube: non activé sur ce live"); }
      if (streamToFacebook) {
        diag.push(`Facebook: RTMP URL=${config!.facebookRtmpUrl ? "✓" : "✗"}, Key=${config!.facebookRtmpKey ? "✓" : "✗"}`);
      }
      if (streamToTiktok) {
        diag.push(`TikTok: RTMP URL=${config!.tiktokRtmpUrl ? "✓" : "✗"}, Key=${config!.tiktokRtmpKey ? "✓" : "✗"}`);
      }
      if (streamToInstagram) {
        diag.push(`Instagram: RTMP URL=${config!.instagramRtmpUrl ? "✓" : "✗"}, Key=${config!.instagramRtmpKey ? "✓" : "✗"}`);
      }
      results.push({
        name: "multistream",
        egressId: null,
        error: `Aucune destination RTMP configurée — ${diag.join(" | ")}`,
      });
    } else {
      // Démarrer (ou réutiliser) les egress RTMP
      for (const dest of destinations) {
        // Un egress ACTIF existe déjà pour cette URL → le réutiliser (zéro minute en plus)
        const already = existing.find((e) => e.url === dest.url && isReusable(e.status));
        if (already) {
          results.push({ name: dest.name, egressId: already.egressId, reused: true });
          console.log(`[egress] Réutilisé pour ${dest.name}: ${already.egressId} (déjà actif)`);
          continue;
        }
        try {
          const streamOutput = new StreamOutput({ urls: [dest.url] });
          // ⭐ V2.9 → V3.25 — QUALITÉ DE DIFFUSION (overlay flou sur
          // YouTube/viewer) : H.264 4,5 Mbps @ 30 fps → texte des overlays
          // net, image claire.
          //
          // AUDIO = AAC OBLIGATOIRE : le RTMP encapsule en FLV, qui n'accepte
          // QUE l'AAC (YouTube/Facebook rejettent l'Opus en RTMP).
          const encoding = new EncodingOptions({
            audioCodec: AudioCodec.AAC,
            audioBitrate: 128_000,
            videoCodec: VideoCodec.H264_MAIN,
            videoBitrate: 4_500_000,
            framerate: 30,
            width: 1280,
            height: 720,
          });
          const egressInfo = await egressClient.startRoomCompositeEgress(
            roomName,
            streamOutput,
            { layout: "speaker", encodingOptions: encoding },
          );
          const egressId = egressInfo.egressId || null;
          results.push({ name: dest.name, egressId });
          console.log(`[egress] RTMP started for ${dest.name}: ${egressId}`);

          // ─── ⭐ V4.57 — PASSAGE EN LIVE RÉEL DU BROADCAST TIER C ───
          // enableAutoStart ne déclenche PAS toujours le passage en live
          // quand l'egress RTMP pousse : la chaîne restait HORS LIGNE.
          // Tentative immédiate (best-effort) ; le studio réessaie à 25 s
          // et 60 s via /api/live/[id]/youtube-transition.
          if (dest.name === "youtube" && tierCIngestUrl) {
            const broadcastId = extractYoutubeId(live.youtubeUrl);
            if (broadcastId) {
              youtubeTransition.attempted = true;
              try {
                const tr = await transitionBroadcastToLive(broadcastId);
                youtubeTransition.ok = tr.ok;
                youtubeTransition.status = tr.status;
                youtubeTransition.error = tr.error;
              } catch (trErr) {
                youtubeTransition.error = trErr instanceof Error ? trErr.message : "transition échouée";
              }
            }
          }
        } catch (err) {
          const rawMsg = err instanceof Error ? err.message : "Erreur inconnue";
          // ⭐ V3.36 — REPLI INGEST TIER C → CLÉ SERVITEUR : la clé RTMP du
          // broadcast pré-créé est à usage unique ; si elle a déjà servi
          // (redémarrage du live) ou est refusée, on retombe sur la clé du
          // serviteur pour ne JAMAIS couper la diffusion YouTube.
          if (dest.name === "youtube" && dest.url === tierCIngestUrl && config!.youtubeRtmpUrl && config!.youtubeRtmpKey) {
            const fallbackUrl = `${config!.youtubeRtmpUrl}/${config!.youtubeRtmpKey}`;
            console.warn(`[egress] Ingest Tier C refusé (${rawMsg}) — repli sur la clé du serviteur`);
            try {
              const streamOutput = new StreamOutput({ urls: [fallbackUrl] });
              const encoding = new EncodingOptions({
                audioCodec: AudioCodec.AAC,
                audioBitrate: 128_000,
                videoCodec: VideoCodec.H264_MAIN,
                videoBitrate: 4_500_000,
                framerate: 30,
                width: 1280,
                height: 720,
              });
              const egressInfo = await egressClient.startRoomCompositeEgress(
                roomName,
                streamOutput,
                { layout: "speaker", encodingOptions: encoding },
              );
              results.push({ name: dest.name, egressId: egressInfo.egressId || null });
              console.log(`[egress] RTMP started for ${dest.name} (clé serviteur): ${egressInfo.egressId}`);
              continue;
            } catch (fallbackErr) {
              console.error(`[egress] Repli clé serviteur échoué :`, fallbackErr instanceof Error ? fallbackErr.message : fallbackErr);
            }
          }
          const translated = translateEgressError(rawMsg);
          results.push({
            name: dest.name,
            egressId: null,
            error: translated,
            quotaExceeded: /quota d'egress/i.test(translated),
          });
          console.error(`[egress] Failed for ${dest.name}:`, rawMsg);
        }
      }
    }

    return NextResponse.json({
      success: true,
      results,
      totalStarted: results.filter((r) => r.egressId).length,
      totalFailed: results.filter((r) => !r.egressId).length,
      recording,
      rtmpSkippedReason,
      youtubeTransition,
    });
  } catch (error) {
    console.error("[egress] Error:", error);
    return NextResponse.json(
      { error: error instanceof Error ? translateEgressError(error.message) : "Erreur" },
      { status: 500 }
    );
  }
}
