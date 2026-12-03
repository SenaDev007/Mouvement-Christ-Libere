/**
 * GET /api/cron/migration-r2-github — ⭐ V4.71 Migration AUTOMATIQUE du
 * stockage du ministère.
 *
 * DEMANDE PASTEUR : « les vidéos qui sont actuellement sur R2, il faut
 * qu'on puisse tout remettre sur GitHub ».
 *
 * À chaque run, ce cron :
 *   1. liste les objets encore présents sur Cloudflare R2 (vidéos, replays
 *      de direct, miniatures) ;
 *   2. les transfère UN PAR UN vers le stockage GitHub du ministère en
 *      STREAMING (mémoire constante — TOUTES les tailles jusqu'au plafond
 *      GitHub Releases de 2 Go par fichier) ;
 *   3. met à jour TOUTES les colonnes de la base qui référençaient l'objet
 *      (Video.videoUrl/thumbnailUrl/hlsUrl, LiveStream.recordingUrl/
 *      thumbnailUrl/videoUrl) ;
 *   4. supprime l'objet R2 transféré (libère le plan gratuit R2).
 *
 * Idempotent : un objet n'est traité qu'une fois (il disparaît du listing
 * R2 après succès) ; un objet qui a échoué est retenté au run suivant.
 * Budget de temps : ~240 s par run — les objets restants passent au run
 * suivant (toutes les 4 heures → une bibliothèque volumineuse migre en
 * quelques heures/jours, sans jamais saturer les fonctions serverless).
 *
 * Sécurité : Authorization Bearer (Vercel Cron) OU X-Cron-Secret (manuel)
 * — même garde que les autres crons (autoriserCron).
 * Planification : vercel.json → toutes les 4 heures (minute 37), UTC.
 * ⚠️ Ne PAS écrire l'expression cron dans ce commentaire : la séquence
 * « astérisque-barre » y fermerait le commentaire de bloc et casserait la
 * compilation (bug V4.71 → V4.74, builds Vercel en échec).
 */

import { NextRequest, NextResponse } from "next/server";
import { autoriserCron } from "@/lib/cron-auth";
import { db } from "@/lib/db";
import { deleteFromR2, isR2Configured, listerClesPrefixeR2 } from "@/lib/r2";
import { transfereR2VersGithub } from "@/lib/r2-github-transfert";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

/** Préfixes R2 migrés : vidéos des modules, replays du direct, miniatures. */
const PREFIXES = ["videos/", "replays/", "thumbnails/"] as const;

/** Budget de temps par run (marge sous maxDuration 300 s). */
const BUDGET_MS = 240_000;

/** Met à jour une colonne donnée d'une table donnée sur toutes les lignes
 * qui référencent encore l'objet R2 (LIKE %clé%). table/colonne sont des
 * constantes du code (jamais une entrée utilisateur) ; les valeurs sont
 * paramétrées. Colonne absente sur ce modèle → ignorée silencieusement. */
async function majColonne(table: string, colonne: string, url: string, part: string): Promise<number> {
  try {
    return await db.$executeRawUnsafe(
      `UPDATE "${table}" SET "${colonne}" = $1 WHERE "${colonne}" LIKE $2`,
      url,
      part
    );
  } catch {
    return 0;
  }
}

function msgErreur(error: unknown): string {
  return error instanceof Error ? error.message.slice(0, 200) : "erreur inconnue";
}

export async function GET(request: NextRequest) {
  if (!autoriserCron(request)) {
    return NextResponse.json({ error: "Non autorisé" }, { status: 401 });
  }

  const debut = Date.now();
  const rapport = {
    debut: new Date().toISOString(),
    transferts: [] as { cle: string; tailleMo: number; url: string; lignesMaj: number }[],
    echecs: [] as { cle: string; erreur: string }[],
    budgetAtteint: false,
    r2Configure: isR2Configured(),
    dureeMs: 0,
  };

  if (!rapport.r2Configure) {
    return NextResponse.json({
      ...rapport,
      message: "R2 non configuré sur ce déploiement — rien à migrer.",
      dureeMs: Date.now() - debut,
    });
  }

  for (const prefixe of PREFIXES) {
    let cles: string[] = [];
    try {
      cles = await listerClesPrefixeR2(prefixe);
    } catch (err) {
      rapport.echecs.push({ cle: prefixe, erreur: `listing: ${msgErreur(err)}` });
      continue;
    }

    for (const cle of cles) {
      if (Date.now() - debut > BUDGET_MS) {
        rapport.budgetAtteint = true;
        break;
      }
      if (!cle || cle.startsWith("storage/tmp/")) continue; // déchets d'upload partiel

      try {
        // ① Transfert STREAMÉ → GitHub Releases (≤ 2 Go, mémoire constante)
        const typeMedia = prefixe === "thumbnails/" ? "images" : "videos";
        const { url, cleR2, taille } = await transfereR2VersGithub(cle, typeMedia);

        // ② Mettre à jour toutes les colonnes qui référencent cet objet
        const part = `%${cle}%`;
        let lignesMaj = 0;
        lignesMaj += await majColonne("Video", "videoUrl", url, part);
        lignesMaj += await majColonne("Video", "thumbnailUrl", url, part);
        lignesMaj += await majColonne("Video", "hlsUrl", url, part);
        lignesMaj += await majColonne("LiveStream", "recordingUrl", url, part);
        lignesMaj += await majColonne("LiveStream", "thumbnailUrl", url, part);
        lignesMaj += await majColonne("LiveStream", "videoUrl", url, part);

        // ③ Supprimer l'objet R2 (succès complet : transfert + maj base)
        await deleteFromR2(cleR2).catch(() => {});

        rapport.transferts.push({
          cle,
          tailleMo: Math.round(taille / 1024 / 1024),
          url,
          lignesMaj,
        });
      } catch (err) {
        // Échec → l'objet reste sur R2, retenté au run suivant
        rapport.echecs.push({ cle, erreur: msgErreur(err) });
      }
    }
    if (rapport.budgetAtteint) break;
  }

  rapport.dureeMs = Date.now() - debut;
  console.log(
    `[migration-r2-github] ${rapport.transferts.length} objet(s) transféré(s) vers GitHub, ` +
      `${rapport.echecs.length} échec(s), budget atteint: ${rapport.budgetAtteint} (${Math.round(rapport.dureeMs / 1000)} s)`
  );
  return NextResponse.json(rapport);
}
