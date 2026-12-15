import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { getAllHeroes } from "@/lib/heroes";
import { photosServiteurs } from "@/lib/servant-photos";
import {
  ensureVideoLikesColumn,
  ensureVideoCategoryColumn,
  ensureTiktokMp4UrlColumn,
  ensureBiographyPhotoColumn,
  ensureStaffSpaces,
  ensureCroyantTestimoniesTable,
} from "@/lib/ensure-schema";
import { categorizeVideo, estRubrique } from "@/lib/video-rubrics";
import { extraireTiktokId } from "@/lib/tiktok";
import { publierAnnoncesEchues, listerPublicationsHero } from "@/lib/staff-space/annonces";
import { lireContactsDon, lireAfficheDonation } from "@/lib/parametres";
import { listerPhotosCommunaute } from "@/lib/communaute";
import { COUNTRIES } from "@/lib/data/countries";

/**
 * ⭐ V4.09 — GET /api/app/sync — SYNCHRONISATION UNIFIÉE DE L'APP MOBILE.
 *
 * Une SEULE route publique renvoie TOUT le contenu éditorial de la
 * plateforme (application mobile « Mouvement Christ Libère » V2.0) :
 *   · serviteurs (bios + frises chronologiques + photos de profil) ;
 *   · sections hero paramétrables (bannières du back-office /admin/heroes) ;
 *   · témoignages CONFIRMÉS (page /temoignages) ;
 *   · enseignements (page /enseignements) ;
 *   · vidéos (même format que /api/videos — catégories, likes, vues…) ;
 *   · vies transformées (témoignages des croyants publiés) ;
 *   · annonces du ministère publiées (secrétariat) ;
 *   · lives programmés à venir + live EN COURS (bandeau DIRECT) ;
 *   · statistiques de la carte des dispersés.
 *
 * Objectif « hors-ligne d'abord » : l'app appelle cette route quand elle
 * a du réseau, met tout en base SQLite locale, puis TOUTES les pages de
 * contenu fonctionnent SANS connexion (seule la LECTURE des vidéos
 * exige Internet). Le back-office reste l'unique source de vérité : dès
 * qu'un serviteur publie, la prochaine synchronisation met l'app à jour.
 *
 * Aucune donnée privée : uniquement du contenu public (la messagerie
 * Yeshua Connect passe par ses routes /api/yeshua-connect/* dédiées,
 * authentifiées — jamais par ici).
 */

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/* ============================================================
   ⭐ V4.23b — MICRO-CACHE APPLICATIF 6 MIN (défense en profondeur)
   Les instances serverless Vercel écrasant l'en-tête Cache-Control,
   ce cache EN MÉMOIRE garantit qu'un poll d'arrière-plan (anciennes
   versions de l'app) n'exécute les cascades ensure + le chargement
   complet + la publication des annonces échues qu'AU PLUS toutes les
   6 min par instance — Neon peut se rendormir entre deux. Contenu
   100 % public (aucune donnée de membre) : réponse identique pour tous.
   ============================================================ */
const DUREE_CACHE_MS = 6 * 60 * 1000;
let cacheSync: { expire: number; corps: unknown } | null = null;

