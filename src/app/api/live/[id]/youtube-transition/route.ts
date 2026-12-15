import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { cookies } from "next/headers";
import { verifySessionToken, SESSION_COOKIE_NAME } from "@/lib/auth";
import { extractYoutubeId, transitionBroadcastToLive } from "@/lib/youtube";

/**
 * POST /api/live/[id]/youtube-transition — ⭐ V4.57 PASSAGE EN LIVE RÉEL.
 *
 * Anomalie remontée par le pasteur : « les clés de stream sont paramétrées
 * et le live démarre côté studio, mais le live n'est pas réellement lancé
 * du côté de YouTube ». Cause : le broadcast Tier C est créé avec
 * enableAutoStart, mais YouTube ne déclenche PAS toujours l'auto-démarrage
 * quand l'egress RTMP LiveKit pousse le flux — le broadcast reste en
 * "ready"/"testing" et la chaîne affiche HORS LIGNE.
 *
 * Cette route force le passage du broadcast en "live" (liveBroadcasts
 * .transition broadcastStatus=live). Le studio l'appelle AUTOMATIQUEMENT
 * 25 s puis 60 s après le Go Live (le flux RTMP doit déjà couler pour que
 * YouTube accepte la transition), et le bouton « Repasser en live » du
 * bandeau multistream la réappelle à la demande.
 *
 * Best-effort : sans OAuth configuré ou sans broadcast Tier C (clé RTMP
 * serviteur), la route répond ok:true sans action — rien à forcer.
 */
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 30;

export async function POST(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const cookieStore = await cookies();
    const sessionToken = cookieStore.get(SESSION_COOKIE_NAME)?.value;
    if (!sessionToken || !verifySessionToken(sessionToken)) {
      return NextResponse.json({ error: "Non authentifié" }, { status: 401 });
    }

    const { id } = await params;
    const live = await db.liveStream.findUnique({
      where: { id },
      select: { id: true, title: true, youtubeUrl: true, status: true },
    });

    if (!live) {
      return NextResponse.json({ error: "Live introuvable" }, { status: 404 });
    }
    if (live.status !== "LIVE") {
      return NextResponse.json({ ok: true, skipped: "live non en cours" });
    }
    if (!live.youtubeUrl) {
      // Pas de broadcast Tier C (diffusion par clé serviteur ou OBS) :
      // YouTube gère lui-même le cycle de son broadcast — rien à forcer.
      return NextResponse.json({ ok: true, skipped: "pas de broadcast Tier C" });
    }

    const broadcastId = extractYoutubeId(live.youtubeUrl);
    if (!broadcastId) {
      return NextResponse.json({ ok: true, skipped: "youtubeUrl sans ID exploitable" });
    }

    const resultat = await transitionBroadcastToLive(broadcastId);
    return NextResponse.json({ ok: resultat.ok, status: resultat.status, error: resultat.error });
  } catch (error) {
    console.error("[youtube-transition] Error:", error);
    return NextResponse.json(
      { ok: false, error: error instanceof Error ? error.message : "Erreur" },
      { status: 500 }
    );
  }
}
