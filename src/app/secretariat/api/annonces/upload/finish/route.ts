import { NextRequest } from "next/server";
import { handlerFinaliserUpload } from "@/lib/staff-space/annonces-upload-chunks";
import { ROLES_SECRETARIAT } from "@/lib/staff-space/session";

/**
 * ⭐ V4.59 — Upload média par MORCEAUX (③ FINISH) — espace SECRÉTARIAT.
 *
 *   POST /secretariat/api/annonces/upload/finish   (JSON ou multipart)
 *         { uploadId, kind, nomOriginal, nbMorceaux, tailleTotale }
 *         → { url, size, storage, kind }
 */
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

export async function POST(request: NextRequest) {
  return handlerFinaliserUpload(request, ROLES_SECRETARIAT);
}
