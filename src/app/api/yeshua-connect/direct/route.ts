import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { auth } from "@/auth";
import { RoomServiceClient, EgressClient } from "livekit-server-sdk";
import { ensureVoiceVideoColumns } from "@/lib/ensure-schema";
import { getLiveKitConfig } from "@/lib/livekit-config";
import { sendPushToUser } from "@/lib/push-notifications";

/**
 * ⭐ V3.1 — DIRECT AU SEIN D'UN CANAL VOCAL (PAS le module Live !).
 *
 * Clarification utilisateur : « Tu as mis le bouton "Lancer un direct" et
 * quand on clique ça dirige vers les lives. En fait ce n'est pas les mêmes
 * choses : ce direct, c'est un direct AU SEIN DU CANAL, et non un direct
 * live dans le module Live. »
 *
 * Ce route gère donc une diffusion qui vit DANS la room LiveKit
 * `yeshua-voice-<channelId>` du canal vocal :
 *   - POST { conversationId, action: "start" }  (admin)
 *       → les métadonnées de la room passent à { direct: true, directBy,
 *         directByAvatar, directAt } ; chaque participant CONNECTÉ reçoit
 *         RoomMetadataChanged instantanément (bandeau vert clignotant +
 *         photo du diffuseur, comme demandé en V2.9 mais SANS redirection).
 *   - POST { conversationId, action: "stop" }   (admin)
 *       → { direct: false } — la diffusion s'arrête pour tout le monde.
 *   - GET (tous, polling 10 s)
 *       → { directs: [{ channelId, by, byAvatar, at }] } — les canaux en
 *         direct, pour les membres NON connectés (badge vert sur la ligne
 *         du canal + bandeau « Rejoindre le direct » dans le panneau).
 *
 * Le « direct » diffusé = l'audio (et la vidéo si le canal est en mode
 * vidéo) du diffuseur dans la room du canal : tout membre qui rejoint
 * l'entend. Aucun RTMP, aucun module Live — tout reste intra-canal.
 *
 * Droits start/stop : rôle site (SUPER_ADMIN…ANIMATOR) OU rôle canal —
 * identiques à la bascule audio/vidéo (voice-mode).
 */

const SITE_ADMIN_ROLES = new Set(["SUPER_ADMIN", "ADMIN", "MODERATOR", "ANIMATOR"]);
const CHANNEL_ADMIN_ROLES = new Set(["SUPER_ADMIN", "ADMIN", "MODERATOR", "ANIMATOR"]);

// ⭐ V3.19 — clés LiveKit lues AU RUNTIME (bascule Plan B sans rebuild)
function roomService(): RoomServiceClient {
  const { url, apiKey, apiSecret } = getLiveKitConfig();
  return new RoomServiceClient(url, apiKey, apiSecret);
}

/** Lit les métadonnées actuelles d'une room (null si absente). */
async function readRoomMetadata(roomName: string): Promise<string | null> {
  try {
    const rooms = await roomService().listRooms([roomName]);
    if (rooms && rooms.length > 0) return rooms[0].metadata ?? null;
  } catch {
    /* LiveKit indisponible → metadata null */
  }
  return null;
}

/** Pousse les métadonnées (crée la room si absente — comme voice-mode). */
async function pushRoomMetadata(roomName: string, metadata: string): Promise<boolean> {
  try {
    await roomService().updateRoomMetadata(roomName, metadata);
    return true;
  } catch {
    try {
      await roomService().createRoom({ name: roomName, metadata });
      return true;
    } catch (e) {
      console.error("[direct] push metadata impossible :", e instanceof Error ? e.message : e);
      return false;
    }
  }
}

