"use client";

/**
 * ⭐ V4.53 — LES AUTRES PAGES DU HERO « 3 PAGES » (directive du pasteur :
 * la section Hero devient automatique et dynamique — page 1 : le hero
 * actuel ; page 2 : les ANNONCES publiées depuis le back-office ; page 3 :
 * les ACTUALITÉS. Chaque publication publiée défile dans sa page ; on les
 * voit défiler dès qu'on les publie, sans toucher au site.)
 *
 * Ce fichier contient les composants PRÉSENTATIONNELS de ces pages :
 *   · SlidePublications — une page Hero « Annonces » ou « Actualités » :
 *     fond = image de couverture de la publication (ou dégradé violet/or de
 *     la charte), lecture directe de la VIDÉO quand la publication en
 *     porte une (annonce vidéo uploadée du back-office → stockage GitHub) ;
 *   · ControlesHero — flèches + points de navigation des 3 pages ;
 *   · CommunauteSection — bloc « Une famille spirituelle, un mouvement qui
 *     rassemble » juste après le Hero (directive conservée du pasteur) ;
 *     (violet impérial + or sacré, les deux numéros WhatsApp cliquables :
 *     Sœur Reine — 07 88 88 03 53, Sœur Afrika — 01 42 76 20 17).
 *
 * Tout est alimenté par le back-office (MinistryAnnouncement — table
 * partagée secrétariat / back-office) : force-dynamic côté serveur.
 */

import { useState, useEffect } from "react";
import { motion } from "framer-motion";
import Link from "next/link";
import Image from "next/image";
import { texteBrute } from "@/lib/staff-space/texte-riche";
import { estLienVideoPlateforme } from "@/lib/video-embed";
import {
  Megaphone,
  Newspaper,
  ArrowRight,
  ChevronLeft,
  ChevronRight,
  Users,
  Heart,
  MessageCircle,
  Smartphone,
  PlayCircle,
  Camera,
  Pause,
  Play,
  AlertTriangle,
  Star,
} from "lucide-react";
import {
  CONTACTS_DON_DEFAUTS,
  lienWa,
  type ContactsDon,
} from "@/lib/contacts-don-partages";

/** Publication telle que servie par listerPublicationsHero() (serveur). */
export interface PublicationHero {
  id: string;
  title: string;
  content: string;
  category: string;
  type: string;
  lead: string | null;
  imageUrl: string | null;
  videoUrl: string | null;
  authorName: string | null;
  isFeatured: boolean;
  publishedAt: Date | string | null;
  createdAt: Date | string;
}

/** Photo de la galerie telle que servie par listerPhotosGalerie() (serveur). */
export interface PhotoGalerieHero {
  id: string;
  imageUrl: string;
  titre: string | null;
  legende: string | null;
  ordre: number;
}

const REGISTRES = {
  annonce: {
    libelle: "Annonce",
    icone: Megaphone,
    href: "/annonces?type=annonce",
    cta: "Voir toutes les annonces",
  },
  actualite: {
    libelle: "Actualité",
    icone: Newspaper,
    href: "/annonces?type=actualite",
    cta: "Voir toutes les actualités",
  },
} as const;

/** Tronque proprement le texte pour la page Hero. */
function tronquer(texte: string, max = 260): string {
  if (texte.length <= max) return texte;
  const coupe = texte.slice(0, max);
  const dernierEspace = coupe.lastIndexOf(" ");
  return (dernierEspace > 120 ? coupe.slice(0, dernierEspace) : coupe) + " […]";
}

/** Extrait du contenu SANS balises de mise en forme (⭐ V4.61 : le contenu
 * peut être du HTML riche — le Hero n'affiche qu'un texte net). */
function extraitHero(html: string, max = 260): string {
  return tronquer(texteBrute(html), max);
}

function formaterDate(iso: Date | string | null): string {
  if (!iso) return "";
  return new Date(iso).toLocaleDateString("fr-FR", {
    day: "numeric",
    month: "long",
    year: "numeric",
  });
}

