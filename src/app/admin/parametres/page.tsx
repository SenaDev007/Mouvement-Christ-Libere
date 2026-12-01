import { ParametresContactsView } from "@/components/admin/parametres-contacts-view";

/**
 * ⭐ V4.54 — BACK-OFFICE : PARAMÈTRES DU SITE (/admin/parametres).
 *
 * Directive du pasteur : « les numéros ne doivent pas être codés en dur,
 * on suppose qu'on puisse changer de numéro après ». Ici les contacts de
 * don (Sœur Reine / Sœur Afrika) sont éditables — la bannière DONATION de
 * la landing, la page /contribuer et le mobile lisent ces valeurs.
 *
 * La logique vit dans parametres-contacts-view.tsx (client) — les données
 * passent par /admin/api/parametres (table SiteSetting, clé
 * « contacts_don », session admin via src/proxy.ts).
 */
export default function AdminParametresPage() {
  return <ParametresContactsView />;
}
