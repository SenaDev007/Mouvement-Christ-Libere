import type { Metadata } from "next";
import { Camera } from "lucide-react";
import { PageHero } from "@/components/site/page-hero";
import { listerPhotosGalerie } from "@/lib/galerie";
import { ensureStaffSpaces } from "@/lib/ensure-schema";

/**
 * ⭐ V4.54 — Page publique « Galerie » du ministère.
 *
 * Toutes les photos publiées depuis le back-office /admin/galerie, avec
 * leur texte accompagnant. La même source alimente la slide « Galerie »
 * du Hero de la landing (défilement 5 s, slide d'une minute) et le mobile
 * (bundle /api/app/sync) — un seul registre, partout.
 */
export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Galerie du ministère | Christ Libère",
  description:
    "Galerie photos du Mouvement Christ Libère : cultes, événements et moments forts du ministère, avec leurs légendes.",
  alternates: { canonical: "/galerie" },
};

export default async function GaleriePage() {
  await ensureStaffSpaces();
  const photos = await listerPhotosGalerie().catch(() => []);

  return (
    <div>
      <PageHero
        kicker="Le ministère en images"
        title="Galerie"
        titleAccent="du ministère"
        subtitle="Cultes, événements et moments forts du Mouvement Christ Libère — les mêmes photos que la slide Galerie de la page d'accueil et l'application mobile."
        imageSrc="/pam-kongo-hero.webp"
      />

      <section className="py-12 md:py-16 bg-[#FAF6EF]">
        <div className="container mx-auto max-w-6xl px-4">
          {photos.length === 0 ? (
            <div className="bg-white rounded-2xl border border-[#8A8378]/15 px-6 py-16 text-center">
              <Camera className="w-10 h-10 text-[#8A8378]/40 mx-auto mb-4" />
              <p className="text-sm text-[#8A8378]">
                Aucune photo pour le moment — les photos ajoutées depuis le
                back-office apparaîtront ici et défileront dans le Hero de la
                page d&apos;accueil.
              </p>
            </div>
          ) : (
            <>
              <p className="text-xs text-[#8A8378] text-center mb-8">
                {photos.length} photo{photos.length > 1 ? "s" : ""} — ajoutée
                {photos.length > 1 ? "s" : ""} depuis le back-office du ministère
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
                {photos.map((photo, i) => (
                  <figure
                    key={photo.id}
                    className="group bg-white rounded-2xl border border-[#8A8378]/15 overflow-hidden shadow-md hover:shadow-xl transition-all"
                  >
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={photo.imageUrl}
                      alt={photo.titre || photo.legende || "Photo de la galerie du ministère"}
                      className="w-full h-64 object-cover group-hover:scale-[1.02] transition-transform duration-500"
                      loading={i < 3 ? "eager" : "lazy"}
                    />
                    <figcaption className="p-4">
                      {photo.titre && (
                        <h2 className="font-serif text-sm font-bold text-[#1E0F2B] mb-1">
                          {photo.titre}
                        </h2>
                      )}
                      {photo.legende && (
                        <p className="text-xs text-[#8A8378] leading-relaxed whitespace-pre-line">
                          {photo.legende}
                        </p>
                      )}
                    </figcaption>
                  </figure>
                ))}
              </div>
            </>
          )}
        </div>
      </section>
    </div>
  );
}
