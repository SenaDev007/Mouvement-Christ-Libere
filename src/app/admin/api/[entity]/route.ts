/**
 * API routes pour le backoffice — Christ Libère
 *
 * Routes génériques CRUD pour chaque entité :
 *   GET    /admin/api/[entity]          — liste
 *   POST   /admin/api/[entity]          — création
 */

import { NextRequest, NextResponse, after } from "next/server";
import { db } from "@/lib/db";
import { ensureChannelAvatarUrl, ensureChannelIsDirectColumn, ensureVoiceVideoColumns, ensureServantLocationColumns, ensureIntercessionAudioColumns, ensureIntercessionContactColumns, ensureHeroSectionsTable, ensureVideoCategoryColumn, ensureLiveCategoryColumn, ensureBiographyPhotoColumn, ensureTiktokMp4UrlColumn, ensureCroyantTestimoniesTable } from "@/lib/ensure-schema";
import { annoncerLiveProgramme } from "@/lib/live-announcement-relay";
// ⭐ V3.85 — Miniature TikTok automatique à la création d'une vidéo.
// ⭐ V4.24 — liens courts vm./vt.tiktok.com résolus en URL canonique.
import { estUrlTiktok, estLienCourtTiktok, resoudreLienCourtTiktok } from "@/lib/tiktok";
import { recupererMiniatureTiktok } from "@/lib/tiktok-miniature";
// ⭐ V3.86 — Suppression définitive : mémoire des vidéos supprimées
// (empêche TOUTE ré-insertion — scripts d'import, POST manuel — sans
// confirmation explicite de réintégration).
import { verifierSuppressionVideo, leverSuppressionVideo } from "@/lib/suppression-video";

// Force runtime Node.js (pas edge) pour Prisma
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const ENTITY_MAP = {
  servants: "servant",
  biographies: "biography",
  testimonies: "testimony",
  teachings: "teaching",
  videos: "video",
  lives: "liveStream",
  channels: "channel",
  users: "user",
  // ⭐ V3.2 — Demandes d'intercession (back-office /admin/intercession).
  intercessionrequests: "intercessionRequest",
  donations: "donation",
  communities: "community",
  calendar: "liturgicalEvent",
  // ⭐ V3.45 — Sections hero paramétrables (/admin/heroes)
  heroes: "heroSection",
  // ⭐ V2.29.9 — Vies transformées : la route [id] acceptait déjà
  // croyantstemoignages (PATCH/DELETE des actions web) ; le GET liste
  // permet au back-office natif Flutter de porter le module complet.
  croyantstemoignages: "croyantTestimony",
  // ⭐ V2.29.9 — Membres Live (/admin/live-members, page serveur du web) :
  // lecture seule pour la table native Flutter (aucune écriture exposée).
  livemembers: "liveMember",
} as const;

type EntityName = keyof typeof ENTITY_MAP;

