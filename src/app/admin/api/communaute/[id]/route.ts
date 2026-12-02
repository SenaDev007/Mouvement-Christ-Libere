import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { ensureStaffSpaces } from "@/lib/ensure-schema";
import { exigerSession } from "@/lib/staff-space/session";

/**
 * ⭐ V4.55 — Back-office : modification / suppression d'une photo de la
 * section Communauté (libellé, ordre, publication).
 *
 *   PATCH  /admin/api/communaute/[id]
 *          { imageUrl?, libelle?, ordre?, isPublished? }
 *   DELETE /admin/api/communaute/[id]
 *
 * ⚠️ Rôles : SUPER_ADMIN (garde JSON 401/403 — cf. proxy).
 */
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const ROLES_ADMIN_COMMUNAUTE = ["SUPER_ADMIN"] as const;

export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const garde = exigerSession(request, ROLES_ADMIN_COMMUNAUTE);
  if ("reponse" in garde) return garde.reponse;
  const { id } = await params;
  try {
    await ensureStaffSpaces();

    const body = await request.json();
    const { imageUrl, libelle, ordre, isPublished } = body as {
      imageUrl?: string;
      libelle?: string | null;
      ordre?: number;
      isPublished?: boolean;
    };

    const photo = await db.communityPhoto.findUnique({ where: { id } });
    if (!photo) {
      return NextResponse.json({ error: "Photo introuvable" }, { status: 404 });
    }

    const data: Record<string, unknown> = {};
    if (typeof imageUrl === "string" && imageUrl.trim()) {
      data.imageUrl = imageUrl.trim().substring(0, 600);
    }
    if (libelle !== undefined) {
      data.libelle =
        typeof libelle === "string" && libelle.trim()
          ? libelle.trim().substring(0, 150)
          : null;
    }
    if (typeof ordre === "number" && Number.isFinite(ordre)) {
      data.ordre = Math.max(0, Math.min(9999, Math.round(ordre)));
    }
    if (typeof isPublished === "boolean") data.isPublished = isPublished;

    const miseAJour = await db.communityPhoto.update({ where: { id }, data });

    try {
      await db.auditLog.create({
        data: {
          action: "COMMUNAUTE_PHOTO_UPDATE",
          userId: garde.session.userId,
          metadata: { id, champs: Object.keys(data) } as never,
        },
      });
    } catch {
      // Audit best-effort.
    }

    return NextResponse.json({ item: miseAJour });
  } catch (error) {
    console.error("[admin/api/communaute] PATCH error:", error);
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
  const garde = exigerSession(request, ROLES_ADMIN_COMMUNAUTE);
  if ("reponse" in garde) return garde.reponse;
  const { id } = await params;
  try {
    await ensureStaffSpaces();

    const photo = await db.communityPhoto.findUnique({ where: { id } });
    if (!photo) {
      return NextResponse.json({ error: "Photo introuvable" }, { status: 404 });
    }

    await db.communityPhoto.delete({ where: { id } });

    try {
      await db.auditLog.create({
        data: {
          action: "COMMUNAUTE_PHOTO_DELETE",
          userId: garde.session.userId,
          metadata: { id } as never,
        },
      });
    } catch {
      // Audit best-effort.
    }

    return NextResponse.json({ success: true });
  } catch (error) {
    console.error("[admin/api/communaute] DELETE error:", error);
    return NextResponse.json(
      { error: "Erreur lors de la suppression de la photo" },
      { status: 500 }
    );
  }
}
