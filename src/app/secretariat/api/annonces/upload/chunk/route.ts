import { NextRequest } from "next/server";
import { handlerMorceauUpload } from "@/lib/staff-space/annonces-upload-chunks";
import { ROLES_SECRETARIAT } from "@/lib/staff-space/session";

/**
 * ⭐ V4.59 — Upload média par MORCEAUX (② CHUNK) — espace SECRÉTARIAT.
 *
 *   POST /secretariat/api/annonces/upload/chunk   (multipart/form-data)
 *         { uploadId, index, morceau: File }
 *         → { ok: true, index, recu }
 */
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

export async function POST(request: NextRequest) {
  return handlerMorceauUpload(request, ROLES_SECRETARIAT);
}
