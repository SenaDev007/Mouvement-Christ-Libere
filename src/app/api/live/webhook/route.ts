import { NextRequest, NextResponse } from "next/server";
import { after } from "next/server";
import { db } from "@/lib/db";
import { ensureRubriquesColumns, ensureTiktokMp4UrlColumn } from "@/lib/ensure-schema";
// ⭐ V3.86 — Suppression définitive : un replay supprimé du back-office
// n'est jamais recréé par le webhook LiveKit.
import { estVideoSupprimee } from "@/lib/suppression-video";
import { uploadToGithubReleaseStream } from "@/lib/github-storage";

/**
 * POST /api/live/webhook
 *
 * Webhook LiveKit — reçoit les événements de la room (started, ended, egress, recording available).
 * Utilisé pour archiver automatiquement les replays.
 *
 * LiveKit envoie des webhooks pour:
 * - room_started : room créée
 * - room_finished : room terminée (→ on archive le replay)
 * - egress_started : un egress (RTMP ou fichier) a démarré
 * - egress_ended : un egress s'est terminé
 *   ⭐ V4.57 — egress FICHIER (enregistrement serveur, filepath
 *   `replays/<liveId>.mp4`) : le MP4 est TÉLÉCHARGÉ depuis l'URL signée
 *   LiveKit puis poussé dans le STOCKAGE GITHUB (Releases, streaming) →
 *   LiveStream.recordingUrl = URL GitHub → entrée Vidéo (Replay)
 *   archivée. C'est le SECOURS au MediaRecorder du navigateur : même
 *   studio fermé/crashé, le replay existe et joue — même quand le lien
 *   YouTube n'est pas disponible.
 * - recording_available : l'enregistrement est disponible
 *
 * Le transfert (plusieurs Go possibles) s'exécute DANS after() : la
 * réponse 200 part immédiatement, le webhook ne bloque pas LiveKit.
 */

