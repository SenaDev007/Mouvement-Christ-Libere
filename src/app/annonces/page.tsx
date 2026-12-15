import Link from "next/link";
import type { Metadata } from "next";
import {
  Megaphone,
  Radio,
  Calendar,
  AlertTriangle,
  Clock,
  ChevronLeft,
  ChevronRight,
  Newspaper,
  Video as VideoIcon,
  Star,
  ExternalLink,
} from "lucide-react";
import { ensureStaffSpaces } from "@/lib/ensure-schema";
import {
  publierAnnoncesEchues,
  listerAnnoncesPubliees,
} from "@/lib/staff-space/annonces";
import { ANNONCE_CATEGORIES } from "@/lib/staff-space/constants";
import { TexteRichePublic } from "@/components/annonces/texte-riche";
import {
  analyserLienVideo,
  estUrlFichierVideo,
} from "@/lib/video-embed";

/**
 * ⭐ V3.67 — Page publique « Annonces du ministère ».
 *
 * La voix officielle du Mouvement Christ Libère : annonces publiées par le
 * secrétariat (lives programmés, événements, communiqués, urgences).
 * Les publications PLANIFIÉES basculent automatiquement à leur échéance
 * (publierAnnoncesEchues — sans cron : la consultation déclenche la bascule).
 *
 * ⭐ V4.53 — ANNONCES & ACTUALITÉS (directive du pasteur : la page doit
 * être « comme un média ») :
 *   · ONGLETS Tout / Annonces / Actualités (?type=annonce|actualite) ;
 *   · cartes enrichies : image de couverture, VIDÉO lisible dans la carte
 *     (annonce vidéo uploadée du back-office → stockage GitHub), chapeau,
 *     auteur affiché, mise en avant « À la une » ;
 *   · même source que le défilement Hero de la landing et l'API
 *     /api/publications (le mobile lit la même source).
 *
 * ⭐ V4.63 — SANS HÉROS : les publications s'affichent directement dès le
 * haut de page (section héros supprimée, directive du pasteur).
 * VIDÉO TOUJOURS VISIBLE : le lecteur est affiché en permanence à droite
 * de la publication (colonne de droite sur écran large, sous le texte sur
 * mobile) — plus de bouton « Regarder la vidéo » : on voit d'emblée qu'une
 * vidéo accompagne l'annonce ou l'actualité.
 */

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Annonces & Actualités du ministère | Christ Libère",
  description:
    "Annonces officielles et actualités du Mouvement Christ Libère — communiqués, lives programmés, événements et vidéos du ministère, publiés par le secrétariat.",
  alternates: { canonical: "/annonces" },
};

const PAR_PAGE = 10;

const ICONE_CATEGORIES: Record<
  string,
  React.ComponentType<{ className?: string }>
> = {
  generale: Megaphone,
  live: Radio,
  evenement: Calendar,
  urgence: AlertTriangle,
};

/** Onglets de type — ⭐ V4.53. */
const ONGLETS: { valeur: string; libelle: string }[] = [
  { valeur: "", libelle: "Tout" },
  { valeur: "annonce", libelle: "Annonces" },
  { valeur: "actualite", libelle: "Actualités" },
];

function formaterDate(iso: string | Date): string {
  return new Date(iso).toLocaleDateString("fr-FR", {
    day: "numeric",
    month: "long",
    year: "numeric",
  });
}

