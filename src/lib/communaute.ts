/**
 * ⭐ V4.55 — PHOTOS DE LA COMMUNAUTÉ (section d'accueil défilante).
 *
 * Directive du pasteur : la section « Communauté » de la landing n'est
 * PAS des cartes — c'est des PHOTOS de la communauté qui DÉFILENT et
 * BASCULENT automatiquement, chacune avec son TITRE/LIBELLÉ, paramétrées
 * au back-office (/admin/communaute). La même source alimente le
 * carrousel d'accueil du mobile (bundle /api/app/sync, clé « communaute »).
 */

import { db } from "@/lib/db";
import { ensureStaffSpaces } from "@/lib/ensure-schema";

export interface PhotoCommunaute {
  id: string;
  imageUrl: string;
  libelle: string | null;
  ordre: number;
  isPublished: boolean;
  createdAt: Date;
  updatedAt: Date;
}

/** Liste les photos PUBLIÉES — ordre de défilement (ordre asc, date desc). */
export async function listerPhotosCommunaute(
  limit = 20
): Promise<PhotoCommunaute[]> {
  await ensureStaffSpaces();
  return db.communityPhoto.findMany({
    where: { isPublished: true },
    orderBy: [{ ordre: "asc" }, { createdAt: "desc" }],
    take: Math.max(1, Math.min(limit, 100)),
  });
}

/** Liste TOUTES les photos (registre du back-office /admin/communaute). */
export async function listerPhotosCommunauteAdmin(): Promise<PhotoCommunaute[]> {
  await ensureStaffSpaces();
  return db.communityPhoto.findMany({
    orderBy: [{ ordre: "asc" }, { createdAt: "desc" }],
    take: 200,
  });
}
