/**
 * ⭐ V3.67 — Annonces : bascule automatique des publications planifiées
 * et lecture PUBLIQUE des annonces du ministère.
 *
 * Le scheduling sans cron : chaque consultation (registre secrétariat OU
 * page publique /annonces) publie les annonces dont l'heure publishAt est
 * atteinte — updateMany idempotent, jamais bloquant.
 *
 * ⭐ V3.120 — Chaque annonce que CET appel fait basculer déclenche une
 * NOTIFICATION PUSH mobile (directive du pasteur) — le updateMany par
 * id (et non en masse) garantit qu'UN SEUL appelant notifie, même si
 * deux consultations arrivent simultanément.
 */

import { after } from "next/server";

import { db } from "@/lib/db";
import { notifierPublicationAnnonce } from "@/lib/staff-space/annonce-relay";

/**
 * Publie les annonces planifiées arrivées à échéance (idempotent).
 *
 * ⭐ V3.120 — Chaque bascule effectuée PAR CET APPEL déclenche la
 * notification push mobile (l'updateMany filtré sur isPublished: false
 * rend la bascule atomique : si un autre appelant a déjà publié entre-
temps, count = 0 et AUCUNE notification n'est envoyée deux fois).
 */
export async function publierAnnoncesEchues(): Promise<void> {
  try {
    const echues = await db.ministryAnnouncement.findMany({
      where: {
        isPublished: false,
        publishAt: { lte: new Date() },
      },
      select: {
        id: true,
        title: true,
        content: true,
        category: true,
        type: true, // ⭐ V4.55 — libellé du push (annonce/actualité)
      },
      take: 20,
    });

    for (const annonce of echues) {
      const basculee = await db.ministryAnnouncement.updateMany({
        where: { id: annonce.id, isPublished: false },
        data: { isPublished: true, publishedAt: new Date() },
      });
      if (basculee.count !== 1) continue; // déjà basculée par un autre appel

      // Notification push mobile — APRÈS la réponse (jamais bloquant).
      after(async () => {
        await notifierPublicationAnnonce({
          titre: annonce.title,
          contenu: annonce.content,
          categorie: annonce.category,
          type: annonce.type,
        });
      });
    }
  } catch (e) {
    console.warn("[staff-space/annonces] Bascule planifiées impossible :", e);
  }
}

export interface AnnoncePublique {
  id: string;
  title: string;
  content: string;
  category: string;
  // ⭐ V4.53 — champs média de la publication.
  type: string;
  lead: string | null;
  imageUrl: string | null;
  videoUrl: string | null;
  authorName: string | null;
  isFeatured: boolean;
  publishedAt: Date | null;
  createdAt: Date;
}

/**
 * ⭐ V4.58 — TRI PROFESSIONNEL DES PUBLICATIONS (directive du pasteur :
 * « lorsqu'on fait une annonce, la dernière annonce ou la dernière
 * actualité doit être vue en premier ; à la une et urgent doivent JOUER
 * leur rôle ») :
 *   · 1re zone — MISE EN AVANT TEMPORAIRE (48 h) : les URGENTES
 *     (catégorie « urgence ») puis les À LA UNE (isFeatured) publiées
 *     depuis moins de 48 h, date décroissante dans chaque groupe ;
 *   · 2de zone — TOUT LE RESTE, date décroissante : la dernière
 *     publication est TOUJOURS la première vue.
 * Après 48 h, une mise en avant retombe dans le fil chronologique :
 * aucune vieille « une » ne masque plus une publication fraîche
 * (avant, la page publique triait par catégorie alphabétique — les
 * urgences finissaient DERNIÈRES et « à la une » n'avait AUCUN effet
 * sur l'ordre). Partagé page /annonces + Hero de la landing + /api.
 */
export const DELAI_MISE_AVANT_MS = 48 * 60 * 60 * 1000;

export function trierPublications<
  T extends {
    category: string;
    isFeatured: boolean;
    publishedAt: Date | null;
    createdAt: Date;
  }
