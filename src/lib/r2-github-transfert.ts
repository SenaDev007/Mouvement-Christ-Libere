/**
 * lib/r2-github-transfert.ts — ⭐ V4.71
 *
 * ============================================================================
 * TRANSFERT STREAMÉ : Cloudflare R2 → GitHub RELEASES du ministère
 * ============================================================================
 * Mémoire CONSTANTE (~quelques Mo) : l'objet R2 est lu en flux
 * (GetObjectCommand → ReadableStream) et transmis tel quel à l'API GitHub
 * (fetch duplex:"half"). Fonctionne pour TOUTES les tailles jusqu'au
 * plafond GitHub Releases de 2 Go par fichier.
 *
 * POURQUOI : l'ancien transfert arrière-plan (V4.44) chargeait le fichier
 * COMPLET en mémoire (Buffer.concat) — sur les replays lourds la fonction
 * serverless mourait (OOM) et les fichiers restaient sur R2 sans jamais
 * rejoindre GitHub. Ici : clé robuste (hôtes configurés + fallback
 * générique sur le chemin de l'URL), taille exacte via HEAD, flux direct,
 * aucune limite mémoire.
 *
 * Utilisé par :
 *   - /api/videos/[id]/upload (after) — vidéos > 200 Mo (relais R2)
 *   - /api/live/[id]/recording (after) — replays du direct > 200 Mo
 *   - /api/cron/migration-r2-github — migration automatique de TOUT ce
 *     qui traîne encore sur R2 (vidéos, replays, miniatures).
 */

import { extraireCleR2, getClient } from "@/lib/r2";
import { HeadObjectCommand, GetObjectCommand } from "@aws-sdk/client-s3";
import { Readable } from "stream";
import { uploadToGithubReleaseStream, type MediaType } from "@/lib/github-storage";

/** Clé R2 depuis une URL : les hôtes configurés d'abord (extraireCleR2),
 * puis fallback GÉNÉRIQUE : domaine custom / *.r2.dev → le chemin décodé
 * de l'URL est la clé. Ne réussit jamais sur un site tiers (garde). */
function cleDepuisUrl(url: string): string {
  const cleOfficielle = extraireCleR2(url);
  if (cleOfficielle) return cleOfficielle;
  const u = new URL(url);
  const chemin = decodeURIComponent(u.pathname.replace(/^\/+/, ""));
  if (!chemin || chemin.includes("..") || !chemin.includes("/")) {
    throw new Error(`URL de stockage non reconnue (aucune clé déductible) : ${url}`);
  }
  return chemin;
}

/** La cible est-elle une URL (http…) ou déjà une clé R2 directe ? */
function cleDepuisCible(cible: string): string {
  if (/^https?:\/\//i.test(cible)) return cleDepuisUrl(cible);
  return cible.replace(/^\/+/, "");
}

export interface ResultatTransfertR2 {
  url: string;   // URL GitHub Releases publique du fichier transféré
  cleR2: string; // clé de l'objet transféré (pour deleteFromR2)
  taille: number; // octets transférés
}

/**
 * Transfère un objet R2 (URL publique OU clé directe) vers GitHub Releases
 * en STREAMING. Ne supprime PAS l'objet R2 (l'appelant décide, après avoir
 * mis à jour la base). Ne charge jamais le fichier entier en mémoire.
 */
export async function transfereR2VersGithub(
  cible: string,
  type: MediaType = "videos",
  nomFichier?: string
): Promise<ResultatTransfertR2> {
  const cle = cleDepuisCible(cible);
  const bucket = process.env.R2_BUCKET_NAME;
  if (!bucket) throw new Error("R2_BUCKET_NAME n'est pas configuré.");
  const client = getClient();

  // ① Taille exacte (exigée par GitHub pour Content-Length)
  const head = await client.send(new HeadObjectCommand({ Bucket: bucket, Key: cle }));
  const taille = head.ContentLength ?? 0;
  if (taille <= 0) throw new Error(`Objet R2 vide ou introuvable : ${cle}`);
  if (taille > 2 * 1024 * 1024 * 1024) {
    throw new Error(
      `Objet R2 de ${(taille / 1024 / 1024 / 1024).toFixed(2)} Go : au-delà du plafond GitHub Releases de 2 Go : ${cle}`
    );
  }

  // ② Flux de lecture S3 → ReadableStream web (sans copie mémoire)
  const reponse = await client.send(new GetObjectCommand({ Bucket: bucket, Key: cle }));
  if (!reponse.Body) throw new Error(`Corps R2 vide : ${cle}`);
  const fluxWeb = Readable.toWeb(reponse.Body as Readable) as ReadableStream<Uint8Array>;

  // ③ Publication en GitHub Releases, en streaming
  const nom = nomFichier || cle.split("/").pop() || `fichier-${Date.now()}`;
  const resultat = await uploadToGithubReleaseStream(fluxWeb, taille, type, nom);

  console.log(
    `[r2-github] Transfert streamé OK : ${cle} → GitHub Releases (${(taille / 1024 / 1024).toFixed(1)} Mo)`
  );

  return { url: resultat.url, cleR2: cle, taille };
}
