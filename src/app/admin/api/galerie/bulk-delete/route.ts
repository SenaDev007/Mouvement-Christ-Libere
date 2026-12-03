import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { ensureStaffSpaces } from "@/lib/ensure-schema";
import { exigerSession } from "@/lib/staff-space/session";

/**
 * ⭐ V4.80 — SUPPRESSION MULTIPLE de photos de la galerie (back-office).
 *
 *   POST /admin/api/galerie/bulk-delete  { ids: string[] }
 *
 * Directive du pasteur : pouvoir supprimer PLUSIEURS photos d'un coup
 * dans le module Galerie du back-office (au lieu d'une par une) — même
 * gouvernance que la suppression multiple des vidéos (⭐ V3.81).
 *
 *   · 1 requête = 1 lot (≤ 100 photos) — le client envoie des lots
 *     séquentiels et affiche la progression dans la modale ;
 *   · suppression PHYSIQUE en base (deleteMany — les photos de galerie
 *     n'ont aucune relation enfant) : les photos disparaissent du
 *     back-office, du Hero public, de la page /galerie ET de l'application
 *     mobile ;
 *   · propagation mobile : le tampon `galerie` du bundle /api/app/content
 *     inclut le COMPTE de photos (_count) → toute suppression change le
 *     hash → l'app resynchronise automatiquement sous ~60 s ;
 *   · pas de purge de stockage (même comportement que la suppression
 *     unitaire : le fichier GitHub reste, seule l'entrée en base part).
 *
 * ⚠️ Rôles : SUPER_ADMIN (garde JSON 401/403 — cf. proxy ; le chemin
 * /admin/api/galerie* est déjà couvert par startsWith dans
 * ADMIN_API_AVEC_GARDE_PROPRE).
 */
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 30;

const ROLES_ADMIN_GALERIE = ["SUPER_ADMIN"] as const;
const MAX_PAR_LOT = 100;

export async function POST(request: NextRequest) {
  const garde = exigerSession(request, ROLES_ADMIN_GALERIE);
  if ("reponse" in garde) return garde.reponse;
  try {
    await ensureStaffSpaces();

    const body = await request.json().catch(() => null);
    const ids = (body as { ids?: unknown } | null)?.ids;

    if (
      !Array.isArray(ids) ||
      ids.length === 0 ||
      ids.length > MAX_PAR_LOT ||
      !ids.every((i) => typeof i === "string" && i.length > 0)
    ) {
      return NextResponse.json(
        {
          error: `Liste de photos invalide (1 à ${MAX_PAR_LOT} identifiants par lot).`,
        },
        { status: 400 }
      );
    }

    // ── ① Photos réellement présentes (pour le retour « introuvables »).
    const photos = await db.galleryPhoto.findMany({
      where: { id: { in: ids } },
      select: { id: true },
    });
    const idsExistants = new Set(photos.map((p) => p.id));
    const introuvables = ids.filter((i) => !idsExistants.has(i));

    // ── ② Suppression PHYSIQUE en base (source de vérité).
    let supprimees = 0;
    if (idsExistants.size > 0) {
      const resultat = await db.galleryPhoto.deleteMany({
        where: { id: { in: [...idsExistants] } },
      });
      supprimees = resultat.count;
    }

    // ── ③ Audit (best-effort — ne bloque jamais la réponse).
    try {
      await db.auditLog.create({
        data: {
          action: "GALERIE_PHOTO_BULK_DELETE",
          userId: garde.session.userId,
          metadata: { total: ids.length, supprimees, introuvables } as never,
        },
      });
    } catch {
      // Audit best-effort.
    }

    return NextResponse.json({ success: true, supprimees, introuvables });
  } catch (error) {
    console.error("[admin/api/galerie/bulk-delete] POST error:", error);
    return NextResponse.json(
      { error: "Erreur lors de la suppression multiple des photos" },
      { status: 500 }
    );
  }
}
