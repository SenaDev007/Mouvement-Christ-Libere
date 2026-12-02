/**
 * POST /api/books/[id]/file/confirm — CONFIRMATION de téléchargement
 * mobile (⭐ V4.68 / app V2.20.0).
 *
 * ============================================================================
 * POURQUOI CETTE ROUTE EXISTE
 * ============================================================================
 * Retour utilisateur (app mobile) : « quand on clique sur télécharger, ça
 * envoie la notification mais le fichier ne télécharge pas ; le système doit
 * savoir s'il y a EU téléchargement pour mettre à jour le compteur et les
 * stats, exactement comme sur le web. »
 *
 * L'app mobile demande désormais le PDF SANS comptage automatique
 * (?dl=0) puis, SEULEMENT quand elle a la preuve que le fichier est
 * réellement arrivé sur l'appareil (statut `complete` de la tâche
 * flutter_downloader, ou réception Dio terminée), elle appelle CETTE
 * route pour incrémenter le compteur. Résultat : les statistiques
 * reflètent les téléchargements RÉELS, pas les demandes.
 *
 * Le web garde son comportement (GET ?dl=1 compte à la demande) — la
 * lecture en ligne ne compte toujours pas.
 * ============================================================================
 */

import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params;

  // ── Ouvrage publié ? (même garde que la route de téléchargement) ──
  const livre = await db.book
    .findUnique({ where: { id }, select: { id: true, isPublished: true } })
    .catch(() => null);
  if (!livre || !livre.isPublished) {
    return NextResponse.json({ error: "Ouvrage introuvable" }, { status: 404 });
  }

  // ── Incrément du compteur (l'échec ne casse jamais la réponse) ──
  try {
    await db.book.update({
      where: { id: livre.id },
      data: { downloadCount: { increment: 1 } },
    });
  } catch (err) {
    console.error("[api/books/file/confirm] Échec incrément :", err);
    return NextResponse.json(
      { error: "Compteur indisponible" },
      { status: 500 }
    );
  }

  return NextResponse.json({ ok: true });
}
