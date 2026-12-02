import { ContribuerView } from "@/components/site/contribuer-view";
import { lireContactsDon, lireAfficheDonation } from "@/lib/parametres";
import { ensureStaffSpaces } from "@/lib/ensure-schema";

/**
 * ⭐ V4.55 — PAGE SERVEUR /contribuer, REFONDUE (directive du pasteur :
 * plus d'ancien héros, plus de formulaire de don, plus de paiement en
 * ligne — UNIQUEMENT l'affiche « DONATION » et les contacts WhatsApp).
 *
 * L'affiche ET les contacts sont éditables au back-office
 * (/admin/parametres → table SiteSetting) — repli sur l'affiche
 * officielle du dépôt / les numéros de l'affiche si absents.
 */
export const dynamic = "force-dynamic";

export const metadata = {
  title: "Soutenir le Mouvement Christ Libère",
  description:
    "Soutenez le Mouvement Christ Libère : vos dons et soutiens pour l'œuvre de Dieu — contacts WhatsApp du secrétariat.",
  alternates: { canonical: "/contribuer" },
};

export default async function ContribuerPage() {
  await ensureStaffSpaces();
  const [afficheDonation, contactsDon] = await Promise.all([
    lireAfficheDonation().catch(() => "/affiche-donation.jpg"),
    lireContactsDon().catch(() => null),
  ]);
  return (
    <ContribuerView
      afficheDonation={afficheDonation}
      contactsDon={contactsDon ?? undefined}
    />
  );
}
