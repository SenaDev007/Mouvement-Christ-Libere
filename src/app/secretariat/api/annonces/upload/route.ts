import { NextRequest } from "next/server";
import { ROLES_SECRETARIAT } from "@/lib/staff-space/session";
import { handlerUploadMediaAnnonce } from "@/lib/staff-space/annonces-api";

/**
 * ⭐ V4.53 — Secrétariat : upload MÉDIA des publications (image de
 * couverture / vidéo d'annonce) → stockage GitHub du ministère.
 *
 *   POST  /secretariat/api/annonces/upload   (multipart/form-data)
 *         { kind: "image" | "video", file: File }
 *         → { url, size, storage, kind }
 *
 * Même logique partagée que le back-office (annonces-api.ts) — la
 * secrétaire publie ses annonces/actualités avec médias exactement
 * comme les super admins. maxDuration 300 : vidéos lourdes OK.
 *
 * ⚠️ Rôles : SECRETARY, SUPER_ADMIN.
 */
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

export async function POST(request: NextRequest) {
  return handlerUploadMediaAnnonce(request, ROLES_SECRETARIAT);
}
