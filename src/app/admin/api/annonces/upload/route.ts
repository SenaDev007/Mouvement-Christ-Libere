import { NextRequest } from "next/server";
import { handlerUploadMediaAnnonce } from "@/lib/staff-space/annonces-api";

/**
 * ⭐ V4.53 — Back-office : upload MÉDIA des publications (image de
 * couverture / vidéo d'annonce) → stockage GitHub du ministère.
 *
 *   POST  /admin/api/annonces/upload   (multipart/form-data)
 *         { kind: "image" | "video", file: File }
 *         → { url, size, storage, kind }
 *
 * Même pattern que l'enregistrement des directs (V4.52) : un envoi
 * multipart unique, le serveur écrit dans le stockage GitHub (Contents
 * API ≤ 75 Mo / Releases > 75 Mo) et RENVOIE L'URL — l'éditeur
 * enregistre ensuite la publication avec cette URL (POST/PATCH).
 * maxDuration 300 : les vidéos lourdes (> 75 Mo) partent en Releases.
 *
 * ⚠️ Rôles : SUPER_ADMIN uniquement (garde JSON 401/403 — cf. proxy).
 */
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

const ROLES_ADMIN_ANNONCES = ["SUPER_ADMIN"] as const;

export async function POST(request: NextRequest) {
  return handlerUploadMediaAnnonce(request, ROLES_ADMIN_ANNONCES);
}