/* ═══════════════════════════════════════════════════════════════════════
   PAGE HERO « ANNONCES » / « ACTUALITÉS » — une publication à la fois ;
   le défilement interne est piloté par la landing (intervalle de 7 s).
   ═══════════════════════════════════════════════════════════════════════ */

export function SlidePublications({
  items,
  index,
  type,
}: {
  items: PublicationHero[];
  index: number;
  type: "annonce" | "actualite";
}) {
  if (items.length === 0) return null;
  const registre = REGISTRES[type];
  const IconeType = registre.icone;
  const publication = items[Math.min(index, items.length - 1)];

  return (
    <section className="relative min-h-[90vh] flex items-center justify-center pt-24 pb-24 overflow-hidden bg-primary-deep text-white">
      {/* 1. Fond : image de couverture de la publication, sinon dégradé
            violet + halos dorés (charte « Concept D »). */}
      <div className="absolute inset-0 z-0">
        {publication.imageUrl ? (
          <Image
            src={publication.imageUrl}
            alt={publication.title}
            fill
            sizes="100vw"
            className="object-cover object-center scale-102 opacity-55"
            unoptimized
          />
        ) : null}
        <div className="absolute inset-0 bg-gradient-to-br from-primary-deep/95 via-primary-deep/85 to-noir-vert/95" />
        <div className="absolute -top-40 -left-40 w-96 h-96 bg-primary-green/20 rounded-full blur-[100px] animate-float" />
        <div className="absolute bottom-10 right-10 w-[500px] h-[500px] bg-accent-yellow/5 rounded-full blur-[150px] animate-float" style={{ animationDelay: "2s" }} />
        <div className="absolute inset-0 bg-grain opacity-[0.08] mix-blend-overlay" />
      </div>

      {/* 2. Contenu de la publication */}
      <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 relative z-10 w-full">
        <div className="max-w-3xl mx-auto flex flex-col items-center text-center">
          {/* Badge du type + compteur du défilement interne */}
          <motion.div
            initial={{ opacity: 0, y: 15 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.5, ease: "easeOut" }}
            className="inline-flex items-center gap-2 px-4 py-1.5 rounded-full bg-accent-yellow text-primary-deep font-sans font-black text-xs uppercase tracking-wider mb-4 shadow-lg"
          >
            <IconeType className="w-4 h-4 shrink-0" />
            {registre.libelle}
            {items.length > 1 && (
              <span className="ml-1 px-2 py-0.5 rounded-full bg-primary-deep/20 text-[10px] font-bold normal-case tracking-normal">
                {index + 1} / {items.length}
              </span>
            )}
          </motion.div>

          {/* ⭐ V4.58 — URGENT / À LA UNE jouent leur rôle : pilules pleine
              couleur sous le badge de type, visibles dès l'entrée de la
              slide (l'ordre de défilement est déjà professionnel côté
              serveur — trierPublications). */}
          {(publication.category === "urgence" || publication.isFeatured) && (
            <motion.div
              initial={{ opacity: 0, scale: 0.9 }}
              animate={{ opacity: 1, scale: 1 }}
              transition={{ duration: 0.4, delay: 0.15, ease: "easeOut" }}
              className="flex items-center gap-2 mb-4"
            >
              {publication.category === "urgence" && (
                <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#B3452E] text-white font-sans font-black text-[11px] uppercase tracking-wider shadow-lg">
                  <AlertTriangle className="w-3.5 h-3.5" />
                  Urgent
                </span>
              )}
              {publication.isFeatured && (
                <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-accent-yellow text-primary-deep font-sans font-black text-[11px] uppercase tracking-wider shadow-lg">
                  <Star className="w-3.5 h-3.5" fill="currentColor" />
                  À la une
                </span>
              )}
            </motion.div>
          )}

          {/* Vidéo (annonce vidéo uploadée du back-office) OU titre plein —
              ⭐ V4.63 : vidéo COMPACTE (max-w-xl + plafond de hauteur) :
              toute la slide tient dans l'écran sans défilement.
              ⭐ V4.57 — LIEN YouTube / TikTok : le hero ne peut pas jouer
              un iframe en autoPlay muted loop → la publication est traitée
              comme les annonces à image (titre plein) ; la vidéo
              s'auto-joue dans son lecteur intégré sur la page /annonces. */}
          {publication.videoUrl && !estLienVideoPlateforme(publication.videoUrl) ? (
            <motion.div
              key={publication.id}
              initial={{ opacity: 0, scale: 0.96 }}
              animate={{ opacity: 1, scale: 1 }}
              transition={{ duration: 0.6, ease: "easeOut" }}
              className="w-full max-w-xl mb-4"
            >
              <div className="rounded-2xl overflow-hidden border-2 border-accent-yellow/60 shadow-2xl bg-black">
                <video
                  src={publication.videoUrl}
                  poster={publication.imageUrl || undefined}
                  controls
                  autoPlay
                  muted
                  loop
                  playsInline
                  preload="metadata"
                  className="w-full aspect-video max-h-[38vh] object-contain bg-black"
                />
              </div>
              <h2 className="font-serif font-extrabold text-xl sm:text-2xl mt-3 leading-snug">
                {publication.title}
              </h2>
            </motion.div>
          ) : (
            <motion.h2
              key={publication.id}
              initial={{ opacity: 0, y: 30 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.7, ease: "easeOut" }}
              className="font-serif font-extrabold text-2xl sm:text-3xl md:text-4xl lg:text-5xl tracking-tight leading-[1.15] mb-5"
            >
              {publication.title}
            </motion.h2>
          )}

          {/* Chapeau (sous-titre rédactionnel) */}
          {publication.lead && (
            <motion.p
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.6, delay: 0.15, ease: "easeOut" }}
              className="text-base sm:text-lg text-accent-yellow font-serif font-bold italic leading-relaxed mb-4"
            >
              {publication.lead}
            </motion.p>
          )}

          {/* Extrait du contenu (quand il n'y a pas de vidéo) */}
          {!publication.videoUrl && (
            <motion.p
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.6, delay: 0.3, ease: "easeOut" }}
              className="text-sm sm:text-base text-gray-200 font-sans leading-relaxed whitespace-pre-line mb-4"
            >
              {extraitHero(publication.content)}
            </motion.p>
          )}

          {/* Date + auteur affiché */}
          <motion.p
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            transition={{ duration: 0.6, delay: 0.4 }}
            className="text-xs text-gray-300 font-sans font-medium mb-6 flex items-center gap-2 flex-wrap justify-center"
          >
            {publication.publishedAt && <span>{formaterDate(publication.publishedAt)}</span>}
            {publication.authorName && (
              <>
                <span className="text-accent-yellow">·</span>
                <span>Par {publication.authorName}</span>
              </>
            )}
          </motion.p>

          {/* CTA : registre complet */}
          <motion.div
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.6, delay: 0.5, ease: "easeOut" }}
            className="flex flex-col sm:flex-row items-center gap-4"
          >
            <Link
              href={registre.href}
              className="inline-flex items-center gap-2 px-8 py-3.5 rounded-full bg-accent-yellow text-primary-deep font-sans font-bold text-sm shadow-xl hover:bg-gold-light transition-colors"
            >
              {registre.cta}
              <ArrowRight className="w-4 h-4 shrink-0" />
            </Link>
            {items.length > 1 && (
              <span className="text-xs text-gray-300 font-sans">
                Les publications défilent automatiquement
              </span>
            )}
          </motion.div>

          {/* Points internes (une publication par page du registre) */}
          {items.length > 1 && (
            <div className="flex items-center gap-1.5 mt-6">
              {items.map((p, i) => (
                <span
                  key={p.id}
                  className={`h-1.5 rounded-full transition-all duration-300 ${
                    i === index ? "w-6 bg-accent-yellow" : "w-1.5 bg-white/25"
                  }`}
                />
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Diviseur de section incliné (ivoire) — identique à la page 1 */}
      <div className="absolute bottom-0 left-0 right-0 h-8 bg-cream" style={{ clipPath: "polygon(0 100%, 100% 100%, 100% 0)" }} />
    </section>
  );
}

/* ═══════════════════════════════════════════════════════════════════════
   ⭐ V4.54 — PAGE HERO « GALERIE » — directive du pasteur : les photos de
   la galerie DÉFILENT chaque 5 SECONDES avec les TEXTES qui les
   accompagnent (légendes paramétrées au back-office /admin/galerie) et la
   slide reste environ UNE MINUTE avant de passer à la page suivante.
   Le défilement interne (5 s) est piloté par la landing ; le CTA ouvre la
   page publique /galerie.
   ═══════════════════════════════════════════════════════════════════════ */

export function SlideGalerie({
  photos,
  index,
}: {
  photos: PhotoGalerieHero[];
  index: number;
}) {
  if (photos.length === 0) return null;
  const photoIndex = Math.min(index, photos.length - 1);
  const photo = photos[photoIndex];

  return (
    <section className="relative min-h-[90vh] flex items-center justify-center pt-24 pb-24 overflow-hidden bg-primary-deep text-white">
      {/* 1. Fond : la photo active en PLEIN ÉCRAN — ⭐ V4.63 : toutes les
            photos sont EMPILÉES et se fondent l'une dans l'autre
            (transition-opacity continue) — plus aucune rupture sombre
            entre deux photos. Le voile de lecture n'assombrit plus
            TOUTE l'image (l.35 % → 10 % au centre) : les photos restent
            lumineuses et bien visibles (demande du pasteur). */}
      <div className="absolute inset-0 z-0">
        {photos.map((p, i) => (
          <div
            key={p.id}
            className={`absolute inset-0 transition-opacity duration-[900ms] ease-in-out ${
              i === photoIndex ? "opacity-100" : "opacity-0"
            }`}
          >
            <Image
              src={p.imageUrl}
              alt={p.titre || p.legende || "Photo de la galerie du ministère"}
              fill
              sizes="100vw"
              className="object-cover object-center"
              unoptimized
              loading={i < 5 ? "eager" : "lazy"}
            />
          </div>
        ))}
        {/* Voile de lecture : renforcé UNIQUEMENT sous les textes */}
        <div className="absolute inset-0 bg-gradient-to-t from-[#1A0826]/95 via-[#1A0826]/15 to-[#1A0826]/10" />
      </div>

      {/* 2. Textes accompagnant la photo (paramétrés au back-office) */}
      <div className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 relative z-10 w-full">
        <div className="flex flex-col items-center text-center">
          <motion.div
            initial={{ opacity: 0, y: 15 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.5, ease: "easeOut" }}
            className="inline-flex items-center gap-2 px-4 py-1.5 rounded-full bg-accent-yellow text-primary-deep font-sans font-black text-xs uppercase tracking-wider mb-5 shadow-lg"
          >
            <Camera className="w-4 h-4 shrink-0" />
            Galerie
            {photos.length > 1 && (
              <span className="ml-1 px-2 py-0.5 rounded-full bg-primary-deep/20 text-[10px] font-bold normal-case tracking-normal">
                {index + 1} / {photos.length}
              </span>
            )}
          </motion.div>

          {/* Titre court de la photo (facultatif) */}
          {photo.titre && (
            <motion.h2
              key={`titre-${photo.id}`}
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.6, ease: "easeOut" }}
              className="font-serif font-extrabold text-2xl sm:text-3xl md:text-4xl tracking-tight leading-tight mb-4 drop-shadow-[0_2px_6px_rgba(0,0,0,0.55)]"
            >
              {photo.titre}
            </motion.h2>
          )}

          {/* LE TEXTE ACCOMPAGNANT (légende) — paramétrable au back-office */}
          {photo.legende && (
            <motion.p
              key={`legende-${photo.id}`}
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.6, delay: 0.15, ease: "easeOut" }}
              className="font-serif italic text-base sm:text-lg md:text-xl text-[#FAF6EF]/95 leading-relaxed whitespace-pre-line mb-8 drop-shadow-[0_2px_4px_rgba(0,0,0,0.5)]"
            >
              {photo.legende}
            </motion.p>
          )}

          <motion.div
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.6, delay: 0.35, ease: "easeOut" }}
            className="flex flex-col sm:flex-row items-center gap-4"
          >
            <Link
              href="/galerie"
              className="inline-flex items-center gap-2 px-8 py-3.5 rounded-full bg-accent-yellow text-primary-deep font-sans font-bold text-sm shadow-xl hover:bg-gold-light transition-colors"
            >
              Voir toute la galerie
              <ArrowRight className="w-4 h-4 shrink-0" />
            </Link>
            {photos.length > 1 && (
              <span className="text-xs text-gray-200 font-sans">
                Les photos défilent automatiquement toutes les 5 secondes
              </span>
            )}
          </motion.div>

          {/* Points internes (une photo par point) */}
          {photos.length > 1 && (
            <div className="flex items-center gap-1.5 mt-6">
              {photos.map((p, i) => (
                <span
                  key={p.id}
                  className={`h-1.5 rounded-full transition-all duration-300 ${
                    i === index ? "w-6 bg-accent-yellow" : "w-1.5 bg-white/30"
                  }`}
                />
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Diviseur de section incliné (ivoire) — identique aux autres pages */}
      <div className="absolute bottom-0 left-0 right-0 h-8 bg-cream" style={{ clipPath: "polygon(0 100%, 100% 100%, 100% 0)" }} />
    </section>
  );
}

/* ═══════════════════════════════════════════════════════════════════════
   CONTRÔLES DU HERO — flèches + points étiquetés des 3 pages
   ═══════════════════════════════════════════════════════════════════════ */

export function ControlesHero({
  pages,
  actif,
  onAller,
  enPause,
  onBasculerPause,
}: {
  pages: { cle: string; libelle: string }[];
  actif: number;
  onAller: (index: number) => void;
  /* ⭐ V4.63 — BOUTON PAUSE/LECTURE du défilement automatique, présent
     dans la barre de contrôle sur TOUTES les pages du Hero — accueil,
     annonces, actualités ET galerie (demande du pasteur). */
  enPause?: boolean;
  onBasculerPause?: () => void;
}) {
  if (pages.length <= 1) return null;
  return (
    <>
      {/* Flèches latérales (desktop) */}
      <button
        type="button"
        onClick={() => onAller((actif - 1 + pages.length) % pages.length)}
        aria-label="Page précédente du Hero"
        className="hidden md:flex absolute left-4 top-1/2 -translate-y-1/2 z-20 w-11 h-11 items-center justify-center rounded-full bg-white/10 border border-accent-yellow/40 text-accent-yellow backdrop-blur-sm hover:bg-accent-yellow hover:text-primary-deep transition-colors"
      >
        <ChevronLeft className="w-5 h-5" />
      </button>
      <button
        type="button"
        onClick={() => onAller((actif + 1) % pages.length)}
        aria-label="Page suivante du Hero"
        className="hidden md:flex absolute right-4 top-1/2 -translate-y-1/2 z-20 w-11 h-11 items-center justify-center rounded-full bg-white/10 border border-accent-yellow/40 text-accent-yellow backdrop-blur-sm hover:bg-accent-yellow hover:text-primary-deep transition-colors"
      >
        <ChevronRight className="w-5 h-5" />
      </button>

      {/* Barre du bas : pause/lecture + pages étiquetées — ⭐ V4.63 :
          DESCENDUE au plus près du bord (bottom-12 → bottom-3) : elle
          chevauchait les textes/boutons du héros sur les écrans peu
          hauts ; légèrement compactée pour tenir sur mobile. */}
      <div className="absolute bottom-3 left-1/2 -translate-x-1/2 z-20 flex items-center gap-1 px-2 py-1.5 rounded-full bg-[#1A0826]/80 border border-accent-yellow/30 backdrop-blur-sm max-w-[94vw]">
        {onBasculerPause && (
          <button
            type="button"
            onClick={onBasculerPause}
            aria-label={
              enPause
                ? "Reprendre le défilement automatique du Hero"
                : "Mettre le défilement automatique du Hero en pause"
            }
            title={enPause ? "Reprendre le défilement" : "Mettre en pause"}
            className="w-7 h-7 mr-1 flex items-center justify-center rounded-full bg-accent-yellow text-primary-deep hover:bg-gold-light transition-colors shrink-0"
          >
            {enPause ? (
              <Play className="w-3.5 h-3.5" fill="currentColor" />
            ) : (
              <Pause className="w-3.5 h-3.5" fill="currentColor" />
            )}
          </button>
        )}
        {pages.map((p, i) => (
          <button
            key={p.cle}
            type="button"
            onClick={() => onAller(i)}
            aria-label={`Page Hero : ${p.libelle}`}
            className={`px-2 py-1 rounded-full text-[10px] font-sans font-bold uppercase tracking-wider transition-colors ${
              i === actif
                ? "bg-accent-yellow text-primary-deep"
                : "text-gray-300 hover:text-accent-yellow"
            }`}
          >
            {p.libelle}
          </button>
        ))}
      </div>
    </>
  );
}

/* ═══════════════════════════════════════════════════════════════════════
   BLOC COMMUNAUTÉ — « Une famille spirituelle, un mouvement qui
   rassemble » juste après le Hero (directive conservée du pasteur).
   ═══════════════════════════════════════════════════════════════════════ */

/* ═══════════════════════════════════════════════════════════════════════
   ⭐ V4.55 — SECTION « COMMUNAUTÉ » — REFONDUE (directive du pasteur :
   « pas des cartes — des photos de la communauté qui défilent et
   basculent, avec des titres/libellés pour chaque photo »).
   Les photos viennent du back-office (/admin/communaute → table
   CommunityPhoto) : défilement automatique toutes les 6 s, flèches,
   points, pause au survol. La même source alimente le carrousel d'accueil
   du mobile (bundle /api/app/sync).
   ═══════════════════════════════════════════════════════════════════════ */

/** Photo de la communauté telle que servie par listerPhotosCommunaute(). */
export interface PhotoCommunauteHero {
  id: string;
  imageUrl: string;
  libelle: string | null;
  ordre: number;
}

export function CommunauteSection({
  photos,
}: {
  photos: PhotoCommunauteHero[];
}) {
  const [index, setIndex] = useState(0);
  const [pause, setPause] = useState(false);

  // Défilement automatique : une photo toutes les 6 secondes (pause au
  // survol / toucher — même exigence que le reste du site).
  useEffect(() => {
    if (pause || photos.length <= 1) return;
    const t = setInterval(
      () => setIndex((i) => (i + 1) % photos.length),
      6000
    );
    return () => clearInterval(t);
  }, [pause, photos.length]);

  if (photos.length === 0) return null;
  const photo = photos[Math.min(index, photos.length - 1)];

  return (
    <section
      className="py-20 bg-white relative overflow-hidden"
      onMouseEnter={() => setPause(true)}
      onMouseLeave={() => setPause(false)}
    >
      <div className="absolute top-0 left-1/2 -translate-x-1/2 w-[600px] h-[300px] bg-primary-pale/40 rounded-full blur-[120px] pointer-events-none" />

      <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 relative z-10">
        {/* Titre de la section */}
        <div className="text-center mb-10">
          <div className="inline-block px-3 py-1 rounded-full bg-primary-pale text-primary-deep text-xs font-sans font-bold uppercase tracking-wider mb-4">
            Communauté
          </div>
          <h2 className="font-serif text-2xl sm:text-3xl md:text-4xl font-extrabold text-primary-deep leading-snug">
            Une famille spirituelle qui{" "}
            <span className="text-accent-dark">marche ensemble</span>
          </h2>
        </div>

        {/* ── Photo courante — ⭐ V4.63 : toutes les photos EMPILÉES avec
            fondu enchaîné continu (plus de rupture sombre entre deux
            photos) ── */}
        <div className="relative">
          <div
            className="relative rounded-3xl overflow-hidden shadow-2xl border border-accent-yellow/50 bg-primary-deep"
            style={{ aspectRatio: "16 / 9" }}
          >
            {photos.map((p, i) => (
              <div
                key={p.id}
                className={`absolute inset-0 transition-opacity duration-[900ms] ease-in-out ${
                  i === index ? "opacity-100" : "opacity-0"
                }`}
              >
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={p.imageUrl}
                  alt={p.libelle || `Photo de la communauté ${i + 1}`}
                  className="w-full h-full object-cover"
                  loading={i < 4 ? "eager" : "lazy"}
                />
              </div>
            ))}
            {/* Dégradé + libellé (titre de la photo) */}
            <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-[#1A0826]/85 via-[#1A0826]/30 to-transparent px-6 pb-5 pt-16">
              {photo.libelle && (
                <motion.p
                  key={`libelle-${photo.id}`}
                  initial={{ opacity: 0, y: 12 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: 0.5, delay: 0.15 }}
                  className="font-serif italic text-base sm:text-lg md:text-xl text-[#FAF6EF] drop-shadow-[0_2px_4px_rgba(0,0,0,0.5)] text-center"
                >
                  {photo.libelle}
                </motion.p>
              )}
            </div>

            {/* Flèches */}
            {photos.length > 1 && (
              <>
                <button
                  onClick={() =>
                    setIndex((i) => (i - 1 + photos.length) % photos.length)
                  }
                  aria-label="Photo précédente"
                  className="absolute left-3 top-1/2 -translate-y-1/2 w-10 h-10 rounded-full bg-[#1A0826]/70 text-accent-yellow flex items-center justify-center hover:bg-[#1A0826] transition-colors"
                >
                  <ChevronLeft className="w-5 h-5" />
                </button>
                <button
                  onClick={() => setIndex((i) => (i + 1) % photos.length)}
                  aria-label="Photo suivante"
                  className="absolute right-3 top-1/2 -translate-y-1/2 w-10 h-10 rounded-full bg-[#1A0826]/70 text-accent-yellow flex items-center justify-center hover:bg-[#1A0826] transition-colors"
                >
                  <ChevronRight className="w-5 h-5" />
                </button>
              </>
            )}
          </div>

          {/* Points + compteur */}
          {photos.length > 1 && (
            <div className="flex items-center justify-center gap-1.5 mt-5">
              {photos.map((p, i) => (
                <button
                  key={p.id}
                  onClick={() => setIndex(i)}
                  aria-label={`Photo communauté : ${i + 1}`}
                  className={`h-1.5 rounded-full transition-all duration-300 ${
                    i === index ? "w-6 bg-accent-dark" : "w-1.5 bg-primary-deep/20"
                  }`}
                />
              ))}
              <span className="text-[10px] text-[#8a8378] font-sans ml-2">
                {index + 1} / {photos.length}
              </span>
            </div>
          )}
        </div>
      </div>

      {/* Diviseur incliné (ivoire) — comme les autres sections */}
      <div className="absolute bottom-0 left-0 right-0 h-8 bg-cream" style={{ clipPath: "polygon(0 100%, 100% 100%, 100% 0)" }} />
    </section>
  );
}
