import { NextRequest } from "next/server";
import { handlerInitUploadMorceaux } from "@/lib/staff-space/annonces-upload-chunks";
import { ROLES_SECRETARIAT } from "@/lib/staff-space/session";

/**
 * ⭐ V4.59 — Upload média par MORCEAUX (① INIT) — espace SECRÉTARIAT.
 *
 *   POST /secretariat/api/annonces/upload/init   (JSON)
 *         { kind, tailleTotale, nbMorceaux, nomOriginal }
 *         → { uploadId, dossier, morceauOctets, nbMorceaux }
 */
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

export async function POST(request: NextRequest) {
  return handlerInitUploadMorceaux(request, ROLES_SECRETARIAT);
}
