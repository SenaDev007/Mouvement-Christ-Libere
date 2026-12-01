/**
 * ⭐ V4.54 — GALERIE PHOTOS du ministère.
 *
 * Directive du pasteur : le Hero de la landing gagne une page « Galerie »
 * — les photos défilent chaque 5 SECONDES avec les TEXTES qui les
 * accompagnent (légendes paramétrées au back-office au moment de l'ajout),
 * et la slide reste environ UNE MINUTE avant de passer à la page suivante.
 *
 * Les photos publiées alimentent :
 *   · la slide « Galerie » du Hero (landing) ;
 *   · la page publique /galerie ;
 *   · le carrousel d'accueil et l'écran galerie du mobile (via le bundle
 *     /api/app/sync — même source).
 */

import { db } from "@/lib/db";
import { ensureStaffSpaces } from "@/lib/ensure-schema";

export interface PhotoGalerie {
  id: string;
  imageUrl: string;
  titre: string | null;
  legende: string | null;
  ordre: number;
  isPublished: boolean;
  createdAt: Date;
  updatedAt: Date;
}

/** Liste les photos PUBLIÉES — ordre de défilement (ordre asc, date desc). */
export async function listerPhotosGalerie(
  limit = 30
): Promise<PhotoGalerie[]> {
  await ensureStaffSpaces();
  return db.galleryPhoto.findMany({
    where: { isPublished: true },
    orderBy: [{ ordre: "asc" }, { createdAt: "desc" }],
    take: Math.max(1, Math.min(limit, 100)),
  });
}

/** Liste TOUTES les photos (registre du back-office /admin/galerie). */
export async function listerPhotosGalerieAdmin(): Promise<PhotoGalerie[]> {
  await ensureStaffSpaces();
  return db.galleryPhoto.findMany({
    orderBy: [{ ordre: "asc" }, { createdAt: "desc" }],
    take: 200,
  });
}
