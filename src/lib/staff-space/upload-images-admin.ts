import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { ensureStaffSpaces } from "@/lib/ensure-schema";
import { exigerSession } from "@/lib/staff-space/session";
import {
  uploadToGithub,
  isGithubStorageConfigured,
} from "@/lib/github-storage";

/**
 * ⭐ V4.55 — UPLOAD D'IMAGE ADMIN partagé (stockage GitHub du ministère) :
 *   · /admin/api/galerie/upload        → sous-dossier « galerie » ;
 *   · /admin/api/communaute/upload     → sous-dossier « communaute » ;
 *   · /admin/api/parametres/upload     → sous-dossier « affiche-donation »
 *     (l'affiche « DONATION » éditable).
 *
 *   POST (multipart/form-data) { file: File } → { url, size, storage }
 *
 * La route renvoie l'URL — c'est le formulaire appelant qui l'enregistre.
 *
 * ⚠️ Rôles : SUPER_ADMIN (garde exigerSession — 401/403 JSON ; routes
 * déclarées dans ADMIN_API_AVEC_GARDE_PROPRE du proxy).
 */
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

const ROLES_ADMIN_UPLOAD = ["SUPER_ADMIN"] as const;

/** Limite image : 15 Mo (photos et affiches, pas de vidéos). */
const TAILLE_MAX = 15 * 1024 * 1024;
const EXTENSIONS = new Set(["jpg", "jpeg", "png", "webp", "gif"]);

export async function handlerUploadImageAdmin(
  request: NextRequest,
  subType: string
): Promise<NextResponse> {
  const garde = exigerSession(request, ROLES_ADMIN_UPLOAD);
  if ("reponse" in garde) return garde.reponse;
  try {
    await ensureStaffSpaces();

    const form = await request.formData().catch(() => null);
    if (!form) {
      return NextResponse.json(
        { error: "multipart/form-data requis" },
        { status: 400 }
      );
    }
    const fichier = form.get("file");
    if (!(fichier instanceof File)) {
      return NextResponse.json({ error: "Fichier manquant" }, { status: 400 });
    }
    if (!isGithubStorageConfigured()) {
      return NextResponse.json(
        {
          error:
            "Le stockage GitHub n'est pas configuré sur le serveur (GITHUB_STORAGE_TOKEN).",
        },
        { status: 503 }
      );
    }

    const extBrute = (fichier.name.split(".").pop() || "")
      .toLowerCase()
      .replace(/[^a-z0-9]/g, "")
      .slice(0, 5);
    const ext = EXTENSIONS.has(extBrute) ? extBrute : "jpg";

    const buffer = Buffer.from(await fichier.arrayBuffer());
    if (buffer.length === 0) {
      return NextResponse.json({ error: "Fichier vide." }, { status: 400 });
    }
    if (buffer.length > TAILLE_MAX) {
      return NextResponse.json(
        { error: "Image trop volumineuse — 15 Mo maximum." },
        { status: 413 }
      );
    }

    const nomFichier = `${subType}-${Date.now()}.${ext}`;
    const resultat = await uploadToGithub(buffer, "images", subType, nomFichier);

    try {
      await db.auditLog.create({
        data: {
          action: "UPLOAD_IMAGE_ADMIN",
          userId: garde.session.userId,
          metadata: { subType, taille: buffer.length, storage: resultat.storage } as never,
        },
      });
    } catch {
      // Audit best-effort.
    }

    return NextResponse.json({
      url: resultat.url,
      size: resultat.size,
      storage: resultat.storage,
    });
  } catch (error) {
    console.error(`[admin/api/${subType}/upload] POST error:`, error);
    const message =
      error instanceof Error ? error.message : "Erreur d'envoi vers le stockage GitHub";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
