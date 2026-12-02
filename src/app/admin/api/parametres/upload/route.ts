import type { NextRequest } from "next/server";
import { handlerUploadImageAdmin } from "@/lib/staff-space/upload-images-admin";

/**
 * ⭐ V4.55 — UPLOAD de l'AFFICHE « DONATION » (éditable au back-office)
 * → stockage GitHub (sous-dossier « affiche-donation »). Voir
 * upload-images-admin.ts. L'URL renvoyée s'enregistre via
 * PATCH /admin/api/parametres { afficheDonationUrl }.
 */
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

export function POST(request: NextRequest) {
  return handlerUploadImageAdmin(request, "affiche-donation");
}
