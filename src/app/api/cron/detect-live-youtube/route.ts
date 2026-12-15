import { NextRequest, NextResponse } from "next/server";
import { autoriserCron } from "@/lib/cron-auth";
import { lancerDetectionPasse } from "@/lib/live-youtube-detection";

/**
 * GET /api/cron/detect-live-youtube — ⭐ V4.59/V4.60 DÉTECTION DES LIVES YOUTUBE.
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
 * ⭐ V4.60 — PLANIFICATION : vercel.json → toutes les 4 minutes UNIQUEMENT
 * du mercredi 21h00 GMT au jeudi 04h00 GMT (fenêtre du direct du mercredi
 * 22h GMT). Le déclenchement opportuniste des routes publiques et le cron
 * toutes les minutes ont été SUPPRIMÉS : ils gardaient la base Neon et le
 * backend éveillés 24 h/24. Défense en profondeur : un verrou horaire DUR
 * dans live-youtube-detection.ts retourne {horsFenetre: true} SANS aucun
 * accès base ni YouTube dès que l'horloge sort de la fenêtre — même si un
 * planificateur externe ou un appel manuel touche la route un autre jour.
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

  // Hors fenêtre du mercredi : réponse immédiate, AUCUN coût (base dort).
  if (resume.horsFenetre) {
    return NextResponse.json({
      ok: true,
      horsFenetre: true,
      detail: "Veille live active uniquement le mercredi 21h00 → jeudi 04h00 GMT (direct 22h GMT).",
      date: new Date().toISOString(),
    });
  }

  return NextResponse.json({
    ok: true,
    ...resume,
    date: new Date().toISOString(),
  });
}
