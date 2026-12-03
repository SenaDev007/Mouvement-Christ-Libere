import { NextRequest } from "next/server";
import { handlerMorceauUpload } from "@/lib/staff-space/annonces-upload-chunks";

/**
 * ⭐ V4.70 — Module VIDÉO : upload média par MORCEAUX (② CHUNK) — même
 * pipeline que les annonces (V4.59/64).
 *
 *   POST /admin/api/videos/upload/chunk   (multipart/form-data)
 *         { uploadId, index, morceau: File }  (tranche ≤ 3,9 Mo)
 *         → { ok: true, index, recu }
 *
 * Chaque appel écrit une tranche dans storage/tmp/<uploadId>/ (GitHub).
 * SUPER_ADMIN uniquement.
 */
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

const ROLES_ADMIN_VIDEOS = ["SUPER_ADMIN"] as const;

export async function POST(request: NextRequest) {
  return handlerMorceauUpload(request, ROLES_ADMIN_VIDEOS);
}
