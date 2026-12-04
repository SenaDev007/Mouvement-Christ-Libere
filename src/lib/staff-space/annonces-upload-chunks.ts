/**
 * lib/staff-space/annonces-upload-chunks.ts — ⭐ V4.59
 *
 * ============================================================================
 * POURQUOI
 * ============================================================================
 * Vercel plafonne CHAQUE requête des fonctions serverless à 4,5 Mo (limite
 * plateforme, non configurable). L'upload média « en un seul multipart »
 * (V4.53) envoyait la vidéo entière dans UNE requête : au-delà de 4,5 Mo,
 * Vercel tuait la requête AVANT d'atteindre le handler et renvoyait une
 * page HTML d'erreur → le client, qui attendait du JSON, affichait
 * « Réponse illisible du serveur — réessayez ».
 *
 * SOLUTION : ENVOI PAR MORCEAUX
 *   1. POST …/upload/init    — le serveur valide kind/taille et ouvre une
 *      session d'upload (dossier temporaire storage/tmp/<uploadId>/).
 *   2. POST …/upload/chunk   — le navigateur découpe le fichier en tranches
 *      de 3 Mo (< 4,5 Mo) et les envoie UNE PAR UNE ; chaque tranche est
 *      écrite dans le dépôt GitHub (Contents API).
 *   3. POST …/upload/finish  — le serveur télécharge les tranches, les
 *      concatène, vérifie la taille, publie le fichier final :
 *      ⭐ V4.64 — VIDÉOS → GitHub RELEASES (upload binaire direct, 2 Go
 *      par fichier) ; IMAGES (≤ 15 Mo) → Contents API. Avant V4.64, les
 *      vidéos ≤ 60 Mo partaient en Contents et GitHub les REFUSAIT
 *      (422 « Sorry, the file is too large » — plafond pratique de
 *      l'API Contents ≈ 50 Mo, bien sous les 100 Mo documentés).
 *      Puis suppression du dossier temporaire.
 *
 * Plafonds honnêtes (mémoire d'une fonction serverless) :
 *   - vidéo : 400 Mo (≈ 134 tranches de 3 Mo — ⭐ V4.77 assemblage disque)
 *   - image de couverture : 15 Mo (inchangé)
 * Au-delà, message explicite demandé à l'utilisateur.
 * ============================================================================
 */

import { NextRequest, NextResponse } from "next/server";
import { createReadStream } from "node:fs";
import { open, readFile, unlink } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Readable } from "node:stream";
import { db } from "@/lib/db";
import { exigerSession } from "@/lib/staff-space/session";
import {
  deleteFromGithub,
  isGithubStorageConfigured,
  uploadToGithub,
  uploadToGithubRelease,
  uploadToGithubReleaseStream,
  type MediaType,
} from "@/lib/github-storage";

/* ── Plafonds ─────────────────────────────────────────────────────────── */

/** Tranche maximale acceptée : 3,9 Mo (marge sous le plafond Vercel 4,5 Mo). */
export const MORCEAU_MAX = 4 * 1024 * 1024;
/** Tranche recommandée au client : 3 Mo. */
export const MORCEAU_RECOMMANDE = 3 * 1024 * 1024;
/** Nombre de tranches maximal (200 × 3 Mo ≈ 600 Mo théorique). */
export const NB_MORCEAUX_MAX = 200;
/** Vidéo : 400 Mo via morceaux (⭐ V4.77 — assemblage SUR DISQUE, mémoire
 * constante : chaque tranche est appendue dans un fichier temporaire puis
 * le fichier final est STREAMÉ vers GitHub Releases). Le plafond vient du
 * disque éphémère de la fonction (~500 Mo, marge prise), PAS de GitHub
 * (2 Go/fichier). Au-delà de 400 Mo : relais R2 du studio du live
 * (transfert streamé R2 → GitHub Releases, jusqu'à 2 Go). */
export const TAILLE_MAX_VIDEO_MORCEAUX = 400 * 1024 * 1024;
/** Image de couverture : 15 Mo (inchangé). */
export const TAILLE_MAX_IMAGE = 15 * 1024 * 1024;

const EXTENSIONS_IMAGE = new Set(["jpg", "jpeg", "png", "webp", "gif"]);
const EXTENSIONS_VIDEO = new Set(["mp4", "webm", "mov", "m4v", "mkv", "avi"]);

