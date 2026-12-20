import { NextRequest, NextResponse } from "next/server";
import { after } from "next/server";
import { autoriserCron } from "@/lib/cron-auth";
import { db } from "@/lib/db";
import { annoncerLiveProgramme } from "@/lib/live-announcement-relay";

/**
 * GET /api/cron/programmer-live-hebdo — ⭐ V4.57 LIVE RÉCURRENT DU MERCREDI.
 *
 * Demande du pasteur : « Tous les mercredis à 22h GMT, il y a un live et je
 * voudrais que la plateforme reconnaisse cela et que cela soit autoprogrammé
 * à moins qu'on vienne annuler le live. Il faut que le système soit mis en
 * place de telle sorte que la date change, s'auto-change. Chaque mercredi,
 * il y a un live. Il faut que ça soit automatique et dynamique avec de
 * vraies dates. » — et : « Tu peux utiliser la même image que j'ai mis pour
 * le live qui est actuellement la même image de miniature. »
 *
 * MÉCANIQUE (idempotente, dates réelles en GMT/UTC) :
 *   1. calculer le PROCHAIN mercredi 22:00:00 UTC (aujourd'hui inclus si
 *      nous sommes mercredi avant 22h) ;
 *   2. si un LiveStream existe DÉJÀ sur ce créneau (±20 min, quel que soit
 *      son statut) → NE RIEN créer. Une ANNULATION (statut CANCELLED)
 *      reste donc respectée à jamais — supprimer le live le recréerait au
 *      passage suivant : pour annuler, utilisez « Annuler », pas « Supprimer » ;
 *   3. sinon, créer le live à partir du MODÈLE : le dernier live du
 *      mercredi 22h existant (titre, description, serviteur, miniature —
 *      la même image de miniature —, rubrique et drapeaux de diffusion).
 *      Aucun modèle de mercredi ? → le dernier live tout court. Aucun
 *      live du tout ? → rien (première utilisation) ;
 *   4. annoncer le live programmé dans Yeshua Connect (même mécanique que
 *      la programmation manuelle).
 *
 * Sécurité : autoriserCron (Bearer Vercel Cron ou X-Cron-Secret) — même
 * garde que les autres crons. Planification : vercel.json → quotidien
 * 10:43 UTC (V4.68 — audit sommeil : regroupé dans la fenêtre diurne des
 * crons ; anciennement 05:37) (le live du mercredi suivant est ainsi créé 6 jours à
 * l'avance ; le créneau déjà couvert → no-op idempotent).
 */
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 30;

/** Fenêtre de tolérance autour du créneau exact (±20 min). */
const FENETRE_MS = 20 * 60 * 1000;

/**
 * Prochain mercredi 22:00:00.000 UTC strictement après `ref` — sauf si
 * `ref` est un mercredi AVANT 22h : dans ce cas c'est aujourd'hui même.
 */
function prochainCreneauMercredi22hUTC(ref: Date = new Date()): Date {
  const d = new Date(ref);
  d.setUTCHours(22, 0, 0, 0);
  const jour = d.getUTCDay(); // 0 = dimanche … 3 = mercredi
  let delta = (3 - jour + 7) % 7;
  if (delta === 0 && d.getTime() <= ref.getTime()) {
    delta = 7; // mercredi déjà passé 22h → semaine suivante
  }
  d.setUTCDate(d.getUTCDate() + delta);
  return d;
}

/** Est-ce que cette date tombe sur un créneau « mercredi 22h UTC » ? */
function estCreneauMercredi22hUTC(d: Date): boolean {
  return d.getUTCDay() === 3 && d.getUTCHours() === 22 && d.getUTCMinutes() === 0;
}

