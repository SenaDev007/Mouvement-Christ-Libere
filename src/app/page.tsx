import type { Metadata } from "next";
import { getHero } from "@/lib/heroes";
import { photosServiteurs } from "@/lib/servant-photos";
import { LandingView } from "@/components/site/landing-view";
import { JsonLd, ORGANISATION_MCL } from "@/components/site/json-ld";
import { listerPublicationsHero } from "@/lib/staff-space/annonces";
import { ensureStaffSpaces } from "@/lib/ensure-schema";

/**
 * ⭐ V3.45 — PAGE SERVEUR / (landing).
 *
 * Charge la config du hero de la page d'accueil + les photos d'Afrika et
 * du Pasteur Kongo (back-office /admin/heroes) et la transmet à la vue
 * cliente. force-dynamic : modifications visibles immédiatement.
 *
 * ⭐ V3.77 — UNE SEULE photo de profil par serviteur « partout où il y a
 * profil » : photosServiteurs() (module /admin/servants en priorité,
 * puis photo « cadre doré » de la page du serviteur, repli statique)
 * écrase les photos des cartes serviteurs de la landing.
 *
 * ⭐ V4.53 — HERO 3 PAGES : charge aussi les ANNONCES et ACTUALITÉS
 * publiées (back-office « rédaction » — mise en avant en tête) pour le
 * défilement automatique de la section Hero.
 */
export const dynamic = "force-dynamic";

// ⭐ V3.93 — Spéc SEO : URL canonique de la page d'accueil (une seule
// version indexée — l'apex redirige déjà en 308 vers www).
export const metadata: Metadata = {
  // ⭐ V3.95 — La MARQUE en tête du title (le pasteur tape « Christ Libère »
  // dans Google : l'ancien title de 76 car. commençait par les noms et
  // tronquait avant la marque — la requête de marque ne trouvait rien).
  title: "Mouvement Christ Libère | Enseignements, lives & communauté",
  description:
    "Mouvement Christ Libère : enseignements bibliques, lives et témoignages avec Afrika et le Pasteur Kongo. Marchez avec Yeshoua, où que vous soyez.",
  alternates: { canonical: "/" },
};

export default async function Home() {
  const [hero, photos, publications] = await Promise.all([
    getHero("landing"),
    photosServiteurs(),
    // Colonnes V4.53 garanties avant la première lecture (type, lead,
    // imageUrl, videoUrl…), puis publications PUBLIÉES du back-office.
    ensureStaffSpaces().then(() => listerPublicationsHero()).catch(() => ({ annonces: [], actualites: [] })),
  ]);
  hero.data.pamPhoto = photos.afrika;
  hero.data.kongoPhoto = photos.kongo;
  return (
    <>
      {/* ⭐ V3.93 — Données structurées : Organization + WebSite
          (Google comprend l'entité « Mouvement Christ Libère » et le
          moteur de recherche interne du site). */}
      <JsonLd data={ORGANISATION_MCL} />
      <JsonLd
        data={{
          "@context": "https://schema.org",
          "@type": "WebSite",
          name: "Mouvement Christ Libère",
          url: "https://www.mouvementchristlibere.com",
          inLanguage: "fr",
          publisher: {
            "@type": "Organization",
            name: "Mouvement Christ Libère",
          },
        }}
      />
      <LandingView hero={hero} publications={publications} />
    </>
  );
}
