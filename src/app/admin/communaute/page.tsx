import { CommunauteAdminView } from "@/components/admin/communaute-view";

/**
 * ⭐ V4.55 — BACK-OFFICE : PHOTOS DE LA COMMUNAUTÉ (/admin/communaute).
 *
 * Directive du pasteur : la section « Communauté » de la landing n'est
 * PAS des cartes — des PHOTOS qui défilent et basculent, chacune avec
 * son libellé, paramétrables ici. Même source que le carrousel d'accueil
 * du mobile (bundle /api/app/sync, clé « communaute »).
 *
 * La logique vit dans communaute-view.tsx (client) — les données passent
 * par /admin/api/communaute + /admin/api/communaute/upload (stockage
 * GitHub, session admin via src/proxy.ts).
 */
export default function AdminCommunautePage() {
  return <CommunauteAdminView />;
}
