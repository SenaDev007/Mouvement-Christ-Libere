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
 *   · DonationSection — bannière DONATION alignée sur l'affiche officielle
 *     (violet impérial + or sacré, les deux numéros WhatsApp cliquables :
 *     Sœur Reine — 07 88 88 03 53, Sœur Afrika — 01 42 76 20 17).
 *
 * Tout est alimenté par le back-office (MinistryAnnouncement — table
 * partagée secrétariat / back-office) : force-dynamic côté serveur.
 */

import { motion } from "framer-motion";
import Link from "next/link";
import Image from "next/image";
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
    <section className="relative min-h-[90vh] flex items-center justify-center pt-24 pb-16 overflow-hidden bg-primary-deep text-white">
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
            className="inline-flex items-center gap-2 px-4 py-1.5 rounded-full bg-accent-yellow text-primary-deep font-sans font-black text-xs uppercase tracking-wider mb-6 shadow-lg"
          >
            <IconeType className="w-4 h-4 shrink-0" />
            {registre.libelle}
            {items.length > 1 && (
              <span className="ml-1 px-2 py-0.5 rounded-full bg-primary-deep/20 text-[10px] font-bold normal-case tracking-normal">
                {index + 1} / {items.length}
              </span>
            )}
          </motion.div>

          {/* Vidéo (annonce vidéo uploadée du back-office) OU titre plein */}
          {publication.videoUrl ? (
            <motion.div
              key={publication.id}
              initial={{ opacity: 0, scale: 0.96 }}
              animate={{ opacity: 1, scale: 1 }}
              transition={{ duration: 0.6, ease: "easeOut" }}
              className="w-full max-w-2xl mb-6"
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
                  className="w-full aspect-video bg-black"
                />
              </div>
              <h2 className="font-serif font-extrabold text-xl sm:text-2xl md:text-3xl mt-5 leading-snug">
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
              {tronquer(publication.content)}
            </motion.p>
          )}

          {/* Date + auteur affiché */}
          <motion.p
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            transition={{ duration: 0.6, delay: 0.4 }}
            className="text-xs text-gray-300 font-sans font-medium mb-8 flex items-center gap-2 flex-wrap justify-center"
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
  const photo = photos[Math.min(index, photos.length - 1)];

  return (
    <section className="relative min-h-[90vh] flex items-center justify-center pt-24 pb-16 overflow-hidden bg-primary-deep text-white">
      {/* 1. Fond : la photo active en PLEIN ÉCRAN (défilement toutes les 5 s) */}
      <div className="absolute inset-0 z-0">
        <motion.div
          key={photo.id}
          initial={{ opacity: 0, scale: 1.05 }}
          animate={{ opacity: 1, scale: 1 }}
          transition={{ duration: 0.9, ease: "easeOut" }}
          className="absolute inset-0"
        >
          <Image
            src={photo.imageUrl}
            alt={photo.titre || photo.legende || "Photo de la galerie du ministère"}
            fill
            sizes="100vw"
            className="object-cover object-center"
            unoptimized
          />
        </motion.div>
        {/* Dégradé de lecture (texte toujours lisible sur la photo) */}
        <div className="absolute inset-0 bg-gradient-to-t from-[#1A0826] via-[#1A0826]/35 to-[#1A0826]/60" />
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
              className="font-serif font-extrabold text-2xl sm:text-3xl md:text-4xl tracking-tight leading-tight mb-4"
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
}: {
  pages: { cle: string; libelle: string }[];
  actif: number;
  onAller: (index: number) => void;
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

      {/* Points étiquetés */}
      <div className="absolute bottom-12 left-1/2 -translate-x-1/2 z-20 flex items-center gap-2 px-3 py-2 rounded-full bg-[#1A0826]/70 border border-accent-yellow/30 backdrop-blur-sm">
        {pages.map((p, i) => (
          <button
            key={p.cle}
            type="button"
            onClick={() => onAller(i)}
            aria-label={`Page Hero : ${p.libelle}`}
            className={`px-2.5 py-1 rounded-full text-[10px] font-sans font-bold uppercase tracking-wider transition-colors ${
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

const CARTES_COMMUNAUTE = [
  {
    titre: "Canaux de vie",
    texte: "Cultes, enseignements et partages en direct — la vie du corps au quotidien, même à des milliers de kilomètres.",
    href: "/communaute",
    icone: Users,
  },
  {
    titre: "Chaîne d'intercession",
    texte: "Prier ensemble, jour et nuit : vos sujets de prière rejoignent la chaîne portée par toute la communauté.",
    href: "/intercession",
    icone: Heart,
  },
  {
    titre: "Yeshua Connect",
    texte: "L'application de la communauté : messagerie, annonces du ministère et notifications — le mobile lit la même source que le site.",
    href: "/yeshua-connect",
    icone: Smartphone,
  },
];

export function CommunauteSection() {
  return (
    <section className="py-20 bg-white relative overflow-hidden">
      <div className="absolute top-0 left-1/2 -translate-x-1/2 w-[600px] h-[300px] bg-primary-pale/40 rounded-full blur-[120px] pointer-events-none" />

      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 relative z-10">
        <div className="text-center max-w-3xl mx-auto mb-12">
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-primary-pale text-primary-deep text-xs font-sans font-bold uppercase tracking-wider mb-3">
            <span className="relative flex h-2 w-2">
              <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-accent-yellow opacity-75" />
              <span className="relative inline-flex rounded-full h-2 w-2 bg-accent-yellow" />
            </span>
            Communauté
          </div>
          <h2 className="font-serif text-3xl sm:text-4xl md:text-5xl font-extrabold text-primary-deep leading-tight">
            Une famille spirituelle,{" "}
            <span className="text-accent-dark">un mouvement qui rassemble</span>
          </h2>
          <p className="text-sm sm:text-base text-gray-text font-sans leading-relaxed mt-5">
            Ici, personne ne marche seul : dispersés d&apos;Israël, nouveaux
            arrivés, serviteurs et intercesseurs forment un seul corps. Les
            canaux de vie, la chaîne de prière et l&apos;application Yeshua
            Connect vous tiennent au cœur du Mouvement — où que vous soyez.
          </p>
          <motion.div
            animate={{ scaleX: [0, 1, 1, 0], transformOrigin: ["0% 50%", "0% 50%", "100% 50%", "100% 50%"] }}
            transition={{ duration: 3, repeat: Infinity, times: [0, 0.15, 0.85, 1], ease: "easeInOut" }}
            className="h-1 w-16 bg-accent-yellow rounded-full mx-auto mt-6"
          />
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
          {CARTES_COMMUNAUTE.map((c) => {
            const Icone = c.icone;
            return (
              <Link
                key={c.href}
                href={c.href}
                className="group relative bg-cream rounded-2xl border border-primary-green/15 border-t-4 border-t-accent-yellow p-7 shadow-md hover:shadow-xl transition-all duration-300 card-shimmer"
              >
                <div className="w-12 h-12 rounded-xl bg-primary-pale flex items-center justify-center mb-4 border border-primary-green/20 group-hover:border-accent-yellow/50 transition-colors">
                  <Icone className="w-6 h-6 text-accent-dark" />
                </div>
                <h3 className="font-serif text-xl font-bold text-primary-deep mb-2">
                  {c.titre}
                </h3>
                <p className="text-sm text-gray-text leading-relaxed mb-4">
                  {c.texte}
                </p>
                <span className="inline-flex items-center gap-1.5 text-sm font-bold text-accent-dark group-hover:gap-3 transition-all duration-300">
                  Rejoindre
                  <ArrowRight className="w-4 h-4" />
                </span>
              </Link>
            );
          })}
        </div>
      </div>
    </section>
  );
}

/* ═══════════════════════════════════════════════════════════════════════
   BANNIÈRE DONATION — alignée sur l'affiche officielle du ministère
   (violet impérial + or sacré, mêmes textes, numéros WhatsApp cliquables).
   ═══════════════════════════════════════════════════════════════════════ */

export function DonationSection({
  contacts = CONTACTS_DON_DEFAUTS,
}: {
  /* ⭐ V4.54 — contacts de don ÉDITABLES au back-office (/admin/parametres)
     : la page serveur lit la table SiteSetting (« contacts_don ») et les
     passe ICI — les numéros ne sont plus jamais codés en dur. */
  contacts?: ContactsDon;
}) {
  // Deux cartes wa.me construites depuis les contacts (défauts = affiche).
  const cartes = [contacts.reine, contacts.afrika].filter(
    (c) => c && c.telephone && lienWa(c.telephone)
  );
  return (
    <section id="donation" className="py-24 bg-primary-deep relative overflow-hidden">
      {/* Halos style affiche */}
      <div className="absolute -top-32 left-1/3 w-[420px] h-[420px] bg-accent-yellow/10 rounded-full blur-[130px] pointer-events-none" />
      <div className="absolute bottom-0 right-0 w-80 h-80 bg-lavender/10 rounded-full blur-[110px] pointer-events-none" />

      <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 relative z-10">
        <div className="rounded-3xl border-[3px] border-accent-yellow bg-gradient-to-br from-[#3D1A54] via-[#2A0E3D] to-[#1A0826] p-6 sm:p-10 md:p-12 shadow-2xl relative overflow-hidden">
          {/* Rayons dorés discrets */}
          <div
            className="absolute inset-0 opacity-[0.07] pointer-events-none"
            style={{
              background:
                "repeating-conic-gradient(from 0deg at 50% 0%, #C9A227 0deg 4deg, transparent 4deg 14deg)",
            }}
          />

          <div className="relative grid lg:grid-cols-2 gap-8 lg:gap-12 items-center">
            {/* Colonne texte — les EXACTS textes de l'affiche */}
            <div className="text-center lg:text-left">
              <h2 className="font-serif font-black text-4xl sm:text-5xl md:text-6xl tracking-tight text-transparent bg-clip-text bg-gradient-to-b from-gold-light via-accent-yellow to-accent-dark drop-shadow-[0_2px_6px_rgba(0,0,0,0.45)]">
                DONATION
              </h2>
              <p className="font-serif italic text-base sm:text-lg text-[#FAF6EF]/90 mt-4 leading-relaxed">
                Pour tous vos dons et soutiens pour l&apos;œuvre de Dieu.
              </p>

              {/* Les numéros — LIENS WHATSAPP CLIQUABLES (éditables au
                  back-office : /admin/parametres → SiteSetting) */}
              <div className="mt-7 space-y-3.5 text-left">
                {cartes.map((contact) => {
                  const lien = lienWa(contact.telephone) || "#";
                  return (
                    <a
                      key={`${contact.nom}-${contact.telephone}`}
                      href={lien}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="flex items-center gap-4 px-5 py-3.5 rounded-2xl bg-[#FAF3DC] border-2 border-accent-yellow shadow-lg hover:bg-white transition-colors group"
                    >
                      <span className="flex items-center justify-center w-11 h-11 rounded-full bg-[#5B7052] text-white shrink-0 group-hover:scale-105 transition-transform">
                        <MessageCircle className="w-5 h-5" />
                      </span>
                      <span className="min-w-0">
                        <span className="block font-serif text-lg sm:text-xl font-black text-[#2A0E3D] leading-tight">
                          {contact.telephone}
                        </span>
                        <span className="block text-xs font-semibold text-[#A3821C] uppercase tracking-wide mt-0.5">
                          {contact.nom} · WhatsApp
                        </span>
                      </span>
                    </a>
                  );
                })}
              </div>

              <p className="font-serif italic text-sm sm:text-base text-accent-yellow mt-6">
                « Ensemble, soutenons l&apos;œuvre de Dieu ! »
              </p>
              <Link
                href="/contribuer"
                className="inline-flex items-center gap-2 mt-5 px-6 py-3 rounded-full bg-accent-yellow text-primary-deep font-sans font-bold text-sm shadow-xl hover:bg-gold-light transition-colors"
              >
                <PlayCircle className="w-4 h-4 shrink-0" />
                Page Contribuer — offrandes, dîmes &amp; dons
              </Link>
            </div>

            {/* Colonne image — l'affiche officielle */}
            <div className="relative mx-auto w-full max-w-md">
              <div className="rounded-2xl overflow-hidden border-2 border-accent-yellow shadow-2xl">
                <Image
                  src="/affiche-donation.jpg"
                  alt="Affiche DONATION du Mouvement Christ Libère — Sœur Reine +225 07 88 88 03 53, Sœur Afrika +225 01 42 76 20 17"
                  width={1080}
                  height={720}
                  className="w-full h-auto"
                  priority={false}
                />
              </div>
              <p className="text-[10px] text-center text-[#FAF6EF]/60 mt-3 font-sans">
                Affiche officielle « DONATION » — Arise Afrika · Ésaïe 61
              </p>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