export default async function AnnoncesPage({
  searchParams,
}: {
  searchParams: Promise<{ page?: string; categorie?: string; type?: string }>;
}) {
  const params = await searchParams;
  const page = Math.max(1, parseInt(params.page || "1") || 1);
  const categorie =
    params.categorie && params.categorie in ANNONCE_CATEGORIES
      ? params.categorie
      : undefined;
  const type =
    params.type === "annonce" || params.type === "actualite"
      ? params.type
      : undefined;

  // ⭐ Colonnes V3.67 garanties avant toute lecture (publishAt notamment —
  // un visiteur peut être le PREMIER à consulter après le déploiement).
  await ensureStaffSpaces();

  // ⭐ Bascule des publications planifiées arrivées à échéance.
  await publierAnnoncesEchues();

  const { items, total } = await listerAnnoncesPubliees(
    PAR_PAGE,
    (page - 1) * PAR_PAGE,
    categorie,
    type
  );

  const nbPages = Math.max(1, Math.ceil(total / PAR_PAGE));
  const construireLien = (
    pageCible: number,
    categorieActive?: string,
    typeActif?: string
  ) => {
    const p = new URLSearchParams();
    if (pageCible > 1) p.set("page", String(pageCible));
    if (categorieActive) p.set("categorie", categorieActive);
    if (typeActif) p.set("type", typeActif);
    const qs = p.toString();
    return qs ? `/annonces?${qs}` : "/annonces";
  };

  return (
    <div>
      {/* ⭐ V4.63 — section héros SUPPRIMÉE : les annonces et actualités
          s'affichent directement dès le haut de page. */}
      <section className="pt-14 pb-12 md:pt-20 md:pb-16 bg-[#FAF6EF]">
        <div className="container mx-auto max-w-4xl px-4">
          {/* ⭐ V4.53 — Onglets Tout / Annonces / Actualités */}
          <div className="flex flex-wrap gap-2 mb-4 justify-center">
            {ONGLETS.map((onglet) => {
              const actif = (type ?? "") === onglet.valeur;
              return (
                <Link
                  key={onglet.valeur || "tout"}
                  href={construireLien(1, categorie, onglet.valeur || undefined)}
                  className={`px-5 py-2 rounded-full text-xs font-bold transition-colors ${
                    actif
                      ? "bg-[#2A0E3D] text-[#DDBE55]"
                      : "bg-white border border-[#8A8378]/15 text-[#8A8378] hover:border-[#C9A227]/40 hover:text-[#A3821C]"
                  }`}
                >
                  {onglet.libelle}
                </Link>
              );
            })}
          </div>

          {/* Filtres catégories */}
          <div className="flex flex-wrap gap-2 mb-8 justify-center">
            <Link
              href={construireLien(1, undefined, type)}
              className={`px-4 py-2 rounded-full text-xs font-bold transition-colors ${
                !categorie
                  ? "bg-[#2A0E3D] text-[#FAF6EF]"
                  : "bg-white border border-[#8A8378]/15 text-[#8A8378] hover:border-[#C9A227]/40 hover:text-[#A3821C]"
              }`}
            >
              Toutes
            </Link>
            {Object.entries(ANNONCE_CATEGORIES).map(([v, c]) => {
              const actif = categorie === v;
              return (
                <Link
                  key={v}
                  href={construireLien(1, v, type)}
                  className={`px-4 py-2 rounded-full text-xs font-bold transition-colors ${
                    actif
                      ? "bg-[#2A0E3D] text-[#FAF6EF]"
                      : "bg-white border border-[#8A8378]/15 text-[#8A8378] hover:border-[#C9A227]/40 hover:text-[#A3821C]"
                  }`}
                >
                  {c.libelle}
                </Link>
              );
            })}
          </div>

          {total === 0 ? (
            <div className="bg-white rounded-2xl border border-[#8A8378]/15 px-6 py-16 text-center">
              <Megaphone className="w-10 h-10 text-[#8A8378]/40 mx-auto mb-4" />
              <p className="text-sm text-[#8A8378]">
                Aucune publication pour le moment — les annonces et actualités
                du ministère apparaîtront ici dès leur publication par le
                secrétariat.
              </p>
            </div>
          ) : (
            <>
              <p className="text-xs text-[#8A8378] text-center mb-6">
                {total} publication{total > 1 ? "s" : ""}
                {type ? ` · ${type === "annonce" ? "Annonces" : "Actualités"}` : ""}
                {categorie
                  ? ` · ${ANNONCE_CATEGORIES[categorie as keyof typeof ANNONCE_CATEGORIES].libelle}`
                  : ""}
              </p>

              <div className="space-y-5">
                {items.map((a) => {
                  const categorieInfo =
                    ANNONCE_CATEGORIES[
                      a.category as keyof typeof ANNONCE_CATEGORIES
                    ];
                  const Icone = ICONE_CATEGORIES[a.category] || Megaphone;
                  const estActualite = a.type === "actualite";
                  /* ⭐ V4.58 — À LA UNE / URGENT JOUENT LEUR RÔLE (directive
                     du pasteur : « plus professionnel ») : une urgence porte
                     un liseré rouge + un badge plein rouge ; une mise en
                     avant porte un liseré or. L'ORDRE est déjà professionnel
                     (voir trierPublications) — ici le rôle est aussi
                     VISIBLE d'un coup d'œil. */
                  const estUrgente = a.category === "urgence";
                  return (
                    <article
                      key={a.id}
                      className={`bg-white rounded-2xl border overflow-hidden ${
                        estUrgente
                          ? "border-[#B3452E]/50 ring-1 ring-[#B3452E]/25 shadow-[0_2px_18px_-8px_rgba(179,69,46,0.45)]"
                          : a.isFeatured
                            ? "border-[#C9A227]/55 ring-1 ring-[#C9A227]/25 shadow-[0_2px_18px_-8px_rgba(201,162,39,0.45)]"
                            : "border-[#8A8378]/15"
                      }`}
                    >
                      {/* ⭐ V4.53 — couverture en tête de carte si présente */}
                      {a.imageUrl && (
                        /* eslint-disable-next-line @next/next/no-img-element */
                        <img
                          src={a.imageUrl}
                          alt={a.title}
                          className="w-full h-52 md:h-64 object-cover"
                        />
                      )}
                      <div className="p-6 md:p-7">
                        <div className="flex items-center gap-2 flex-wrap mb-3">
                          {/* Type de publication */}
                          <span
                            className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[10px] font-bold border ${
                              estActualite
                                ? "bg-[#8C5FA8]/10 text-[#6B4480] border-[#8C5FA8]/30"
                                : "bg-[#C9A227]/10 text-[#A3821C] border-[#C9A227]/30"
                            }`}
                          >
                            {estActualite ? (
                              <Newspaper className="w-3 h-3" />
                            ) : (
                              <Megaphone className="w-3 h-3" />
                            )}
                            {estActualite ? "Actualité" : "Annonce"}
                          </span>
                          <span
                            className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[10px] font-bold border ${
                              estUrgente
                                ? /* ⭐ V4.58 — urgence : badge PLEIN rouge, impossible à rater */
                                  "bg-[#B3452E] text-white border-[#B3452E]"
                                : "bg-[#8A8378]/10 text-[#6B6459] border-[#8A8378]/30"
                            }`}
                            style={
                              estUrgente
                                ? undefined
                                : categorieInfo
                                  ? {
                                      backgroundColor: `${categorieInfo.couleur}15`,
                                      color: categorieInfo.couleur,
                                      borderColor: `${categorieInfo.couleur}30`,
                                    }
                                  : undefined
                            }
                          >
                            <Icone className="w-3 h-3" />
                            {categorieInfo?.libelle ?? a.category}
                          </span>
                          {a.isFeatured && (
                            <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[10px] font-bold bg-[#C9A227]/15 text-[#A3821C] border border-[#C9A227]/40">
                              <Star className="w-3 h-3" fill="currentColor" />
                              À la une
                            </span>
                          )}
                          {a.videoUrl && (
                            <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[10px] font-bold bg-[#5B7052]/10 text-[#3F5039] border border-[#5B7052]/30">
                              <VideoIcon className="w-3 h-3" />
                              Vidéo
                            </span>
                          )}
                          <span className="inline-flex items-center gap-1 text-[11px] text-[#8A8378]">
                            <Clock className="w-3 h-3" />
                            {a.publishedAt
                              ? formaterDate(a.publishedAt)
                              : formaterDate(a.createdAt)}
                          </span>
                        </div>

                        {/* ⭐ V4.63 — grille texte | vidéo : le lecteur est
                            VISIBLE EN PERMANENCE à droite de la publication
                            (colonne droite sur écran large, sous le texte sur
                            mobile). preload=metadata → la première image de
                            la vidéo s'affiche d'emblée : on sait qu'une
                            vidéo accompagne l'annonce sans cliquer. */}
                        <div
                          className={
                            a.videoUrl
                              ? "md:grid md:grid-cols-[minmax(0,1fr)_280px] md:gap-5 md:items-start lg:grid-cols-[minmax(0,1fr)_340px]"
                              : ""
                          }
                        >
                          <div>
                            {/* Chapeau */}
                            {a.lead && (
                              <p className="font-serif italic font-semibold text-[#A3821C] mb-2 leading-relaxed">
                                {a.lead}
                              </p>
                            )}
                            <h2 className="font-serif text-xl font-semibold text-[#1E0F2B] mb-3">
                              {a.title}
                            </h2>
                            {/* ⭐ V4.61 — rendu riche : gras, italique,
                                souligné, puces, titres… mis en forme dans le
                                back-office se voient ici (HTML sanitisé ;
                                textes historiques en texte brut affichés
                                comme avant) */}
                            <TexteRichePublic
                              html={a.content}
                              className="text-sm text-[#1E0F2B]/80 leading-relaxed"
                            />

                            {a.authorName && (
                              <p className="text-xs text-[#8A8378] mt-4 pt-3 border-t border-[#8A8378]/10">
                                Publié par{" "}
                                <span className="font-semibold text-[#1E0F2B]/70">
                                  {a.authorName}
                                </span>
                              </p>
                            )}
                          </div>

                          {a.videoUrl && (
                            <aside className="mt-4 md:mt-0">
                              <div className="rounded-xl border border-[#5B7052]/30 bg-[#5B7052]/5 p-2.5">
                                <p className="flex items-center gap-1.5 text-[10px] font-bold text-[#3F5039] mb-2">
                                  <VideoIcon className="w-3.5 h-3.5" />
                                  Vidéo de cette publication
                                </p>
                                {(() => {
                                  // ⭐ V4.57 → V4.65 — LIEN YouTube / TikTok :
                                  // lecteur INTÉGRÉ (s'auto-joue comme un
                                  // fichier) ; lien TikTok COURT ou tout lien
                                  // non jouable en iframe → carte « Ouvrir la
                                  // vidéo » ; sinon lecteur <video> du fichier
                                  // stocké. FINI le <video> cassé qui refusait
                                  // de jouer sur les annonces à lien vidéo
                                  // (« Cette vidéo n'a pas pu être chargée »).
                                  const lien = analyserLienVideo(a.videoUrl);
                                  if (lien && lien.embedUrl) {
                                    return (
                                      <>
                                        <iframe
                                          src={lien.genre === "youtube"
                                            ? `https://www.youtube.com/embed/${lien.id}?rel=0`
                                            : lien.embedUrl}
                                          className="w-full aspect-video rounded-lg bg-black"
                                          allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                                          allowFullScreen
                                          title={`Vidéo — ${a.title}`}
                                        />
                                        {/* ⭐ V4.65 — repli élégant : si la
                                            plateforme refuse l'embed (lecture
                                            interdite…), un lien cliquable
                                            sous le lecteur. */}
                                        <a
                                          href={lien.lienCanonique}
                                          target="_blank"
                                          rel="noopener noreferrer"
                                          className="mt-2 inline-flex items-center gap-1 text-[10px] font-bold text-[#3F5039] hover:text-[#5B7052] hover:underline"
                                        >
                                          <ExternalLink className="w-3 h-3" />
                                          {lien.genre === "youtube"
                                            ? "Ouvrir la vidéo sur YouTube"
                                            : "Ouvrir la vidéo sur TikTok"}
                                        </a>
                                      </>
                                    );
                                  }
                                  if (lien) {
                                    // ⭐ V4.65 — lien TikTok COURT
                                    // (vm.tiktok.com, tiktok.com/t/…) : pas
                                    // d'ID numérique dans l'URL → pas d'embed
                                    // possible. Carte cliquable au lieu d'un
                                    // lecteur cassé.
                                    return (
                                      <a
                                        href={lien.lienCanonique}
                                        target="_blank"
                                        rel="noopener noreferrer"
                                        className="w-full aspect-video rounded-lg bg-black flex flex-col items-center justify-center gap-2 hover:bg-[#1E0F2B] transition-colors"
                                      >
                                        <VideoIcon className="w-8 h-8 text-[#DDBE55]" />
                                        <span className="text-xs font-bold text-[#FAF6EF]">
                                          Vidéo TikTok
                                        </span>
                                        <span className="inline-flex items-center gap-1 text-[10px] text-[#FAF6EF]/70">
                                          Ouvrir la vidéo
                                          <ExternalLink className="w-3 h-3" />
                                        </span>
                                      </a>
                                    );
                                  }
                                  if (estUrlFichierVideo(a.videoUrl)) {
                                    return (
                                      <video
                                        src={a.videoUrl}
                                        controls
                                        preload="metadata"
                                        poster={a.imageUrl || undefined}
                                        className="w-full max-h-[420px] rounded-lg bg-black object-contain"
                                      />
                                    );
                                  }
                                  // ⭐ V4.65 — tout AUTRE lien (ni plateforme
                                  // connue, ni fichier média) : carte « Ouvrir
                                  // la vidéo » — plus jamais un lecteur
                                  // <video> qui ne peut pas charger une page
                                  // web.
                                  return (
                                    <a
                                      href={a.videoUrl}
                                      target="_blank"
                                      rel="noopener noreferrer"
                                      className="w-full aspect-video rounded-lg bg-black flex flex-col items-center justify-center gap-2 hover:bg-[#1E0F2B] transition-colors"
                                    >
                                      <VideoIcon className="w-8 h-8 text-[#DDBE55]" />
                                      <span className="text-xs font-bold text-[#FAF6EF]">
                                        Vidéo de la publication
                                      </span>
                                      <span className="inline-flex items-center gap-1 text-[10px] text-[#FAF6EF]/70">
                                        Ouvrir la vidéo
                                        <ExternalLink className="w-3 h-3" />
                                      </span>
                                    </a>
                                  );
                                })()}
                              </div>
                            </aside>
                          )}
                        </div>
                      </div>
                    </article>
                  );
                })}
              </div>

              {/* Pagination */}
              {nbPages > 1 && (
                <div className="flex items-center justify-center gap-3 mt-10">
                  {page > 1 ? (
                    <Link
                      href={construireLien(page - 1, categorie, type)}
                      className="w-10 h-10 flex items-center justify-center rounded-full bg-white border border-[#8A8378]/15 text-[#1E0F2B] hover:border-[#C9A227]/40 transition-colors"
                      aria-label="Page précédente"
                    >
                      <ChevronLeft className="w-4 h-4" />
                    </Link>
                  ) : (
                    <span className="w-10 h-10" />
                  )}
                  <span className="text-xs font-semibold text-[#1E0F2B]">
                    Page {page} sur {nbPages}
                  </span>
                  {page < nbPages ? (
                    <Link
                      href={construireLien(page + 1, categorie, type)}
                      className="w-10 h-10 flex items-center justify-center rounded-full bg-white border border-[#8A8378]/15 text-[#1E0F2B] hover:border-[#C9A227]/40 transition-colors"
                      aria-label="Page suivante"
                    >
                      <ChevronRight className="w-4 h-4" />
                    </Link>
                  ) : (
                    <span className="w-10 h-10" />
                  )}
                </div>
              )}
            </>
          )}

          {/* Lien vers le secrétariat (demande de rencontre) */}
          <div className="mt-12 text-center">
            <Link
              href="/rendez-vous"
              className="inline-flex items-center gap-2 px-6 py-3 rounded-full bg-[#2A0E3D] text-[#DDBE55] text-sm font-bold hover:bg-[#3D1A54] transition-colors"
            >
              <Megaphone className="w-4 h-4" />
              Vous souhaitez rencontrer un serviteur de Dieu ?
            </Link>
          </div>
        </div>
      </section>
    </div>
  );
}