// ═════════════════════════════════════════════════════════════════════
//  GET — canaux vocaux actuellement en direct (polling sidebar/panneau)
// ═════════════════════════════════════════════════════════════════════
export async function GET() {
  try {
    const session = await auth();
    if (!session?.user?.id) {
      return NextResponse.json({ error: "Non authentifié" }, { status: 401 });
    }
    let rooms: Array<{ name: string; metadata?: string }> = [];
    try {
      rooms = (await roomService().listRooms()) as Array<{ name: string; metadata?: string }>;
    } catch {
      return NextResponse.json({ directs: [] });
    }
    const directs: Array<{ channelId: string; by: string; byAvatar?: string; at?: number }> = [];
    for (const room of rooms || []) {
      if (!room?.name?.startsWith("yeshua-voice-")) continue;
      try {
        const meta = room.metadata ? JSON.parse(room.metadata) : null;
        if (!meta?.direct) continue;

        // ⭐ V4.68 — ANTI-DIRECT FANTÔME (retour utilisateur : « pour celui
        // qui n'est pas administrateur, c'est si et seulement si il y a un
        // live en cours qu'il doit voir le bouton Rejoindre. Mais il n'y a
        // pas de live, et il y a un bouton Rejoindre »).
        // La room est PERSISTANTE : si le diffuseur quitte brutalement
        // (app tuée, réseau coupé, pushRoomMetadata du stop raté), les
        // métadonnées gardent `direct: true` alors que personne ne diffuse
        // — la route listait alors un direct inexistant. Un direct RÉEL a
        // au moins UN participant (le diffuseur) dans la room :
        //   · participants présents → direct vivant ;
        //   · 0 participant mais directAt < 90 s → le diffuseur vient de
        //     lancer et n'est pas encore connecté (fenêtre de grâce) ;
        //   · sinon → fantôme : auto-nettoyage des métadonnées (direct
        //     false) et le canal N'EST PAS listé.
        let vivant = false;
        try {
          const participants = await roomService().listParticipants(room.name);
          vivant = Array.isArray(participants) && participants.length > 0;
        } catch {
          vivant = false; // room injoignable → pas un direct réel
        }
        if (!vivant) {
          const at = typeof meta.directAt === "number" ? meta.directAt : 0;
          if (Date.now() - at < 90_000) {
            vivant = true; // fenêtre de grâce : le diffuseur se connecte
          }
        }
        if (!vivant) {
          try {
            await pushRoomMetadata(
              room.name,
              JSON.stringify({
                videoMode: meta.videoMode === true,
                direct: false,
                updatedAt: Date.now(),
              })
            );
          } catch { /* best-effort — re-nettoyé au prochain poll */ }
          continue;
        }

        directs.push({
          channelId: room.name.replace("yeshua-voice-", ""),
          by: typeof meta.directBy === "string" ? meta.directBy : "Membre",
          byAvatar: typeof meta.directByAvatar === "string" && meta.directByAvatar ? meta.directByAvatar : undefined,
          at: typeof meta.directAt === "number" ? meta.directAt : undefined,
        });
      } catch { /* metadata non-JSON → ignore */ }
    }
    return NextResponse.json({ directs });
  } catch (error) {
    console.error("[direct GET] Error:", error);
    return NextResponse.json({ error: "Erreur" }, { status: 500 });
  }
}