/** Traite le MP4 de l'egress fichier : LiveKit → GitHub → replay archivé. */
async function traiterEnregistrementServeur(
  liveId: string,
  liveTitle: string,
  servantId: string,
  liveCategory: string | null,
  liveThumbnailUrl: string | null,
  liveStartedAt: Date | null,
  fileResult: Record<string, unknown>
) {
  const filepath = (fileResult.filepath || fileResult.filename || "") as string;
  const downloadUrl = (fileResult.downloadUrl || fileResult.download_url || "") as string;
  const taille = Number(fileResult.size || fileResult.taille || 0);

  if (!downloadUrl) {
    console.error(
      `[live/webhook] Enregistrement serveur de ${liveId} : downloadUrl absent (filepath=${filepath}) — transfert GitHub impossible`
    );
    return { ok: false, error: "downloadUrl absent" };
  }

  console.log(
    `[live/webhook] Enregistrement serveur de ${liveId} : transfert LiveKit → GitHub (${filepath}, ${(taille / 1024 / 1024).toFixed(1)} Mo)`
  );

  try {
    // ① Télécharger le MP4 depuis l'URL signée LiveKit (en streaming)
    const res = await fetch(downloadUrl);
    if (!res.ok || !res.body) {
      throw new Error(`Téléchargement LiveKit échoué (HTTP ${res.status})`);
    }
    let tailleReelle = taille;
    if (!tailleReelle) {
      const cl = res.headers.get("content-length");
      tailleReelle = cl ? Number(cl) : 0;
    }
    if (!tailleReelle) {
      throw new Error("Taille du MP4 inconnue (Content-Length absent) — GitHub exige une taille exacte");
    }

    // ② Pousser dans le stockage GitHub (Releases, streaming — jusqu'à 2 Go)
    const nomFichier = filepath.split("/").pop() || `replay-${liveId}.mp4`;
    const resultat = await uploadToGithubReleaseStream(
      res.body,
      tailleReelle,
      "videos",
      nomFichier,
      "replays"
    );
    console.log(`[live/webhook] MP4 de ${liveId} stocké sur GitHub : ${resultat.url}`);

    // ③ Poser recordingUrl sur le live
    await db.liveStream.update({
      where: { id: liveId },
      data: { recordingUrl: resultat.url },
    });

    // ④ Archiver l'entrée Vidéo (Replay) — même logique que /api/live/stop :
    //    mise à jour si l'entrée existe, création sinon, garde anti-
    //    résurrection (V3.86) si supprimée volontairement.
    const replayExistant = await db.video.findFirst({
      where: {
        servantId,
        title: { startsWith: `${liveTitle} (Replay)` },
      },
    });
    const supprimee = await estVideoSupprimee(resultat.url);

    if (replayExistant) {
      await db.video.update({
        where: { id: replayExistant.id },
        data: {
          videoUrl: replayExistant.videoUrl || resultat.url,
          hlsUrl: resultat.url,
          thumbnailUrl: liveThumbnailUrl || replayExistant.thumbnailUrl,
        },
      });
      console.log(`[live/webhook] Replay existant mis à jour (MP4 GitHub) pour le live ${liveId}`);
    } else if (supprimee) {
      console.log(`[live/webhook] Replay NON recréé pour le live ${liveId} (vidéo supprimée volontairement — mémoire V3.86)`);
    } else {
      const dateLive = new Date(liveStartedAt || Date.now());
      const dateStr = dateLive.toLocaleDateString("fr-FR", {
        day: "numeric",
        month: "long",
        year: "numeric",
      });
      await db.video.create({
        data: {
          servantId,
          title: `${liveTitle} (Replay)`,
          description: `Replay du live du ${dateStr}`,
          duration: "",
          views: 0,
          isLive: false,
          category: liveCategory || null,
          videoUrl: resultat.url,
          hlsUrl: resultat.url,
          thumbnailUrl: liveThumbnailUrl,
          publishedAt: new Date(),
        },
      });
      console.log(`[live/webhook] Replay archivé depuis l'enregistrement serveur pour le live ${liveId}`);
    }

    return { ok: true, url: resultat.url };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    console.error(`[live/webhook] Transfert MP4 → GitHub échoué pour ${liveId} : ${message}`);
    return { ok: false, error: message };
  }
}

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
// ⭐ V4.57 — le transfert LiveKit → GitHub d'un replay (jusqu'à 2 Go) peut
// prendre plusieurs minutes : la fonction a besoin d'une fenêtre large.
export const maxDuration = 300;

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();

    // Vérifier le token d'authentification LiveKit (header Authorization)
    // En production, il faut vérifier la signature du webhook
    // Pour l'instant, on accepte les webhooks sans vérification (TODO)

    const event = body.event;
    const roomName = body.room?.name || body.roomName;

    if (!roomName) {
      return NextResponse.json({ error: "roomName manquant" }, { status: 400 });
    }

    console.log(`[live/webhook] Event: ${event}, Room: ${roomName}`);

    // ⭐ V3.46 — colonnes rubrique (Video/LiveStream.category) : le client
    // Prisma les sélectionne désormais → garde avant la lecture.
    await ensureRubriquesColumns().catch(() => {});
    // ⭐ V4.04 — colonne Video.tiktokMp4Url.
    await ensureTiktokMp4UrlColumn().catch(() => {});

    // Trouver le live correspondant
    const live = await db.liveStream.findFirst({
      where: { livekitRoomName: roomName },
      include: { servant: true },
    });

    if (!live) {
      console.log(`[live/webhook] Live non trouvé pour room ${roomName}`);
      return NextResponse.json({ success: true, ignored: true });
    }

    switch (event) {
      case "room_started":
        console.log(`[live/webhook] Room started for live ${live.id}`);
        break;

      case "room_finished":
        console.log(`[live/webhook] Room finished for live ${live.id}`);
        // Si le live est encore en statut LIVE, le passer en ENDED
        if (live.status === "LIVE") {
          await db.liveStream.update({
            where: { id: live.id },
            data: {
              status: "ENDED",
              endedAt: new Date(),
            },
          });
        }
        break;

      case "recording_available":
        console.log(`[live/webhook] Recording available for live ${live.id}`);
        // L'URL du recording est dans body.recording.url ou similaire
        const recordingUrl = body.recording?.url || body.file?.url;
        if (recordingUrl) {
          await db.liveStream.update({
            where: { id: live.id },
            data: { recordingUrl },
          });

          // Créer une entrée Video pour le replay
          // ⭐ V3.86 — GARDE ANTI-RÉSURRECTION : un replay supprimé du
          // back-office n'est JAMAIS recréé par le webhook LiveKit.
          if (!(await estVideoSupprimee(recordingUrl))) {
            await db.video.create({
              data: {
                servantId: live.servantId,
                title: `${live.title} (Replay)`,
                description: `Replay du live du ${new Date(live.startedAt || live.scheduledAt).toLocaleDateString("fr-FR")} — ${live.description || ""}`,
                duration: "",
                views: 0,
                isLive: false,
                // ⭐ V3.46 — le replay HÉRITE de la rubrique du live.
                category: live.category || null,
                videoUrl: recordingUrl,
                publishedAt: new Date(),
              },
            });
            console.log(`[live/webhook] Replay archivé pour le live ${live.id}`);
          } else {
            console.log(`[live/webhook] Replay NON recréé pour le live ${live.id} (vidéo supprimée volontairement — mémoire V3.86)`);
          }
        }
        break;

      case "egress_started":
        console.log(`[live/webhook] Egress started: ${body.egressId}`);
        break;

      case "egress_ended": {
        // ⭐ V4.57 — EGRESS FICHIER (enregistrement serveur MP4) : transfert
        // LiveKit → stockage GitHub → replay archivé. Seule la lecture du
        // body est faite ici ; le gros transfert part dans after() pour ne
        // pas bloquer la réponse (LiveKit ne doit pas retenter sans fin).
        const egressInfo = body.egressInfo || body.egress || {};
        const fileResults: Record<string, unknown>[] =
          egressInfo.fileResults || body.fileResults || [];
        const fileResult =
          fileResults.find(
            (f) =>
              String(f.filepath || f.filename || "").startsWith("replays/") &&
              (f.downloadUrl || f.download_url)
          ) || null;

        if (fileResult) {
          console.log(
            `[live/webhook] Egress ended (fichier) pour live ${live.id} : ${String(fileResult.filepath || fileResult.filename)}`
          );
          const liveId = live.id;
          const liveTitle = live.title;
          const servantId = live.servantId;
          const liveCategory = live.category || null;
          const liveThumbnailUrl = live.thumbnailUrl || null;
          const liveStartedAt = live.startedAt;
          const fileData = { ...fileResult };
          after(async () => {
            await traiterEnregistrementServeur(
              liveId,
              liveTitle,
              servantId,
              liveCategory,
              liveThumbnailUrl,
              liveStartedAt,
              fileData
            );
          });
        } else {
          console.log(`[live/webhook] Egress ended: ${body.egressId} (aucun fichier replays/ à transférer)`);
        }
        break;
      }

      default:
        console.log(`[live/webhook] Unhandled event: ${event}`);
    }

    return NextResponse.json({ success: true });
  } catch (error) {
    console.error("[live/webhook] Error:", error);
    return NextResponse.json({ error: "Erreur webhook" }, { status: 500 });
  }
}
