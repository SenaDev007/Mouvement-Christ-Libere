import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { auth } from "@/auth";
import { ensureVoiceVideoColumns } from "@/lib/ensure-schema";
import { isR2Configured, getClient } from "@/lib/r2";
import { HeadObjectCommand } from "@aws-sdk/client-s3";

/**
 * ⭐ V4.51 — PUBLICATION « EN BLOC » DU DIRECT D'UN CANAL VOCAL.
 *
 * Demande du pasteur : « lorsque le direct finit, le diffuseur doit pouvoir
 * noter un TITRE, un OBJET, un CORPS et des VERSETS (copiés de la Bible),
 * puis tout envoyer EN BLOC avec le fichier (audio ou vidéo) du direct ».
 *
 * Le résultat devient UN message du canal (visible web + mobile) :
 *   - content   : le bloc formaté (titre / objet / corps / versets) ;
 *   - verseRef + verseText : le premier verset (rendu spécial existant) ;
 *   - attachmentUrl : l'enregistrement MP4 (audio ou vidéo) produit par
 *     l'egress LiveKit au stop (cf. /api/yeshua-connect/direct action stop).
 *
 * Droits : mêmes rôles que le lancement du direct (admin site OU canal).
 * Si l'objet R2 n'est pas encore finalisé (l'egress met 5-15 s après le
 * stop), on patiente par petits retries — le message part AVEC l'URL dans
 * tous les cas (le lecteur gère un chargement tardif).
 */

const SITE_ADMIN_ROLES = new Set(["SUPER_ADMIN", "ADMIN", "MODERATOR", "ANIMATOR"]);
const CHANNEL_ADMIN_ROLES = new Set(["SUPER_ADMIN", "ADMIN", "MODERATOR", "ANIMATOR"]);

interface VersetSaisi {
  ref?: string;
  texte?: string;
}

export async function POST(req: NextRequest) {
  try {
    const session = await auth();
    if (!session?.user?.id) {
      return NextResponse.json({ error: "Non authentifié" }, { status: 401 });
    }
    const userId = session.user.id;
    const userRole = (session.user as { role?: string | null }).role;

    const body = await req.json().catch(() => ({}));
    const conversationId: string | undefined = body?.conversationId;
    const titre: string = (body?.titre || "").toString().trim();
    const objet: string = (body?.objet || "").toString().trim();
    const corps: string = (body?.corps || "").toString().trim();
    const versets: VersetSaisi[] = Array.isArray(body?.versets)
      ? (body.versets as VersetSaisi[]).filter(
          (v) => v && (typeof v.ref === "string" || typeof v.texte === "string"),
        )
      : [];
    const recordingUrl: string | undefined =
      typeof body?.recordingUrl === "string" && body.recordingUrl ? body.recordingUrl : undefined;
    const recordingAudioOnly: boolean = body?.recordingAudioOnly === true;

    if (!conversationId || (!titre && !corps && !objet && versets.length === 0)) {
      return NextResponse.json(
        { error: "conversationId + au moins un champ (titre, objet, corps ou versets) requis" },
        { status: 400 },
      );
    }
    await ensureVoiceVideoColumns();

    const channel = await db.channel.findUnique({
      where: { id: conversationId },
      select: { id: true, type: true },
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
        { error: "Seuls les administrateurs peuvent publier le récapitulatif du direct" },
        { status: 403 },
      );
    }

    // ─── Finalisation du média (best-effort, ≤ 12 s) ───────────────────
    // L'egress LiveKit finalise l'upload R2 quelques secondes après le
    // stop : on patiente par petites répétitions pour livrer un lien VALIDE.
    let mediaReady: boolean | undefined;
    let mediaAbsent = false;
    if (recordingUrl && isR2Configured()) {
      const key = recordingUrl.replace(/^https?:\/\/[^/]+\//, "").replace(/^\/+/, "");
      for (let i = 0; i < 4; i++) {
        try {
          await getClient().send(
            new HeadObjectCommand({ Bucket: process.env.R2_BUCKET_NAME || "", Key: key }),
          );
          mediaReady = true;
          break;
        } catch {
          if (i < 3) await new Promise((r) => setTimeout(r, 3000));
        }
      }
      if (mediaReady !== true) mediaAbsent = true;
    }

    // ─── Bloc de contenu ───────────────────────────────────────────────
    const lignes: string[] = [];
    if (titre) lignes.push(`🔴 ${titre}`);
    if (objet) lignes.push(`📌 ${objet}`);
    if (corps) lignes.push("", corps);
    if (versets.length > 0) {
      lignes.push("");
      for (const v of versets) {
        const ref = (v.ref || "").trim();
        const texte = (v.texte || "").trim();
        lignes.push(ref ? `📖 ${ref} — « ${texte} »` : `📖 « ${texte} »`);
      }
    }
    const content = lignes.join("\n").trim();
    const premier = versets.find((v) => (v.ref || "").trim() || (v.texte || "").trim());
    const extension = recordingAudioOnly ? "m4a" : "mp4";

    const message = await db.message.create({
      data: {
        channelId: conversationId,
        userId,
        content,
        type: recordingUrl ? (recordingAudioOnly ? "AUDIO" : "VIDEO") : "TEXT",
        attachmentUrl: recordingUrl,
        attachmentName: titre
          ? `direct-${titre.replace(/[^a-zA-Z0-9]+/g, "-").slice(0, 40)}.${
              recordingAudioOnly ? "m4a" : "mp4"
            }`
          : `direct-du-canal.${extension}`,
        attachmentMime: recordingUrl ? (recordingAudioOnly ? "audio/mp4" : "video/mp4") : null,
        verseRef: premier?.ref?.trim() || null,
        verseText: premier?.texte?.trim() || null,
      },
      select: { id: true, channelId: true, createdAt: true },
    });

    return NextResponse.json({
      ok: true,
      messageId: message.id,
      createdAt: message.createdAt,
      mediaReady: mediaReady === true,
      ...(mediaAbsent ? { warning: "Le fichier du direct est encore en finalisation — le lien fonctionnera dans quelques instants." } : {}),
    });
  } catch (error) {
    console.error("[direct publish] Error:", error);
    return NextResponse.json({ error: "Erreur" }, { status: 500 });
  }
}
