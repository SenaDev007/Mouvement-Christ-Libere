import { NextRequest, NextResponse } from "next/server";
import { autoriserCron } from "@/lib/cron-auth";
import { lancerDetectionPasse } from "@/lib/live-youtube-detection";

/**
 * GET /api/cron/detect-live-youtube — ⭐ V4.59 DÉTECTION DES LIVES YOUTUBE.
 *
 * Demande du pasteur : « même si on ne programme pas le live depuis le
 * back-office et que le live est lancé du côté de YouTube — vu que la clé
 * du stream est déjà paramétrée — qu'il y ait des push notifications web
 * ET mobile pour que les utilisateurs sachent qu'un live est en cours »,
 * « qu'on puisse suivre le live sans aller forcément sur YouTube », et
 * « dès lors que le live termine du côté de YouTube, le même processus
 * d'enregistrement se fait : le lien est récupéré et enregistré pour que
 * la vidéo soit lisible depuis le site public comme depuis l'app ».
 *
 * La logique vit dans src/lib/live-youtube-detection.ts (détection des
 * broadcasts EN DIRECT, création/adoption des LiveStream, push mobile FCM
 * + push web VAPID, fin de direct + capture du replay en Vidéo (Replay)).
 *
 * Planification : vercel.json → toutes les minutes (* * * * *). La passe
 * est aussi déclenchée OPPORTUNISTEMENT par les routes publiques
 * /api/live/upcoming, /active et /next (throttle 60 s en base) — elle
 * fonctionne donc même si le plan Vercel n'exécute pas les crons à la
 * minute, tant qu'un visiteur (web ou app) est présent.
 *
 * Sécurité : autoriserCron (Bearer Vercel Cron ou X-Cron-Secret) — même
 * garde que les autres crons.
 */
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 30;

export async function GET(req: NextRequest) {
  if (!autoriserCron(req)) {
    return NextResponse.json({ error: "Non autorisé" }, { status: 401 });
  }

  const resume = await lancerDetectionPasse("cron");

  return NextResponse.json({
    ok: true,
    ...resume,
    date: new Date().toISOString(),
  });
}