>(items: T[]): T[] {
  const datePublication = (p: T) =>
    p.publishedAt ? new Date(p.publishedAt) : new Date(p.createdAt);
  const maintenant = Date.now();
  const rang = (p: T): number => {
    const date = datePublication(p).getTime();
    if (date < maintenant - DELAI_MISE_AVANT_MS || date > maintenant) return 3;
    if (p.category === "urgence") return 0;
    if (p.isFeatured) return 1;
    return 2;
  };
  return [...items].sort((a, b) => {
    const ra = rang(a);
    const rb = rang(b);
    if (ra !== rb) return ra - rb;
    return datePublication(b).getTime() - datePublication(a).getTime();
  });
}

/**
 * Liste les annonces PUBLIÉES (page publique).
 * ⭐ V4.58 — ordre professionnel : urgences & à la une récentes (48 h) en
 * tête, puis date décroissante (la dernière publication vue en premier).
 * La réorganisation se fait en JS sur la fenêtre `limit + offset` la plus
 * récente (tri SQL publishedAt desc) : la pagination reste exacte.
 */
export async function listerAnnoncesPubliees(
  limit: number,
  offset: number,
  categorie?: string,
  type?: string
): Promise<{ items: AnnoncePublique[]; total: number }> {
  const where: Record<string, unknown> = {
    isPublished: true,
  };
  if (categorie) where.category = categorie;
  // ⭐ V4.53 — onglets publics : « annonce » | « actualite » (absent = tout).
  if (type === "annonce" || type === "actualite") where.type = type;

  const [brutes, total] = await Promise.all([
    db.ministryAnnouncement.findMany({
      where,
      orderBy: [{ publishedAt: "desc" }, { createdAt: "desc" }],
      take: limit + offset,
      skip: 0,
      select: {
        id: true,
        title: true,
        content: true,
        category: true,
        type: true,
        lead: true,
        imageUrl: true,
        videoUrl: true,
        authorName: true,
        isFeatured: true,
        publishedAt: true,
        createdAt: true,
      },
    }),
    db.ministryAnnouncement.count({ where }),
  ]);

  const triees = trierPublications(brutes);
  return { items: triees.slice(offset, offset + limit), total };
}

/**
 * ⭐ V4.53 — Publications pour le DÉFILEMENT du Hero de la landing
 * (3 pages automatiques : Hero actuel → Annonces → Actualités).
 *
 * Renvoie les publications PUBLIÉES de chaque type. ⭐ V4.58 — ordre
 * professionnel (trierPublications) : urgences & à la une récentes (48 h)
 * en tête, puis date décroissante — la dernière publication publiée défile
 * LA PREMIÈRE dans le Hero, comme une rédaction met sa dernière dépêche
 * en tête. Dès qu'un média est publié depuis le back-office, il apparaît
 * ici (force-dynamic, aucune cache).
 */
export async function listerPublicationsHero(
  parType = 8
): Promise<{ annonces: AnnoncePublique[]; actualites: AnnoncePublique[] }> {
  const base = {
    where: { isPublished: true },
    orderBy: [{ publishedAt: "desc" as const }, { createdAt: "desc" as const }],
    take: Math.max(1, parType),
    select: {
      id: true,
      title: true,
      content: true,
      category: true,
      type: true,
      lead: true,
      imageUrl: true,
      videoUrl: true,
      authorName: true,
      isFeatured: true,
      publishedAt: true,
      createdAt: true,
    },
  };
  const [annoncesBrutes, actualitesBrutes] = await Promise.all([
    db.ministryAnnouncement.findMany({ ...base, where: { ...base.where, type: "annonce" } }),
    db.ministryAnnouncement.findMany({ ...base, where: { ...base.where, type: "actualite" } }),
  ]);
  return {
    annonces: trierPublications(annoncesBrutes),
    actualites: trierPublications(actualitesBrutes),
  };
}
