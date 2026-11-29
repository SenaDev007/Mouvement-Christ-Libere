import { getHero } from "@/lib/heroes";
import { ContribuerView } from "@/components/site/contribuer-view";

/**
 * ⭐ V3.45 — PAGE SERVEUR /contribuer.
 *
 * Charge la config du hero (back-office /admin/heroes) et la transmet
 * à la vue cliente (formulaire de don inchangé).
 */
export const dynamic = "force-dynamic";

export const metadata = {
  // ⭐ V4.51 — paiements en ligne suspendus : la fiche n'annonce plus un
  // paiement ouvert (réactiver l'ancienne formulation avec le drapeau).
  title: "Soutenir le Mouvement Christ Libère",
  description:
    "Soutenez le Mouvement Christ Libère : offrande, dîme et don pour la mission. Le paiement en ligne sécurisé (Mobile Money, carte bancaire) sera ouvert prochainement.",
  alternates: { canonical: "/contribuer" },
};

export default async function ContribuerPage() {
  const hero = await getHero("contribuer");
  return <ContribuerView hero={hero} />;
}
