import { NextRequest } from "next/server";
import { handlerInitUploadMorceaux } from "@/lib/staff-space/annonces-upload-chunks";

/**
 * ⭐ V4.70 — Module VIDÉO : upload média par MORCEAUX (① INIT) — même
 * pipeline que les annonces (V4.59/64), branchée sur le stockage GitHub
 * du ministère : les fichiers vidéo des modals (vidéo, adoration & louange)
 * partent désormais DIRECTEMENT dans storage/ (Contents ≤ 50 Mo) ou GitHub
 * RELEASES (jusqu'à 200 Mo) — fini le R2 + transfert arrière-plan.
 *
 *   POST /admin/api/videos/upload/init   (JSON)
 *         { kind, tailleTotale, nbMorceaux, nomOriginal }
 *         → { uploadId, dossier, morceauOctets, nbMorceaux }
 *
 * SUPER_ADMIN uniquement (cf. /admin/api/videos/upload).
 */
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

const ROLES_ADMIN_VIDEOS = ["SUPER_ADMIN"] as const;

export async function POST(request: NextRequest) {
  return handlerInitUploadMorceaux(request, ROLES_ADMIN_VIDEOS);
}
