import { NextRequest } from "next/server";
import { handlerInitUploadMorceaux } from "@/lib/staff-space/annonces-upload-chunks";

/**
 * ⭐ V4.59 — Upload média par MORCEAUX (① INIT).
 *
 *   POST /admin/api/annonces/upload/init   (JSON)
 *         { kind, tailleTotale, nbMorceaux, nomOriginal }
 *         → { uploadId, dossier, morceauOctets, nbMorceaux }
 *
 * Contourne le plafond de 4,5 Mo par requête imposé par Vercel : la vidéo
 * est découpée au navigateur et chaque tranche part séparément.
 * SUPER_ADMIN uniquement (cf. /admin/api/annonces/upload).
 */
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

const ROLES_ADMIN_ANNONCES = ["SUPER_ADMIN"] as const;

export async function POST(request: NextRequest) {
  return handlerInitUploadMorceaux(request, ROLES_ADMIN_ANNONCES);
}
