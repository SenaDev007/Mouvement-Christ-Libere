import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { ensureStaffSpaces } from "@/lib/ensure-schema";
import { exigerSession } from "@/lib/staff-space/session";
import { listerPhotosGalerieAdmin } from "@/lib/galerie";

/**
 * ⭐ V4.54 — Back-office : GALERIE PHOTOS du ministère.
 *
 * Directive du pasteur : le Hero de la landing gagne une page « Galerie »
 * — chaque photo est ajoutée ICI avec son TEXTE ACCOMPAGNANT (légende)
 * et les photos défilent ensuite chaque 5 secondes (slide maintenue une
 * minute) sur le site ET le mobile (même source, bundle /api/app/sync).
 *
 *   GET   /admin/api/galerie            → { items } (toutes les photos)
 *   POST  /admin/api/galerie            → créer une photo
 *         { imageUrl, titre?, legende?, ordre?, isPublished? }
 *
 * L'UPLOAD du fichier image passe par /admin/api/galerie/upload (multipart)
 * qui renvoie l'URL du stockage GitHub — elle est enregistrée ICI.
 *
 * ⚠️ Rôles : SUPER_ADMIN (garde exigerSession — 401/403 JSON ; route
 * déclarée dans ADMIN_API_AVEC_GARDE_PROPRE du proxy).
 */
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const ROLES_ADMIN_GALERIE = ["SUPER_ADMIN"] as const;

export async function GET(request: NextRequest) {
  const garde = exigerSession(request, ROLES_ADMIN_GALERIE);
  if ("reponse" in garde) return garde.reponse;
  try {
    const items = await listerPhotosGalerieAdmin();
    return NextResponse.json({ items });
  } catch (error) {
    console.error("[admin/api/galerie] GET error:", error);
    return NextResponse.json(
      { error: "Erreur lors de la récupération de la galerie" },
      { status: 500 }
    );
  }
}

export async function POST(request: NextRequest) {
  const garde = exigerSession(request, ROLES_ADMIN_GALERIE);
  if ("reponse" in garde) return garde.reponse;
  try {
    await ensureStaffSpaces();

    const body = await request.json();
    const { imageUrl, titre, legende, ordre, isPublished } = body as {
      imageUrl?: string;
      titre?: string;
      legende?: string;
      ordre?: number;
      isPublished?: boolean;
    };

    if (!imageUrl?.trim()) {
      return NextResponse.json(
        { error: "L'image est requise (uploadez d'abord la photo)" },
        { status: 400 }
      );
    }

    const photo = await db.galleryPhoto.create({
      data: {
        imageUrl: imageUrl.trim().substring(0, 600),
        titre: typeof titre === "string" && titre.trim() ? titre.trim().substring(0, 120) : null,
        legende:
          typeof legende === "string" && legende.trim()
            ? legende.trim().substring(0, 400)
            : null,
        ordre: typeof ordre === "number" && Number.isFinite(ordre)
          ? Math.max(0, Math.min(9999, Math.round(ordre)))
          : 0,
        isPublished: isPublished !== false,
      },
    });

    try {
      await db.auditLog.create({
        data: {
          action: "GALERIE_PHOTO_CREATE",
          userId: garde.session.userId,
          metadata: { id: photo.id, titre: photo.titre } as never,
        },
      });
    } catch {
      // Audit best-effort.
    }

    return NextResponse.json({ item: photo }, { status: 201 });
  } catch (error) {
    console.error("[admin/api/galerie] POST error:", error);
    return NextResponse.json(
      { error: "Erreur lors de la création de la photo" },
      { status: 500 }
    );
  }
}