export async function GET() {
  if (cacheSync && Date.now() < cacheSync.expire) {
    return NextResponse.json(cacheSync.corps, {
      headers: {
        "Cache-Control": "s-maxage=360, stale-while-revalidate=1800",
        "X-Cache-App": "hit",
      },
    });
  }
  try {
    // ── Garde-fous idempotents (colonnes créées à la volée si absentes) ──
    await Promise.all([
      ensureVideoLikesColumn().catch(() => {}),
      ensureVideoCategoryColumn().catch(() => {}),
      ensureTiktokMp4UrlColumn().catch(() => {}),
      ensureBiographyPhotoColumn().catch(() => {}),
      ensureCroyantTestimoniesTable().catch(() => {}),
      ensureStaffSpaces().catch(() => {}),
    ]);

    // ── Chargement parallèle ──
    const [
      servants,
      heroes,
      photos,
      testimonies,
      teachings,
      videos,
      viesTransformees,
      annonces,
      livesAVenir,
      liveEnCours,
      disperses,
    ] = await Promise.all([
      db.servant.findMany({ where: { isActive: true } }),
      getAllHeroes().catch(() => ({})),
      photosServiteurs().catch(() => ({ afrika: "", kongo: "" })),
      db.testimony.findMany({
        where: { status: "CONFIRMED" },
        orderBy: { publishedAt: "desc" },
        include: { servant: true },
      }).catch(() => []),
      db.teaching.findMany({
        orderBy: { publishedAt: "desc" },
        include: { servant: true },
      }).catch(() => []),
      db.video.findMany({
        orderBy: { publishedAt: "desc" },
        include: { servant: true },
      }).catch(() => []),
      db.croyantTestimony.findMany({
        where: { statut: "publie" },
        orderBy: [{ publishedAt: "desc" }, { createdAt: "desc" }],
        take: 48,
        select: {
          id: true,
          nom: true,
          pays: true,
          ville: true,
          profession: true,
          eglise: true,
          categorie: true,
          titre: true,
          contenu: true,
          publishedAt: true,
        },
      }).catch(() => []),
      (async () => {
        // Bascule automatique des publications planifiées arrivées à échéance
        // (même comportement que la page publique /annonces).
        await publierAnnoncesEchues().catch(() => {});
        // ⭐ V4.53 — ANNONCES + ACTUALITÉS avec tous les champs média
        // (type, chapeau, couverture, vidéo, auteur, à la une) — le mobile
        // lit LA MÊME SOURCE que le site (table MinistryAnnouncement du
        // back-office rédaction) ; mises en avant en tête.
        const { annonces, actualites } = await listerPublicationsHero(50);
        return [...annonces, ...actualites];
      })().catch(() => []),
      db.liveStream.findMany({
        where: { status: "SCHEDULED", scheduledAt: { gte: new Date() } },
        orderBy: { scheduledAt: "asc" },
        take: 5,
        include: { servant: true },
      }).catch(() => []),
      db.liveStream.findFirst({
        where: { status: "LIVE" },
        orderBy: { startedAt: "desc" },
        include: { servant: true },
      }).catch(() => null),
      db.disperseMember.findMany({
        where: { isPublic: true },
        orderBy: { createdAt: "desc" },
        // ⭐ V4.14 — positions précises par membre pour la carte mobile
        // (zoom + courbes + épingles exactes comme le web). Pas de photo
        // (avatars base64 lourds) : la fiche mobile affiche les initiales.
        select: {
          id: true,
          pseudonyme: true,
          pays: true,
          ville: true,
          latitude: true,
          longitude: true,
          langue: true,
          niveau: true,
          message: true,
        },
        take: 300,
      }).catch(() => []),
    ]);

    // ── Frises chronologiques des serviteurs (jalons biographiques) ──
    const biographiesParServant = await Promise.all(
      servants.map(async (s) => {
        try {
          return {
            servantCode: s.code,
            jalons: await db.biography.findMany({
              where: { servant: { code: s.code } },
              orderBy: [{ order: "asc" }, { date: "asc" }],
              select: {
                id: true,
                date: true,
                title: true,
                description: true,
                verseRef: true,
                verseText: true,
                photoUrl: true,
                order: true,
              },
            }),
          };
        } catch {
          return { servantCode: s.code, jalons: [] };
        }
      })
    );

    // ── Statistiques dispersés (reprises depuis la liste combinée dans la
    // réponse : membres + serviteurs localisés, parité /api/disperses) ──

    const corps = {
        syncedAt: new Date().toISOString(),
        servants: servants.map((s) => ({
          id: s.id,
          code: s.code,
          fullName: s.fullName,
          shortName: s.shortName,
          role: s.role,
          bio: s.bio,
          portraitUrl: s.portraitUrl || "",
          photo: (photos as Record<string, string>)[s.code] || "",
          pays: s.pays || "",
          ville: s.ville || "",
          biographies:
            biographiesParServant.find((b) => b.servantCode === s.code)?.jalons || [],
        })),
        heroes,
        testimonies: testimonies.map((t) => ({
          id: t.id,
          title: t.title,
          short: t.short,
          content: t.content,
          themes: t.themes,
          bookRef: t.bookRef || "",
          readingTime: t.readingTime || "",
          publishedAt: t.publishedAt?.toISOString() || "",
          servant: t.servant?.code || "",
          servantName: t.servant?.shortName || "",
        })),
        teachings: teachings.map((t) => ({
          id: t.id,
          title: t.title,
          excerpt: t.excerpt,
          content: t.content,
          theme: t.theme,
          book: t.book,
          level: t.level,
          readingTime: t.readingTime || "",
          pdfUrl: t.pdfUrl || "",
          publishedAt: t.publishedAt?.toISOString() || "",
          servant: t.servant?.code || "",
          servantName: t.servant?.shortName || "",
        })),
        videos: videos.map((v) => {
          const youtubeId =
            v.videoUrl?.match(/v=([a-zA-Z0-9_-]{11})/)?.[1] ||
            v.videoUrl?.match(/youtu\.be\/([a-zA-Z0-9_-]{11})/)?.[1] ||
            "";
          const tiktokId = extraireTiktokId(v.videoUrl);
          const isDataUrl = v.videoUrl?.startsWith("data:") || false;
          const safeVideoUrl = isDataUrl ? null : v.videoUrl;
          return {
            id: v.id,
            youtubeId,
            tiktokId,
            videoUrl: safeVideoUrl,
            tiktokMp4Url:
              (v as unknown as { tiktokMp4Url?: string | null }).tiktokMp4Url ?? null,
            hlsUrl: v.hlsUrl,
            title: v.title,
            description: v.description,
            duration: v.duration || "",
            views: v.views,
            likes: (v as unknown as { likes?: number }).likes ?? 0,
            publishedAt: v.publishedAt?.toISOString() || "",
            category: categorizeVideo(v.title, v.servant.code, v.category),
            isRubric: estRubrique(v.category),
            servant: v.servant.code,
            servantName: v.servant.shortName,
            thumbnailUrl:
              v.thumbnailUrl ||
              (youtubeId ? `https://img.youtube.com/vi/${youtubeId}/hqdefault.jpg` : ""),
            isLive: v.isLive,
          };
        }),
        viesTransformees,
        annonces: annonces.map((a) => {
          // ⭐ V4.57 — LIEN YouTube / TikTok sur une publication : le mobile
          // reçoit les mêmes identifiants d'embed que les `videos` (le lecteur
          // intégré joue le lien), videoUrl reste le champ source.
          const youtubeIdAnnonce =
            a.videoUrl?.match(/v=([a-zA-Z0-9_-]{11})/)?.[1] ||
            a.videoUrl?.match(/youtu\.be\/([a-zA-Z0-9_-]{11})/)?.[1] ||
            a.videoUrl?.match(/youtube\.com\/shorts\/([a-zA-Z0-9_-]{11})/)?.[1] ||
            "";
          const tiktokIdAnnonce = extraireTiktokId(a.videoUrl);
          return {
            id: a.id,
            title: a.title,
            content: a.content,
            category: a.category,
            // ⭐ V4.53 — champs média de la publication (le mobile affiche
            // l'image de couverture, lit la vidéo, montre l'auteur).
            type: a.type,
            lead: a.lead || "",
            imageUrl: a.imageUrl || "",
            videoUrl: a.videoUrl || "",
            youtubeId: youtubeIdAnnonce,
            tiktokId: tiktokIdAnnonce,
            authorName: a.authorName || "",
            isFeatured: a.isFeatured,
            publishedAt: a.publishedAt?.toISOString() || a.createdAt?.toISOString() || "",
          };
        }),
        // ⭐ V4.54 — GALERIE PHOTOS (slide Hero mobile, carrousel d'accueil,
        // écran /app/galerie) : chaque photo porte SON TEXTE ACCOMPAGNANT
        // paramétré au back-office (/admin/galerie) — directive du pasteur :
        // « les photos défilent chaque 5 secondes avec des textes ».
        galerie: (await db.galleryPhoto.findMany({
          where: { isPublished: true },
          orderBy: [{ ordre: "asc" }, { createdAt: "desc" }],
          take: 30,
          select: {
            id: true,
            imageUrl: true,
            titre: true,
            legende: true,
            ordre: true,
          },
        }).catch(() => [])),
        // ⭐ V4.54 — CONTACTS DE DON éditables (/admin/parametres →
        // SiteSetting « contacts_don ») : la page Contribuer du mobile
        // affiche ces numéros — plus jamais codés en dur (repli sur les
        // défauts de l'affiche si la clé est absente).
        contacts: await lireContactsDon(),
        // ⭐ V4.55 — AFFICHE « DONATION » éditable (/admin/parametres →
        // SiteSetting « affiche_donation ») : la page Contribuer du mobile
        // affiche cette image (repli = affiche officielle du dépôt).
        afficheDonation: await lireAfficheDonation(),
        // ⭐ V4.55 — PHOTOS DE LA COMMUNAUTÉ (section d'accueil défilante
        // — photos qui basculent avec leur libellé, /admin/communaute) :
        // même source que la landing (table CommunityPhoto).
        communaute: await listerPhotosCommunaute().catch(() => []),
        lives: {
          enCours: liveEnCours
            ? {
                id: liveEnCours.id,
                title: liveEnCours.title,
                servantName: liveEnCours.servant?.shortName || "",
                youtubeUrl: liveEnCours.youtubeUrl || "",
                hlsUrl: liveEnCours.hlsUrl || "",
                startedAt: liveEnCours.startedAt?.toISOString() || "",
              }
            : null,
          aVenir: livesAVenir.map((l) => ({
            id: l.id,
            title: l.title,
            servantName: l.servant?.shortName || "",
            scheduledAt: l.scheduledAt?.toISOString() || "",
            thumbnailUrl: l.thumbnailUrl || "",
          })),
        },
        disperses: (() => {
          // ⭐ V4.14 — membres positionnés (positions arrondies à 0.1° côté
          // serveur — même anonymat que la carte web) + SERVITEURS localisés
          // (niveau « pasteur », position du pays — parité /api/disperses).
          const pseudosConnus = new Set(
            disperses.map((d) => d.pseudonyme.trim().toLowerCase())
          );
          const membres: Array<{
            id: string;
            pseudonyme: string;
            pays: string;
            ville: string;
            latitude: number;
            longitude: number;
            langue: string;
            niveau: string;
            message: string;
          }> = disperses.map((d) => ({
            id: d.id,
            pseudonyme: d.pseudonyme,
            pays: d.pays,
            ville: d.ville || "",
            latitude: d.latitude,
            longitude: d.longitude,
            langue: d.langue,
            niveau: d.niveau,
            message: d.message || "",
          }));
          for (const s of servants) {
            const code = (s.pays || "").trim().toUpperCase();
            if (!code) continue;
            const country = COUNTRIES.find((c) => c.code === code);
            if (!country) continue;
            const pseudo = s.shortName || s.fullName;
            if (pseudosConnus.has(pseudo.trim().toLowerCase())) continue;
            pseudosConnus.add(pseudo.trim().toLowerCase());
            membres.push({
              id: `servant-${s.id}`,
              pseudonyme: pseudo,
              pays: code,
              ville: s.ville || "",
              latitude: country.lat,
              longitude: country.lng,
              langue: "FR",
              niveau: "pasteur",
              message: s.role || "",
            });
          }
          const statsCombines = new Map<string, number>();
          for (const m of membres) {
            statsCombines.set(m.pays, (statsCombines.get(m.pays) || 0) + 1);
          }
          return {
            total: membres.length,
            parPays: Object.fromEntries(statsCombines),
            membres,
          };
        })(),
      };

    // ⭐ V4.23b — Stockage du micro-cache applicatif 6 min : les polls
    // d'arrière-plan des anciennes apps servent ce cache sans toucher Neon.
    cacheSync = { expire: Date.now() + DUREE_CACHE_MS, corps };

    return NextResponse.json(corps, {
      // ⭐ V4.23 — Cache CDN 6 min si l'en-tête est honoré (le contenu est
      // public ; stale-while-revalidate = réponse instantanée au-delà).
      headers: { "Cache-Control": "s-maxage=360, stale-while-revalidate=1800" },
    });
  } catch (error) {
    console.error("[api/app/sync] Erreur :", error);
    return NextResponse.json(
      { error: "Synchronisation indisponible", syncedAt: new Date().toISOString() },
      { status: 500 }
    );
  }
}
