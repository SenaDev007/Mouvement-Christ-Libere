import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { auth } from "@/auth";
import { ensureVoiceVideoColumns } from "@/lib/ensure-schema";
import { uploadToGithub, isGithubStorageConfigured } from "@/lib/github-storage";

/**
 * ⭐ V4.52 — UPLOAD DE L'ENREGISTREMENT D'UN DIRECT DE CANAL → STOCKAGE
 * GITHUB (plus de R2 — demande du pasteur : « c'est dans notre stockage
 * GitHub qu'il faut stocker les fichiers, et c'est depuis ce stockage
 * GitHub que nous allons lire les différents fichiers, que ce soit sur le
 * web comme sur le mobile »).
 *
 * LiveKit Cloud ne peut pas écrire vers GitHub (egress = S3 compatible
 * uniquement) : l'enregistrement est fait par le CLIENT qui diffuse
 * (capture locale de la room — web MediaRecorder, mobile `record`), puis
 * envoyé ICI en multipart/form-data :
 *   - conversationId : le canal (pour les droits + le nommage du fichier) ;
 *   - audioOnly      : "true" pour un direct audio, "false" pour une vidéo ;
 *   - ext            : extension souhaitée (m4a, mp4, webm…) — optionnel ;
 *   - file           : le blob du direct.
 *
 * Réponse 200 : { url, size, storage } — url = raw.githubusercontent.com
 * (≤ 75 Mo) ou github.com/…/releases/download/… (> 75 Mo, jusqu'à 2 Go).
 * Le lecteur du message (web ET mobile) lit ensuite le fichier DIRECTEMENT
 * depuis ce stockage GitHub.
 *
 * Droits : identiques au start/stop du direct (admin site OU admin canal).
 */

const SITE_ADMIN_ROLES = new Set(["SUPER_ADMIN", "ADMIN", "MODERATOR", "ANIMATOR"]);
const CHANNEL_ADMIN_ROLES = new Set(["SUPER_ADMIN", "ADMIN", "MODERATOR", "ANIMATOR"]);

/** Limite GitHub Releases : 2 Go par asset. */
const MAX_OCTETS = 2 * 1024 * 1024 * 1024;

export async function POST(req: NextRequest) {
  try {
    const session = await auth();
    if (!session?.user?.id) {
      return NextResponse.json({ error: "Non authentifié" }, { status: 401 });
    }
    const userId = session.user.id;
    const userRole = (session.user as { role?: string | null }).role;

    const form = await req.formData().catch(() => null);
    if (!form) {
      return NextResponse.json({ error: "multipart/form-data requis" }, { status: 400 });
    }
    const conversationId = String(form.get("conversationId") || "").trim();
    const audioOnly = String(form.get("audioOnly") || "true") === "true";
    const ext = String(form.get("ext") || "")
      .toLowerCase()
      .replace(/[^a-z0-9]/g, "")
      .slice(0, 5);
    const fichier = form.get("file");

    if (!conversationId || !(fichier instanceof File)) {
      return NextResponse.json(
        { error: "conversationId + file (multipart) requis" },
        { status: 400 },
      );
    }
    if (!isGithubStorageConfigured()) {
      return NextResponse.json(
        { error: "Le stockage GitHub n'est pas configuré sur le serveur (GITHUB_STORAGE_TOKEN)." },
        { status: 503 },
      );
    }
    await ensureVoiceVideoColumns();

    // ─── Droits : mêmes rôles que le lancement du direct ────────────────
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
        { error: "Seuls les administrateurs peuvent envoyer l'enregistrement du direct" },
        { status: 403 },
      );
    }

    // ─── Taille (Releases GitHub : jusqu'à 2 Go) ────────────────────────
    const buffer = Buffer.from(await fichier.arrayBuffer());
    if (buffer.length === 0) {
      return NextResponse.json({ error: "Le fichier du direct est vide." }, { status: 400 });
    }
    if (buffer.length > MAX_OCTETS) {
      return NextResponse.json(
        { error: "L'enregistrement dépasse 2 Go — direct trop long pour un envoi unique." },
        { status: 413 },
      );
    }

    // ─── Nommage + upload GitHub (Contents ≤ 75 Mo / Releases au-delà) ──
    const extension =
      ext ||
      (audioOnly ? "m4a" : "mp4");
    const nomFichier = `direct-${conversationId.slice(0, 8)}-${Date.now()}.${extension}`;
    const resultat = await uploadToGithub(
      buffer,
      audioOnly ? "audio" : "videos",
      "directs",
      nomFichier,
    );

    return NextResponse.json({
      url: resultat.url,
      size: resultat.size,
      storage: resultat.storage,
      audioOnly,
    });
  } catch (error) {
    console.error("[direct upload] Error:", error);
    const message = error instanceof Error ? error.message : "Erreur d'envoi vers GitHub";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
