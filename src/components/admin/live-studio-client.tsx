"use client";

import { apiFetch } from "@/lib/api-client";
import { useState, useEffect, useRef, useCallback } from "react";
import { Room, RoomEvent, Track } from "livekit-client";
import {
  Video, VideoOff, Mic, MicOff, Radio, Square, Loader2,
  Users, Clock, AlertCircle, CheckCircle2, Settings,
  Monitor, MonitorOff, Wifi, Activity, Heart,
  Youtube, Facebook, Music2, Instagram,
  ChevronDown, ChevronUp, Eye, MessageCircle, BarChart3,
  X, Pause, Play, Maximize2, Cast, Copy, Camera, RotateCcw, Calendar,
  Download, Trash2, FolderDown,
} from "lucide-react";
// ⭐ V3.37 — Copie locale de secours du replay (IndexedDB) + téléchargement
// robuste PC/smartphone : si l'upload R2 échoue après le live, l'admin
// récupère le fichier vidéo complet sur SON appareil pour le réuploader et
// le retravailler.
import {
  saveLocalReplay,
  updateLocalReplayFlags,
  getLocalReplay,
  deleteLocalReplay,
  telechargerBlob,
  nomFichierReplay,
  tailleLisible,
  type LocalReplayMeta,
} from "@/lib/local-replay-store";
import Link from "next/link";
// ⭐ V4.61 — useSession : le nom du staff connecté est passé au chat du
// studio — l'administrateur qui lance le direct ne voit JAMAIS le
// formulaire « Choisissez votre nom pour participer » (il rejoint le
// chat sous son nom de compte, comme n'importe quel membre identifié).
import { useSession } from "next-auth/react";
// ⭐ V3.49 — Plugin obs-multi-rtmp : guide multidiffusion intégré au mode OBS,
// avec URL + clé d'ingress DU LIVE en cours transmises au guide.
import { LiveChat } from "@/components/live/live-chat";
import { LiveReactions } from "@/components/live/live-reactions";
import { MediaOverlay, type MediaOverlayPersistPayload } from "@/components/live/media-overlay";
// ⭐ V3.51 — Upload SÉQUENTIEL du replay par morceaux vers R2 (remplace le
// PUT monolithique : reprise individuelle de chaque morceau, plus de
// « tout recommencer » sur un hoquet réseau en fin de gros upload).
import { uploaderSequentielVersR2 } from "@/lib/upload-sequentiel";
// ⭐ V4.71 — STOCKAGE GITHUB DIRECT (pipeline des annonces) : le replay
// ≤ 200 Mo part par morceaux vers /admin/api/videos/upload et est publié
// dans GitHub (Contents ≤ 50 Mo / RELEASES au-delà) dès l'envoi. Au-delà
// de 200 Mo, relais R2 puis transfert STREAMÉ vers GitHub Releases (≤ 2 Go).
import { envoyerMediaFichier } from "@/lib/staff-space/upload-chunks-client";

interface LiveStudioClientProps {
  liveId: string;
  roomName: string;
  title: string;
  servantName: string;
  servantPortraitUrl?: string | null;
  thumbnailUrl?: string | null;
  status: string;
  // ⭐ V3.31 — Date/heure programmée (écran pré-direct : miniature + compte
  // à rebours, même présentation que le viewer public).
  scheduledAt?: string | null;
  // ⭐ V2.6.2 — État persisté du live (restauration à la reconnexion)
  initialIsPaused?: boolean;
  initialStartedAt?: string | null;
  initialPausedAt?: string | null;
  // ⭐ V3.33 — État de l'overlay PERSISTÉ (restauration après rechargement
  // de page / perte de connexion : l'overlay ne se désactive plus seul).
  initialOverlayEnabled?: boolean;
  initialOverlayState?: MediaOverlayPersistPayload | null;
  multistream: {
    enabled: boolean;
    youtube: boolean;
    facebook: boolean;
    tiktok: boolean;
    instagram: boolean;
  };
}

// ⭐ V3.27 — Traduit un échec getUserMedia en diagnostic ACTIONNABLE.
// Cause n°1 constatée du « voyant caméra jamais allumé alors que les
// permissions du NAVIGATEUR sont accordées et que l'app Caméra Windows
// fonctionne » : Windows bloque les APPLICATIONS DE BUREAU (Chrome/Edge).
// L'app Caméra Windows est une app « Store » régie par un réglage
// DIFFÉRENT — d'où l'impression que « la caméra marche ailleurs ».
function describeGumError(err: unknown): { reason: string; hint: string } {
  const name = err instanceof DOMException ? err.name : "";
  if (name === "NotAllowedError" || name === "PermissionDeniedError") {
    return {
      reason: "accès refusé par Windows ou le navigateur",
      hint:
        "Vos permissions navigateur sont accordées, mais Windows bloque très probablement Chrome/Edge : " +
        "ouvrez Paramètres Windows → Confidentialité et sécurité → Caméra → activez « Accès à la caméra » " +
        "ET « Autoriser les applications de bureau à accéder à votre caméra » (Chrome/Edge sont des " +
        "applications de bureau ; l'app Caméra Windows fonctionne car c'est une app « Store » — c'est un " +
        "réglage DIFFÉRENT). Faites de même sous Microphone, puis revenez cliquer sur « Réessayer » — " +
        "inutile de recharger la page.",
    };
  }
  if (name === "NotFoundError" || name === "DevicesNotFoundError") {
    return {
      reason: "aucune caméra détectée",
      hint: "Aucune caméra trouvée sur cette machine. Branchez/en allumez une, puis « Réessayer ».",
    };
  }
  if (name === "NotReadableError" || name === "TrackStartError") {
    return {
      reason: "caméra occupée par une autre application",
      hint: "La caméra est utilisée ailleurs (Zoom, OBS, app Caméra, Windows Hello, TeamViewer…). Fermez ces applications puis « Réessayer ».",
    };
  }
  if (name === "OverconstrainedError") {
    return {
      reason: "résolution non supportée",
      hint: "La caméra ne gère pas la résolution demandée — le repli automatique sera utilisé au prochain essai.",
    };
  }
  if (name === "TimeoutError") {
    return {
      reason: "le navigateur n'a jamais répondu",
      hint: "Une invite d'autorisation est peut-être restée ouverte ou masquée (regardez derrière la fenêtre, en haut de l'écran), ou un logiciel de sécurité retient l'accès. Cliquez sur « Réessayer ».",
    };
  }
  return {
    reason: err instanceof Error ? err.message : "erreur inconnue",
    hint: "Cliquez sur « Réessayer » ; si le problème persiste, testez la caméra dans une autre application puis revenez ici.",
  };
}

// ⭐ V3.27 — getUserMedia avec délai de garde : si le navigateur ne répond
// JAMAIS (invite bloquée, périphérique retenu par un autre logiciel…), on
// obtient un diagnostic au lieu du spinner « Initialisation... » éternel.
async function getUserMediaWithTimeout(constraints: MediaStreamConstraints, ms = 10_000): Promise<MediaStream> {
  let timedOut = false;
  const p = navigator.mediaDevices.getUserMedia(constraints);
  const timeout = new Promise<never>((_, reject) => {
    setTimeout(() => {
      timedOut = true;
      reject(new DOMException("getUserMedia sans réponse", "TimeoutError"));
    }, ms);
  });
  try {
    return await Promise.race([p, timeout]);
  } catch (err) {
    if (timedOut) {
      // La permission peut arriver TARD (invite enfin cliquée) : refermer
      // les périphériques pour ne pas laisser un voyant allumé sans flux.
      p.then((s) => s.getTracks().forEach((t) => t.stop())).catch(() => {});
    }
    throw err;
  }
}

