import Link from "next/link";
import Image from "next/image";

const FOOTER_LINKS = {
  discover: {
    title: "Découvrir",
    links: [
      { label: "Afrika — Biographie", href: "/afrika" },
      { label: "Pasteur Kongo", href: "/pasteur-kongo" },
      { label: "Témoignages", href: "/temoignages" },
      { label: "Enseignements", href: "/enseignements" },
      // ⭐ V4.39 — Bibliothèque documentaire publique (livres gratuits).
      { label: "Bibliothèque", href: "/bibliotheque" },
      { label: "Vidéos & Lives", href: "/videos" },
      // ⭐ V3.79 — Page dédiée Adoration & Louanges (Afrika, chantre de l'Éternel).
      { label: "Adoration & Louanges", href: "/adoration-louanges" },
      // ⭐ V4.54 — Galerie photos du ministère (slide Hero + page publique).
      { label: "Galerie", href: "/galerie" },
      { label: "Bible interconnectée", href: "/bible" },
      { label: "Calendrier biblique 364", href: "/calendrier-biblique" },
    ],
  },
  community: {
    title: "Communauté",
    links: [
      { label: "Rejoindre un canal", href: "/communaute" },
      { label: "Carte des dispersés", href: "/disperses" },
      { label: "Chaîne d'intercession", href: "/intercession" },
      { label: "Appels audio & vidéo", href: "/appels" },
      { label: "Réseau Samuel", href: "/reseau-samuel" },
      { label: "Streaming RTMP", href: "/streaming" },
      { label: "Sous-titrage IA", href: "/soustitrage" },
      { label: "Coffre-fort Arweave", href: "/coffre-fort" },
      { label: "Contribuer", href: "/contribuer" },
      // ⭐ V3.67 — Annonces officielles + rendez-vous (secrétariat).
      // ⭐ V4.53 — retitré « Annonces & Actualités » (même page publique, deux types).
      { label: "Annonces & Actualités", href: "/annonces" },
      { label: "Demander un rendez-vous", href: "/rendez-vous" },
      { label: "Suivre ma demande", href: "/rendez-vous/suivi" },
      // ⭐ V4.43 — retraite spirituelle (lieu aménagé en Côte d'Ivoire).
      { label: "Retraite spirituelle", href: "/retraite-spirituelle" },
    ],
  },
  info: {
    title: "Informations",
    links: [
      { label: "Politique de confidentialité", href: "/confidentialite" },
      { label: "Conditions d'utilisation", href: "/conditions" },
      // ⭐ V3.74 — page /contact retirée (redirigée) : le contact passe
      // par la demande de rendez-vous, entrée du secrétariat.
      { label: "Demander un rendez-vous", href: "/rendez-vous" },
    ],
  },
};

export function SiteFooter() {
  const year = new Date().getFullYear();

  return (
    <footer className="mt-auto bg-[#2A0E3D] text-[#FAF6EF] border-t border-[#C9A227]/20">
      {/* Filet or supérieur */}
      <div className="h-[3px] bg-[#C9A227]" />

      <div className="container mx-auto max-w-7xl px-4 py-12">
        <div className="grid grid-cols-1 md:grid-cols-4 gap-8 md:gap-12">
          {/* Colonne baseline */}
          <div className="md:col-span-1">
            <div className="flex items-center gap-1 mb-2">
              <Image
                src="/logo-christ-libere-v3.png"
                alt="Christ Libère"
                width={28}
                height={28}
                className="w-7 h-7 object-contain"
              />
              <span className="font-serif text-2xl font-semibold whitespace-nowrap">
                <span style={{ color: "#C9A227" }}>Christ</span>
                <span className="ml-0.5 text-[#FAF6EF]">Libère</span>
              </span>
            </div>
            <p className="text-sm text-[#FAF6EF]/70 leading-relaxed mb-4">
              Témoignages, enseignements et vie de communauté au service du
              rassemblement.
            </p>
            <p className="font-serif italic text-[#C9A227] text-lg">
              Au son du chofar.
            </p>
          </div>

          {/* Colonnes liens */}
          {Object.values(FOOTER_LINKS).map((col) => (
            <div key={col.title}>
              <h3 className="text-xs uppercase tracking-[0.18em] text-[#DDBE55]/80 font-semibold mb-4">
                {col.title}
              </h3>
              <ul className="space-y-2.5">
                {col.links.map((link) => (
                  <li key={link.href}>
                    <Link
                      href={link.href}
                      className="text-sm text-[#FAF6EF]/75 hover:text-[#C9A227] transition-colors"
                    >
                      {link.label}
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>

        {/* Mention légale */}
        <div className="mt-10 pt-6 border-t border-[#2A0E3D]-light/40">
          <p className="text-xs text-[#FAF6EF]/55 text-center">
            © {year} — Tous les contenus appartiennent à leurs auteurs. Usage
            personnel et non commercial.
          </p>
        </div>
      </div>
    </footer>
  );
}
