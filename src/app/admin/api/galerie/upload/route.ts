import type { NextRequest } from "next/server";
import { handlerUploadImageAdmin } from "@/lib/staff-space/upload-images-admin";

/**
 * ⭐ V4.55 — UPLOAD d'une photo de la galerie → stockage GitHub
 * (sous-dossier « galerie »). Refactorisé : la logique partagée vit dans
 * upload-images-admin.ts (identique pour la communauté et l'affiche).
 */
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

export function POST(request: NextRequest) {
  return handlerUploadImageAdmin(request, "galerie");
}
