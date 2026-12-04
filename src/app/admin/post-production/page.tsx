import { db } from "@/lib/db";
import { ensureRubriquesColumns } from "@/lib/ensure-schema";
import { PostProductionSelector } from "@/components/post-production/post-production-selector";

/**
 * ⭐ V4.77 — MODULE POST-PRODUCTION (SÉPARÉ) — directive du pasteur :
 * « nous allons dissocier carrément le post et notre module
 * post-production. Nous allons le mettre de façon séparée, carrément
 * comme étant un module à part. Et lorsque on va vouloir faire une
 * post-production, on va juste sélectionner la vidéo et on finit, on met
 * à jour, ça se met automatiquement à jour. »
 *
 * Fin de live : l'enregistrement va DIRECTEMENT dans le stockage GitHub
 * (voir /api/live/stop + upload du studio) — la post-production n'y joue
 * AUCUN rôle. Ici : choisir une vidéo existante → ouvrir l'éditeur
 * (timeline, sous-titres, overlays) → « Mettre à jour » : le rendu part
 * dans le stockage GitHub et met Video.videoUrl/thumbnailUrl à jour
 * automatiquement (/api/videos/[id]/render).
 */
export const dynamic = "force-dynamic";

export default async function AdminPostProductionPage() {
  await ensureRubriquesColumns().catch(() => {});

  const videos = await db.video.findMany({
    orderBy: { createdAt: "desc" },
    include: { servant: true },
  });

  // Mapping RSC-safe (comme /admin/videos : ni data URLs géantes ni
  // projectState non sérialisable).
  const safeVideos = videos.map((v) => {
    const isDataUrlThumb = v.thumbnailUrl?.startsWith("data:");
    const isDataUrlVideo = v.videoUrl?.startsWith("data:");
    return {
      id: v.id,
      title: v.title,
      description: v.description,
      duration: v.duration,
      thumbnailUrl:
        isDataUrlThumb && (v.thumbnailUrl!.length > 150000)
          ? null
          : v.thumbnailUrl,
      videoUrl: isDataUrlVideo && (v.videoUrl!.length > 100000) ? null : v.videoUrl,
      servantName: v.servant?.shortName || "Serviteur",
      createdAt: v.createdAt,
    };
  });

  return <PostProductionSelector videos={safeVideos} />;
}
