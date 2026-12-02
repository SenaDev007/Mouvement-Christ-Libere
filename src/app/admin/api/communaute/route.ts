import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { ensureStaffSpaces } from "@/lib/ensure-schema";
import { exigerSession } from "@/lib/staff-space/session";
import { listerPhotosCommunauteAdmin } from "@/lib/communaute";

/**
 * ⭐ V4.55 — Back-office : PHOTOS DE LA COMMUNAUTÉ (section d'accueil
 * défilante — photos qui basculent avec leur libellé, directive du
 * pasteur : « pas des cartes, des photos qui défilent avec des titres »).
 *
 *   GET   /admin/api/communaute        → { items } (toutes les photos)
 *   POST  /admin/api/communaute        → créer une photo
 *         { imageUrl, libelle?, ordre?, isPublished? }
 *
 * L'upload passe par /admin/api/communaute/upload (multipart → GitHub).
 *
 * ⚠️ Rôles : SUPER_ADMIN (garde exigerSession — 401/403 JSON ; route
 * déclarée dans ADMIN_API_AVEC_GARDE_PROPRE du proxy).
 */
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const ROLES_ADMIN_COMMUNAUTE = ["SUPER_ADMIN"] as const;

export async function GET(request: NextRequest) {
  const garde = exigerSession(request, ROLES_ADMIN_COMMUNAUTE);
  if ("reponse" in garde) return garde.reponse;
  try {
    const items = await listerPhotosCommunauteAdmin();
    return NextResponse.json({ items });
  } catch (error) {
    console.error("[admin/api/communaute] GET error:", error);
    return NextResponse.json(
      { error: "Erreur lors de la récupération des photos de la communauté" },
      { status: 500 }
    );
  }
}

export async function POST(request: NextRequest) {
  const garde = exigerSession(request, ROLES_ADMIN_COMMUNAUTE);
  if ("reponse" in garde) return garde.reponse;
  try {
    await ensureStaffSpaces();

    const body = await request.json();
    const { imageUrl, libelle, ordre, isPublished } = body as {
      imageUrl?: string;
      libelle?: string;
      ordre?: number;
      isPublished?: boolean;
    };

    if (!imageUrl?.trim()) {
      return NextResponse.json(
        { error: "L'image est requise (uploadez d'abord la photo)" },
        { status: 400 }
      );
    }

    const photo = await db.communityPhoto.create({
      data: {
        imageUrl: imageUrl.trim().substring(0, 600),
        libelle:
          typeof libelle === "string" && libelle.trim()
            ? libelle.trim().substring(0, 150)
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
          action: "COMMUNAUTE_PHOTO_CREATE",
          userId: garde.session.userId,
          metadata: { id: photo.id } as never,
        },
      });
    } catch {
      // Audit best-effort.
    }

    return NextResponse.json({ item: photo }, { status: 201 });
  } catch (error) {
    console.error("[admin/api/communaute] POST error:", error);
    return NextResponse.json(
      { error: "Erreur lors de la création de la photo" },
      { status: 500 }
    );
  }
}
