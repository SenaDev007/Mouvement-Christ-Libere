import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { ensureStaffSpaces } from "@/lib/ensure-schema";
import { exigerSession } from "@/lib/staff-space/session";

/**
 * ⭐ V4.54 — Back-office : modification / suppression d'une photo de la
 * galerie (légende, titre, ordre, publication).
 *
 *   PATCH  /admin/api/galerie/[id]
 *          { imageUrl?, titre?, legende?, ordre?, isPublished? }
 *   DELETE /admin/api/galerie/[id]
 *
 * ⚠️ Rôles : SUPER_ADMIN (garde JSON 401/403 — cf. proxy).
 */
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const ROLES_ADMIN_GALERIE = ["SUPER_ADMIN"] as const;

export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const garde = exigerSession(request, ROLES_ADMIN_GALERIE);
  if ("reponse" in garde) return garde.reponse;
  const { id } = await params;
  try {
    await ensureStaffSpaces();

    const body = await request.json();
    const { imageUrl, titre, legende, ordre, isPublished } = body as {
      imageUrl?: string;
      titre?: string | null;
      legende?: string | null;
      ordre?: number;
      isPublished?: boolean;
    };

    const photo = await db.galleryPhoto.findUnique({ where: { id } });
    if (!photo) {
      return NextResponse.json({ error: "Photo introuvable" }, { status: 404 });
    }

    const data: Record<string, unknown> = {};
    if (typeof imageUrl === "string" && imageUrl.trim()) {
      data.imageUrl = imageUrl.trim().substring(0, 600);
    }
    if (titre !== undefined) {
      data.titre =
        typeof titre === "string" && titre.trim() ? titre.trim().substring(0, 120) : null;
    }
    if (legende !== undefined) {
      data.legende =
        typeof legende === "string" && legende.trim()
          ? legende.trim().substring(0, 400)
          : null;
    }
    if (typeof ordre === "number" && Number.isFinite(ordre)) {
      data.ordre = Math.max(0, Math.min(9999, Math.round(ordre)));
    }
    if (typeof isPublished === "boolean") data.isPublished = isPublished;

    const miseAJour = await db.galleryPhoto.update({ where: { id }, data });

    try {
      await db.auditLog.create({
        data: {
          action: "GALERIE_PHOTO_UPDATE",
          userId: garde.session.userId,
          metadata: { id, champs: Object.keys(data) } as never,
        },
      });
    } catch {
      // Audit best-effort.
    }

    return NextResponse.json({ item: miseAJour });
  } catch (error) {
    console.error("[admin/api/galerie] PATCH error:", error);
    return NextResponse.json(
      { error: "Erreur lors de la modification de la photo" },
      { status: 500 }
    );
  }
}

export async function DELETE(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const garde = exigerSession(request, ROLES_ADMIN_GALERIE);
  if ("reponse" in garde) return garde.reponse;
  const { id } = await params;
  try {
    await ensureStaffSpaces();

    const photo = await db.galleryPhoto.findUnique({ where: { id } });
    if (!photo) {
      return NextResponse.json({ error: "Photo introuvable" }, { status: 404 });
    }

    await db.galleryPhoto.delete({ where: { id } });

    try {
      await db.auditLog.create({
        data: {
          action: "GALERIE_PHOTO_DELETE",
          userId: garde.session.userId,
          metadata: { id } as never,
        },
      });
    } catch {
      // Audit best-effort.
    }

    return NextResponse.json({ success: true });
  } catch (error) {
    console.error("[admin/api/galerie] DELETE error:", error);
    return NextResponse.json(
      { error: "Erreur lors de la suppression de la photo" },
      { status: 500 }
    );
  }
}
