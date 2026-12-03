import { NextRequest } from "next/server";
import { handlerFinaliserUpload } from "@/lib/staff-space/annonces-upload-chunks";

/**
 * ⭐ V4.70 — Module VIDÉO : upload média par MORCEAUX (③ FINISH) — même
 * pipeline que les annonces (V4.59/64) : assemble les tranches, publie via
 * uploadToGithub (Contents ≤ 50 Mo / GitHub RELEASES au-delà, jusqu'à
 * 200 Mo), supprime le dossier temporaire, écrit l'audit, puis le modal
 * persiste l'URL GitHub via POST /api/videos/[id]/upload { videoUrl }.
 *
 *   POST /admin/api/videos/upload/finish   (JSON)
 *         { uploadId, kind, nomOriginal, nbMorceaux, tailleTotale }
 *         → { url, size, storage, kind }
 *
 * SUPER_ADMIN uniquement.
 */
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

const ROLES_ADMIN_VIDEOS = ["SUPER_ADMIN"] as const;

export async function POST(request: NextRequest) {
  return handlerFinaliserUpload(request, ROLES_ADMIN_VIDEOS);
}
