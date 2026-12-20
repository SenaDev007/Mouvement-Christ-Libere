import { NextResponse } from "next/server";
import { db } from "@/lib/db";
// ⭐ V4.60 — la détection des lives lancés depuis YouTube N'EST PLUS
// déclenchée ici (fini le déclenchement opportuniste : il gardait la
// base Neon et le backend éveillés 24 h/24). La veille ne vit QUE dans
// la fenêtre du mercredi 22h GMT — cron vercel.json dédié + verrou
// horaire dur dans live-youtube-detection.ts.

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * GET /api/live/upcoming
 *
 * Retourne TOUS les lives programmés + en cours (pour le carrousel).
 *
 * CACHE : cette route est pollée 2× par la landing page (toutes les 30 s
 * par UpcomingLiveFloat + 60 s par LiveAnnouncementBar) pour CHAQUE
 * visiteur. Sur Vercel avec une seule region cdg1, cela sature rapidement
 * le pool de serverless functions. On cache donc la réponse 30 s au niveau
 * edge (s-maxage=30) avec stale-while-revalidate=60 — toutes les requêtes
 * dans la même demi-minute tombent sur la même réponse cachée.
 *
 * ⭐ V4.68 — audit sommeil Neon : la cache passe de 10 s à 30 s (swr 60 s).
 * Les polls clients sont désormais GATES par la visibilité de l'onglet
 * (lib/poll-porte.ts — onglet caché = zéro requête), donc la charge DB
 * résiduelle ne vient que des onglets réellement regardés ; 30 s de cache
 * absorbe leur salve sans toucher Neon à chaque tick. Un live qui démarre
 * reste visible par les viewers en ≤ ~90 s (cache 30 s + poll 30-60 s).
 */
export async function GET() {
  try {
    const lives = await db.liveStream.findMany({
      where: { status: { in: ["SCHEDULED", "LIVE"] } },
      orderBy: { scheduledAt: "asc" },
      include: { servant: true },
    });
    const res = NextResponse.json({
      lives: lives.map((l) => ({
        id: l.id,
        title: l.title,
        scheduledAt: l.scheduledAt.toISOString(),
        status: l.status,
        servantName: l.servant.shortName,
        servantCode: l.servant.code,
        // (S5) Les miniatures data URL < 150KB sont autorisées (compressées par sharp)
        thumbnailUrl:
          l.thumbnailUrl &&
          (!l.thumbnailUrl.startsWith("data:") ||
            l.thumbnailUrl.length < 150000)
            ? l.thumbnailUrl
            : null,
        youtubeUrl: l.youtubeUrl,
      })),
    });
    res.headers.set(
      "Cache-Control",
      "public, s-maxage=30, stale-while-revalidate=60",
    );
    return res;
  } catch {
    return NextResponse.json({ lives: [] });
  }
}
