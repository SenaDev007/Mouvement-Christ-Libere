import type { NextRequest } from "next/server";
import { handlerUploadImageAdmin } from "@/lib/staff-space/upload-images-admin";

/**
 * ⭐ V4.55 — UPLOAD d'une photo de la COMMUNAUTÉ → stockage GitHub
 * (sous-dossier « communaute »). Voir upload-images-admin.ts.
 */
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

export function POST(request: NextRequest) {
  return handlerUploadImageAdmin(request, "communaute");
}
