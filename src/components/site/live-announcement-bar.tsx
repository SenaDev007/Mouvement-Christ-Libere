"use client";

import { fetchUpcomingLives, type UpcomingLiveItem } from "@/lib/live-upcoming";
import { portePollOuverte, surRetourVisible } from "@/lib/poll-porte";
import { useState, useEffect, useRef } from "react";
import { ChevronRight, Clock, Radio } from "lucide-react";
import Link from "next/link";

interface LiveAnnouncement extends UpcomingLiveItem {
  youtubeUrl?: string | null;
}

/**
 * Barre d'annonce des lives.
 * Si plusieurs lives sont programmés, le texte défile et cycle entre tous les lives.
 */
export function LiveAnnouncementBar() {
  const [lives, setLives] = useState<LiveAnnouncement[]>([]);
  const [currentIndex, setCurrentIndex] = useState(0);
  const [mounted, setMounted] = useState(false);
  const [isHovered, setIsHovered] = useState(false);

  /* ⭐ V4.58 — VITESSE DE DÉFILEMENT RÉDUITE (retour pasteur : « la vitesse
     est trop élevée, ça joue sur les yeux, on n'arrive pas à bien lire »).
     La durée est calculée sur la LARGEUR RÉELLE MESURÉE du conteneur et du
     texte (refs + offsetWidth) pour une vitesse CONSTANTE et calme
     (~35 px/s) quel que soit le message : un texte long défile plus
     longtemps, un texte court moins — toujours lisible. La piste CSS
     `liveMarquee` lit les bornes `--marquee-from` (largeur du conteneur :
     le texte entre ENTIÈREMENT par la droite) et `--marquee-to` (largeur du
     texte : il sort ENTIÈREMENT à gauche) — aucun temps mort, aucun saut
     de boucle même pour les messages plus longs que la barre. */
  const refPiste = useRef<HTMLDivElement>(null);
  const refTexte = useRef<HTMLSpanElement>(null);
  const [piste, setPiste] = useState({ depuis: 480, vers: 320 });
  const [dureeSecondes, setDureeSecondes] = useState(45);

  useEffect(() => {
    if (!mounted) return;
    // Re-mesure quand le texte affiché change (rotation des lives, état
    // en cours/programmé) et à chaque redimensionnement de la fenêtre.
    const mesurer = () => {
      const conteneur = refPiste.current?.offsetWidth ?? 0;
      const texte = refTexte.current?.offsetWidth ?? 0;
      if (conteneur <= 0 || texte <= 0) return;
      const distance = conteneur + texte;
      setPiste({ depuis: conteneur, vers: texte });
      const duree = Math.min(120, Math.max(18, Math.round(distance / 35)));
      setDureeSecondes((avant) => (avant === duree ? avant : duree));
    };
    mesurer();
    window.addEventListener("resize", mesurer);
    return () => window.removeEventListener("resize", mesurer);
  }, [mounted, currentIndex, lives]);

  useEffect(() => {
    setMounted(true);
    // ⭐ V3.28 — fetchUpcomingLives (lib partagée) : la requête initiale est
    // dédupliquée avec UpcomingLiveFloat monté sur la même page (2×61 Ko
    // → 1×61 Ko), puis les polls de 60 s rafraîchissent normalement.
    const fetchLives = async () => {
      try {
        const lives = await fetchUpcomingLives();
        setLives(lives as LiveAnnouncement[]);
      } catch {}
    };
    fetchLives();
    // ⭐ V4.68 — PORTE DE VISIBILITÉ : onglet caché → tick silencieux, ZÉRO
    // requête (Neon doit dormir quand personne n'utilise le site). Retour au
    // premier plan → rafraîchissement immédiat.
    const interval = setInterval(() => {
      if (portePollOuverte()) void fetchLives();
    }, 60000);
    const porte = surRetourVisible(() => void fetchLives());
    return () => {
      clearInterval(interval);
      porte();
    };
  }, []);

  // Auto-rotate between lives every 4 seconds — PAUSE au survol
  useEffect(() => {
    if (lives.length <= 1 || isHovered) return;
    const interval = setInterval(() => {
      setCurrentIndex((prev) => (prev + 1) % lives.length);
    }, 4000);
    return () => clearInterval(interval);
  }, [lives.length, isHovered]);

  if (!mounted || lives.length === 0) return null;

  const live = lives[currentIndex];
  if (!live) return null;

  const isLive = live.status === "LIVE";
  const scheduledDate = new Date(live.scheduledAt);
  const now = new Date();
  const isToday = scheduledDate.toDateString() === now.toDateString();

  const formatTime = (date: Date) =>
    date.toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit", timeZone: "Africa/Porto-Novo" });

  const formatDate = (date: Date) =>
    date.toLocaleDateString("fr-FR", { weekday: "short", day: "numeric", month: "short", timeZone: "Africa/Porto-Novo" });

  const linkHref = live?.id ? `/live/${live.id}` : "/videos";

  const bgGradient = isLive
    ? "linear-gradient(90deg, #16a34a 0%, #15803d 100%)"
    : "linear-gradient(90deg, #C9A227 0%, #DDBE55 50%, #C9A227 100%)";

  const announcementText = isLive
    ? `${live.title} — ${live.servantName} est en direct maintenant !`
    : `${live.title} — ${live.servantName} • ${formatDate(scheduledDate)} à ${formatTime(scheduledDate)}${isToday ? " (aujourd'hui)" : ""}`;

  return (
    <div
      className="live-announcement-bar relative w-full overflow-hidden border-b"
      onMouseEnter={() => setIsHovered(true)}
      onMouseLeave={() => setIsHovered(false)}
      style={{
        background: bgGradient,
        borderColor: isLive ? "rgba(20, 83, 45, 0.3)" : "rgba(156, 126, 30, 0.3)",
      }}
    >
      <div className="relative flex items-center py-2 px-4 gap-2.5">
        {/* Icône fixe à gauche */}
        <div className="flex items-center gap-2 flex-shrink-0">
          <Radio
            className="w-4 h-4"
            style={{ color: isLive ? "#ffffff" : "#1E0F2B", animation: "liveBtnBlink 1.5s ease-in-out infinite" }}
          />
          <span
            className="hidden sm:inline text-xs uppercase tracking-[0.12em] font-bold whitespace-nowrap"
            style={{ color: isLive ? "#ffffff" : "#1E0F2B" }}
          >
            {isLive ? "En direct" : "Direct programmé"}
          </span>
        </div>

        {/* Séparateur */}
        <span className="hidden sm:inline" style={{ color: isLive ? "rgba(255,255,255,0.3)" : "rgba(30,15,43,0.2)" }}>|</span>

        {/* Zone de texte défilant — ⭐ V4.58 : piste mesurée en pixels,
            vitesse constante et calme (~35 px/s) quel que soit le message. */}
        <div ref={refPiste} className="flex-1 overflow-hidden min-w-0">
          <div
            className="live-marquee-inner w-max whitespace-nowrap will-change-transform"
            style={
              {
                animation: `liveMarquee ${dureeSecondes}s linear infinite`,
                "--marquee-from": `${piste.depuis}px`,
                "--marquee-to": `-${piste.vers}px`,
              } as React.CSSProperties
            }
          >
            <span
              ref={refTexte}
              className="text-sm font-semibold"
              style={{ color: isLive ? "#ffffff" : "#1E0F2B" }}
            >
              {announcementText}
              {/* Indicateur si plusieurs lives */}
              {lives.length > 1 && (
                <span className="ml-3 opacity-60" style={{ color: isLive ? "#ffffff" : "#1E0F2B" }}>
                  ({currentIndex + 1}/{lives.length})
                </span>
              )}
            </span>
          </div>
        </div>

        {/* Dots si plusieurs lives */}
        {lives.length > 1 && (
          <div className="hidden md:flex items-center gap-1 flex-shrink-0">
            {lives.map((_, i) => (
              <button
                key={i}
                onClick={() => setCurrentIndex(i)}
                className={`w-1.5 h-1.5 rounded-full transition-all ${i === currentIndex ? "w-3" : "opacity-40"}`}
                style={{ backgroundColor: isLive ? "#ffffff" : "#1E0F2B" }}
              />
            ))}
          </div>
        )}

        {/* Bouton d'action */}
        <Link
          href={linkHref}
          prefetch={false}
          className="flex-shrink-0 inline-flex items-center gap-1 px-3 py-1 rounded-full text-xs font-bold transition-all hover:scale-105"
          style={{
            backgroundColor: isLive ? "#ffffff" : "#1E0F2B",
            color: isLive ? "#15803d" : "#C9A227",
            animation: "liveBtnBlink 1.5s ease-in-out infinite",
          }}
        >
          {isLive ? (
            <>
              <Radio className="w-3 h-3" />
              <span className="hidden sm:inline">Rejoindre</span>
              <span className="sm:hidden">Live</span>
            </>
          ) : (
            <>
              <span className="hidden sm:inline">Rejoindre</span>
              <span className="sm:hidden">Rejoindre</span>
              <ChevronRight className="w-3 h-3" />
            </>
          )}
          {isLive && <ChevronRight className="w-3 h-3" />}
        </Link>
      </div>

      {/* Effet shimmer */}
      <div
        className="absolute inset-0 pointer-events-none"
        style={{
          background: "linear-gradient(90deg, transparent 0%, rgba(255,255,255,0.1) 50%, transparent 100%)",
          animation: "liveShimmer 3s ease-in-out infinite",
        }}
      />
    </div>
  );
}
