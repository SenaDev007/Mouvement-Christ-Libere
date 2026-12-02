import { NextRequest } from "next/server";
import { handlerFinaliserUpload } from "@/lib/staff-space/annonces-upload-chunks";

/**
 * ⭐ V4.59 — Upload média par MORCEAUX (③ FINISH).
 *
 *   POST /admin/api/annonces/upload/finish   (JSON ou multipart)
 *         { uploadId, kind, nomOriginal, nbMorceaux, tailleTotale }
 *         → { url, size, storage, kind }
 *
 * Assemble les tranches (téléchargement → concaténation → vérification de
 * la taille totale), publie via uploadToGithub (Contents ≤ 75 Mo / Releases
 * au-delà), supprime le dossier temporaire, écrit l'audit.
 * SUPER_ADMIN uniquement.
 */
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

const ROLES_ADMIN_ANNONCES = ["SUPER_ADMIN"] as const;

export async function POST(request: NextRequest) {
  return handlerFinaliserUpload(request, ROLES_ADMIN_ANNONCES);
}