export async function GET(req: NextRequest) {
  if (!autoriserCron(req)) {
    return NextResponse.json({ error: "Non autorisé" }, { status: 401 });
  }

  try {
    const creneau = prochainCreneauMercredi22hUTC();
    const creneauMs = creneau.getTime();

    // ─── 1. Le créneau est-il déjà couvert (quel que soit le statut) ? ───
    const existant = await db.liveStream.findFirst({
      where: {
        scheduledAt: {
          gte: new Date(creneauMs - FENETRE_MS),
          lte: new Date(creneauMs + FENETRE_MS),
        },
      },
      select: { id: true, title: true, status: true, scheduledAt: true },
      orderBy: { scheduledAt: "desc" },
    });
    if (existant) {
      console.log(
        `[cron/programmer-live-hebdo] Créneau ${creneau.toISOString()} déjà couvert par « ${existant.title} » (${existant.status}) — aucun nouveau live`
      );
      return NextResponse.json({
        ok: true,
        created: false,
        creneau: creneau.toISOString(),
        reason: `créneau déjà couvert par « ${existant.title} » (${existant.status})`,
      });
    }

    // ─── 2. Trouver le MODÈLE : dernier live du mercredi 22h (n'importe quel
    // statut) ; sinon le dernier live tout court ; sinon rien.
    const livesRecents = await db.liveStream.findMany({
      orderBy: { scheduledAt: "desc" },
      take: 60,
    });
    const modeleMercredi = livesRecents.find(
      (l) => l.scheduledAt && estCreneauMercredi22hUTC(l.scheduledAt)
    );
    const modele = modeleMercredi || livesRecents[0] || null;

    if (!modele) {
      console.log("[cron/programmer-live-hebdo] Aucun live existant pour servir de modèle — première utilisation : programmez le premier live du mercredi manuellement");
      return NextResponse.json({
        ok: true,
        created: false,
        creneau: creneau.toISOString(),
        reason: "aucun live modèle dans la base — programmez le premier manuellement",
      });
    }

    // ─── 3. Créer le live du mercredi sur le créneau calculé ───
    const cree = await db.liveStream.create({
      data: {
        title: modele.title,
        description: modele.description,
        scheduledAt: creneau,
        status: "SCHEDULED",
        servantId: modele.servantId,
        // ⭐ MÊME IMAGE : la miniature du live modèle est reprise telle
        // quelle (demande explicite du pasteur).
        thumbnailUrl: modele.thumbnailUrl,
        category: modele.category || null,
        streamToYoutube: modele.streamToYoutube,
        streamToFacebook: modele.streamToFacebook,
        streamToTiktok: modele.streamToTiktok,
        streamToInstagram: modele.streamToInstagram,
        multistreamEnabled: modele.multistreamEnabled,
      },
    });

    console.log(
      `[cron/programmer-live-hebdo] Live du mercredi créé pour ${creneau.toISOString()} — « ${cree.title} » (modèle : ${modeleMercredi ? "dernier live du mercredi" : "dernier live"}, id ${modele.id})`
    );

    // ─── 4. Annoncer dans Yeshua Connect (même mécanique que le manuel) ───
    const liveCree = cree as unknown as {
      id: string; title: string; description?: string | null;
      scheduledAt: Date; servantId: string; thumbnailUrl?: string | null;
    };
    if (liveCree.servantId) {
      after(async () => {
        try {
          const servant = await db.servant.findUnique({
            where: { id: liveCree.servantId },
            select: { shortName: true },
          });
          await annoncerLiveProgramme({
            liveId: liveCree.id,
            titre: liveCree.title || "Live",
            description: liveCree.description ?? null,
            scheduledAt: new Date(liveCree.scheduledAt),
            servantNom: servant?.shortName || "Serviteur de Dieu",
            thumbnailUrl: liveCree.thumbnailUrl ?? null,
          });
        } catch (e) {
          console.warn(
            "[cron/programmer-live-hebdo] Annonce Yeshua Connect impossible :",
            e instanceof Error ? e.message : e
          );
        }
      });
    }

    return NextResponse.json({
      ok: true,
      created: true,
      creneau: creneau.toISOString(),
      liveId: cree.id,
      titre: cree.title,
      modele: modeleMercredi ? "mercredi-22h" : "dernier-live",
    });
  } catch (error) {
    console.error("[cron/programmer-live-hebdo] Erreur :", error);
    return NextResponse.json(
      { ok: false, error: error instanceof Error ? error.message : "Erreur" },
      { status: 500 }
    );
  }
}