export function LiveStudioClient({
  liveId, roomName, title, servantName, servantPortraitUrl, thumbnailUrl,
  status: initialStatus, multistream, scheduledAt = null,
  initialIsPaused = false, initialStartedAt = null, initialPausedAt = null,
  initialOverlayEnabled = false, initialOverlayState = null,
}: LiveStudioClientProps) {
  // ⭐ V4.61 — identité du staff connecté (NextAuth) : passée au chat du
  // studio pour ne JAMAIS lui demander « Choisissez votre nom pour
  // participer » — l'admin qui lance le direct est déjà identifié.
  const { data: sessionStudio } = useSession();
  const [status, setStatus] = useState(initialStatus);
  const [isLive, setIsLive] = useState(initialStatus === "LIVE");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [info, setInfo] = useState("");
  const [cameraOn, setCameraOn] = useState(false);
  const [micOn, setMicOn] = useState(false);
  const [cameraReady, setCameraReady] = useState(false);
  // ⭐ V3.27 — Diagnostic caméra affiché DANS la preview : fini le spinner
  // « Initialisation de la caméra... » ÉTERNEL quand getUserMedia échoue
  // ou ne répond jamais (voyant caméra jamais allumé).
  const [cameraDiag, setCameraDiag] = useState<{ reason: string; hint: string } | null>(null);
  const [screenSharing, setScreenSharing] = useState(false);
  const [streamDuration, setStreamDuration] = useState(0);
  // ⭐ V2.9 — Les anciens états `bitrate`/`latence` (valeurs ALÉATOIRES,
  // jamais mesurées) ont été supprimés : les HUD affichent désormais les
  // vraies métriques (spectateurs, messages, likes) du poll /stats.
  // ⭐ V2.9 — Stats TEMPS RÉEL (fini les bitrates/latence aléatoires) :
  // le studio poll /api/live/[id]/stats toutes les 5 s pendant le direct.
  const [chatMessageCount, setChatMessageCount] = useState(0);
  const [reactionCount, setReactionCount] = useState(0);
  const [likesTotal, setLikesTotal] = useState(0);
  const [youtubeStats, setYoutubeStats] = useState<{ viewCount: number; likeCount: number; commentCount: number } | null>(null);
  const [youtubeConfigured, setYoutubeConfigured] = useState(true);
  const statsPollRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const [activeTab, setActiveTab] = useState<"chat" | "stats" | "health">("chat");
  const [showAdvancedSettings, setShowAdvancedSettings] = useState(false);
  const [showStopModal, setShowStopModal] = useState(false);
  const [youtubeReplayUrl, setYoutubeReplayUrl] = useState("");
  const [fetchingYoutubeReplay, setFetchingYoutubeReplay] = useState(false);
  const [viewerCount, setViewerCount] = useState(0);
  const [isPaused, setIsPaused] = useState(initialIsPaused);
  const [showControls, setShowControls] = useState(true);
  const [sourceMode, setSourceMode] = useState<"webcam" | "encoder">("webcam");
  const [ingressInfo, setIngressInfo] = useState<{ rtmpUrl: string; streamKey: string; obsInstructions: string[] } | null>(null);
  const [copiedField, setCopiedField] = useState("");
  // ⭐ V2.6.2 — Reconnexion auto d'un live déjà en cours (studio refermé puis rouvert)
  const [reconnecting, setReconnecting] = useState(false);
  const reconnectAttemptedRef = useRef(false);
  // ⭐ V3.31 — ÉCRAN PRÉ-DIRECT : compte à rebours vers l'heure programmée
  // (même format que le viewer public) + détection « flux caméra noir »
  // (getUserMedia a RÉUSSI mais aucun frame n'arrive : Windows bloque
  // l'application de bureau → l'écran reste noir SANS diagnostic).
  const [preLiveCountdown, setPreLiveCountdown] = useState("");
  const [blackFeed, setBlackFeed] = useState(false);

  const videoRef = useRef<HTMLVideoElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const overlayStreamRef = useRef<MediaStream | null>(null);
  const localStreamRef = useRef<MediaStream | null>(null);
  const screenStreamRef = useRef<MediaStream | null>(null);
  const roomRef = useRef<Room | null>(null);
  const durationTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const statsTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const viewerPollRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const controlsTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const previewContainerRef = useRef<HTMLDivElement>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const recordedChunksRef = useRef<Blob[]>([]);
  // ⭐ V4.78 — Canvas FIXE 1280×720 (miroir du composite) : il nourrit le
  // MediaRecorder. La diffusion suit l'orientation (canvas dynamique +
  // échange de track), l'enregistrement du replay ne change JAMAIS de
  // dimensions → un seul fichier de replay complet, jamais interrompu.
  const recordingCanvasRef = useRef<HTMLCanvasElement | null>(null);
  useEffect(() => {
    if (typeof document === "undefined") return;
    recordingCanvasRef.current = document.createElement("canvas");
  }, []);

  // ⭐ V4.78 — ORIENTATION DYNAMIQUE (portrait / paysage) — la fonction
  // demandée par le pasteur, refaite SAINEMENT (l'approche V4.71 gelait
  // le track publié → écrans noirs) :
  //  · le canvas composite épouse les dimensions réelles du flux (720×1280
  //    portrait / 1280×720 paysage) — l'aperçu ET la diffusion suivent ;
  //  · À CHAQUE ROTATION PENDANT LE DIRECT : le track PUBLIÉ est ÉCHANGÉ
  //    (unpublish + publish) = renégociation PROPRE côté SFU. Jamais de
    //    changement de résolution À L'INTÉRIEUR d'un même flux RTP (c'était
  //    la cause d'écran noir). L'egress HLS est un RoomComposite : il se
  //    réabonne tout seul à la nouvelle piste ;
  //  · l'enregistrement vient du canvas FIXE séparé → replay intact ;
  //  · AUCUNE applyConstraints : sur mobile la rotation est déjà naturelle
  //    (Chrome/WebView tourne les frames), et forcer width/height
  //    redémarrait la caméra en pleine diffusion.
  const [estPortrait, setEstPortrait] = useState(true);
  // ⭐ V4.79 — MODE D'ORIENTATION COMPOSITE choisi par le pasteur :
  // "auto" suit l'appareil (historique), "portrait"/"paysage" FORCENT le
  // recadrage (crop centré) via le bouton « crop portrait → paysage ».
  const [modeOrientation, setModeOrientation] = useState<"auto" | "portrait" | "paysage">("auto");

  // ⭐ V4.79 — Échange du track composite publié (réutilisé par la rotation
  // de l'appareil ET par le changement de mode forcé) : republier le track
  // captureStream du canvas après un double frame, pour une renégociation
  // propre sans écran noir.
  const echangerTrackComposite = useCallback(async () => {
    const room = roomRef.current;
    const canvas = canvasRef.current;
    if (!room || !canvas) return;
    try {
      // Laisser le MediaOverlay redessiner AU MOINS une frame après le
      // changement d'orientation : le nouveau track démarre avec les
      // BONNES dimensions (portrait ou paysage), pas les anciennes.
      await new Promise<void>((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(() => resolve()))
      );
      const ancienStream = overlayStreamRef.current;
      const ancienTrack = ancienStream?.getVideoTracks()[0] ?? null;
      const nouveauStream = canvas.captureStream(30);
      const nouveauTrack = nouveauStream.getVideoTracks()[0];
      if (!nouveauTrack) return;
      overlayStreamRef.current = nouveauStream;
      try {
        if (ancienTrack) room.localParticipant.unpublishTrack(ancienTrack);
      } catch (err) {
        console.warn("[studio] unpublish ancien track:", err);
      }
      await room.localParticipant.publishTrack(nouveauTrack, {
        source: Track.Source.Camera,
        name: "composite",
      });
      try { ancienTrack?.stop(); } catch {}
      console.log("[studio] Track composite republié (orientation/mode changé — renégociation propre)");
    } catch (err) {
      console.error("[studio] Échange de track échoué:", err);
    }
  }, []);

  // ⭐ V4.79 — changement de mode forcé pendant le direct → renégocier.
  const modePrecedentRef = useRef<"auto" | "portrait" | "paysage">("auto");
  useEffect(() => {
    if (modePrecedentRef.current === modeOrientation) return;
    modePrecedentRef.current = modeOrientation;
    if (!isLive) return;
    echangerTrackComposite();
  }, [modeOrientation, isLive, echangerTrackComposite]);

  useEffect(() => {
    if (typeof window === "undefined" || !window.matchMedia) return;
    const mq = window.matchMedia("(orientation: portrait)");
    setEstPortrait(mq.matches);
    let echangeEnCours = false;
    const majOrientation = async () => {
      setEstPortrait(mq.matches);
      if (!isLive || echangeEnCours) return;
      echangeEnCours = true;
      try {
        await echangerTrackComposite();
      } finally {
        echangeEnCours = false;
      }
    };
    mq.addEventListener("change", majOrientation);
    window.addEventListener("orientationchange", majOrientation);
    return () => {
      mq.removeEventListener("change", majOrientation);
      window.removeEventListener("orientationchange", majOrientation);
    };
  }, [isLive, echangerTrackComposite]);
  // ⭐ V3.37 — VRAI format d'enregistrement choisi par le navigateur (webm
  // sur Chrome/Firefox, mp4 sur iPhone/Safari : l'ancien code forçait webm,
  // format que Safari ne sait PAS enregistrer → aucun replay local sur
  // smartphone). Conservé pour le blob final, l'upload et le nom de fichier.
  const recorderMimeRef = useRef<string>("video/webm");
  // ⭐ V3.37 — Copie locale de secours du replay : blob en mémoire + métas
  // (persistées dans IndexedDB → le panneau de récupération se réaffiche
  // même après rechargement de la page studio).
  const replayBlobRef = useRef<Blob | null>(null);
  const [localReplayMeta, setLocalReplayMeta] = useState<LocalReplayMeta | null>(null);
  const [downloadingReplay, setDownloadingReplay] = useState(false);
  const [retryingUpload, setRetryingUpload] = useState(false);
  // ⭐ V3.27 — Egress RTMP en tâche de fond : promise en vol (attendue au
  // stop ≤ 12 s pour couper proprement) + drapeau « live terminé » pour
  // neutraliser les retours d'egress arrivant après l'arrêt.
  const liveEndedRef = useRef(false);
  const egressInFlightRef = useRef<Promise<void> | null>(null);
  const [isRecording, setIsRecording] = useState(false);
  // ⭐ V3.22 — CHAÎNE DE DIFFUSION DU STUDIO (LiveKit → Agora → Daily) :
  // fournisseur actif + handles des replis (déconnexion propre au stop).
  const [mediaProvider, setMediaProvider] = useState<"livekit" | "agora" | "daily">("livekit");
  const mediaProviderRef = useRef<"livekit" | "agora" | "daily">("livekit");
  const agoraClientRef = useRef<{ leave: () => Promise<void> } | null>(null);
  const agoraTracksRef = useRef<Array<{ stop: () => void }>>([]);
  const dailyCallRef = useRef<{
    join: (opts: Record<string, unknown>) => Promise<void>;
    leave: () => Promise<void>;
    destroy: () => void;
  } | null>(null);

  // ⭐ V3.26 — RÉPARATION « CAMÉRA NOIRE » : attache un flux à l'élément
  // <video> source du canvas et GARANTIT qu'il joue.
  //
  // Contexte : le studio publie (et affiche) le CANVAS composite, nourri par
  // cet élément <video> masqué. React ne rend PAS l'attribut `muted` dans le
  // DOM (bug connu facebook/react#10389) — si la propriété n'est pas
  // effectivement posée AVANT play(), Chrome REFUSE l'autoplay, la vidéo
  // reste à videoWidth = 0, le canvas peint du NOIR… et TOUTE la chaîne en
  // aval (preview du studio, HLS viewers, RTMP YouTube) est noire. On force
  // donc la propriété en JS, avec reprise automatique.
  const attachStreamToVideo = useCallback((stream: MediaStream) => {
    const video = videoRef.current;
    if (!video) return;
    video.srcObject = stream;
    video.muted = true;
    try { video.defaultMuted = true; } catch {}
    const tryPlay = () => { video.play().catch(() => {}); };
    tryPlay();
    // Reprise : certains navigateurs n'autorisent play() qu'une fois les
    // métadonnées arrivées, ou après un léger délai (policy).
    video.addEventListener("loadeddata", tryPlay, { once: true });
    setTimeout(tryPlay, 600);
    setTimeout(tryPlay, 2000);
  }, []);

  // ⭐ V3.27 — RÉPARATION « voyant caméra jamais allumé / spinner infini » :
  // VIDÉO et AUDIO sont demandés SÉPARÉMENT (un micro bloqué par Windows ne
  // doit plus noircir la vidéo, ni l'inverse), chaque demande a un délai de
  // garde (plus de « Initialisation de la caméra... » éternel), et tout
  // échec affiche un PANNEAU DE DIAGNOSTIC directement dans la preview —
  // avec la cause n°1 (Windows bloque les applications de bureau) et un
  // bouton « Réessayer » qui n'exige pas de recharger la page.
  const initCamera = useCallback(async () => {
    setError("");
    setCameraDiag(null);
    if (typeof navigator === "undefined" || !navigator.mediaDevices?.getUserMedia) {
      setCameraDiag({
        reason: "navigateur non compatible",
        hint:
          "Ce navigateur/contexte ne supporte pas getUserMedia. Le studio exige HTTPS (ou localhost) " +
          "et un navigateur récent (Chrome, Edge, Firefox).",
      });
      return;
    }
    // 1) VIDÉO seule — cascade de contraintes (720p → repli générique)
    const videoAttempts: Array<MediaStreamConstraints> = [
      { video: { width: 1280, height: 720, facingMode: "user" } },
      { video: true },
    ];
    let videoStream: MediaStream | null = null;
    let lastVideoErr: unknown = null;
    for (const constraints of videoAttempts) {
      try {
        videoStream = await getUserMediaWithTimeout(constraints);
        break;
      } catch (err) { lastVideoErr = err; }
    }
    // 2) AUDIO seul — INDÉPENDANT : si le micro est bloqué, la vidéo (et le
    //    direct) démarrent quand même, avec un avertissement sonore clair.
    let audioStream: MediaStream | null = null;
    let lastAudioErr: unknown = null;
    try {
      audioStream = await getUserMediaWithTimeout({ audio: true });
    } catch (err) { lastAudioErr = err; }

    if (!videoStream) {
      // Pas de vidéo = pas de direct : diagnostic complet dans la preview.
      setCameraDiag(describeGumError(lastVideoErr));
      return;
    }
    // 3) Fusion vidéo + audio dans le flux local du studio
    const merged = new MediaStream();
    videoStream.getVideoTracks().forEach((t) => merged.addTrack(t));
    if (audioStream) audioStream.getAudioTracks().forEach((t) => merged.addTrack(t));
    localStreamRef.current = merged;
    attachStreamToVideo(merged);
    setCameraReady(true);
    setCameraOn(true);
    setMicOn(merged.getAudioTracks().length > 0);
    if (!audioStream) {
      const d = describeGumError(lastAudioErr);
      setError(
        "⚠ Micro inaccessible — le direct sera diffusé SANS SON. " +
        `Cause probable : ${d.reason}. ${d.hint}`
      );
    }
  }, [attachStreamToVideo]);

  // ⭐ V3.31 — COMPTE À REBOURS PRÉ-DIRECT (même format que le viewer
  // public) : alimente l'écran « Live programmé » de la preview. Ne tourne
  // qu'avant le direct (SCHEDULED), s'arrête net au passage EN DIRECT.
  useEffect(() => {
    if (isLive || status !== "SCHEDULED" || !scheduledAt) {
      setPreLiveCountdown("");
      return;
    }
    const update = () => {
      const target = new Date(scheduledAt).getTime();
      const diff = target - Date.now();
      if (diff <= 0) {
        setPreLiveCountdown("Débute à l'instant…");
        return;
      }
      const days = Math.floor(diff / 86400000);
      const hours = Math.floor((diff % 86400000) / 3600000);
      const minutes = Math.floor((diff % 3600000) / 60000);
      const seconds = Math.floor((diff % 60000) / 1000);
      setPreLiveCountdown(
        days > 0 ? `dans ${days}j ${hours}h ${minutes}m`
        : hours > 0 ? `dans ${hours}h ${minutes}m ${seconds}s`
        : `dans ${minutes}m ${seconds}s`
      );
    };
    update();
    const interval = setInterval(update, 1000);
    return () => clearInterval(interval);
  }, [isLive, status, scheduledAt]);

  // ⭐ V3.31 — DÉTECTEUR « FLUX CAMÉRA NOIR » : getUserMedia peut RÉUSSIR
  // alors qu'aucun frame n'arrive jamais (Windows bloque l'application de
  // bureau, périphérique fantôme…). Avant, le spinner disparaissait
  // (cameraReady = true) et la preview restait NOIRE sans aucune explication
  // — exactement le symptôme remonté (« le fond demeure noir comme ça »).
  // Après 8 s sans le moindre frame, on affiche un bandeau discret avec la
  // cause probable et un bouton « Réessayer » (relance sans rechargement).
  useEffect(() => {
    if (!cameraReady || cameraDiag || isLive || !cameraOn) {
      setBlackFeed(false);
      return;
    }
    let zeroFrameSeconds = 0;
    const probe = setInterval(() => {
      const video = videoRef.current;
      if (!video) return;
      if (video.videoWidth > 0) {
        zeroFrameSeconds = 0;
        setBlackFeed(false);
        return;
      }
      zeroFrameSeconds += 1;
      if (zeroFrameSeconds >= 8) setBlackFeed(true);
    }, 1000);
    return () => clearInterval(probe);
  }, [cameraReady, cameraDiag, isLive, cameraOn]);

  useEffect(() => {
    initCamera();
    return () => {
      if (localStreamRef.current) localStreamRef.current.getTracks().forEach((t) => t.stop());
      if (screenStreamRef.current) screenStreamRef.current.getTracks().forEach((t) => t.stop());
      if (roomRef.current) roomRef.current.disconnect();
      // ⭐ V3.22 — Déconnecter AUSSI les replis (Agora/Daily).
      try { agoraClientRef.current?.leave(); } catch {}
      agoraClientRef.current = null;
      for (const t of agoraTracksRef.current) { try { t.stop(); } catch {} }
      agoraTracksRef.current = [];
      try { dailyCallRef.current?.leave(); } catch {}
      try { dailyCallRef.current?.destroy(); } catch {}
      dailyCallRef.current = null;
      if (durationTimerRef.current) clearInterval(durationTimerRef.current);
      if (statsTimerRef.current) clearInterval(statsTimerRef.current);
      if (viewerPollRef.current) clearInterval(viewerPollRef.current);
      // ⭐ V2.9 — Poll de stats temps réel
      if (statsPollRef.current) clearInterval(statsPollRef.current);
      if (controlsTimeoutRef.current) clearTimeout(controlsTimeoutRef.current);
    };
  }, [initCamera]);

  const toggleCamera = () => {
    if (!localStreamRef.current) return;
    const track = localStreamRef.current.getVideoTracks()[0];
    if (track) { track.enabled = !track.enabled; setCameraOn(track.enabled); }
  };

  const toggleMic = () => {
    if (!localStreamRef.current) return;
    const track = localStreamRef.current.getAudioTracks()[0];
    if (track) { track.enabled = !track.enabled; setMicOn(track.enabled); }
  };

  const togglePause = () => {
    if (!isLive) return;
    const newPaused = !isPaused;
    setIsPaused(newPaused);
    if (localStreamRef.current) {
      const videoTrack = localStreamRef.current.getVideoTracks()[0];
      const audioTrack = localStreamRef.current.getAudioTracks()[0];
      if (videoTrack) videoTrack.enabled = !newPaused && cameraOn;
      if (audioTrack) audioTrack.enabled = !newPaused && micOn;
    }
    if (screenStreamRef.current) {
      const screenTrack = screenStreamRef.current.getVideoTracks()[0];
      if (screenTrack) screenTrack.enabled = !newPaused;
    }
    // Arrêter le minuteur en pause, le reprendre en play
    if (newPaused) {
      if (durationTimerRef.current) { clearInterval(durationTimerRef.current); durationTimerRef.current = null; }
    } else {
      const elapsed = streamDuration;
      const resumeTime = Date.now() - elapsed * 1000;
      durationTimerRef.current = setInterval(() => {
        setStreamDuration(Math.floor((Date.now() - resumeTime) / 1000));
      }, 1000);
    }
    // Notifier les viewers via DataChannel LiveKit (viewers LiveKit uniquement)
    if (roomRef.current) {
      try {
        const msg = JSON.stringify({ action: newPaused ? "pause" : "resume" });
        const encoder = new TextEncoder();
        roomRef.current.localParticipant.publishData(encoder.encode(msg), {
          reliable: true,
          topic: "live-control",
        });
      } catch (err) {
        console.error("[studio] Failed to send pause/resume signal:", err);
      }
    }
    // (YT-pause) Persister l'état de pause en base pour les viewers YouTube
    // (qui ne reçoivent pas le DataChannel LiveKit). Best-effort : on ne
    // bloque pas l'UI si l'API échoue — le signal LiveKit a déjà été envoyé.
    apiFetch(`/api/live/${liveId}/pause`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ paused: newPaused }),
    }).catch((err) => {
      console.error("[studio] Failed to persist pause state for YouTube viewers:", err);
    });
  };

  // ─── Mode encodeur externe (OBS) ───
  const fetchIngressInfo = async () => {
    try {
      const res = await apiFetch(`/api/live/${liveId}/ingress`);
      if (res.ok) {
        const data = await res.json();
        setIngressInfo(data);
      }
    } catch (err) {
      console.error("[studio] Failed to fetch ingress:", err);
    }
  };

  const handleSourceModeChange = (mode: "webcam" | "encoder") => {
    setSourceMode(mode);
    if (mode === "encoder" && !ingressInfo) {
      fetchIngressInfo();
    }
  };

  const copyToClipboard = (text: string, field: string) => {
    navigator.clipboard?.writeText(text).then(() => {
      setCopiedField(field);
      setTimeout(() => setCopiedField(""), 2000);
    });
  };

  const toggleScreenShare = async () => {
    if (screenSharing) {
      if (screenStreamRef.current) {
        screenStreamRef.current.getTracks().forEach((t) => t.stop());
        screenStreamRef.current = null;
      }
      // ⭐ V3.26 — reprise garantie du flux caméra après le partage d'écran
      // (même mécanique que initCamera : muted + play avec retries).
      if (localStreamRef.current) {
        attachStreamToVideo(localStreamRef.current);
      }
      setScreenSharing(false);
    } else {
      try {
        const displayStream = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: false });
        screenStreamRef.current = displayStream;
        // ⭐ V3.26 — attacher avec la même garantie de lecture.
        attachStreamToVideo(displayStream);
        setScreenSharing(true);
        displayStream.getVideoTracks()[0].onended = () => {
          if (localStreamRef.current) {
            attachStreamToVideo(localStreamRef.current);
          }
          if (screenStreamRef.current) {
            screenStreamRef.current.getTracks().forEach((t) => t.stop());
            screenStreamRef.current = null;
          }
          setScreenSharing(false);
        };
      } catch (err) {
        setError("Impossible de partager l'écran. Vérifiez les permissions.");
      }
    }
  };

  // ═══════════════════════════════════════════════════════════════════
  //  ⭐ V3.22 — CONNEXION DU STUDIO À LA CHAÎNE DE DIFFUSION
  //  (LiveKit source de vérité → Agora → Daily, arbitrage serveur).
  //
  //  1. POST /api/live/[id]/stream {role:"publisher"} → le SERVEUR choisit
  //     le fournisseur (chaîne + santé partagée avec les appels Yeshua).
  //  2. Connexion + publication selon le fournisseur (canvas overlay sinon
  //     caméra brute + micro — les MÊMES tracks locales pour les 3).
  //  3. Échec → action « failover » : le serveur fait AVANCER la chaîne et
  //     le studio réessaie immédiatement sur le suivant. Les VIEWERS suivent
  //     tous automatiquement via le polling GET /stream (≤ 12 s).
  // ═══════════════════════════════════════════════════════════════════
  const disconnectAltProviders = () => {
    try { agoraClientRef.current?.leave(); } catch {}
    agoraClientRef.current = null;
    for (const t of agoraTracksRef.current) { try { t.stop(); } catch {} }
    agoraTracksRef.current = [];
    try { dailyCallRef.current?.leave(); } catch {}
    try { dailyCallRef.current?.destroy(); } catch {}
    dailyCallRef.current = null;
  };

  const connectPublisherWithFailover = useCallback(async (opts: { applyPause: boolean }): Promise<"livekit" | "agora" | "daily"> => {
    let lastError = "erreur inconnue";
    for (let attempt = 0; attempt < 3; attempt++) {
      // 1. Bundle serveur (fournisseur arbitré, tokens 100 % serveur)
      // ⭐ V4.66 — timeout 30 s (défaut 8 s) : la route interroge la table
      // LiveMediaProvider + la santé des fournisseurs en base ; Neon froid
      // + LiveKit Cloud lents → « Diffusion impossible: API fetch timeout
      // 8000 ms » à chaque lancement alors que le serveur fonctionnait.
      const res = await apiFetch(`/api/live/${liveId}/stream`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ role: "publisher" }),
        timeoutMs: 30_000,
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.error || `Bundle de diffusion indisponible (HTTP ${res.status})`);
      }
      const bundle = await res.json();
      const provider = (bundle.provider || "livekit") as "livekit" | "agora" | "daily";

      try {
        // ─── LIVEKIT (source de vérité) : chemin historique, inchangé ───
        if (provider === "livekit" && bundle.livekit) {
          const room = new Room({
            adaptiveStream: true,
            dynacast: true,
            videoCaptureDefaults: { resolution: { width: 1280, height: 720 } },
            publishDefaults: { videoCodec: "h264" },
          });
          roomRef.current = room;
          await room.connect(bundle.livekit.url, bundle.livekit.token);

          if (localStreamRef.current) {
            const audioTrack = localStreamRef.current.getAudioTracks()[0];
            // (V2.6.2) reconnexion : respecter l'état de pause AVANT publish
            if (opts.applyPause) {
              const videoTrack = localStreamRef.current.getVideoTracks()[0];
              if (videoTrack) videoTrack.enabled = !isPaused && cameraOn;
              if (audioTrack) audioTrack.enabled = !isPaused && micOn;
            }

            // Publier le canvas composite (overlay) sinon la caméra brute
            let videoPublished = false;
            if (overlayStreamRef.current) {
              const canvasVideoTrack = overlayStreamRef.current.getVideoTracks()[0];
              if (canvasVideoTrack) {
                try {
                  await room.localParticipant.publishTrack(canvasVideoTrack, {
                    source: Track.Source.Camera,
                    name: "composite",
                  });
                  videoPublished = true;
                  console.log("[studio] Canvas composite publié via LiveKit");
                } catch (err) {
                  console.error("[studio] Failed to publish canvas track:", err);
                }
              }
            }
            if (!videoPublished) {
              const videoTrack = localStreamRef.current.getVideoTracks()[0];
              if (videoTrack) {
                await room.localParticipant.publishTrack(videoTrack, { source: Track.Source.Camera });
                console.log("[studio] Caméra brute publiée (fallback)");
              }
            }
            if (audioTrack) await room.localParticipant.publishTrack(audioTrack, { source: Track.Source.Microphone });
          }
          mediaProviderRef.current = "livekit";
          setMediaProvider("livekit");
          return "livekit";
        }

        // ─── AGORA (1ᵉʳ repli) : host + MÊMES tracks locales (custom) ───
        if (provider === "agora" && bundle.agora) {
          const AgoraRTC = (await import("agora-rtc-sdk-ng")).default;
          const client = AgoraRTC.createClient({ mode: "live", codec: "vp8" });
          await client.setClientRole("host");
          await client.join(bundle.agora.appId, bundle.agora.channel, bundle.agora.token, bundle.agora.uid);
          const published: Array<{ stop: () => void }> = [];
          try {
            const micRaw = localStreamRef.current?.getAudioTracks()[0];
            const audioTrack = micRaw
              ? AgoraRTC.createCustomAudioTrack({ mediaStreamTrack: micRaw })
              : await AgoraRTC.createMicrophoneAudioTrack();
            published.push(audioTrack);
            const videoRaw = overlayStreamRef.current?.getVideoTracks()[0]
              ?? localStreamRef.current?.getVideoTracks()[0];
            const videoTrack = videoRaw
              ? AgoraRTC.createCustomVideoTrack({ mediaStreamTrack: videoRaw })
              : await AgoraRTC.createCameraVideoTrack();
            published.push(videoTrack);
            if (opts.applyPause) {
              if (micRaw) micRaw.enabled = !isPaused && micOn;
              const camRaw = localStreamRef.current?.getVideoTracks()[0];
              if (camRaw) camRaw.enabled = !isPaused && cameraOn;
            }
            await client.publish([audioTrack, videoTrack]);
          } catch (publishErr) {
            for (const t of published) { try { t.stop(); } catch {} }
            throw publishErr;
          }
          agoraClientRef.current = client;
          agoraTracksRef.current = published;
          mediaProviderRef.current = "agora";
          setMediaProvider("agora");
          console.log("[studio] Diffusion via Agora (canvas + micro)");
          return "agora";
        }

        // ─── DAILY (dernier repli) ───
        if (provider === "daily" && bundle.daily) {
          const Daily = (await import("@daily-co/daily-js")) as unknown as {
            createCallObject(): NonNullable<typeof dailyCallRef.current>;
          };
          const call = Daily.createCallObject();
          const videoRaw = overlayStreamRef.current?.getVideoTracks()[0]
            ?? localStreamRef.current?.getVideoTracks()[0];
          const audioRaw = localStreamRef.current?.getAudioTracks()[0];
          if (opts.applyPause) {
            if (audioRaw) audioRaw.enabled = !isPaused && micOn;
            const camRaw = localStreamRef.current?.getVideoTracks()[0];
            if (camRaw) camRaw.enabled = !isPaused && cameraOn;
          }
          await call.join({
            url: bundle.daily.url,
            token: bundle.daily.token,
            userName: servantName,
            ...(videoRaw ? { videoSource: videoRaw } : {}),
            ...(audioRaw ? { audioSource: audioRaw } : {}),
          });
          dailyCallRef.current = call;
          mediaProviderRef.current = "daily";
          setMediaProvider("daily");
          console.log("[studio] Diffusion via Daily");
          return "daily";
        }

        throw new Error(`Bundle ${provider} incomplet`);
      } catch (err) {
        lastError = err instanceof Error ? err.message : "erreur";
        console.error(`[studio] Connexion ${provider} échouée:`, lastError);
        // Nettoyer l'état du fournisseur qui vient d'échouer
        try { roomRef.current?.disconnect(); } catch {}
        roomRef.current = null;
        disconnectAltProviders();
        // ⭐ 2. FAILOVER serveur : avancer la chaîne (LiveKit → Agora → Daily)
        try {
          const failoverRes = await apiFetch(`/api/live/${liveId}/stream`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ action: "failover", from: provider }),
            timeoutMs: 30_000,
          });
          const data = await failoverRes.json().catch(() => ({}));
          if (!data.provider) break; // chaîne épuisée → OBS
          setInfo(`Bascule automatique : ${provider === "livekit" ? "LiveKit" : provider} → ${data.provider === "agora" ? "Agora" : data.provider}...`);
        } catch {
          break;
        }
      }
    }
    throw new Error(
      `Tous les serveurs de diffusion ont échoué (${lastError}). ` +
      "Utilisez le mode « Encodeur externe (OBS) » pour diffuser maintenant, " +
      "puis réessayez plus tard.",
    );
  }, [liveId, servantName, isPaused, cameraOn, micOn]);

  const goLive = async () => {
    setLoading(true);
    setError("");
    setInfo("");
    try {
      // ═══ ⭐ V3.26 — ORDRE DES ÉTAPES CORRIGÉ (anomalie « la minuterie
      // démarre avant la stabilisation du bouton Terminer ») ═══
      // AVANT : /api/live/start (statut LIVE en base) → connexion →
      // « EN DIRECT » + minuterie qui court PENDANT que le multistreaming
      // RTMP était encore en configuration → le bouton « Terminer » et la
      // minuterie n'étaient pas stabilisés.
      // NOUVEL ORDRE : (1) connexion au serveur de diffusion → (2) egress
      // HLS → (3) enregistrement local → (4) multistreaming RTMP →
      // (5) /api/live/start (statut LIVE + startedAt = le VRAI début du
      // direct) → (6) SEULEMENT ALORS « EN DIRECT » + minuterie + stats.
      // La minuterie démarre donc une fois la chaîne STABILISÉE, et
      // startedAt (côté viewer) correspond au vrai passage à l'antenne.

      // ─── 1. Connexion au serveur de diffusion (⭐ V3.22 : chaîne
      //     LiveKit → Agora → Daily avec bascule AUTOMATIQUE serveur) ───
      // ⭐ V3.26 : AVANT tout changement d'état — si cette étape échoue,
      // rien n'a été démarré (ni statut DB, ni minuterie) : il n'y a
      // donc PLUS RIEN à annuler (l'ancien code appelait /api/live/stop
      // en compensation d'un /start déjà fait — inutile désormais).
      setInfo("Connexion au serveur de diffusion...");
      const provider = await connectPublisherWithFailover({ applyPause: false });
      setInfo(
        provider === "livekit"
          ? "Connecté à LiveKit — publication du flux..."
          : `Connecté (repli ${provider === "agora" ? "Agora" : "Daily"} — LiveKit indisponible)`,
      );

      // ─── 2. ⭐ V3.22 — MODE YOUTUBE : démarrer l'egress HLS dès
      //     maintenant pour que la playlist soit prête AVANT l'arrivée
      //     des viewers. Best effort — les viewers retombent proprement
      //     en WebRTC si l'egress échoue (quota/plan). ───
      if (provider === "livekit") {
        apiFetch(`/api/live/${liveId}/stream`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action: "hls-start" }),
        }).then((r) => r.json().catch(() => ({}))).then((data: { success?: boolean; reason?: string }) => {
          if (data?.success) {
            console.log("[studio] Egress HLS démarré (mode YouTube — viewers non comptés)");
          } else if (data?.reason) {
            console.warn("[studio] HLS indisponible :", data.reason);
          }
        }).catch(() => {});
      }

      // ─── 3. Enregistrement local du replay (dès la connexion, AVANT
      //     l'egress : le replay ne perd rien du direct) ───
      // ⭐ V4.78 — Le MediaRecorder s'appuie sur le canvas FIXE 1280×720
      // (miroir du composite dessiné par MediaOverlay) : il ne subit NI les
      // changements d'orientation NI les échanges de track — le replay est
      // un seul fichier, complet et lisible. Repli : l'ancien flux canvas.
      let recordStream: MediaStream | null = null;
      const canvasFixe = recordingCanvasRef.current;
      if (canvasFixe && typeof canvasFixe.captureStream === "function") {
        try {
          recordStream = canvasFixe.captureStream(30);
        } catch (err) {
          console.warn("[studio] captureStream du canvas fixe indisponible:", err);
        }
      }
      if (!recordStream) recordStream = overlayStreamRef.current || localStreamRef.current;
      if (recordStream && typeof MediaRecorder !== "undefined" && !mediaRecorderRef.current) {
        try {
          const combinedStream = new MediaStream();
          recordStream.getVideoTracks().forEach((t) => combinedStream.addTrack(t));
          if (localStreamRef.current) {
            localStreamRef.current.getAudioTracks().forEach((t) => combinedStream.addTrack(t));
          }
          // ⭐ V3.37 — webm (Chrome/Firefox) OU mp4 (iPhone/Safari) : l'ancien
          // code forçait webm — format que Safari ne sait PAS enregistrer →
          // AUCUN replay local sur smartphone. On prend le premier format
          // supporté, et on mémorise le CHOIX RÉEL du navigateur (recorder.
          // mimeType) pour le blob final, l'upload et le nom de fichier.
          const mimeSupporte = [
            "video/webm;codecs=vp9,opus",
            "video/webm;codecs=vp8,opus",
            "video/webm",
            "video/mp4",
          ].find((t) => MediaRecorder.isTypeSupported(t));
          const recorder = mimeSupporte
            ? new MediaRecorder(combinedStream, { mimeType: mimeSupporte, videoBitsPerSecond: 2_000_000 })
            : new MediaRecorder(combinedStream, { videoBitsPerSecond: 2_000_000 });
          recorderMimeRef.current = recorder.mimeType || mimeSupporte || "video/webm";
          recordedChunksRef.current = [];
          recorder.ondataavailable = (e) => {
            if (e.data.size > 0) recordedChunksRef.current.push(e.data);
          };
          recorder.start(1000);
          mediaRecorderRef.current = recorder;
          setIsRecording(true);
          console.log("[studio] Enregistrement démarré");
        } catch (err) {
          console.error("[studio] MediaRecorder failed:", err);
        }
      }

      // ─── 4. Démarrer le live côté DB (statut LIVE + startedAt + Tier C
      //     broadcast YouTube) — ⭐ V3.27 : dès la connexion + publication
      //     réussies (la chaîne est prête à diffuser), AVANT l'egress RTMP
      //     qui tourne désormais EN ARRIÈRE-PLAN. La configuration
      //     YouTube/Facebook prend plusieurs secondes : elle ne doit plus
      //     geler le bouton « Go Live » (anomalie « ça prend trop de temps
      //     avant que le live ne démarre ») ni la minuterie.
      //     startedAt (renvoyé par la route) reste l'ancre de la minuterie :
      //     elle démarre au VRAI passage à l'antenne, chaîne stabilisée.
      //     Best effort : le studio continue même si la DB est momentanément
      //     indisponible. ───
      let startedAtIso: string | null = null;
      try {
        // ⭐ V4.66 — le démarrage crée le broadcast YouTube (2 allers-retours
        // vers l'API YouTube) et peut réveiller la base Neon : le DÉPASSEMENT
        // des 8 s du timeout par défaut d'apiFetch faisait afficher
        // « Attention: l'API start a échoué, mais le studio continue » à
        // CHAQUE lancement, alors que le serveur finissait son travail
        // (même anomalie que /stop, corrigée en V3.33 par un timeout relevé).
        // Timeout 30 s + une relance : la route est IDEMPOTENTE
        // (« Le live est déjà en cours » est déjà traité comme un succès).
        const demarrerUneFois = () =>
          apiFetch("/api/live/start", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ liveId }),
            timeoutMs: 30_000,
          });
        let startRes: Response;
        try {
          startRes = await demarrerUneFois();
        } catch (timeoutErr) {
          console.warn("[studio] /api/live/start 1er essai échoué (timeout/réseau), relance…", timeoutErr);
          startRes = await demarrerUneFois();
        }
        // ⭐ V3.26 — startedAt renvoyé par la route (ancrage minuterie).
        const startData = await startRes.json().catch(() => ({}));
        if (!startRes.ok) {
          // « Le live est déjà en cours » = reprise (studio rouvert) :
          // PAS une erreur bloquante — startedAt est déjà en base.
          if (!/déjà en cours/i.test(String(startData.error || ""))) {
            throw new Error(startData.error || "Erreur démarrage");
          }
        }
        if (startData.youtubeBroadcast?.url) {
          setInfo(`✓ Broadcast YouTube pré-créé: ${startData.youtubeBroadcast.url}`);
          console.log("[studio] Broadcast YouTube pré-créé:", startData.youtubeBroadcast);
        }
        if (startData.startedAt) startedAtIso = startData.startedAt;
      } catch (err) {
        console.error("[studio] /api/live/start failed (continuing anyway):", err);
        // ⭐ V4.66 — la raison RÉELLE est affichée (plus de message générique
        // sans cause) — diagnostic immédiat pour l'administrateur.
        setError(
          `Attention: démarrage API échoué (${err instanceof Error ? err.message : "erreur"}) — le studio continue.`,
        );
      }

      // ─── 5. STABILISATION FINALE (⭐ V3.26) : maintenant (et seulement
      //     maintenant) on passe « EN DIRECT » — minuterie ancrée sur le
      //     startedAt réel de la base, bouton « Terminer » stable.
      //     ⭐ V3.27 : le multistreaming se configure en arrière-plan — le
      //     direct démarre immédiatement sur le site (WebRTC), YouTube/
      //     Facebook partent quelques secondes plus tard. ───
      setIsLive(true);
      liveEndedRef.current = false;
      setStatus("LIVE");
      setInfo(
        (provider === "livekit" ? "Vous êtes en direct !" : `Vous êtes en direct via ${provider === "agora" ? "Agora" : "Daily"} (repli automatique).`) +
          (multistream.enabled && mediaProviderRef.current === "livekit"
            ? " Multistreaming en cours de configuration (vous pouvez déjà parler)…"
            : multistream.enabled && mediaProviderRef.current !== "livekit"
            ? " Multistreaming indisponible en mode repli (visible sur le site uniquement)."
            : ""),
      );

      const anchor = startedAtIso ? new Date(startedAtIso).getTime() : Date.now();
      if (durationTimerRef.current) clearInterval(durationTimerRef.current);
      setStreamDuration(Math.max(0, Math.floor((Date.now() - anchor) / 1000)));
      durationTimerRef.current = setInterval(() => {
        setStreamDuration(Math.max(0, Math.floor((Date.now() - anchor) / 1000)));
      }, 1000);

      // ⭐ V2.9 — Stats RÉELLES : plus de bitrate/latence aléatoires —
      // on interroge /stats (viewers, chat, likes, YouTube) toutes
      // les 5 s. (Remplace AUSSI l'ancien poll /viewers séparé.)
      if (statsPollRef.current) clearInterval(statsPollRef.current);
      const pollStats = async () => {
        try {
          const res = await apiFetch(`/api/live/${liveId}/stats`);
          if (!res.ok) return;
          const data = await res.json();
          setViewerCount(data.viewerCount || 0);
          setChatMessageCount(data.chatMessageCount || 0);
          setReactionCount(data.reactionCount || 0);
          setLikesTotal(data.likesTotal || 0);
          setYoutubeStats(data.youtube || null);
          setYoutubeConfigured(!!data.youtubeConfigured);
        } catch {}
      };
      pollStats();
      statsPollRef.current = setInterval(pollStats, 5000);

      // ─── 6. ⭐ V4.57 — EGRESS : ENREGISTREMENT SERVEUR + MULTISTREAM RTMP ───
      // Toujours appelé en LiveKit : l'egress FICHIER (replay MP4 serveur)
      // démarre même SANS multistream configuré — le replay ne dépend plus
      // du seul MediaRecorder du navigateur (studio fermé = replay perdu).
      // Le RTMP YouTube/Facebook/… part en plus si le multistream est
      // configuré. La configuration egress (listEgress + création par
      // destination + poignée de main) prend de 3 à 10 s : elle s'exécute
      // en parallèle et rapporte son résultat dans les bandeaux. Le
      // « Terminer » reste utilisable pendant la configuration : l'arrêt
      // attend l'egress en vol (≤ 12 s) pour couper proprement.
      if (mediaProviderRef.current === "livekit") {
        const egressTask = (async () => {
          try {
            const egressRes = await apiFetch(`/api/live/${liveId}/egress`, {
              method: "POST",
              headers: { "Content-Type": "application/json" },
            });
            const egressData = await egressRes.json().catch(() => ({}));
            console.log("[studio] Egress response:", egressData);
            if (liveEndedRef.current) return; // arrêté entre-temps : ne pas écraser les bandeaux
            if (!egressRes.ok) {
              const errMsg = egressData.error || `HTTP ${egressRes.status}`;
              const diag = egressData.diagnostic ? `\n${egressData.diagnostic.join("\n")}` : "";
              setInfo(`⚠ Egress échoué: ${errMsg}${diag}`);
              setError(`Egress: ${errMsg}${diag}`);
              return;
            }
            // Enregistrement serveur (replay MP4 de secours au navigateur)
            if (egressData.recording?.started) {
              setInfo(
                egressData.recording.reused
                  ? "✓ Enregistrement serveur du replay déjà actif"
                  : "✓ Enregistrement serveur du replay démarré (secours au navigateur)"
              );
            } else if (egressData.recording?.error) {
              setError(`Enregistrement serveur: ${egressData.recording.error}`);
            }
            // Multistream RTMP
            const raisonSkip = egressData.rtmpSkippedReason as string | null;
            if (raisonSkip) {
              setInfo(`⚠ Diffusion YouTube/Facebook NON démarrée — ${raisonSkip}`);
            } else if (egressData.totalStarted > 0) {
              const reused = (egressData.results || []).some((r: { reused?: boolean }) => r.reused);
              setInfo(`✓ Multistreaming actif (${egressData.totalStarted} destination(s))${reused ? " — egress réutilisé" : ""}`);
              // ⭐ V4.57 — LE BROADCAST YOUTUBE DOIT PASSER EN « LIVE » :
              // enableAutoStart ne déclenche pas toujours le démarrage réel
              // (la chaîne restait HORS LIGNE pendant que le flux coulait).
              // La transition est tentée côté serveur à l'egress, puis ici
              // à 25 s et 60 s — le flux RTMP doit couler pour que YouTube
              // accepte la transition. Best-effort (silencieux au pire).
              const tenterTransition = (raison: string) => {
                apiFetch(`/api/live/${liveId}/youtube-transition`, { method: "POST" })
                  .then((r) => r.json().catch(() => ({})))
                  .then((d) => {
                    if (d?.ok || d?.skipped) {
                      console.log(`[studio] Transition YouTube (${raison}) : OK`, d);
                    } else {
                      console.warn(`[studio] Transition YouTube (${raison}) : échec`, d);
                    }
                  })
                  .catch(() => {});
              };
              setTimeout(() => { if (!liveEndedRef.current) tenterTransition("t+25s"); }, 25_000);
              setTimeout(() => { if (!liveEndedRef.current) tenterTransition("t+60s"); }, 60_000);
            } else if (egressData.totalFailed > 0) {
              const failed = (egressData.results || [])
                .filter((r: { egressId: string | null }) => !r.egressId)
                .map((r: { name: string; error?: string }) => `${r.name}: ${r.error || "échec"}`)
                .join(", ");
              setInfo(`⚠ Multistreaming: ${egressData.totalFailed} échec(s) — ${failed}`);
              setError(`RTMP échoué: ${failed}`);
            }
          } catch (err) {
            console.error("[studio] Failed to start egress:", err);
            if (!liveEndedRef.current) setError(`Egress: ${err instanceof Error ? err.message : "erreur"}`);
          }
        })();
        egressInFlightRef.current = egressTask.then(
          () => { egressInFlightRef.current = null; },
          () => { egressInFlightRef.current = null; },
        );
      }

    } catch (err) {
      // La connexion de diffusion a échoué : ⭐ V3.26 — le statut DB
      // n'étant plus modifié avant la connexion, il n'y a RIEN à annuler.
      const errMsg = err instanceof Error ? err.message : "erreur inconnue";
      console.error("[studio] Connexion de diffusion échouée:", errMsg);
      setError(`Diffusion impossible: ${errMsg}. Les viewers ne pourront pas voir le flux.`);
      setInfo("⚠ Tous les serveurs de diffusion sont indisponibles — passez en mode « Encodeur externe (OBS) ».");
      // Nettoyer ce qui a pu démarrer localement (recorder) :
      try {
        if (mediaRecorderRef.current && mediaRecorderRef.current.state !== "inactive") {
          mediaRecorderRef.current.stop();
        }
      } catch {}
      mediaRecorderRef.current = null;
      setIsRecording(false);
    } finally {
      setLoading(false);
    }
  };

  // ═══════════════════════════════════════════════════════════════════
  //  ⭐ V2.6.2 — RECONNEXION AUTOMATIQUE D'UN LIVE DÉJÀ EN COURS
  // ═══════════════════════════════════════════════════════════════════
  // Scénario corrigé : l'admin met le live en pause, SORT du module, puis
  // REVIENT. Avant : le studio affichait « en lecture » avec des tracks
  // locaux non publiés (room déconnectée) et une durée repartie de zéro.
  // Maintenant : on se RECONNECTE à la room LiveKit, on republie les tracks
  // (en respectant l'état de pause persisté), on restaure la durée réelle
  // depuis startedAt et on réutilise l'egress RTMP existant (zéro doublon).
  // ═══════════════════════════════════════════════════════════════════
  const reconnectLive = useCallback(async () => {
    if (roomRef.current || agoraClientRef.current || dailyCallRef.current) return; // déjà connecté
    setReconnecting(true);
    setInfo("Reconnexion à la diffusion en cours...");
    try {
      // 1. (⭐ V3.22) Connexion au fournisseur arbitré (chaîne LiveKit →
      //    Agora → Daily avec bascule serveur) — PAS d'appel à
      //    /api/live/start (le live est déjà LIVE en base ; re-démarrer
      //    remettrait startedAt à zéro, d'où l'ancien bug « ça reprend à
      //    zéro »). applyPause=true : tracks désactivées si isPaused.
      await connectPublisherWithFailover({ applyPause: true });

      // ⭐ V3.22 — Anticiper l'egress HLS après reconnexion (mode YouTube).
      if (mediaProviderRef.current === "livekit") {
        apiFetch(`/api/live/${liveId}/stream`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action: "hls-start" }),
        }).then((r) => r.json().catch(() => ({}))).then((data: { success?: boolean }) => {
          if (data?.success) console.log("[studio/reconnect] Egress HLS actif (mode YouTube)");
        }).catch(() => {});
      }

      // 3. Restaurer la durée RÉELLE depuis la base (startedAt) :
      //    - en pause → minuterie gelée à (pausedAt - startedAt)
      //    - sinon    → minuterie live (now - startedAt)
      if (initialStartedAt) {
        const started = new Date(initialStartedAt).getTime();
        if (isPaused && initialPausedAt) {
          setStreamDuration(Math.max(0, Math.floor((new Date(initialPausedAt).getTime() - started) / 1000)));
        } else if (!isPaused) {
          setStreamDuration(Math.max(0, Math.floor((Date.now() - started) / 1000)));
          if (durationTimerRef.current) clearInterval(durationTimerRef.current);
          const anchor = started;
          durationTimerRef.current = setInterval(() => {
            setStreamDuration(Math.max(0, Math.floor((Date.now() - anchor) / 1000)));
          }, 1000);
        }
      }

      // 4. ⭐ V2.9 — Stats RÉELLES (reconnexion) : même poll /stats que
      // goLive — plus de valeurs aléatoires.
      if (statsPollRef.current) clearInterval(statsPollRef.current);
      const pollStatsReconnect = async () => {
        try {
          const res = await apiFetch(`/api/live/${liveId}/stats`);
          if (!res.ok) return;
          const data = await res.json();
          setViewerCount(data.viewerCount || 0);
          setChatMessageCount(data.chatMessageCount || 0);
          setReactionCount(data.reactionCount || 0);
          setLikesTotal(data.likesTotal || 0);
          setYoutubeStats(data.youtube || null);
          setYoutubeConfigured(!!data.youtubeConfigured);
        } catch {}
      };
      pollStatsReconnect();
      statsPollRef.current = setInterval(pollStatsReconnect, 5000);

      // 5. Redémarrer l'enregistrement local (replay de la session courante)
      const recordStream = overlayStreamRef.current || localStreamRef.current;
      if (recordStream && typeof MediaRecorder !== "undefined" && !mediaRecorderRef.current) {
        try {
          const combinedStream = new MediaStream();
          recordStream.getVideoTracks().forEach((t) => combinedStream.addTrack(t));
          if (localStreamRef.current) {
            localStreamRef.current.getAudioTracks().forEach((t) => combinedStream.addTrack(t));
          }
          // ⭐ V3.37 — même cascade webm/mp4 que goLive (Safari/iPhone).
          const mimeSupporte = [
            "video/webm;codecs=vp9,opus",
            "video/webm;codecs=vp8,opus",
            "video/webm",
            "video/mp4",
          ].find((t) => MediaRecorder.isTypeSupported(t));
          const recorder = mimeSupporte
            ? new MediaRecorder(combinedStream, { mimeType: mimeSupporte, videoBitsPerSecond: 2_000_000 })
            : new MediaRecorder(combinedStream, { videoBitsPerSecond: 2_000_000 });
          recorderMimeRef.current = recorder.mimeType || mimeSupporte || "video/webm";
          recordedChunksRef.current = [];
          recorder.ondataavailable = (e) => {
            if (e.data.size > 0) recordedChunksRef.current.push(e.data);
          };
          recorder.start(1000);
          mediaRecorderRef.current = recorder;
          setIsRecording(true);
        } catch (err) {
          console.error("[studio/reconnect] MediaRecorder failed:", err);
        }
      }

      // 6. Egress RTMP : la route est idempotente (V2.6.2) — elle RÉUTILISE
      //    l'egress actif pour cette room au lieu d'en démarrer un doublon.
      //    (⭐ V3.22 : LiveKit uniquement — l'egress RTMP lit la room.)
      if (multistream.enabled && mediaProviderRef.current === "livekit") {
        try {
          const egressRes = await apiFetch(`/api/live/${liveId}/egress`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
          });
          const egressData = await egressRes.json().catch(() => ({}));
          if (egressRes.ok && egressData.totalStarted > 0) {
            const reused = (egressData.results || []).some((r: { reused?: boolean }) => r.reused);
            setInfo(
              isPaused
                ? `✓ Reconnecté — diffusion en pause${reused ? " (egress réutilisé)" : ""}`
                : `✓ Reconnecté à la diffusion${reused ? " (egress réutilisé)" : ""}`
            );
          } else {
            const failed = (egressData.results || [])
              .filter((r: { egressId: string | null }) => !r.egressId)
              .map((r: { name: string; error?: string }) => `${r.name}: ${r.error || "échec"}`)
              .join(", ");
            if (failed) setInfo(`⚠ Multistreaming: ${failed}`);
          }
        } catch (err) {
          console.error("[studio/reconnect] Egress failed:", err);
        }
      } else {
        setInfo(isPaused ? "Reconnecté — diffusion en pause" : "Reconnecté à la diffusion");
      }
    } catch (err) {
      console.error("[studio/reconnect] Failed:", err);
      setError(
        `Reconnexion impossible : ${err instanceof Error ? err.message : "erreur"}. ` +
        "Le live continue côté YouTube avec la dernière image publiée."
      );
    } finally {
      setReconnecting(false);
    }
  }, [liveId, servantName, multistream.enabled, isPaused, cameraOn, micOn, initialStartedAt, initialPausedAt, connectPublisherWithFailover]);

  // Déclencher la reconnexion une seule fois, quand on arrive sur un live
  // déjà LIVE ET que la caméra est prête (les tracks existent avant publish).
  useEffect(() => {
    if (
      initialStatus === "LIVE" &&
      cameraReady &&
      !reconnectAttemptedRef.current &&
      !roomRef.current
    ) {
      reconnectAttemptedRef.current = true;
      reconnectLive();
    }
  }, [cameraReady, initialStatus, reconnectLive]);

  // ─── ⭐ V3.37 — RÉCUPÉRATION POST-RECHARGEMENT de la copie locale ───
  // Si l'upload R2 du replay a échoué à l'arrêt du live, la vidéo complète
  // est restée sauvegardée sur CET appareil (IndexedDB). En rouvrant le
  // studio (rechargement, retour arrière, autre onglet), le panneau de
  // secours doit se réafficher avec le bouton « Télécharger la vidéo ».
  useEffect(() => {
    let annule = false;
    getLocalReplay(liveId)
      .then((rec) => {
        if (annule || !rec) return;
        replayBlobRef.current = rec.blob;
        setLocalReplayMeta({
          liveId: rec.liveId,
          title: rec.title,
          savedAt: rec.savedAt,
          sizeBytes: rec.sizeBytes,
          mimeType: rec.mimeType,
          uploadFailed: rec.uploadFailed,
        });
      })
      .catch(() => {});
    return () => { annule = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [liveId]);

  // ─── Récupérer l'URL YouTube du replay (auto ou manuel) ───
  const handleFetchYoutubeReplay = async () => {
    setFetchingYoutubeReplay(true);
    try {
      const res = await apiFetch(`/api/live/${liveId}/youtube-replay`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(youtubeReplayUrl ? { youtubeUrl: youtubeReplayUrl } : {}),
      });
      const data = await res.json();
      if (res.ok && data.youtubeUrl) {
        setYoutubeReplayUrl(data.youtubeUrl);
        setInfo(`✓ URL YouTube récupérée: ${data.source === "manual" ? "saisie manuelle" : data.source === "oauth" ? "API YouTube" : "recherche"}`);
      } else {
        setError(data.error || "Impossible de récupérer l'URL YouTube");
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Erreur");
    } finally {
      setFetchingYoutubeReplay(false);
    }
  };

  // ⭐ V3.33 — Appel /api/live/stop RÉSILIENT : timeout relevé (25 s) +
  // retries + vérification du statut réel entre chaque tentative. Avant,
  // un unique appel plafonné à 8 s échouait en boucle (« API fetch timeout
  // 8000 milliseconds ») alors que l'arrêt avait souvent DÉJÀ eu lieu côté
  // serveur — et le studio restait bloqué « EN DIRECT ».
  const stopLiveServerSide = async (): Promise<void> => {
    const MAX_ATTEMPTS = 3;
    let lastErr: unknown = null;
    for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
      try {
        const res = await apiFetch("/api/live/stop", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ liveId }),
          // ⭐ V3.33 — le nettoyage serveur (LiveKit + YouTube + archivage)
          // dépasse légitimement les 8 s par défaut → plafond relevé pour
          // CET appel uniquement (les autres appels restent à 8 s).
          timeoutMs: 25_000,
        });
        if (res.ok) return;
        const data = await res.json().catch(() => ({}));
        throw new Error(data.error || `Erreur arrêt (HTTP ${res.status})`);
      } catch (err) {
        lastErr = err;
        // L'arrêt a peut-être DÉJÀ eu lieu (la route marque ENDED en base
        // EN PREMIER) : vérifier le statut réel avant de re-tenter.
        try {
          const statsRes = await apiFetch(`/api/live/${liveId}/stats`);
          if (statsRes.ok) {
            const stats = await statsRes.json();
            if (stats.status === "ENDED") return;
          }
        } catch { /* stats indisponible — on retente */ }
        if (attempt < MAX_ATTEMPTS) {
          setInfo(`Arrêt de la diffusion… (tentative ${attempt + 1}/${MAX_ATTEMPTS})`);
          await new Promise((r) => setTimeout(r, 2000));
        }
      }
    }
    throw lastErr instanceof Error ? lastErr : new Error("Arrêt impossible");
  };

  // ─── ⭐ V3.37 — UPLOAD DU REPLAY (fonction réutilisable) ───
  // Extraite de confirmStopLive pour servir AUSSI au bouton « Réessayer
  // l'upload » du panneau de secours. Petit fichier (≤ 4 Mo) : upload via
  // API (FormData). Gros fichier : URL pré-signée R2 + PUT direct navigateur
  // (3 tentatives, vrai code d'erreur XML extrait). Le Content-Type suit le
  // VRAI format du blob (webm ou mp4 — l'ancien code forçait webm, ce qui
  // cassait les replay enregistrés en mp4 sur iPhone/Safari).
  const uploadReplayBlob = useCallback(
    async (blob: Blob): Promise<string> => {
      const sizeMB = blob.size / 1024 / 1024;
      const mimeType = blob.type || recorderMimeRef.current || "video/webm";
      const ext = mimeType.includes("mp4") ? "mp4" : "webm";

      if (sizeMB <= 4) {
        // Petit fichier : upload direct via API (FormData) — la route met à
        // jour le live ET la vidéo (Replay) déjà archivée par /stop.
        const formData = new FormData();
        formData.append("file", blob, `replay.${ext}`);
        formData.append("liveId", liveId);
        const uploadRes = await apiFetch(`/api/live/${liveId}/recording`, {
          method: "POST",
          body: formData,
          // Un upload 4 Mo peut légitimement dépasser le plafond par défaut.
          timeoutMs: 60_000,
        });
        if (uploadRes.ok) {
          const data = await uploadRes.json();
          console.log("[studio] Replay uploadé (API):", data.recordingUrl);
          return data.recordingUrl as string;
        }
        const errData = await uploadRes.json().catch(() => ({}));
        throw new Error(errData.error || `HTTP ${uploadRes.status}`);
      }

      // ⭐ V4.71/V4.77 — STOCKAGE GITHUB du ministère (comme galerie/annonces) :
      //   ≤ 400 Mo → envoi par MORCEAUX direct vers GitHub (pipeline des
      //   annonces : assemblage SUR DISQUE côté serveur, RELEASES au-delà
      //   de 50 Mo) ;
      //   > 400 Mo → relais R2 (morceaux pré-signés) puis le serveur
      //   transfère R2 → GitHub RELEASES en STREAMING (mémoire constante)
      //   — jusqu'à 2 Go par fichier.
      if (sizeMB <= 400) {
        setInfo(
          `Direct arrêté ✓ — Envoi du replay vers le stockage GitHub (${Math.round(sizeMB)} Mo) — patientez...`
        );
        const fichierReplay = new File([blob], `replay-${liveId}.${ext}`, { type: mimeType });
        const media = await envoyerMediaFichier({
          apiBase: "/admin/api/videos",
          fichier: fichierReplay,
          kind: "video",
          onProgress: (pourcentage, info) => {
            setInfo(
              `Upload du replay vers GitHub… ${pourcentage}%${info ? ` · ${info}` : ""}`
            );
          },
        });
        console.log("[studio] Replay publié (GitHub):", media.url);
        // ⭐ V3.33 — Persister l'URL GitHub sur le live + la vidéo (Replay)
        // archivée par /stop (mode JSON de /recording — zéro re-transfert).
        try {
          await apiFetch(`/api/live/${liveId}/recording`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ recordingUrl: media.url }),
          });
        } catch (persistErr) {
          console.error("[studio] Persistance recordingUrl GitHub échouée:", persistErr);
        }
        return media.url as string;
      }

      // > 200 Mo : relais R2 (morceaux pré-signés côté navigateur), puis le
      // serveur transfère l'objet vers GitHub RELEASES en STREAMING dès le
      // commit (after() de /recording) — mémoire constante, jusqu'à 2 Go.
      setInfo(
        `Direct arrêté ✓ — Replay de ${Math.round(sizeMB)} Mo : relais cloud puis transfert vers GitHub Releases — patientez...`
      );
      const { publicUrl } = await uploaderSequentielVersR2({
        endpoint: `/api/live/${liveId}/multipart`,
        fichier: blob,
        contentType: mimeType,
        onProgression: (pourcent, details) => {
          setInfo(
            `Upload du relais… ${pourcent}%${
              details ? ` · partie ${details.partie}/${details.total}` : ""
            }`
          );
        },
      });
      console.log("[studio] Replay relais (R2 séquentiel):", publicUrl);
      // ⭐ V3.33 — Persister l'URL R2 sur le live + la vidéo (Replay)
      // archivée par /stop (mode JSON de /recording — zéro re-transfert).
      // Le transfert vers GitHub Releases est fait automatiquement par le
      // serveur juste après (after() — streaming, jusqu'à 2 Go).
      try {
        await apiFetch(`/api/live/${liveId}/recording`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ recordingUrl: publicUrl }),
        });
      } catch (persistErr) {
        console.error("[studio] Persistance recordingUrl R2 échouée:", persistErr);
      }
      return publicUrl as string;
    },
    [liveId]
  );

  // ─── ⭐ V3.37 — PANNEAU DE SECOURS : télécharger la copie locale ───
  // (blob en mémoire, sinon relû depuis IndexedDB — fonctionne même après
  // un rechargement de la page studio).
  const handleDownloadLocalReplay = async () => {
    let blob = replayBlobRef.current;
    if (!blob) {
      const rec = await getLocalReplay(liveId).catch(() => null);
      blob = rec?.blob ?? null;
      if (blob) replayBlobRef.current = blob;
    }
    if (!blob || blob.size === 0) {
      setError(
        "Enregistrement local introuvable sur cet appareil (il a peut-être été supprimé, " +
        "ou le live a été fait depuis un autre appareil/navigateur)."
      );
      return;
    }
    setDownloadingReplay(true);
    try {
      const meta = localReplayMeta;
      const ok = telechargerBlob(
        blob,
        nomFichierReplay(title, blob.type || meta?.mimeType || "video/webm", meta?.savedAt || new Date().toISOString())
      );
      setInfo(
        ok
          ? `Téléchargement de la vidéo lancé (${tailleLisible(blob.size)}) — selon le navigateur, elle arrive dans Téléchargements (PC/Android) ou Fichiers (iPhone/iPad).`
          : "Le navigateur a refusé le téléchargement automatique — réessayez, ou utilisez le partage via le menu du navigateur."
      );
      if (!ok) setError("Téléchargement impossible (navigateur).");
    } finally {
      setDownloadingReplay(false);
    }
  };

  // ─── ⭐ V3.37 — PANNEAU DE SECOURS : réessayer l'upload R2 ───
  const handleRetryUploadReplay = async () => {
    let blob = replayBlobRef.current;
    if (!blob) {
      const rec = await getLocalReplay(liveId).catch(() => null);
      blob = rec?.blob ?? null;
      if (blob) replayBlobRef.current = blob;
    }
    if (!blob || blob.size === 0) {
      setError("Enregistrement local introuvable sur cet appareil.");
      return;
    }
    setRetryingUpload(true);
    setError("");
    setInfo(`Nouvelle tentative d'upload du replay (${tailleLisible(blob.size)})...`);
    try {
      const url = await uploadReplayBlob(blob);
      // Succès → la copie locale devient inutile.
      await deleteLocalReplay(liveId).catch(() => {});
      replayBlobRef.current = null;
      setLocalReplayMeta(null);
      setInfo(`✓ Replay uploadé avec succès (${url}) — redirection vers le module Vidéos...`);
      setTimeout(() => { window.location.href = "/admin/videos"; }, 2000);
    } catch (err) {
      const errMsg = err instanceof Error ? err.message : "erreur inconnue";
      setError(`Nouvel échec d'upload : ${errMsg} — la copie locale reste disponible, vous pouvez télécharger la vidéo.`);
      setInfo("");
    } finally {
      setRetryingUpload(false);
    }
  };

  // ─── ⭐ V3.37 — PANNEAU DE SECOURS : supprimer la copie locale ───
  const handleDeleteLocalReplay = async () => {
    await deleteLocalReplay(liveId).catch(() => {});
    replayBlobRef.current = null;
    setLocalReplayMeta(null);
    setInfo("Copie locale supprimée de cet appareil.");
  };

  const confirmStopLive = async () => {
    // ─── Si l'admin a collé une URL YouTube, la persister avant le stop ───
    if (youtubeReplayUrl.trim()) {
      try {
        await apiFetch(`/api/live/${liveId}/youtube-replay`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ youtubeUrl: youtubeReplayUrl.trim() }),
        });
      } catch {}
    }
    setShowStopModal(false);
    setLoading(true);
    setError("");
    setInfo("Arrêt de la diffusion...");
    try {
      // ⭐ V3.27 — Si l'egress RTMP est encore en configuration en
      // arrière-plan (Go Live rapide), attendre qu'il se termine (≤ 12 s)
      // AVANT le démontage serveur : /stop coupe alors l'egress proprement.
      // Sans cela, un egress « fantôme » démarré après le /stop continuerait
      // de diffuser vers YouTube (fenêtre de course restante de l'anomalie
      // « YouTube continuait après l'arrêt », déjà corrigée côté serveur).
      if (egressInFlightRef.current) {
        try {
          await Promise.race([
            egressInFlightRef.current,
            new Promise((resolve) => setTimeout(resolve, 12_000)),
          ]);
        } catch {}
      }
      liveEndedRef.current = true;

      // ─── Arrêter le MediaRecorder et récupérer le blob ───
      // ⭐ V3.37 : le blob utilise le VRAI format d'enregistrement
      // (webm ou mp4 selon le navigateur — cf. recorderMimeRef).
      let recordingBlob: Blob | null = null;
      if (mediaRecorderRef.current && mediaRecorderRef.current.state !== "inactive") {
        recordingBlob = await new Promise<Blob | null>((resolve) => {
          const recorder = mediaRecorderRef.current!;
          recorder.onstop = () => {
            if (recordedChunksRef.current.length > 0) {
              const blob = new Blob(recordedChunksRef.current, {
                type: recorder.mimeType || recorderMimeRef.current || "video/webm",
              });
              resolve(blob);
            } else {
              resolve(null);
            }
          };
          recorder.stop();
        });
        setIsRecording(false);
        console.log(`[studio] Enregistrement arrêté — ${recordingBlob ? Math.round(recordingBlob.size / 1024 / 1024) : 0}MB`);
      }

      if (roomRef.current) { roomRef.current.disconnect(); roomRef.current = null; }
      // ⭐ V3.22 — Déconnecter AUSSI les replis (Agora/Daily) : le stop
      // doit couper TOUTES les formes de diffusion, comme pour LiveKit.
      disconnectAltProviders();

      // ─── ⭐ V3.33 — ARRÊTER LA DIFFUSION SERVEUR AVANT TOUT UPLOAD ───
      // Anomalie remontée par le pasteur : « je clique Terminer → API fetch
      // timeout 8000 ms /api/live/stop → ça ne s'arrête pas ». AVANT :
      // l'upload du replay (plusieurs minutes pour un long direct) se
      // faisait AVANT /api/live/stop → YouTube continuait de diffuser
      // pendant TOUT l'upload ; puis le /stop (nettoyage LiveKit +
      // transition YouTube + archivage) dépassait le timeout client de 8 s
      // → erreur en boucle, impossible d'arrêter le live. NOUVEL ORDRE :
      //   1. /api/live/stop D'ABORD — le serveur marque ENDED en base
      //      immédiatement (viewers coupés net, YouTube voit l'ingest
      //      disparaître) ;
      //   2. upload du replay ENSUITE (le direct est déjà terminé) ;
      //   3. l'URL du replay est persistée sur le live + la vidéo (Replay)
      //      via /api/live/[id]/recording.
      await stopLiveServerSide();
      setIsLive(false);
      setStatus("ENDED");
      if (durationTimerRef.current) clearInterval(durationTimerRef.current);
      if (statsTimerRef.current) clearInterval(statsTimerRef.current);
      if (viewerPollRef.current) clearInterval(viewerPollRef.current);
      // ⭐ V2.9 — Poll de stats temps réel
      if (statsPollRef.current) clearInterval(statsPollRef.current);

      // ─── ⭐ V3.37 — Uploader le replay APRÈS l'arrêt, AVEC FILET DE
      //     SÉCURITÉ LOCAL ───
      // Nouvel ordre de priorités (demande du pasteur : « si après le live
      // le site R2 ne marche pas, je veux quand même pouvoir télécharger
      // le fichier vidéo du live, automatiquement, sur PC ou smartphone,
      // pour le réuploader et le retravailler ») :
      //   1. SAUVEGARDE DURABLE DU BLOB SUR CET APPAREIL (IndexedDB) AVANT
      //      toute tentative d'upload — quoi qu'il arrive ensuite (échec
      //      R2, crash de page, navigation), la vidéo complète reste
      //      récupérable depuis ce studio ET depuis le module Vidéos ;
      //   2. upload (≤ 4 Mo API / > 4 Mo presign R2, 3 tentatives) ;
      //   3. succès → la copie locale devient inutile → suppression ;
      //      échec → TÉLÉCHARGEMENT AUTOMATIQUE robuste + PAS de
      //      redirection auto (l'ancien code quittait la page 2 s après
      //      l'échec → le fichier était perdu si le téléchargement
      //      n'était pas parti) + panneau de secours avec bouton
      //      « Télécharger la vidéo » et « Réessayer l'upload ».
      let uploadFailed = false;
      if (recordingBlob && recordingBlob.size > 0) {
        const sizeMB = recordingBlob.size / 1024 / 1024;

        // ─── 1. Copie locale durable AVANT tout upload ───
        replayBlobRef.current = recordingBlob;
        const savedAtIso = new Date().toISOString();
        setLocalReplayMeta({
          liveId,
          title,
          savedAt: savedAtIso,
          sizeBytes: recordingBlob.size,
          mimeType: recordingBlob.type || recorderMimeRef.current || "video/webm",
          uploadFailed: false,
        });
        const sauvegardeLocale = saveLocalReplay({
          liveId,
          title,
          blob: recordingBlob,
          uploadFailed: false,
        });

        // ─── 2. Upload (best effort) ───
        setInfo(`Direct arrêté ✓ — Upload du replay (${Math.round(sizeMB)} Mo)...`);
        try {
          await uploadReplayBlob(recordingBlob);
          // ─── 3a. Succès : la copie locale est devenue inutile → on la
          //     retire (après stabilisation de la sauvegarde, sinon la
          //     suppression passe AVANT l'écriture IndexedDB en vol).
          await sauvegardeLocale.catch(() => {});
          await deleteLocalReplay(liveId).catch(() => {});
          replayBlobRef.current = null;
          setLocalReplayMeta(null);
          setInfo(`✓ Replay uploadé (${Math.round(sizeMB)} Mo)`);
        } catch (err) {
          // ─── 3b. Échec R2 : filet de sécurité local complet ───
          uploadFailed = true;
          const errMsg = err instanceof Error ? err.message : "erreur inconnue";
          console.error("[studio] Upload replay failed:", errMsg);
          setError(`Upload replay échoué: ${errMsg}`);
          // Marquer la copie IndexedDB comme « à récupérer » (bannières du
          // studio ET du module Vidéos) — sans ré-écrire le blob.
          await sauvegardeLocale.catch(() => {});
          await updateLocalReplayFlags(liveId, { uploadFailed: true }).catch(() => {});
          setLocalReplayMeta((prev) =>
            prev ? { ...prev, uploadFailed: true } : prev
          );
          // ⭐ V3.37 — TÉLÉCHARGEMENT AUTOMATIQUE ROBUSTE : l'URL objet est
          // conservée 60 s (l'ancienne révocation immédiate pouvait couper
          // le téléchargement en cours sur Safari/Firefox) et le nom de
          // fichier est lisible (replay-<titre>-<date>.webm|mp4).
          const autoOk = telechargerBlob(
            recordingBlob,
            nomFichierReplay(title, recordingBlob.type || recorderMimeRef.current, savedAtIso)
          );
          setInfo(
            "Direct terminé ✓ — l'envoi du replay vers R2 a échoué, MAIS la vidéo complète " +
            `(${tailleLisible(recordingBlob.size)}) est préservée sur cet appareil` +
            (autoOk
              ? " et son téléchargement vient d'être lancé automatiquement."
              : " — cliquez sur « Télécharger la vidéo » ci-dessous (le navigateur a bloqué le lancement automatique).") +
            " Vous pourrez la réuploader (module Vidéos → « Nouvelle vidéo ») et la retravailler. " +
            "Le replay YouTube sera aussi récupéré automatiquement dans quelques minutes."
          );
          // ⭐ V3.34 — tenter immédiatement la récupération YouTube (best
          // effort, 1 appel) ; si YouTube n'a pas encore publié le replay,
          // la récupération différée (module Vidéos) retentera.
          try {
            await apiFetch(`/api/live/${liveId}/youtube-replay`, {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: "{}",
            });
          } catch { /* best effort — la récupération différée prend le relais */ }
        }
      }

      // ⭐ V3.37 — Redirection auto UNIQUEMENT si tout est en ordre : en cas
      // d'échec d'upload on reste sur le studio — le panneau de secours
      // (téléchargement + nouvel essai) doit rester accessible, l'admin
      // choisit lui-même quand partir.
      if (!uploadFailed) {
        setInfo("Live terminé. Le replay a été archivé.");
        setTimeout(() => { window.location.href = "/admin/videos"; }, 2000);
      }
    } catch (err) {
      // ⭐ V3.33 — Message explicite : l'arrêt est idempotent — un nouveau
      // clic « Terminer » re-tentera proprement (le serveur marque ENDED en
      // base en premier, un 2ᵉ appel ne fait que du best-effort).
      const errMsg = err instanceof Error ? err.message : "Erreur inconnue";
      setError(
        `Arrêt de la diffusion échoué : ${errMsg}. ` +
        "Le live est peut-être déjà marqué terminé côté serveur — patientez quelques secondes puis recliquez « Terminer » si le voyant EN DIRECT est toujours actif."
      );
    } finally {
      setLoading(false);
    }
  };

  // ⭐ V3.33 — PERSISTANCE DE L'ÉTAT OVERLAY : le pasteur constatait que
  // l'overlay se désactivait SEUL au rechargement de la page (coupure de
  // connexion, etc.). L'état (actif ON/OFF, images, slides, texte, slide
  // courante) est désormais envoyé au serveur (débounce côté MediaOverlay)
  // et restauré à l'ouverture du studio. Best-effort : la persistance ne
  // doit JAMAIS bloquer ni casser la diffusion.
  const persistOverlayState = useCallback((payload: MediaOverlayPersistPayload) => {
    try {
      const body = JSON.stringify({ enabled: payload.showOverlay, state: payload });
      // Garde-fou : les images sont des data-URL parfois lourdes — au-delà
      // de ~4,5 Mo on ne persiste plus (l'overlay reste actif localement).
      if (body.length > 4_500_000) {
        console.warn("[studio] État overlay trop volumineux — persistance ignorée");
        return;
      }
      apiFetch(`/api/live/${liveId}/overlay`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body,
      }).catch((persistErr) => {
        console.error("[studio] Persistance overlay échouée (non bloquant) :", persistErr);
      });
    } catch {}
  }, [liveId]);

  const formatDuration = (s: number) => {
    const h = Math.floor(s / 3600);
    const m = Math.floor((s % 3600) / 60);
    const sec = s % 60;
    if (h > 0) return `${h}:${m.toString().padStart(2, "0")}:${sec.toString().padStart(2, "0")}`;
    return `${m.toString().padStart(2, "0")}:${sec.toString().padStart(2, "0")}`;
  };

  const showControlsTemporarily = useCallback(() => {
    setShowControls(true);
    if (controlsTimeoutRef.current) clearTimeout(controlsTimeoutRef.current);
    controlsTimeoutRef.current = setTimeout(() => setShowControls(false), 3000);
  }, []);

  const [isFullscreen, setIsFullscreen] = useState(false);
  const toggleFullscreen = () => {
    if (!document.fullscreenElement) {
      previewContainerRef.current?.requestFullscreen?.().catch(() => {});
    } else {
      document.exitFullscreen?.().catch(() => {});
    }
  };
  useEffect(() => {
    const onFsChange = () => setIsFullscreen(!!document.fullscreenElement);
    document.addEventListener("fullscreenchange", onFsChange);
    return () => document.removeEventListener("fullscreenchange", onFsChange);
  }, []);

  return (
    <div className="min-h-screen bg-[#C9A227]/10 text-[#1e0f2b] overflow-x-clip">
      {/* Header */}
      <div className="border-b border-[#c9a227]/35 px-4 sm:px-6 py-3 flex items-center justify-between flex-wrap gap-2 bg-[#C9A227]/10">
        <div className="flex items-center gap-4 min-w-0 flex-wrap">
          <Link href="/admin/lives" className="text-xs text-[#1e0f2b]/50 hover:text-[#a3821c] transition-colors">← Lives</Link>
          <div className="h-4 w-px bg-[#C9A227]/10" />
          <div className="min-w-0">
            <h1 className="text-base font-bold font-serif text-[#1e0f2b] truncate max-w-[400px]">{title}</h1>
            <p className="text-[11px] text-[#1e0f2b]/40">{servantName} · Studio Live</p>
          </div>
        </div>
        <div className="flex items-center gap-3 flex-wrap">
          {isLive ? (
            <div className="flex items-center gap-2">
              <span className="inline-flex items-center gap-2 px-3 py-1.5 rounded-full bg-red-600 text-[#1e0f2b] text-xs font-bold">
                <span className="w-2 h-2 rounded-full bg-white animate-pulse" />
                EN DIRECT · {formatDuration(streamDuration)}
              </span>
              <div className="flex items-center gap-1 px-3 py-1.5 rounded-full bg-[#C9A227]/10 text-[#1e0f2b]/70 text-xs font-bold">
                <Eye className="w-3 h-3" />{viewerCount}
              </div>
            </div>
          ) : status === "ENDED" ? (
            <span className="inline-flex items-center gap-2 px-3 py-1.5 rounded-full bg-[#C9A227]/10 text-[#1e0f2b]/40 text-xs font-bold">TERMINÉ</span>
          ) : (
            <span className="inline-flex items-center gap-2 px-3 py-1.5 rounded-full bg-[#C9A227]/15 text-[#a3821c] text-xs font-bold border border-[#c9a227]/50">PROGRAMMÉ</span>
          )}
        </div>
      </div>

      <div className="grid lg:grid-cols-[1fr_380px] gap-4 p-4">
        <div className="space-y-4 min-w-0">
          {/* Preview */}
          <div
            ref={previewContainerRef}
            className="relative aspect-video bg-black rounded-xl overflow-hidden shadow-2xl group"
            onMouseMove={showControlsTemporarily}
            onMouseLeave={() => isLive && setShowControls(false)}
          >
            {/* Vidéo source — invisible mais ACTIVE (opacity:0.01 empêche Chrome de geler les frames) */}
            {/* Le canvas est au-dessus (zIndex:1) et masque visuellement la vidéo (zIndex:0) */}
            <video ref={videoRef} autoPlay muted playsInline
              className="absolute inset-0 w-full h-full object-contain"
              style={{ opacity: 0.01, pointerEvents: "none", zIndex: 0 }} />
            <canvas ref={canvasRef} width={1280} height={720}
              className="absolute inset-0 w-full h-full object-contain"
              style={{ zIndex: 1 }} />

            {!cameraOn && cameraReady && !screenSharing && !isPaused && (
              <div className="absolute inset-0 pointer-events-none">
                {/* ⭐ V3.31 — miniature en fond (cohérence : plus jamais de
                    noir total hors direct) */}
                {thumbnailUrl && (
                  <img src={thumbnailUrl} alt="" className="absolute inset-0 w-full h-full object-cover opacity-25 blur-sm" />
                )}
                <div className="absolute inset-0 bg-black/70" />
                <div className="relative h-full flex items-center justify-center">
                  <div className="text-center">
                    <VideoOff className="w-12 h-12 text-[#1e0f2b]/40 mx-auto mb-2" />
                    <p className="text-sm text-[#1e0f2b]/60">Caméra désactivée</p>
                  </div>
                </div>
              </div>
            )}
            {/* ⭐ V3.31 — ÉCRAN PRÉ-DIRECT DYNAMIQUE (remplace le spinner
                plein écran sur fond noir) : dès l'entrée dans le studio,
                la preview présente la miniature du live programmé — même
                présentation que le viewer public (miniature + dégradé de
                marque + date programmée + compte à rebours). La caméra
                s'initialise EN ARRIÈRE-PLAN : son statut est une pastille
                compacte, l'initialisation (qui peut durer si une invite de
                permission Windows reste ouverte) ne masque PLUS l'écran.
                Dès que la caméra est prête, cet écran s'efface et laisse
                place à l'aperçu caméra (contrôle du cadrage avant Go Live). */}
            {!isLive && !cameraReady && !cameraDiag && !screenSharing && (
              <div className="absolute inset-0 z-10 pointer-events-none overflow-hidden">
                {thumbnailUrl ? (
                  <img src={thumbnailUrl} alt={title} className="absolute inset-0 w-full h-full object-cover" />
                ) : (
                  <div className="absolute inset-0 bg-gradient-to-br from-[#f3ecf8] to-[#faf6ef]" />
                )}
                {thumbnailUrl && (
                  <div className="absolute inset-0 bg-gradient-to-t from-[#faf6ef] via-[#faf6ef]/55 to-transparent" />
                )}
                <div className="relative h-full flex flex-col items-center justify-center text-center px-4 sm:px-6">
                  {status !== "ENDED" ? (
                    <>
                      <div className="w-9 h-9 sm:w-14 sm:h-14 rounded-full bg-[#C9A227]/10 border border-[#c9a227]/50 flex items-center justify-center mb-1.5 sm:mb-4">
                        <Calendar className="w-4 h-4 sm:w-6 sm:h-6 text-[#a3821c]" />
                      </div>
                      <p className="text-[9px] sm:text-[10px] uppercase tracking-[0.25em] font-bold text-[#a3821c] mb-1 sm:mb-2">Live programmé</p>
                      <h2 className="text-sm sm:text-base md:text-xl font-bold text-[#1e0f2b] mb-1 sm:mb-2 max-w-md line-clamp-2">{title}</h2>
                      {scheduledAt && (
                        <p className="text-[11px] sm:text-sm text-[#1e0f2b]/75 mb-2 sm:mb-3">
                          {new Date(scheduledAt).toLocaleDateString("fr-FR", { weekday: "long", day: "numeric", month: "long", hour: "2-digit", minute: "2-digit" })}
                        </p>
                      )}
                      {preLiveCountdown && (
                        <span className="inline-flex items-center gap-2 px-3 sm:px-4 py-1.5 sm:py-2 rounded-lg bg-[#C9A227] text-[#1e0f2b] text-xs sm:text-sm font-bold">
                          <Clock className="w-3.5 h-3.5 sm:w-4 sm:h-4" />{preLiveCountdown}
                        </span>
                      )}
                      {/* Statut caméra COMPACT — le grand loader centré est
                          supprimé : la miniature reste visible pendant toute
                          l'initialisation, même longue. Dans le flux (et non
                          en absolute) : aucun chevauchement sur les petits
                          écrans où la preview fait ~180 px de haut. */}
                      <span className="mt-3 sm:mt-4 inline-flex items-center gap-2 px-3 py-1.5 rounded-full bg-black/50 backdrop-blur-sm text-white/90 text-xs font-medium">
                        <Loader2 className="w-3.5 h-3.5 text-[#ddbe55] animate-spin" />
                        Initialisation de la caméra…
                      </span>
                    </>
                  ) : (
                    <div className="text-center">
                      <CheckCircle2 className="w-10 h-10 sm:w-12 sm:h-12 text-[#1e0f2b]/30 mx-auto mb-2 sm:mb-3" />
                      <p className="text-sm sm:text-lg font-bold text-[#1e0f2b] mb-1">Ce direct est terminé</p>
                      <p className="text-xs sm:text-sm text-[#1e0f2b]/50">Le replay sera disponible en post-production</p>
                    </div>
                  )}
                </div>
              </div>
            )}
            {cameraDiag && (
              <div className="absolute inset-0 flex items-center justify-center bg-[#1A0826]/95 z-10 overflow-y-auto">
                {thumbnailUrl && (
                   
                  <img src={thumbnailUrl} alt="" className="absolute inset-0 w-full h-full object-cover opacity-15 blur-sm pointer-events-none" />
                )}
                <div className="relative max-w-xl mx-4 text-center py-6">
                  <div className="w-16 h-16 rounded-full bg-red-600/20 flex items-center justify-center mx-auto mb-4">
                    <Camera className="w-8 h-8 text-red-400" />
                  </div>
                  <p className="text-lg font-bold text-[#1e0f2b]">Caméra inaccessible</p>
                  <p className="text-sm font-semibold text-[#a3821c] mt-1">{cameraDiag.reason}</p>
                  <p className="text-sm text-[#1e0f2b]/75 mt-3 text-left leading-relaxed">{cameraDiag.hint}</p>
                  <button onClick={() => initCamera()}
                    className="mt-5 inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[#C9A227] text-[#0F0F0F] font-bold text-sm hover:bg-[#DDBE55] transition-colors">
                    <RotateCcw className="w-4 h-4" />Réessayer
                  </button>
                  <p className="text-[11px] text-[#1e0f2b]/40 mt-3">« Réessayer » relance la caméra sans recharger la page — utilisez-le après avoir modifié les autorisations.</p>
                </div>
              </div>
            )}

            {/* ⭐ V3.31 — BANDEAU « FLUX CAMÉRA NOIR » : getUserMedia a réussi
                (cameraReady) mais AUCUN frame n'arrive (videoWidth = 0) après
                8 s. Symptôme : le loader disparaît et « le fond demeure noir »
                sans aucune explication (Windows bloque l'application de
                bureau, périphérique retenu par un autre logiciel…). Bandeau
                discret en haut de la preview — il ne masque PAS l'aperçu —
                avec cause probable + relance sans rechargement. */}
            {!isLive && cameraReady && !cameraDiag && cameraOn && blackFeed && (
              <div className="absolute top-12 left-1/2 -translate-x-1/2 z-30 w-[min(92%,26rem)]">
                <div className="flex items-center gap-2 px-3 py-2 rounded-xl bg-white border border-[#c9a227]/60 text-[#1e0f2b] text-xs shadow-lg">
                  <AlertCircle className="w-4 h-4 text-[#a3821c] flex-shrink-0" />
                  <span className="min-w-0 flex-1 text-left leading-snug">
                    Flux caméra noir — vérifiez que Windows autorise les applications de bureau (Chrome/Edge) à utiliser la caméra.
                  </span>
                  <button onClick={() => { setBlackFeed(false); initCamera(); }}
                    className="inline-flex items-center gap-1.5 px-3 min-h-[36px] rounded-lg bg-[#2A0E3D] text-[#DDBE55] font-bold text-xs hover:bg-[#3D1A54] transition-colors flex-shrink-0">
                    <RotateCcw className="w-3.5 h-3.5" />Réessayer
                  </button>
                </div>
              </div>
            )}

            {isPaused && (
              <div className="absolute inset-0 flex items-center justify-center bg-[#1A0826]/90 backdrop-blur-sm pointer-events-none z-30">
                {/* Miniature du live en fond si disponible */}
                {thumbnailUrl && (
                   
                  <img src={thumbnailUrl} alt="Miniature" className="absolute inset-0 w-full h-full object-cover opacity-20" />
                )}
                <div className="relative z-10 text-center">
                  <div className="w-20 h-20 rounded-full bg-[#C9A227]/20 flex items-center justify-center mx-auto mb-4">
                    <Pause className="w-10 h-10 text-[#a3821c]" fill="currentColor" />
                  </div>
                  <p className="text-xl font-bold text-[#a3821c]">Diffusion en pause</p>
                  <p className="text-xs text-[#1e0f2b]/50 mt-2">Les viewers voient la miniature du live</p>
                  <button onClick={togglePause}
                    className="mt-4 inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[#2A0E3D] text-[#DDBE55] font-bold text-sm hover:bg-[#3D1A54] transition-colors pointer-events-auto">
                    <Play className="w-4 h-4" fill="currentColor" />Reprendre
                  </button>
                </div>
              </div>
            )}

            {/* HUD top */}
            <div className={`absolute top-4 left-4 right-4 flex items-start justify-between z-20 transition-opacity duration-300 ${showControls || !isLive ? "opacity-100" : "opacity-0"}`}>
              <div className="flex items-center gap-2">
                {isLive && (
                  <span className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-bold ${isPaused ? "bg-[#C9A227] text-[#1e0f2b]" : "bg-red-600 text-[#1e0f2b]"}`}>
                    {isPaused ? <><Pause className="w-3 h-3" fill="currentColor" /> PAUSE</> : <><span className="w-2 h-2 rounded-full bg-white animate-pulse" /> LIVE</>}
                  </span>
                )}
                {isLive && isRecording && (
                  <span className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-[#C9A227]/10 text-[#1e0f2b] text-[10px] font-bold">
                    <span className="w-1.5 h-1.5 rounded-full bg-red-400/100 animate-pulse" /> REC
                  </span>
                )}
                {!isLive && status !== "ENDED" && (
                  <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-[#C9A227]/10 text-[#1e0f2b] text-xs font-bold">HORS LIGNE</span>
                )}
              </div>
              {isLive && (
                <div className="flex items-center gap-2">
                  <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-[#3D1A54]/80 text-white text-xs font-bold backdrop-blur-sm"><Clock className="w-3 h-3" />{formatDuration(streamDuration)}</span>
                  {/* ⭐ V2.9 — Vraies métriques dans le HUD (fini le bitrate
                      aléatoire) : spectateurs + messages de chat. */}
                  <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-[#3D1A54]/80 text-white text-xs font-bold backdrop-blur-sm"><Eye className="w-3 h-3" />{viewerCount} <span className="font-normal opacity-70">spec.</span></span>
                  <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-[#3D1A54]/80 text-white text-xs font-bold backdrop-blur-sm"><MessageCircle className="w-3 h-3" />{chatMessageCount}</span>
                </div>
              )}
            </div>

            {/* HUD bottom */}
            <div className={`absolute bottom-4 left-4 right-4 flex items-end justify-between z-20 transition-opacity duration-300 ${showControls || !isLive ? "opacity-100" : "opacity-0"}`}>
              <div className="flex items-center gap-2">
                <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-[#3D1A54]/80 text-white text-xs font-bold backdrop-blur-sm">{servantName}</span>
                {screenSharing && (
                  <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-blue-600 text-[#1e0f2b] text-xs font-bold"><Monitor className="w-3 h-3" /> Partage d'écran</span>
                )}
              </div>
              {isLive && (
                <button onClick={toggleFullscreen}
                  className="inline-flex items-center justify-center min-w-[44px] min-h-[44px] rounded-md bg-[#3D1A54]/80 text-white hover:bg-white transition-colors backdrop-blur-sm"
                  title={isFullscreen ? "Quitter plein écran" : "Plein écran"}>
                  {isFullscreen ? <X className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
                </button>
              )}
            </div>

            {isLive && <LiveReactions liveId={liveId} isLive={isLive} />}
          </div>

          {/* ─── ⭐ V3.37 — PANNEAU DE SECOURS « COPIE LOCALE DU REPLAY » ───
              Affiché dès qu'un enregistrement de CE live existe sur cet
              appareil (upload R2 échoué à l'arrêt du direct — ou upload non
              encore abouti). La copie est DURABLE (IndexedDB) : le panneau
              se réaffiche même après rechargement de la page. L'admin peut
              télécharger le fichier vidéo (PC ou smartphone), réessayer
              l'upload, ou supprimer la copie. */}
          {!isLive && localReplayMeta && (
            <div
              className={`rounded-xl p-4 border ${
                localReplayMeta.uploadFailed
                  ? "bg-amber-400/10 border-amber-400/30"
                  : "bg-[#C9A227]/10 border-[#c9a227]/50"
              }`}
            >
              <div className="flex items-start gap-3">
                <div
                  className={`w-10 h-10 rounded-full flex items-center justify-center flex-shrink-0 ${
                    localReplayMeta.uploadFailed
                      ? "bg-amber-400/15 text-amber-700"
                      : "bg-[#C9A227]/10 text-[#a3821c]"
                  }`}
                >
                  <FolderDown className="w-5 h-5" />
                </div>
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-bold font-serif text-[#1e0f2b]">
                    {localReplayMeta.uploadFailed
                      ? "Vidéo du live préservée sur cet appareil (upload échoué)"
                      : "Enregistrement local du live disponible"}
                  </p>
                  <p className="text-xs text-[#1e0f2b]/70 mt-1 leading-relaxed">
                    {localReplayMeta.uploadFailed
                      ? "L'envoi du replay vers le serveur R2 a échoué, mais la vidéo complète est sauvegardée en sécurité sur cet appareil — elle résiste au rechargement de cette page."
                      : "La vidéo enregistrée de ce direct est disponible sur cet appareil."}
                    {" "}
                    ({tailleLisible(localReplayMeta.sizeBytes)} ·{" "}
                    {(localReplayMeta.mimeType || "video/webm").includes("mp4") ? "MP4" : "WebM"} ·
                    sauvegardée le{" "}
                    {new Date(localReplayMeta.savedAt).toLocaleString("fr-FR", {
                      day: "numeric",
                      month: "short",
                      hour: "2-digit",
                      minute: "2-digit",
                    })}
                    )
                  </p>
                  <p className="text-[11px] text-[#1e0f2b]/50 mt-1.5 leading-relaxed">
                    Téléchargez le fichier pour le réuploader ensuite (module Vidéos → «
                    Nouvelle vidéo ») et le travailler en post-production. Sur smartphone, le
                    fichier arrive dans Téléchargements (Android) ou Fichiers (iPhone/iPad).
                  </p>
                  <div className="flex flex-col sm:flex-row gap-2 mt-3">
                    <button
                      onClick={handleDownloadLocalReplay}
                      disabled={downloadingReplay}
                      className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg bg-[#2A0E3D] text-[#DDBE55] text-sm font-bold hover:bg-[#3D1A54] transition-colors disabled:opacity-50 shadow-md"
                    >
                      {downloadingReplay ? (
                        <Loader2 className="w-4 h-4 animate-spin" />
                      ) : (
                        <Download className="w-4 h-4" />
                      )}
                      Télécharger la vidéo ({tailleLisible(localReplayMeta.sizeBytes)})
                    </button>
                    <button
                      onClick={handleRetryUploadReplay}
                      disabled={retryingUpload || loading}
                      className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg bg-[#C9A227]/10 text-[#1e0f2b] text-sm font-bold hover:bg-[#f3ecf8] transition-colors disabled:opacity-50"
                    >
                      {retryingUpload ? (
                        <Loader2 className="w-4 h-4 animate-spin" />
                      ) : (
                        <RotateCcw className="w-4 h-4" />
                      )}
                      Réessayer l&apos;upload
                    </button>
                    <button
                      onClick={handleDeleteLocalReplay}
                      disabled={downloadingReplay || retryingUpload}
                      className="inline-flex items-center justify-center gap-2 px-3 py-2.5 rounded-lg text-[#1e0f2b]/50 hover:text-red-400 text-sm font-medium transition-colors disabled:opacity-40"
                      title="Supprimer la copie locale de cet appareil"
                    >
                      <Trash2 className="w-4 h-4" />
                      Supprimer
                    </button>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* Source mode selector — Webcam vs Encodeur externe (OBS) */}
          <div className="bg-white rounded-2xl shadow-lg p-3 border border-[#c9a227]/35">
            <div className="flex items-center gap-2 mb-2">
              <Cast className="w-4 h-4 text-[#a3821c]" />
              <span className="text-xs font-bold font-serif text-[#1e0f2b] uppercase tracking-wider">Source vidéo</span>
            </div>
            <div className="flex gap-2">
              <button
                onClick={() => handleSourceModeChange("webcam")}
                className={`flex-1 flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg text-sm font-medium transition-colors ${sourceMode === "webcam" ? "bg-[#C9A227] text-[#1e0f2b]" : "bg-[#C9A227]/10 text-[#1e0f2b] hover:bg-[#f3ecf8]"}`}
              >
                <Video className="w-4 h-4" />
                Webcam
              </button>
              <button
                onClick={() => handleSourceModeChange("encoder")}
                className={`flex-1 flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg text-sm font-medium transition-colors ${sourceMode === "encoder" ? "bg-[#C9A227] text-[#1e0f2b]" : "bg-[#C9A227]/10 text-[#1e0f2b] hover:bg-[#f3ecf8]"}`}
              >
                <Cast className="w-4 h-4" />
                Encodeur externe (OBS)
              </button>
            </div>

            {/* Encoder info panel */}
            {sourceMode === "encoder" && ingressInfo && (
              <div className="mt-3 space-y-2 p-3 rounded-lg bg-[#C9A227]/10 border border-[#c9a227]/35">
                <p className="text-xs font-bold text-[#a3821c] uppercase tracking-wider mb-2">
                  Configuration OBS Studio
                </p>
                <div className="space-y-2">
                  <div>
                    <label className="text-[10px] text-[#1e0f2b]/50 uppercase">URL du serveur RTMP</label>
                    <div className="flex items-center gap-2">
                      <input
                        type="text"
                        readOnly
                        value={ingressInfo.rtmpUrl}
                        className="flex-1 px-3 py-1.5 rounded-lg bg-white text-xs text-[#1e0f2b] font-mono border border-[#c9a227]/35"
                      />
                      <button
                        onClick={() => copyToClipboard(ingressInfo.rtmpUrl, "rtmpUrl")}
                        className="p-1.5 rounded-lg bg-[#C9A227]/10 text-[#1e0f2b] hover:bg-[#f3ecf8]"
                      >
                        {copiedField === "rtmpUrl" ? <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                      </button>
                    </div>
                  </div>
                  <div>
                    <label className="text-[10px] text-[#1e0f2b]/50 uppercase">Clé de stream</label>
                    <div className="flex items-center gap-2">
                      <input
                        type="text"
                        readOnly
                        value={ingressInfo.streamKey}
                        className="flex-1 px-3 py-1.5 rounded-lg bg-white text-xs text-[#1e0f2b] font-mono border border-[#c9a227]/35"
                      />
                      <button
                        onClick={() => copyToClipboard(ingressInfo.streamKey, "streamKey")}
                        className="p-1.5 rounded-lg bg-[#C9A227]/10 text-[#1e0f2b] hover:bg-[#f3ecf8]"
                      >
                        {copiedField === "streamKey" ? <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                      </button>
                    </div>
                  </div>
                </div>
                <div className="mt-2 pt-2 border-t border-[#c9a227]/35">
                  <ol className="space-y-1">
                    {ingressInfo.obsInstructions.map((step, i) => (
                      <li key={i} className="text-[10px] text-[#1e0f2b]/60">{step}</li>
                    ))}
                  </ol>
                </div>
              </div>
            )}
            {sourceMode === "encoder" && !ingressInfo && (
              <div className="mt-3 flex items-center justify-center py-3">
                <Loader2 className="w-5 h-5 text-[#a3821c] animate-spin" />
              </div>
            )}
          </div>

          {/* Controls bar */}
          <div className="bg-white rounded-2xl shadow-lg p-3 border border-[#c9a227]/35">
            <div className="flex items-center justify-center gap-1.5 flex-wrap">
              <button onClick={toggleCamera} disabled={!cameraReady}
                className={`flex items-center gap-2 px-4 py-2.5 rounded-lg text-sm font-medium transition-colors disabled:opacity-40 ${cameraOn ? "bg-[#C9A227]/10 text-[#1e0f2b] hover:bg-[#f3ecf8]" : "bg-red-600/20 text-red-400 hover:bg-red-600/30"}`}>
                {cameraOn ? <Video className="w-4 h-4" /> : <VideoOff className="w-4 h-4" />}
                <span className="hidden sm:inline">{cameraOn ? "Caméra" : "Caméra off"}</span>
              </button>
              <button onClick={toggleMic} disabled={!cameraReady}
                className={`flex items-center gap-2 px-4 py-2.5 rounded-lg text-sm font-medium transition-colors disabled:opacity-40 ${micOn ? "bg-[#C9A227]/10 text-[#1e0f2b] hover:bg-[#f3ecf8]" : "bg-red-600/20 text-red-400 hover:bg-red-600/30"}`}>
                {micOn ? <Mic className="w-4 h-4" /> : <MicOff className="w-4 h-4" />}
                <span className="hidden sm:inline">{micOn ? "Micro" : "Micro off"}</span>
              </button>
              <button onClick={toggleScreenShare}
                className={`flex items-center gap-2 px-4 py-2.5 rounded-lg text-sm font-medium transition-colors ${screenSharing ? "bg-blue-600/20 text-blue-400 hover:bg-blue-600/30" : "bg-[#C9A227]/10 text-[#1e0f2b] hover:bg-[#f3ecf8]"}`}>
                {screenSharing ? <MonitorOff className="w-4 h-4" /> : <Monitor className="w-4 h-4" />}
                <span className="hidden sm:inline">{screenSharing ? "Stop écran" : "Partager écran"}</span>
              </button>

              {/* ⭐ V4.79 — BOUTON d'orientation (avant : un simple <span>
                  passif que le pasteur croyait cliquable) : cycle
                  Auto → Portrait forcé → Paysage forcé. En forcé, le flux
                  est RECADRÉ (crop centré) pour REMPLIR le cadre et le
                  track composite est re-négocié proprement en plein live. */}
              <button
                onClick={() =>
                  setModeOrientation((m) =>
                    m === "auto" ? "portrait" : m === "portrait" ? "paysage" : "auto"
                  )
                }
                className="flex items-center gap-1.5 px-3 py-2.5 rounded-lg text-xs font-semibold bg-[#C9A227]/10 text-[#a3821c] hover:bg-[#C9A227]/20 transition-colors"
                title={
                  modeOrientation === "auto"
                    ? "Auto : suit l'orientation de l'appareil — cliquez pour forcer le PORTRAIT"
                    : modeOrientation === "portrait"
                    ? "Portrait forcé (crop centré) — cliquez pour basculer en PAYSAGE"
                    : "Paysage forcé (crop centré) — cliquez pour revenir en AUTO"
                }
              >
                {modeOrientation === "auto"
                  ? (estPortrait ? "📱 Auto" : "🖥 Auto")
                  : modeOrientation === "portrait"
                  ? "📱 Portrait"
                  : "🖥 Paysage"}
              </button>

              <MediaOverlay
                canvasRef={canvasRef}
                videoSourceRef={videoRef}
                recordingCanvasRef={recordingCanvasRef}
                isLive={isLive}
                isPaused={isPaused}
                mirror={cameraOn && !screenSharing}
                onCanvasStream={(stream) => { overlayStreamRef.current = stream; }}
                // ⭐ V4.79 — le mode d'orientation forcé par le bouton :
                // "auto" (suit le flux), "portrait" ou "paysage" (crop centré).
                orientationMode={modeOrientation}
                // ⭐ V3.33 — Restauration + persistance de l'overlay
                initialShowOverlay={initialOverlayEnabled}
                initialImages={initialOverlayState?.overlayImages}
                initialSlides={initialOverlayState?.slides}
                initialCurrentSlide={initialOverlayState?.currentSlide}
                initialTextOverlay={initialOverlayState?.textOverlay}
                onPersist={persistOverlayState}
              />

              {isLive && (
                <button onClick={togglePause}
                  className={`flex items-center gap-2 px-4 py-2.5 rounded-lg text-sm font-medium transition-colors ${isPaused ? "bg-[#2A0E3D] text-[#DDBE55] hover:bg-[#3D1A54]" : "bg-[#C9A227]/10 text-[#1e0f2b] hover:bg-[#f3ecf8]"}`}
                  title={isPaused ? "Reprendre le live" : "Mettre en pause"}>
                  {isPaused ? <Play className="w-4 h-4" fill="currentColor" /> : <Pause className="w-4 h-4" fill="currentColor" />}
                  <span className="hidden sm:inline">{isPaused ? "Reprendre" : "Pause"}</span>
                </button>
              )}

              <div className="h-8 w-px bg-[#C9A227]/10 mx-1" />

              {!isLive && status !== "ENDED" ? (
                <button onClick={goLive} disabled={loading || !cameraReady}
                  className="inline-flex items-center gap-2 px-6 py-2.5 rounded-lg bg-red-600 text-[#1e0f2b] font-bold text-sm hover:bg-red-700 transition-colors disabled:opacity-50 disabled:cursor-not-allowed shadow-lg">
                  {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Radio className="w-4 h-4" />}
                  {loading ? "Démarrage..." : "Go Live"}
                </button>
              ) : isLive ? (
                <button onClick={() => setShowStopModal(true)} disabled={loading}
                  className="inline-flex items-center gap-2 px-6 py-2.5 rounded-lg bg-[#C9A227]/10 text-[#1e0f2b] font-bold text-sm hover:bg-[#f3ecf8] transition-colors disabled:opacity-50">
                  {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Square className="w-4 h-4" fill="currentColor" />}
                  Terminer
                </button>
              ) : null}
            </div>

            {reconnecting && (
              <div className="mt-3 flex items-center gap-2 px-4 py-2.5 rounded-lg bg-[#C9A227]/10 border border-[#c9a227]/50 text-[#8B6914] text-sm">
                <Loader2 className="w-4 h-4 animate-spin flex-shrink-0" />
                <span>Reconnexion à la diffusion en cours… (l'état de pause et la durée réelle sont restaurés)</span>
              </div>
            )}
            {error && (
              <div className="mt-3 flex items-start gap-2 px-4 py-2.5 rounded-lg bg-red-600/10 border border-red-600/20 text-red-400 text-sm">
                <AlertCircle className="w-4 h-4 flex-shrink-0 mt-0.5" /><span className="min-w-0">{error}</span>
                <button onClick={() => setError("")} className="ml-auto p-0.5 rounded hover:bg-red-600/20 flex-shrink-0"><X className="w-3.5 h-3.5" /></button>
              </div>
            )}
            {info && !error && (
              <div className="mt-3 flex items-center gap-2 px-4 py-2.5 rounded-lg bg-emerald-600/10 border border-emerald-600/20 text-emerald-400 text-sm">
                <CheckCircle2 className="w-4 h-4 flex-shrink-0" /><span>{info}</span>
                <button onClick={() => setInfo("")} className="ml-auto p-0.5 rounded hover:bg-emerald-600/20"><X className="w-3.5 h-3.5" /></button>
              </div>
            )}
          </div>

          {/* Info card */}
          <div className="bg-white rounded-2xl shadow-lg p-4 border border-[#c9a227]/35 space-y-3">
            <h2 className="text-base font-bold font-serif text-[#1e0f2b]">{title}</h2>
            <div className="flex items-center justify-between flex-wrap gap-2">
              <div className="flex items-center gap-3">
                {servantPortraitUrl ? (
                   
                  <img src={servantPortraitUrl} alt={servantName} className="w-9 h-9 rounded-full object-cover" />
                ) : (
                  <div className="w-9 h-9 rounded-full bg-gradient-to-br from-[#f3ecf8] to-[#f3ecf8] flex items-center justify-center text-[#a3821c] font-bold text-sm">
                    {servantName.charAt(0)}
                  </div>
                )}
                <div>
                  <p className="text-sm font-bold font-serif text-[#1e0f2b] flex items-center gap-1">{servantName}<CheckCircle2 className="w-3.5 h-3.5 text-[#a3821c]" /></p>
                  <p className="text-[11px] text-[#1e0f2b]/40">{isLive ? `En direct · ${viewerCount} spectateur${viewerCount > 1 ? "s" : ""}` : "Studio de diffusion"}</p>
                </div>
              </div>
              <div className="flex items-center gap-2">
                {isLive && (
                  <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-red-600 text-[#1e0f2b] text-xs font-bold"><Radio className="w-3 h-3" />{formatDuration(streamDuration)}</span>
                )}
                {isLive && (
                  <span className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-full bg-[#C9A227]/10 text-[#1e0f2b]/60 text-xs font-bold"><Eye className="w-3 h-3" />{viewerCount} spectateurs</span>
                )}
                {isLive && (
                  <span className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-full bg-[#C9A227]/10 text-[#1e0f2b]/60 text-xs font-bold"><Heart className="w-3 h-3" />{likesTotal}</span>
                )}
              </div>
            </div>
          </div>

          {/* Advanced settings */}
          <div className="bg-white rounded-2xl shadow-lg overflow-hidden border border-[#c9a227]/35">
            <button onClick={() => setShowAdvancedSettings(!showAdvancedSettings)}
              className="w-full flex items-center justify-between px-4 py-3 hover:bg-[#f3ecf8] transition-colors">
              <span className="flex items-center gap-2 text-sm font-bold font-serif text-[#1e0f2b]"><Settings className="w-4 h-4 text-[#1e0f2b]/60" />Paramètres de diffusion</span>
              {showAdvancedSettings ? <ChevronUp className="w-4 h-4 text-[#1e0f2b]/40" /> : <ChevronDown className="w-4 h-4 text-[#1e0f2b]/40" />}
            </button>
            {showAdvancedSettings && (
              <div className="px-4 pb-4 space-y-3 border-t border-[#c9a227]/35">
                <div className="flex items-center justify-between pt-3"><span className="text-xs text-[#1e0f2b]/50">Qualité vidéo</span><span className="text-xs font-bold font-serif text-[#1e0f2b]">720p · H.264</span></div>
                <div className="flex items-center justify-between"><span className="text-xs text-[#1e0f2b]/50">Qualité audio</span><span className="text-xs font-bold font-serif text-[#1e0f2b]">Opus · Stéréo</span></div>
                <div className="flex items-center justify-between"><span className="text-xs text-[#1e0f2b]/50">Spectateurs</span><span className="text-xs font-bold font-serif text-[#1e0f2b]">{isLive ? String(viewerCount) : "—"}</span></div>
                <div className="flex items-center justify-between"><span className="text-xs text-[#1e0f2b]/50">Room LiveKit</span><span className="text-xs font-mono text-[#1e0f2b]/40 truncate max-w-[200px]">{roomName}</span></div>
                <div className="flex items-center justify-between"><span className="text-xs text-[#1e0f2b]/50">Réseau de diffusion</span><span className="text-xs font-bold font-serif text-[#1e0f2b]">{mediaProvider === "livekit" ? "LiveKit (source de vérité)" : mediaProvider === "agora" ? "Agora (repli)" : "Daily (repli)"}</span></div>
                <div className="flex items-center justify-between"><span className="text-xs text-[#1e0f2b]/50">Mode viewers</span><span className="text-xs font-bold font-serif text-[#1e0f2b]">{mediaProvider === "livekit" ? "YouTube (HLS, 0 participant)" : "Spectateurs (repli)"}</span></div>
                <div className="flex items-center justify-between"><span className="text-xs text-[#1e0f2b]/50">Mode</span><span className="text-xs font-bold font-serif text-[#1e0f2b]">{isPaused ? "En pause" : isLive ? "Diffusion active" : "En attente"}</span></div>
              </div>
            )}
          </div>
        </div>

        {/* Right column */}
        <div className="space-y-3">
          <div className="flex gap-1 bg-white rounded-2xl shadow-lg p-1 border border-[#c9a227]/35">
            <button onClick={() => setActiveTab("chat")}
              className={`flex-1 flex items-center justify-center gap-1.5 py-2 rounded-lg text-xs font-bold transition-colors ${activeTab === "chat" ? "bg-[#1e0f2b] text-white" : "text-[#1e0f2b]/50 hover:text-[#1e0f2b]"}`}>
              <MessageCircle className="w-3.5 h-3.5" />Chat
            </button>
            <button onClick={() => setActiveTab("stats")}
              className={`flex-1 flex items-center justify-center gap-1.5 py-2 rounded-lg text-xs font-bold transition-colors ${activeTab === "stats" ? "bg-[#1e0f2b] text-white" : "text-[#1e0f2b]/50 hover:text-[#1e0f2b]"}`}>
              <BarChart3 className="w-3.5 h-3.5" />Stats
            </button>
            <button onClick={() => setActiveTab("health")}
              className={`flex-1 flex items-center justify-center gap-1.5 py-2 rounded-lg text-xs font-bold transition-colors ${activeTab === "health" ? "bg-[#1e0f2b] text-white" : "text-[#1e0f2b]/50 hover:text-[#1e0f2b]"}`}>
              <Activity className="w-3.5 h-3.5" />Santé
            </button>
          </div>

          {activeTab === "chat" && (
            <div className="h-[calc(100vh-280px)]">
              {isLive ? <LiveChat liveId={liveId} isLive={isLive} nomSession={sessionStudio?.user?.name ?? null} /> : (
                <div className="flex items-center justify-center h-full bg-white rounded-2xl shadow-lg border border-[#c9a227]/35">
                  <div className="text-center">
                    <MessageCircle className="w-8 h-8 text-[#1e0f2b]/20 mx-auto mb-2" />
                    <p className="text-xs text-[#1e0f2b]/40 italic">Le chat sera disponible en direct</p>
                  </div>
                </div>
              )}
            </div>
          )}

          {activeTab === "stats" && (
            <div className="bg-white rounded-2xl shadow-lg p-4 space-y-4 border border-[#c9a227]/35">
              <div className="flex items-center justify-between">
                <h3 className="text-xs uppercase tracking-wider font-bold font-serif text-[#1e0f2b]/40">Statistiques en direct</h3>
                {/* ⭐ V2.9 — Indicateur de fraîcheur : les stats sont réellement
                    rafraîchies toutes les 5 s pendant la diffusion. */}
                <span className="inline-flex items-center gap-1 text-[10px] font-semibold text-emerald-700">
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-400/100 animate-pulse" />
                  {isLive ? "Temps réel · 5 s" : "En pause"}
                </span>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div className="bg-[#C9A227]/10 rounded-lg p-3">
                  <div className="flex items-center gap-1 text-[10px] text-[#1e0f2b]/40 uppercase mb-1"><Eye className="w-3 h-3" />Spectateurs (site)</div>
                  <div className="text-2xl font-bold font-serif text-[#1e0f2b]">{isLive ? viewerCount : "—"}</div>
                </div>
                <div className="bg-[#C9A227]/10 rounded-lg p-3">
                  <div className="flex items-center gap-1 text-[10px] text-[#1e0f2b]/40 uppercase mb-1"><Clock className="w-3 h-3" />Durée</div>
                  <div className="text-2xl font-bold font-serif text-[#1e0f2b]">{isLive ? formatDuration(streamDuration) : "—"}</div>
                </div>
                <div className="bg-[#C9A227]/10 rounded-lg p-3">
                  <div className="flex items-center gap-1 text-[10px] text-[#1e0f2b]/40 uppercase mb-1"><MessageCircle className="w-3 h-3" />Messages chat</div>
                  <div className="text-2xl font-bold font-serif text-[#1e0f2b]">{isLive ? chatMessageCount : "—"}</div>
                </div>
                <div className="bg-[#C9A227]/10 rounded-lg p-3">
                  <div className="flex items-center gap-1 text-[10px] text-[#1e0f2b]/40 uppercase mb-1"><Heart className="w-3 h-3" />J&apos;aime (site)</div>
                  <div className="text-2xl font-bold font-serif text-[#1e0f2b]">{isLive ? likesTotal : "—"}</div>
                </div>
              </div>

              {/* ⭐ V2.9 — Stats YouTube RÉELLES (si OAuth configuré) : vues et
                  likes du direct YouTube, rafraîchis toutes les 5 s —
                  avant : toujours zéro (aucun appel n'existait côté studio). */}
              <div className="pt-3 border-t border-[#c9a227]/35">
                <div className="flex items-center justify-between mb-2">
                  <p className="text-[10px] text-[#1e0f2b]/40 uppercase tracking-wider flex items-center gap-1.5">
                    <Youtube className="w-3.5 h-3.5 text-[#FF0000]" />YouTube
                  </p>
                  {!youtubeConfigured && (
                    <span className="text-[9px] font-semibold text-amber-700 bg-amber-400/10 border border-amber-400/25 rounded-full px-2 py-0.5">
                      OAuth YouTube non configuré
                    </span>
                  )}
                </div>
                {youtubeStats ? (
                  <div className="grid grid-cols-3 gap-2">
                    <div className="bg-[#FF0000]/5 rounded-lg p-2.5 text-center">
                      <div className="flex items-center justify-center gap-1 text-[10px] text-[#1e0f2b]/40 uppercase mb-0.5"><Eye className="w-3 h-3" />Vues</div>
                      <div className="text-xl font-bold font-serif text-[#1e0f2b]">{youtubeStats.viewCount.toLocaleString("fr-FR")}</div>
                    </div>
                    <div className="bg-[#FF0000]/5 rounded-lg p-2.5 text-center">
                      <div className="flex items-center justify-center gap-1 text-[10px] text-[#1e0f2b]/40 uppercase mb-0.5"><Heart className="w-3 h-3" />J&apos;aime</div>
                      <div className="text-xl font-bold font-serif text-[#1e0f2b]">{youtubeStats.likeCount.toLocaleString("fr-FR")}</div>
                    </div>
                    <div className="bg-[#FF0000]/5 rounded-lg p-2.5 text-center">
                      <div className="flex items-center justify-center gap-1 text-[10px] text-[#1e0f2b]/40 uppercase mb-0.5"><MessageCircle className="w-3 h-3" />Comm.</div>
                      <div className="text-xl font-bold font-serif text-[#1e0f2b]">{youtubeStats.commentCount.toLocaleString("fr-FR")}</div>
                    </div>
                  </div>
                ) : (
                  <p className="text-[11px] text-[#1e0f2b]/40 italic">
                    {youtubeConfigured
                      ? "Aucune donnée YouTube (URL manquante ou direct non démarré côté YouTube)."
                      : "Configurez YOUTUBE_CLIENT_ID / YOUTUBE_CLIENT_SECRET / YOUTUBE_REFRESH_TOKEN sur Vercel pour les stats YouTube en direct."}
                  </p>
                )}
              </div>

              {isLive && (
                <div className="pt-3 border-t border-[#c9a227]/35">
                  <p className="text-[10px] text-[#1e0f2b]/40 uppercase tracking-wider mb-2">État</p>
                  {isPaused ? (
                    <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-[#C9A227]/20 text-[#a3821c] text-xs font-bold"><Pause className="w-3 h-3" fill="currentColor" /> En pause</span>
                  ) : (
                    <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-emerald-600/20 text-emerald-400 text-xs font-bold"><span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse" /> Diffusion active</span>
                  )}
                </div>
              )}
            </div>
          )}

          {activeTab === "health" && (
            <div className="bg-white rounded-2xl shadow-lg p-4 space-y-4 border border-[#c9a227]/35">
              <h3 className="text-xs uppercase tracking-wider font-bold font-serif text-[#1e0f2b]/40">État de la diffusion</h3>
              <div className="space-y-2">
                {[
                  { label: "Connexion caméra", ok: cameraReady },
                  { label: "Connexion LiveKit", ok: isLive },
                  { label: "Flux vidéo", ok: isLive && cameraOn && !isPaused },
                  { label: "Flux audio", ok: isLive && micOn && !isPaused },
                  { label: "Overlay canvas", ok: !!overlayStreamRef.current },
                ].map((item) => (
                  <div key={item.label} className="flex items-center justify-between py-2 border-b border-[#c9a227]/35">
                    <span className="text-xs text-[#1e0f2b]/70">{item.label}</span>
                    {item.ok ? (
                      <span className="flex items-center gap-1 text-xs text-emerald-400 font-bold"><CheckCircle2 className="w-3 h-3" />OK</span>
                    ) : (
                      <span className="flex items-center gap-1 text-xs text-[#1e0f2b]/30"><AlertCircle className="w-3 h-3" />—</span>
                    )}
                  </div>
                ))}
              </div>
              <div className="pt-2">
                <h4 className="text-xs uppercase tracking-wider font-bold font-serif text-[#1e0f2b]/40 mb-2">Multistreaming</h4>
                <div className="space-y-1.5">
                  {[
                    { label: "YouTube", active: multistream.youtube, icon: Youtube, color: "#FF0000" },
                    { label: "Facebook", active: multistream.facebook, icon: Facebook, color: "#1877F2" },
                    { label: "TikTok", active: multistream.tiktok, icon: Music2, color: "#000000" },
                    { label: "Instagram", active: multistream.instagram, icon: Instagram, color: "#E1306C" },
                  ].map((p) => {
                    const Icon = p.icon;
                    return (
                      <div key={p.label} className={`flex items-center justify-between px-3 py-2 rounded-lg ${p.active ? "bg-[#C9A227]/10" : "opacity-40"}`}>
                        <div className="flex items-center gap-2">
                          <Icon className="w-3.5 h-3.5" style={{ color: p.color }} />
                          <span className="text-xs font-medium text-[#1e0f2b]">{p.label}</span>
                        </div>
                        {p.active && isLive ? (
                          <span className="text-xs text-emerald-400 font-bold">● En direct</span>
                        ) : p.active ? (
                          <span className="text-xs text-[#1e0f2b]/40">En attente</span>
                        ) : (
                          <span className="text-xs text-[#1e0f2b]/30">Off</span>
                        )}
                      </div>
                    );
                  })}
                </div>
                <Link href="/admin/servants" className="block mt-3 text-xs text-[#a3821c] hover:underline">Configurer les clés RTMP →</Link>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Stop modal — design personnalisé façon studio */}
      {showStopModal && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center p-4">
          <div className="absolute inset-0 bg-[#1A0826]/80 backdrop-blur-md" onClick={() => !loading && setShowStopModal(false)} />

          <div className="relative w-full max-w-lg overflow-hidden rounded-3xl shadow-2xl border border-[#c9a227]/40">
            {/* Bandeau dégradé */}
            <div className="relative h-32 bg-gradient-to-br from-[#f3ecf8] via-[#f3ecf8] to-[#faf6ef] overflow-hidden">
              {/* Halo doré */}
              <div className="absolute -top-8 -right-8 w-40 h-40 rounded-full bg-[#C9A227]/20 blur-3xl" />
              <div className="absolute -bottom-8 -left-8 w-32 h-32 rounded-full bg-red-600/10 blur-3xl" />

              {/* Icône stop pulsante */}
              <div className="absolute inset-0 flex items-center justify-center">
                <div className="relative">
                  <div className="absolute inset-0 rounded-full bg-red-600/30 animate-ping" />
                  <div className="relative w-16 h-16 rounded-full bg-red-600 flex items-center justify-center shadow-xl">
                    <Square className="w-7 h-7 text-white" fill="currentColor" />
                  </div>
                </div>
              </div>

              {/* Bouton fermer */}
              {!loading && (
                <button
                  onClick={() => setShowStopModal(false)}
                  className="absolute top-4 right-4 p-1.5 rounded-lg bg-[#2a0e3d]/10 hover:bg-[#2a0e3d]/20 text-white/70 hover:text-white transition-colors"
                  aria-label="Fermer"
                >
                  <X className="w-4 h-4" />
                </button>
              )}
            </div>

            {/* Corps */}
            <div className="bg-[#C9A227]/10 px-7 py-6">
              {/* Titre */}
              <div className="text-center mb-5">
                <h2 className="text-xl font-bold font-serif text-[#1e0f2b]" style={{ fontFamily: "'Cormorant Garamond', serif" }}>
                  Terminer la diffusion ?
                </h2>
                <p className="text-sm text-[#1e0f2b]/60 mt-2 leading-relaxed">
                  Votre live sera arrêté et archivé en replay automatiquement.
                  <br />
                  <span className="text-[#8a8378] text-xs">Cette action est irréversible.</span>
                </p>
              </div>

              {/* Stats du live */}
              {isLive && (
                <div className="grid grid-cols-3 gap-2 mb-5">
                  <div className="bg-white rounded-2xl shadow-lg p-3 text-center border border-[#c9a227]/30">
                    <Clock className="w-4 h-4 text-[#a3821c] mx-auto mb-1" />
                    <div className="text-base font-bold font-serif text-[#1e0f2b]">{formatDuration(streamDuration)}</div>
                    <div className="text-[9px] uppercase tracking-wider text-[#8a8378]">Durée</div>
                  </div>
                  <div className="bg-white rounded-2xl shadow-lg p-3 text-center border border-[#c9a227]/30">
                    <Users className="w-4 h-4 text-[#a3821c] mx-auto mb-1" />
                    <div className="text-base font-bold font-serif text-[#1e0f2b]">{viewerCount}</div>
                    <div className="text-[9px] uppercase tracking-wider text-[#8a8378]">Spectateurs</div>
                  </div>
                  <div className="bg-white rounded-2xl shadow-lg p-3 text-center border border-[#c9a227]/30">
                    <Radio className="w-4 h-4 text-[#a3821c] mx-auto mb-1" />
                    <div className="text-base font-bold font-serif text-[#1e0f2b]">{isRecording ? "OUI" : "—"}</div>
                    <div className="text-[9px] uppercase tracking-wider text-[#8a8378]">Enregistrement</div>
                  </div>
                </div>
              )}

              {/* Avertissement */}
              <div className="flex items-start gap-2 px-3 py-2.5 rounded-xl bg-[#C9A227]/5 border border-[#c9a227]/35 mb-4">
                <AlertCircle className="w-4 h-4 text-[#a3821c] flex-shrink-0 mt-0.5" />
                <p className="text-xs text-[#1e0f2b]/70 leading-relaxed">
                  Le replay sera généré et publié sur la page Vidéos.
                  {multistream.youtube
                    ? " Une copie YouTube sera aussi disponible comme source de secours."
                    : ""}
                </p>
              </div>

              {/* URL YouTube du replay (si multistream YouTube) */}
              {multistream.youtube && (
                <div className="mb-4 px-3 py-3 rounded-xl bg-[#C9A227]/10 border border-[#c9a227]/35">
                  <div className="flex items-center gap-1.5 mb-2">
                    <Youtube className="w-3.5 h-3.5 text-red-400" />
                    <span className="text-xs font-bold font-serif text-[#1e0f2b]">URL YouTube du replay</span>
                    <span className="text-[10px] text-[#8a8378]">(optionnel — économise le stockage R2)</span>
                  </div>
                  <div className="flex gap-2">
                    <input
                      type="text"
                      value={youtubeReplayUrl}
                      onChange={(e) => setYoutubeReplayUrl(e.target.value)}
                      placeholder="https://www.youtube.com/watch?v=..."
                      className="flex-1 px-2.5 py-2 rounded-lg border border-[#c9a227]/40 bg-white text-xs focus:outline-none focus:border-[#C9A227]"
                    />
                    <button
                      onClick={handleFetchYoutubeReplay}
                      disabled={fetchingYoutubeReplay}
                      className="px-3 py-2 rounded-lg bg-red-600 text-white text-xs font-bold hover:bg-red-700 transition-colors disabled:opacity-40 whitespace-nowrap flex items-center gap-1"
                    >
                      {fetchingYoutubeReplay ? <Loader2 className="w-3 h-3 animate-spin" /> : <Youtube className="w-3 h-3" />}
                      Auto
                    </button>
                  </div>
                  <p className="text-[10px] text-[#8a8378] mt-1.5 leading-relaxed">
                    Collez l'URL YouTube ou cliquez "Auto" pour la récupérer via l'API.
                    Si vide, le replay utilisera l'enregistrement R2 (si disponible).
                  </p>
                </div>
              )}

              {/* Actions */}
              <div className="flex items-center gap-3">
                <button
                  onClick={() => setShowStopModal(false)}
                  disabled={loading}
                  className="flex-1 px-5 py-3 rounded-xl text-sm font-bold font-serif text-[#1e0f2b]/60 hover:text-[#1e0f2b] hover:bg-[#f3ecf8] transition-colors disabled:opacity-40"
                >
                  Continuer le live
                </button>
                <button
                  onClick={confirmStopLive}
                  disabled={loading}
                  className="flex-1 inline-flex items-center justify-center gap-2 px-5 py-3 rounded-xl bg-red-600 text-white font-bold text-sm hover:bg-red-700 transition-colors disabled:opacity-40 shadow-lg"
                >
                  {loading ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      Arrêt en cours...
                    </>
                  ) : (
                    <>
                      <Square className="w-4 h-4" fill="currentColor" />
                      Terminer
                    </>
                  )}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