// ═════════════════════════════════════════════════════════════════════
//  POST — start / stop (admin du site ou du canal)
// ═════════════════════════════════════════════════════════════════════
export async function POST(req: NextRequest) {
  try {
    const session = await auth();
    if (!session?.user?.id) {
      return NextResponse.json({ error: "Non authentifié" }, { status: 401 });
    }
    const userId = session.user.id;
    // ( rôle parfois absent du typage NextAuth — cast, même pattern que voice-mode )
    const userRole = (session.user as { role?: string | null }).role;

    const body = await req.json().catch(() => ({}));
    const conversationId: string | undefined = body?.conversationId;
    const action: string = body?.action;
    // ⭐ V4.51 — demandé par le pasteur : au lancement du direct, la question
    // « faut-il enregistrer ? » est posée au diffuseur (web + mobile) ; ce
    // booléen pilote l'enregistrement LOCAL du diffuseur (capture client →
    // upload vers le stockage GitHub — V4.52, plus de R2 ni d'egress).
    const record: boolean = body?.record === true;
    if (!conversationId || (action !== "start" && action !== "stop")) {
      return NextResponse.json({ error: "conversationId + action (start|stop) requis" }, { status: 400 });
    }
    await ensureVoiceVideoColumns();

    // ─── Canal + vérifications ────────────────────────────────────────
    const channel = await db.channel.findUnique({
      where: { id: conversationId },
      select: { id: true, name: true, type: true, videoMode: true },
    });
    if (!channel) {
      return NextResponse.json({ error: "Canal introuvable" }, { status: 404 });
    }
    if (channel.type !== "VOICE") {
      return NextResponse.json({ error: "Ce canal n'est pas un canal vocal" }, { status: 400 });
    }
    const membership = await db.channelMember.findUnique({
      where: { channelId_userId: { channelId: conversationId, userId } },
      select: { role: true },
    });
    const isChannelAdmin = CHANNEL_ADMIN_ROLES.has(membership?.role || "");
    const isSiteAdmin = SITE_ADMIN_ROLES.has(userRole || "");
    if (!isChannelAdmin && !isSiteAdmin) {
      return NextResponse.json(
        { error: "Seuls les administrateurs peuvent lancer/arrêter un direct dans le canal" },
        { status: 403 },
      );
    }

    // ─── Métadonnées : préserver le mode vidéo courant ────────────────
    const roomName = `yeshua-voice-${conversationId}`;
    let videoMode = channel.videoMode === true;
    const existing = await readRoomMetadata(roomName);
    if (existing) {
      try {
        const parsed = JSON.parse(existing);
        if (typeof parsed?.videoMode === "boolean") videoMode = parsed.videoMode;
      } catch { /* garde la valeur DB */ }
    }

    let meta: Record<string, unknown>;
    if (action === "start") {
      const me = await db.user.findUnique({
        where: { id: userId },
        select: { name: true, avatarUrl: true },
      });
      meta = {
        videoMode,
        direct: true,
        directBy: me?.name || "Membre",
        directByAvatar: me?.avatarUrl ?? undefined,
        directAt: Date.now(),
        updatedAt: Date.now(),
      };

      // ─── ⭐ V4.52 — ENREGISTREMENT → STOCKAGE GITHUB ───────────────────
      // Demande du pasteur : « c'est dans notre stockage GitHub qu'il faut
      // stocker les fichiers, et c'est depuis ce stockage GitHub qu'on lit »
      // — PLUS DE R2. LiveKit Cloud ne peut pas écrire vers GitHub (egress
      // = S3 uniquement) : l'enregistrement est fait par le CLIENT qui
      // diffuse (capture locale de la room, web ET mobile), puis uploadé
      // vers le stockage GitHub via POST /api/yeshua-connect/direct/upload.
      // Le serveur se contente de mémoriser la demande dans les métadonnées.
      if (record) {
        meta = { ...meta, record: true };
      }

      // ─── ⭐ V4.51 — NOTIFICATION MOBILE (FCM) à tous les membres ─────
      // Demande du pasteur : « lorsque le direct est lancé, ça devait
      // sonner sur le téléphone des autres ». Best-effort, plafonné à
      // 150 destinataires (délai serverless 30 s) ; l'app mobile joue sa
      // sonnerie au survol du pont push (data.type = direct_canal).
      try {
        const members = await db.channelMember.findMany({
          where: { channelId: conversationId },
          select: { userId: true },
          take: 151,
        });
        const cibles = members.map((m) => m.userId).filter((id) => id !== userId).slice(0, 150);
        if (cibles.length > 0) {
          await Promise.allSettled(
            cibles.map((id) =>
              sendPushToUser(id, {
                title: "🔴 Direct lancé dans un canal",
                body: `${me?.name || "Un membre"} anime un direct dans « ${channel.name} »`,
                highPriority: true,
                androidChannelId: "live",
                data: {
                  type: "direct_canal",
                  conversationId,
                  channelName: channel.name,
                  by: me?.name || "Membre",
                },
              }),
            ),
          );
        }
      } catch (e) {
        console.warn("[direct] push membres (non bloquant):", e instanceof Error ? e.message : e);
      }
    } else {
      // ─── ⭐ V4.52 — STOP : le serveur arrête le direct ; le fichier ────
      // (capture locale du diffuseur) est uploadé vers GitHub PAR LE CLIENT
      // juste après, qui ouvre ensuite le formulaire de publication.
      // Nettoyage best-effort d'un éventuel egress hérité (rooms lancées
      // avant la V4.52) — aucune nouvelle room ne doit en créer.
      let egressId: string | undefined;
      let wasRecorded = false;
      if (existing) {
        try {
          const parsed = JSON.parse(existing);
          egressId = typeof parsed?.egressId === "string" ? parsed.egressId : undefined;
          wasRecorded = parsed?.record === true;
        } catch { /* metadata non-JSON → rien à finaliser */ }
      }
      if (egressId) {
        try {
          const cfg = getLiveKitConfig();
          await new EgressClient(cfg.url, cfg.apiKey, cfg.apiSecret).stopEgress(egressId);
        } catch (e) {
          // Best-effort : l'egress peut déjà être terminé (room vide).
          console.warn("[direct] stop egress (hérité):", e instanceof Error ? e.message : e);
        }
      }
      meta = { videoMode, direct: false, updatedAt: Date.now() };

      const pushed = await pushRoomMetadata(roomName, JSON.stringify(meta));
      return NextResponse.json({
        direct: false,
        videoMode,
        recorded: wasRecorded,
        recordingAudioOnly: !videoMode,
        livekitPushed: pushed,
      });
    }

    const pushed = await pushRoomMetadata(roomName, JSON.stringify(meta));
    return NextResponse.json({
      direct: action === "start",
      videoMode,
      record: meta.record === true,
      recordRequested: meta.record === true,
      by: meta.directBy,
      byAvatar: meta.directByAvatar,
      livekitPushed: pushed,
    });
  } catch (error) {
    console.error("[direct POST] Error:", error);
    return NextResponse.json({ error: "Erreur" }, { status: 500 });
  }
}
