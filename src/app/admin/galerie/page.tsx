import { GalerieView } from "@/components/admin/galerie-view";

/**
 * ⭐ V4.54 — BACK-OFFICE : GALERIE PHOTOS du ministère (/admin/galerie).
 *
 * Directive du pasteur : ajouter une slide « Galerie » au Hero — chaque
 * photo est ajoutée ici avec son TEXTE ACCOMPAGNANT (légende), les photos
 * publiées défilent chaque 5 secondes dans le Hero (slide maintenue une
 * minute), sur la page publique /galerie et sur le mobile (même source,
 * bundle /api/app/sync).
 *
 * La logique vit dans galerie-view.tsx (client) — les données passent par
 * /admin/api/galerie + /admin/api/galerie/upload (stockage GitHub,
 * session admin via src/proxy.ts).
 */
export default function AdminGaleriePage() {
  return <GalerieView />;
}