/** uploadId : userId + date + aléatoire, uniquement [a-z0-9-] (sécurité chemin). */
const UPLOAD_ID_RE = /^[a-zA-Z0-9-]{8,80}$/;
const NB_MORCEAUX_RE = /^\d{1,3}$/;

/* ── Helpers ──────────────────────────────────────────────────────────── */

function dossierDe(uploadId: string): string {
  return `storage/tmp/${uploadId}`;
}

function cheminMorceau(uploadId: string, index: number): string {
  return `${dossierDe(uploadId)}/part-${String(index).padStart(6, "0")}`;
}

type Kind = "image" | "video";

function typeMedia(kind: Kind): MediaType {
  return kind === "image" ? "images" : "videos";
}

function messageErreur(error: unknown): string {
  return error instanceof Error ? error.message : "Erreur d'envoi vers le stockage GitHub";
}

function prefixeAudit(roles: readonly string[]): string {
  return roles.includes("SECRETARY") ? "[secretariat]" : "[admin]";
}

async function repondreAudit(
  session: { userId: string },
  kind: Kind,
  taille: number,
  storage: string,
  roles: readonly string[]
): Promise<void> {
  try {
    await db.auditLog.create({
      data: {
        action: "ANNONCE_MEDIA_UPLOAD",
        userId: session.userId,
        metadata: {
          kind,
          taille,
          storage,
          mode: "chunks",
          source: roles.includes("SECRETARY") ? "secretariat" : "back-office",
        } as never,
      },
    });
  } catch {
    // Audit best-effort — ne bloque jamais l'upload.
  }
}

/* ── ① INIT ───────────────────────────────────────────────────────────── */

/**
 * Ouvre une session d'upload par morceaux.
 * Body JSON : { kind, tailleTotale, nbMorceaux, nomOriginal }
 * → { uploadId, morceauOctets, nbMorceaux }
 */