function getDelegate(entity: EntityName) {
  const modelName = ENTITY_MAP[entity];
  return (db as unknown as Record<string, typeof db.servant>)[modelName];
}

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ entity: string }> }
) {
  const { entity } = await params;
  if (!(entity in ENTITY_MAP)) {
    return NextResponse.json({ error: "Entité inconnue" }, { status: 404 });
  }

  try {
    // ⭐ V2.6.1 — Le back-office Canaux sélectionne toutes les colonnes :
    // si la colonne avatarUrl (V2.5) manque en prod, la page échoue (500).
    if (entity === "channels") { await ensureChannelAvatarUrl(); await ensureVoiceVideoColumns(); await ensureChannelIsDirectColumn(); } else if (entity === "users" || entity === "servants") { await ensureVoiceVideoColumns(); }
    // ⭐ V3.3 — Auto-réparation colonnes Servant.pays / Servant.ville
    if (entity === "servants") await ensureServantLocationColumns();
    // ⭐ V3.30.1 — Auto-réparation colonnes audio IntercessionRequest
    // (findMany sans select → toutes les colonnes → P2022 sinon).
    if (entity === "intercessionrequests") {
      await ensureIntercessionAudioColumns();
      // ⭐ V3.32 — colonnes pays/ville/telephone/email (même garde)
      await ensureIntercessionContactColumns();
    }
    // ⭐ V3.45 — Table des sections hero (création + semis idempotents)
    if (entity === "heroes") await ensureHeroSectionsTable();
    // ⭐ V3.46 — colonnes rubrique (Video/LiveStream.category) : le client
    // Prisma les sélectionne désormais → garde avant TOUTE lecture/écriture.
    if (entity === "videos") await ensureVideoCategoryColumn();
    // ⭐ V4.04 — colonne Video.tiktokMp4Url.
    if (entity === "videos") await ensureTiktokMp4UrlColumn().catch(() => {});
    if (entity === "lives") await ensureLiveCategoryColumn();
    // ⭐ V3.47 — colonne photo des jalons biographiques (même pattern).
    if (entity === "biographies") await ensureBiographyPhotoColumn();

    const url = new URL(request.url);
    const limit = parseInt(url.searchParams.get("limit") || "50");
    const offset = parseInt(url.searchParams.get("offset") || "0");

    const delegate = getDelegate(entity as EntityName);
    const items = await delegate.findMany({
      take: limit,
      skip: offset,
      orderBy: { createdAt: "desc" },
    });

    const total = await delegate.count();

    return NextResponse.json({ items, total });
  } catch (error) {
    console.error(`[admin/api/${entity}] GET error:`, error);
    return NextResponse.json(
      { error: "Erreur lors de la récupération" },
      { status: 500 }
    );
  }
}

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ entity: string }> }
) {
  const { entity } = await params;
  if (!(entity in ENTITY_MAP)) {
    return NextResponse.json({ error: "Entité inconnue" }, { status: 404 });
  }

  try {
    const body = await request.json();
    // ⭐ V3.86 — drapeau de contrôle (réintégration confirmée d'une vidéo
    // précédemment supprimée) : JAMAIS transmis à Prisma (champ inconnu du
    // modèle → erreur create sinon). Le reste du corps passe tel quel.
    const { reintegration, ...donnees } = body;
    // ⭐ V2.6.1 — Auto-réparation colonne avatarUrl avant création (cf. ensure-schema.ts)
    if (entity === "channels") { await ensureChannelAvatarUrl(); await ensureVoiceVideoColumns(); await ensureChannelIsDirectColumn(); } else if (entity === "users" || entity === "servants") { await ensureVoiceVideoColumns(); }
    // ⭐ V3.3 — Auto-réparation colonnes Servant.pays / Servant.ville avant création
    if (entity === "servants") await ensureServantLocationColumns();
    // ⭐ V3.30.1 — Auto-réparation colonnes audio IntercessionRequest
    // (create retourne l'objet complet → P2022 sinon).
    if (entity === "intercessionrequests") {
      await ensureIntercessionAudioColumns();
      // ⭐ V3.32 — colonnes pays/ville/telephone/email (même garde)
      await ensureIntercessionContactColumns();
    }
    // ⭐ V3.45 — Table des sections hero (création + semis idempotents)
    if (entity === "heroes") await ensureHeroSectionsTable();
    // ⭐ V3.46 — colonnes rubrique : le create() peut recevoir Video.category
    // / LiveStream.category depuis les formulaires du back-office.
    if (entity === "videos") await ensureVideoCategoryColumn();
    // ⭐ V4.04 — colonne Video.tiktokMp4Url.
    if (entity === "videos") await ensureTiktokMp4UrlColumn().catch(() => {});
    if (entity === "lives") await ensureLiveCategoryColumn();
    // ⭐ V3.47 — colonne photo des jalons biographiques (même pattern).
    if (entity === "biographies") await ensureBiographyPhotoColumn();
    const delegate = getDelegate(entity as EntityName);

    // ─── ⭐ V4.24 — LIEN COURT TIKTOK → URL CANONIQUE (création) ───
    // Le bouton « Partager » de l'app TikTok donne un lien vm./vt. : on le
    // résout côté serveur AVANT tout traitement (anti-résurrection,
    // embed public, miniature oEmbed) — la vidéo est créée avec l'URL
    // complète https://www.tiktok.com/@auteur/video/<id>.
    if (
      entity === "videos" &&
      typeof donnees.videoUrl === "string" &&
      estLienCourtTiktok(donnees.videoUrl)
    ) {
      const canonique = await resoudreLienCourtTiktok(donnees.videoUrl);
      if (canonique) donnees.videoUrl = canonique;
    }

    // ─── ⭐ V3.86 — GARDE ANTI-RÉSURRECTION (création) ───
    // Une vidéo dont l'URL a déjà été supprimée du back-office ne peut PAS
    // être re-créée telle quelle : les scripts d'import/correction
    // (inserer-tiktok-*, corriger-titres-*) insèrent tout média « absent »
    // de la base sans distinguer « jamais intégré » de « volontairement
    // supprimé » — c'est ainsi que des vidéos supprimées REVENAIENT. La
    // réintégration n'est possible qu'avec une confirmation EXPLICITE
    // (reintegration: true — demandée en clair par le modal du back-office).
    if (entity === "videos" && typeof donnees.videoUrl === "string" && donnees.videoUrl) {
      const suppressionConnue = await verifierSuppressionVideo(donnees.videoUrl);
      if (suppressionConnue && !reintegration) {
        return NextResponse.json(
          {
            error:
              "Cette vidéo a été supprimée de la plateforme le " +
              new Date(suppressionConnue.supprimeLe).toLocaleDateString("fr-FR", {
                day: "numeric", month: "long", year: "numeric",
              }) +
              ". Pour la réintégrer, confirmez la réintégration dans le formulaire.",
            code: "VIDEO_SUPPRIMEE",
            supprimeLe: suppressionConnue.supprimeLe,
            titreExistant: suppressionConnue.titre,
          },
          { status: 409 }
        );
      }
      if (reintegration) {
        // Réintégration confirmée : lever la mémoire pour CE média précis.
        await leverSuppressionVideo(donnees.videoUrl);
      }
    }

    const created = await delegate.create({ data: donnees });

    // ⭐ V3.85 — MINIATURE TIKTOK AUTOMATIQUE : une vidéo TikTok créée sans
    // miniature (le pasteur colle simplement l'URL) reçoit immédiatement sa
    // VRAIE miniature (oEmbed officiel → réplication R2 permanente, repli
    // URL signée si R2 échoue — ⭐ V4.24) — plus JAMAIS de fond noir
    // « TikTok » dans la grille du back-office ni sur le site public.
    // Best-effort : un échec (vidéo privée, TikTok lent) n'empêche PAS la
    // création — l'auto-réparation du module Vidéos et le cron quotidien
    // rattraperont.
    if (entity === "videos") {
      const videoCreee = created as unknown as {
        id: string;
        videoUrl?: string | null;
        thumbnailUrl?: string | null;
      };
      if (
        videoCreee?.videoUrl &&
        !videoCreee.thumbnailUrl &&
        estUrlTiktok(videoCreee.videoUrl)
      ) {
        const miniature = await recupererMiniatureTiktok(
          videoCreee.id,
          videoCreee.videoUrl
        );
        if (miniature) {
          try {
            await db.video.update({
              where: { id: videoCreee.id },
              data: { thumbnailUrl: miniature },
            });
            (created as { thumbnailUrl?: string | null }).thumbnailUrl =
              miniature;
          } catch (e) {
            console.warn(
              "[admin/api/videos] Enregistrement de la miniature TikTok impossible :",
              e instanceof Error ? e.message : e
            );
          }
        }
      }
    }

    // ⭐ V3.36 — ANNONCE AUTOMATIQUE DANS YESHUA CONNECT : quand un admin
    // programme un live depuis le back-office (bouton « Programmer un live »
    // ou formulaire complet), l'information est relayée dans le canal
    // d'annonces (canal ANNOUNCEMENT) — message structuré (qui anime, thème,
    // jour, heure) + miniature intacte + push aux membres qui suivent les
    // lives. Best-effort APRÈS la réponse (after) : la programmation ne doit
    // jamais être ralentie ni échouer à cause de l'annonce.
    if (entity === "lives") {
      try {
        const liveCree = created as unknown as {
          id: string; title: string; description?: string | null;
          scheduledAt: string | Date; servantId: string;
          status?: string | null; thumbnailUrl?: string | null;
        };
        const statut = (liveCree.status || "SCHEDULED").toUpperCase();
        if (statut === "SCHEDULED" && liveCree.servantId) {
          const servant = await db.servant.findUnique({
            where: { id: liveCree.servantId },
            select: { shortName: true },
          });
          const annonce = {
            liveId: liveCree.id,
            titre: liveCree.title || "Live",
            description: liveCree.description ?? null,
            scheduledAt: new Date(liveCree.scheduledAt),
            servantNom: servant?.shortName || "Serviteur de Dieu",
            thumbnailUrl: liveCree.thumbnailUrl ?? null,
          };
          after(() => {
            annoncerLiveProgramme(annonce).catch(() => {});
          });
        }
      } catch (e) {
        console.warn("[admin/api/lives] Annonce Yeshua Connect impossible :", e instanceof Error ? e.message : e);
      }
    }

    return NextResponse.json({ item: created }, { status: 201 });
  } catch (error) {
    console.error(`[admin/api/${entity}] POST error:`, error);
    return NextResponse.json(
      { error: "Erreur lors de la création" },
      { status: 500 }
    );
  }
}
