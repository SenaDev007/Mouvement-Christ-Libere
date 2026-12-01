import { NextRequest, NextResponse } from "next/server";
import { ensureStaffSpaces } from "@/lib/ensure-schema";
import {
  publierAnnoncesEchues,
  listerAnnoncesPubliees,
} from "@/lib/staff-space/annonces";

/**
 * ⭐ V4.53 — API PUBLIQUE des publications du ministère (annonces +
 * actualités) — la MÊME source que la page publique /annonces et le
 * défilement Hero : tout ce qui est publié depuis le back-office ou le
 * secrétariat apparaît ici, média inclus (image de couverture, vidéo).
 *
 *   GET /api/publications?type=annonce|actualite&limit=20&offset=0
 *   → { items: [...], total }
 *
 * Utilisée par l'application mobile Yeshua Connect (directive du pasteur :
 * « le mobile lira la même source que le site — un seul back-office »).
 * Aucune session : seules les publications PUBLIÉES sortent (les
 * planifiées basculent automatiquement à leur échéance).
 */
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  try {
    await ensureStaffSpaces();
    // Bascule des publications programmées arrivées à échéance (sans cron).
    await publierAnnoncesEchues();

    const url = new URL(request.url);
    const type = url.searchParams.get("type") || "";
    const limit = Math.min(
      Math.max(parseInt(url.searchParams.get("limit") || "20"), 1),
      50
    );
    const offset = Math.max(parseInt(url.searchParams.get("offset") || "0"), 0);

    const { items, total } = await listerAnnoncesPubliees(
      limit,
      offset,
      undefined,
      type === "annonce" || type === "actualite" ? type : undefined
    );

    return NextResponse.json({ items, total });
  } catch (error) {
    console.error("[api/publications] GET error:", error);
    return NextResponse.json(
      { error: "Erreur lors de la récupération des publications" },
      { status: 500 }
    );
  }
}