export async function handlerInitUploadMorceaux(
  request: NextRequest,
  rolesAutorises: readonly string[]
): Promise<NextResponse> {
  const garde = exigerSession(request, rolesAutorises);
  if ("reponse" in garde) return garde.reponse;

  if (!isGithubStorageConfigured()) {
    return NextResponse.json(
      { error: "Le stockage GitHub n'est pas configuré sur le serveur (GITHUB_STORAGE_TOKEN)." },
      { status: 503 }
    );
  }

  const body = (await request.json().catch(() => null)) as
    | { kind?: string; tailleTotale?: number; nbMorceaux?: number; nomOriginal?: string }
    | null;
  if (!body) {
    return NextResponse.json({ error: "Corps JSON invalide." }, { status: 400 });
  }

  const kind = String(body.kind || "").toLowerCase();
  if (kind !== "image" && kind !== "video") {
    return NextResponse.json({ error: "kind doit valoir « image » ou « video »" }, { status: 400 });
  }

  const tailleTotale = Number(body.tailleTotale);
  if (!Number.isFinite(tailleTotale) || tailleTotale <= 0) {
    return NextResponse.json({ error: "tailleTotale invalide." }, { status: 400 });
  }
  const plafond = kind === "image" ? TAILLE_MAX_IMAGE : TAILLE_MAX_VIDEO_MORCEAUX;
  if (tailleTotale > plafond) {
    const plafondMo = Math.round(plafond / 1024 / 1024);
    return NextResponse.json(
      {
        error:
          kind === "image"
            ? `Image trop volumineuse — ${plafondMo} Mo maximum pour la couverture.`
            : `Vidéo trop volumineuse — ${plafondMo} Mo maximum via l'envoi par morceaux.`,
      },
      { status: 413 }
    );
  }

  const nbMorceaux = Number(body.nbMorceaux);
  if (!Number.isInteger(nbMorceaux) || nbMorceaux < 1 || nbMorceaux > NB_MORCEAUX_MAX) {
    return NextResponse.json(
      { error: `nbMorceaux doit être entre 1 et ${NB_MORCEAUX_MAX}.` },
      { status: 400 }
    );
  }

  const uploadId = `${garde.session.userId}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
    .replace(/[^a-zA-Z0-9-]/g, "-")
    .slice(0, 80);

  return NextResponse.json({
    uploadId,
    dossier: dossierDe(uploadId),
    morceauOctets: MORCEAU_RECOMMANDE,
    nbMorceaux,
  });
}

/* ── ② CHUNK ──────────────────────────────────────────────────────────── */

/**
 * Reçoit UNE tranche et l'écrit dans le dépôt GitHub (Contents API).
 * multipart/form-data : { uploadId, index, morceau: File }
 * → { ok: true, index, recu: octets }
 */
export async function handlerMorceauUpload(
  request: NextRequest,
  rolesAutorises: readonly string[]
): Promise<NextResponse> {
  const garde = exigerSession(request, rolesAutorises);
  if ("reponse" in garde) return garde.reponse;

  const form = await request.formData().catch(() => null);
  if (!form) {
    return NextResponse.json({ error: "multipart/form-data requis" }, { status: 400 });
  }

  const uploadId = String(form.get("uploadId") || "");
  if (!UPLOAD_ID_RE.test(uploadId)) {
    return NextResponse.json({ error: "uploadId invalide." }, { status: 400 });
  }

  const indexBrut = String(form.get("index") || "");
  if (!NB_MORCEAUX_RE.test(indexBrut)) {
    return NextResponse.json({ error: "index invalide." }, { status: 400 });
  }
  const index = Number(indexBrut);
  if (index >= NB_MORCEAUX_MAX) {
    return NextResponse.json(
      { error: `index trop grand — ${NB_MORCEAUX_MAX} morceaux maximum.` },
      { status: 400 }
    );
  }

  const morceau = form.get("morceau");
  if (!(morceau instanceof File)) {
    return NextResponse.json({ error: "morceau manquant." }, { status: 400 });
  }
  const buffer = Buffer.from(await morceau.arrayBuffer());
  if (buffer.length === 0) {
    return NextResponse.json({ error: "Morceau vide." }, { status: 400 });
  }
  if (buffer.length > MORCEAU_MAX) {
    return NextResponse.json(
      { error: "Morceau trop volumineux — découpez en tranches de 3 Mo." },
      { status: 413 }
    );
  }

  try {
    const sha = await shaExistant(cheminMorceau(uploadId, index));
    const ok = await ecrireFichierGithub(cheminMorceau(uploadId, index), buffer, sha);
    return NextResponse.json({ ok, index, recu: buffer.length });
  } catch (error) {
    console.error(`${prefixeAudit(rolesAutorises)} UPLOAD CHUNK ${uploadId}/${index} erreur:`, error);
    return NextResponse.json(
      { error: `Enregistrement du morceau ${index} impossible : ${messageErreur(error)}` },
      { status: 502 }
    );
  }
}

/* ── ③ FINISH ─────────────────────────────────────────────────────────── */

/**
 * Assemble les tranches, publie le fichier final (VIDÉO → GitHub Releases
 * en binaire direct ; IMAGE ≤ 15 Mo → Contents API) puis supprime le
 * temporaire.
 * multipart/form-data ou JSON : { uploadId, kind, nomOriginal, nbMorceaux, tailleTotale }
 * → { url, size, storage, kind } (même forme que l'upload unique)
 */
export async function handlerFinaliserUpload(
  request: NextRequest,
  rolesAutorises: readonly string[]
): Promise<NextResponse> {
  const garde = exigerSession(request, rolesAutorises);
  if ("reponse" in garde) return garde.reponse;

  const donnees = await (async (): Promise<Record<string, string> | null> => {
    const type = request.headers.get("content-type") || "";
    if (type.includes("multipart/form-data")) {
      const form = await request.formData().catch(() => null);
      if (!form) return null;
      return Object.fromEntries(
        [...form.entries()].map(([k, v]) => [k, typeof v === "string" ? v : ""])
      );
    }
    return (await request.json().catch(() => null)) as Record<string, string> | null;
  })();

  if (!donnees) {
    return NextResponse.json({ error: "Corps de finalisation illisible." }, { status: 400 });
  }

  const uploadId = String(donnees.uploadId || "");
  if (!UPLOAD_ID_RE.test(uploadId)) {
    return NextResponse.json({ error: "uploadId invalide." }, { status: 400 });
  }

  const kind = String(donnees.kind || "").toLowerCase() as Kind;
  if (kind !== "image" && kind !== "video") {
    return NextResponse.json({ error: "kind doit valoir « image » ou « video »" }, { status: 400 });
  }

  const nbMorceaux = Number(donnees.nbMorceaux);
  const tailleTotale = Number(donnees.tailleTotale);
  if (!Number.isInteger(nbMorceaux) || nbMorceaux < 1 || nbMorceaux > NB_MORCEAUX_MAX) {
    return NextResponse.json({ error: "nbMorceaux invalide." }, { status: 400 });
  }
  const plafond = kind === "image" ? TAILLE_MAX_IMAGE : TAILLE_MAX_VIDEO_MORCEAUX;
  if (!Number.isFinite(tailleTotale) || tailleTotale <= 0 || tailleTotale > plafond) {
    return NextResponse.json(
      { error: `tailleTotale invalide (plafond : ${Math.round(plafond / 1024 / 1024)} Mo).` },
      { status: 413 }
    );
  }

  const nomOriginal = String(donnees.nomOriginal || "").slice(0, 120);

  // Extension depuis le nom d'origine — même whitelist que l'upload unique.
  const extBrute = (nomOriginal.split(".").pop() || "").toLowerCase().replace(/[^a-z0-9]/g, "").slice(0, 5);
  const ext = kind === "image"
    ? (EXTENSIONS_IMAGE.has(extBrute) ? extBrute : "jpg")
    : (EXTENSIONS_VIDEO.has(extBrute) ? extBrute : "mp4");

  try {
    // ① Assemblage SUR DISQUE (⭐ V4.77 — mémoire constante) : chaque
    // tranche (≤ 3 Mo) est téléchargée puis APPENDUE dans un fichier
    // temporaire — plus aucun Buffer.concat géant : le plafond passe de
    // 200 Mo (mémoire de la fonction) à 400 Mo (disque éphémère prudent)
    // et le fichier final est STREAMÉ vers GitHub Releases sans jamais
    // être rechargé en mémoire.
    const cheminTemp = join(tmpdir(), `assemblage-${uploadId}-${Date.now()}.bin`);
    let total = 0;
    try {
      const handle = await open(cheminTemp, "w");
      try {
        // Téléchargement PAR LOTS DE 4 (2× plus rapide qu'en séquentiel —
        // le finish doit tenir dans le budget serveur), puis écriture
        // DANS L'ORDRE des indices : l'append est séquentiel.
        const LOT_TELECHARGEMENT = 4;
        for (let depart = 0; depart < nbMorceaux; depart += LOT_TELECHARGEMENT) {
          const indices = Array.from(
            { length: Math.min(LOT_TELECHARGEMENT, nbMorceaux - depart) },
            (_, i) => depart + i
          );
          const lot = await Promise.all(
            indices.map(async (index) => ({ index, tampon: await telechargerMorceau(uploadId, index) }))
          );
          lot.sort((a, b) => a.index - b.index);
          for (const { tampon } of lot) {
            await handle.appendFile(tampon);
            total += tampon.length;
          }
        }
      } finally {
        await handle.close();
      }
      if (total !== tailleTotale) {
        throw new Error(
          `Transfert incomplet : ${total} octets reçus sur ${tailleTotale} attendus — réessayez.`
        );
      }

      // ② Publier le fichier final — les VIDÉOS partent SYSTÉMATIQUEMENT
      // en GitHub RELEASES (⭐ V4.77 : STREAMÉE depuis le disque via
      // uploadToGithubReleaseStream — mémoire constante ; l'API Contents
      // refuse en pratique les fichiers de ~50 Mo et plus, et le base64
      // +33 % rend la voie Contents risquée pour toute vidéo). Les IMAGES
      // (≤ 15 Mo) restent en Contents (URL raw stable).
      const nomFichier = `publication-${kind === "image" ? "cover" : "video"}-${Date.now()}.${ext}`;
      const resultat =
        kind === "video"
          ? await uploadToGithubReleaseStream(
              Readable.toWeb(
                createReadStream(cheminTemp)
              ) as unknown as ReadableStream<Uint8Array>,
              total,
              typeMedia(kind),
              "annonces",
              nomFichier
            )
          : await uploadToGithub(
              await readFile(cheminTemp),
              typeMedia(kind),
              "annonces",
              nomFichier
            );

      // ③ Nettoyer le dossier temporaire GitHub (best-effort, par lots de 10).
      await nettoyerMorceaux(uploadId, nbMorceaux);

      await repondreAudit(garde.session, kind, total, resultat.storage, rolesAutorises);

      return NextResponse.json({
        url: resultat.url,
        size: resultat.size,
        storage: resultat.storage,
        kind,
      });
    } finally {
      // ⭐ V4.77 — le fichier temporaire est supprimé, succès comme échec.
      await unlink(cheminTemp).catch(() => {});
    }
  } catch (error) {
    console.error(`${prefixeAudit(rolesAutorises)} UPLOAD FINISH ${uploadId} erreur:`, error);
    // ⭐ V4.64 — nettoyer les morceaux orphelins (best-effort) : après un
    // échec d'assemblage/publication, le client repart d'un NOUVEAU init
    // (nouvel uploadId) — les parts restées dans storage/tmp pollueraient
    // le dépôt GitHub sans cela.
    await nettoyerMorceaux(uploadId, nbMorceaux).catch(() => {});
    return NextResponse.json({ error: messageErreur(error) }, { status: 500 });
  }
}

/* ── Écriture / téléchargement / nettoyage des tranches ───────────────── */

const GITHUB_API = "https://api.github.com";

function configGithub(): { token: string; owner: string; repo: string; branch: string } | null {
  const token = process.env.GITHUB_STORAGE_TOKEN;
  if (!token) return null;
  return {
    token,
    owner: process.env.GITHUB_STORAGE_OWNER || "SenaDev007",
    repo: process.env.GITHUB_STORAGE_REPO || "Mouvement-Christ-Libere",
    branch: process.env.GITHUB_STORAGE_BRANCH || "main",
  };
}

function entetesGithub(): Record<string, string> {
  const config = configGithub();
  return {
    Authorization: `Bearer ${config?.token || ""}`,
    Accept: "application/vnd.github+json",
    "Content-Type": "application/json",
  };
}

/** SHA du fichier s'il existe déjà (permet de ré-envoyer un morceau après un échec réseau). */
async function shaExistant(chemin: string): Promise<string | undefined> {
  const config = configGithub();
  if (!config) throw new Error("GITHUB_STORAGE_TOKEN n'est pas configuré.");
  try {
    const url = `${GITHUB_API}/repos/${config.owner}/${config.repo}/contents/${encodeURIComponent(chemin)}?ref=${encodeURIComponent(config.branch)}`;
    const reponse = await fetch(url, { headers: entetesGithub() });
    if (!reponse.ok) return undefined;
    const donnees = (await reponse.json()) as { sha?: string };
    return donnees.sha;
  } catch {
    return undefined;
  }
}

/** PUT Contents API vers un chemin EXACT (sans génération de date) — retourne true. */
async function ecrireFichierGithub(chemin: string, buffer: Buffer, sha?: string): Promise<boolean> {
  const config = configGithub();
  if (!config) throw new Error("GITHUB_STORAGE_TOKEN n'est pas configuré.");

  const url = `${GITHUB_API}/repos/${config.owner}/${config.repo}/contents/${encodeURIComponent(chemin)}`;
  const corps: Record<string, unknown> = {
    message: `upload tmp: ${chemin}`,
    content: buffer.toString("base64"),
    branch: config.branch,
  };
  if (sha) corps.sha = sha;

  const reponse = await fetch(url, {
    method: "PUT",
    headers: entetesGithub(),
    body: JSON.stringify(corps),
  });
  if (!reponse.ok) {
    const erreur = await reponse.text().catch(() => "");
    throw new Error(`GitHub PUT échec (HTTP ${reponse.status}) : ${erreur.slice(0, 200)}`);
  }
  return true;
}

async function telechargerMorceau(uploadId: string, index: number): Promise<Buffer> {
  const config = configGithub();
  if (!config) throw new Error("GITHUB_STORAGE_TOKEN n'est pas configuré.");

  const chemin = cheminMorceau(uploadId, index);
  const url = `${GITHUB_API}/repos/${config.owner}/${config.repo}/contents/${encodeURIComponent(chemin)}?ref=${encodeURIComponent(config.branch)}`;
  const reponse = await fetch(url, {
    headers: {
      Authorization: `Bearer ${config?.token || ""}`,
      Accept: "application/vnd.github.raw",
    },
  });
  if (!reponse.ok) {
    throw new Error(
      `Morceau ${index} introuvable côté serveur (HTTP ${reponse.status}) — relancez l'envoi.`
    );
  }
  const tampon = Buffer.from(await reponse.arrayBuffer());
  if (tampon.length === 0) {
    throw new Error(`Morceau ${index} vide côté serveur — relancez l'envoi.`);
  }
  return tampon;
}

async function nettoyerMorceaux(uploadId: string, nbMorceaux: number): Promise<void> {
  for (let depart = 0; depart < nbMorceaux; depart += 10) {
    const lot = Array.from({ length: Math.min(10, nbMorceaux - depart) }, (_, i) => depart + i);
    await Promise.allSettled(
      lot.map((index) => deleteFromGithub(cheminMorceau(uploadId, index)))
    );
  }
}
