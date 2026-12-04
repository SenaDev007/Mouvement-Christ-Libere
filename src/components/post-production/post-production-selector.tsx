"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { Clapperboard, Clock, Search, TriangleAlert } from "lucide-react";

/**
 * ⭐ V4.77 — SÉLECTEUR DU MODULE POST-PRODUCTION (séparé du live) :
 * « on va juste sélectionner la vidéo et on finit, on met à jour, ça se
 * met automatiquement à jour ». Une carte = une vidéo ; « Post-produire »
 * ouvre l'éditeur complet (/admin/videos/[id]/edit — timeline, overlays,
 * sous-titres). À la mise à jour, le rendu est publié dans le stockage
 * GitHub du ministère et Video.videoUrl/thumbnailUrl sont mis à jour
 * automatiquement (/api/videos/[id]/render).
 */

export interface VideoSelectable {
  id: string;
  title: string;
  description: string | null;
  duration: number | null;
  thumbnailUrl: string | null;
  videoUrl: string | null;
  servantName: string;
  createdAt: string;
}

function formaterDuree(secondes: number | null): string {
  if (!secondes || secondes <= 0) return "—";
  const m = Math.floor(secondes / 60);
  const s = Math.floor(secondes % 60);
  return `${m}:${String(s).padStart(2, "0")}`;
}

export function PostProductionSelector({ videos }: { videos: VideoSelectable[] }) {
  const router = useRouter();
  const [recherche, setRecherche] = useState("");

  const filtrees = useMemo(() => {
    const q = recherche.trim().toLowerCase();
    if (!q) return videos;
    return videos.filter(
      (v) =>
        v.title.toLowerCase().includes(q) ||
        v.servantName.toLowerCase().includes(q)
    );
  }, [videos, recherche]);

  return (
    <div className="min-h-screen bg-[#1A0826] text-[#FAF6EF]">
      <div className="max-w-6xl mx-auto px-4 sm:px-8 py-8">
        {/* ── En-tête du module ── */}
        <div className="flex items-start gap-4 mb-6">
          <div className="w-12 h-12 rounded-xl bg-[#C9A227]/15 border border-[#C9A227]/40 flex items-center justify-center flex-shrink-0">
            <Clapperboard className="w-6 h-6 text-[#C9A227]" />
          </div>
          <div>
            <h1 className="text-2xl font-bold text-[#FAF6EF]">Post-production</h1>
            <p className="text-sm text-[#FAF6EF]/60 mt-1 max-w-2xl">
              Sélectionnez une vidéo, montez-la (timeline, sous-titres,
              overlays), puis « Mettre à jour » : le rendu est publié dans le
              stockage GitHub du ministère et la vidéo se met à jour
              automatiquement — sans toucher aux lives.
            </p>
          </div>
        </div>

        {/* ── Recherche ── */}
        <div className="relative mb-6 max-w-md">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-[#FAF6EF]/40" />
          <input
            value={recherche}
            onChange={(e) => setRecherche(e.target.value)}
            placeholder="Rechercher par titre ou serviteur…"
            className="w-full pl-10 pr-4 py-2.5 rounded-xl bg-[#2A0E3D] border border-[#C9A227]/25 text-sm text-[#FAF6EF] placeholder:text-[#FAF6EF]/35 focus:outline-none focus:border-[#C9A227]/60"
          />
        </div>

        {/* ── Grille de vidéos ── */}
        {filtrees.length === 0 ? (
          <div className="text-center py-20 text-[#FAF6EF]/50 text-sm">
            {videos.length === 0
              ? "Aucune vidéo dans la bibliothèque — ajoutez-en dans le module « Vidéos »."
              : "Aucune vidéo ne correspond à la recherche."}
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
            {filtrees.map((v) => {
              const sourceOk = Boolean(v.videoUrl);
              return (
                <div
                  key={v.id}
                  className="rounded-2xl overflow-hidden bg-[#2A0E3D] border border-[#C9A227]/25 hover:border-[#C9A227]/60 transition-colors flex flex-col"
                >
                  <div className="relative aspect-video bg-[#1A0826]">
                    {v.thumbnailUrl ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={v.thumbnailUrl}
                        alt={v.title}
                        className="absolute inset-0 w-full h-full object-cover"
                      />
                    ) : (
                      <div className="absolute inset-0 flex items-center justify-center">
                        <Clapperboard className="w-10 h-10 text-[#C9A227]/40" />
                      </div>
                    )}
                    <span className="absolute bottom-2 right-2 px-2 py-0.5 rounded-md bg-black/70 text-[11px] text-[#FAF6EF]/90 flex items-center gap-1">
                      <Clock className="w-3 h-3" />
                      {formaterDuree(v.duration)}
                    </span>
                    {!sourceOk && (
                      <span className="absolute top-2 left-2 px-2 py-0.5 rounded-md bg-[#DC2626]/85 text-[11px] font-semibold text-white flex items-center gap-1">
                        <TriangleAlert className="w-3 h-3" />
                        Source manquante
                      </span>
                    )}
                  </div>
                  <div className="p-4 flex flex-col gap-3 flex-1">
                    <div>
                      <p className="font-bold text-sm text-[#FAF6EF] line-clamp-2">
                        {v.title}
                      </p>
                      <p className="text-xs text-[#FAF6EF]/50 mt-1">
                        {v.servantName}
                      </p>
                    </div>
                    <button
                      onClick={() => router.push(`/admin/videos/${v.id}/edit`)}
                      className="mt-auto inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-[#C9A227] text-[#1E0F2B] text-sm font-bold hover:bg-[#DDBE55] transition-colors"
                    >
                      <Clapperboard className="w-4 h-4" />
                      Post-produire
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
