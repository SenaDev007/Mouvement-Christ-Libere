import { NextRequest } from "next/server";
import { handlerUploadMediaAnnonce } from "@/lib/staff-space/annonces-api";

/**
 * ⭐ V4.70 — Module VIDÉO : upload MÉDIA des modals (fichier vidéo) →
 * stockage GitHub du ministère, EXACTEMENT comme les annonces (V4.53).
 *
 *   POST  /admin/api/videos/upload   (multipart/form-data)
 *         { kind: "video", file: File }
 *         → { url, size, storage, kind }
 *
 * Envoi unique réservé aux petits fichiers (≤ 3,5 Mo) — au-delà, le client
 * passe par init/chunk/finish (contourne le plafond de 4,5 Mo de Vercel).
 * Utilisé par le modal « Nouvelle vidéo » (videos-tabs-client) et le modal
 * « Nouveau média » adoration & louange (adoration-tabs-client).
 *
 * ⚠️ Rôles : SUPER_ADMIN uniquement (garde JSON 401/403 — cf. proxy).
 */
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

const ROLES_ADMIN_VIDEOS = ["SUPER_ADMIN"] as const;

export async function POST(request: NextRequest) {
  return handlerUploadMediaAnnonce(request, ROLES_ADMIN_VIDEOS);
}
