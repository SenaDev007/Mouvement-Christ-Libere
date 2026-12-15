"use client";

/**
 * ⭐ V3.66 — Annonces officielles du ministère (Secrétariat).
 * ⭐ V3.89 — Composant PARTAGÉ : le back-office des super admins crée et
 * gère les MÊMES annonces (même table, même logique) via
 * /admin/api/annonces — directive du pasteur : « que les super admins
 * soient aussi capables de créer des annonces exactement comme le
 * secrétaire le fait depuis l'interface secrétariat ».
 *
 * ⭐ V4.53 — BACK-OFFICE « RÉDACTION » : le module fonctionne comme un
 * vrai média qui fait des annonces et des actualités —
 *   · TYPE de publication : Annonce ou Actualité (même table, même flux) ;
 *   · champs professionnels complets : titre, CHAPEAU, image de couverture,
 *     VIDÉO uploadée depuis le back-office (stockage GitHub — annonces en
 *     vidéo, directive du pasteur), auteur affiché, mise en avant ;
 *   · cycle complet : brouillon → programmé (publishAt) → publié, avec
 *     dépublication, édition, suppression, relais Yeshua Connect ;
 *   · chaque publication sortie du back-office défile automatiquement
 *     dans le Hero de la landing (pages « Annonces » et « Actualités »)
 *     et apparaît sur la page publique /annonces par onglet.
 *
 * Module :
 *  · rédaction (type, titre, chapeau, couverture, vidéo, contenu, auteur,
 *    catégorie : générale / live / événement / urgente) ;
 *  · brouillon → publication (avec date) ;
 *  · RELAIS dans le canal d'annonces Yeshua Connect (communauté) ;
 *  · édition / suppression.
 *
 * Données : {apiBase} = /secretariat/api/annonces ou /admin/api/annonces.
 *
 * ⭐ V4.62 — FIN DÉFINITIVE de la « publication automatique » (signalement
 * du pasteur : « ça crée la publication tout seul, sans que je clique ») :
 *   · le bouton d'action QUITTE le pied du modal — il ne remplace plus
 *     « Suivant » à la même position (un clic réflexe postérieur à la
 *     fenêtre de garde de 900 ms tombait dessus et publiait) — il
 *     s'installe dans le CORPS de l'étape « Publication », sous le
 *     récapitulatif, où un clic involontaire ne peut pas l'atteindre ;
 *   · `enregistrer` est sous TRIPLE GARDE : étape imposée (= Publication),
 *     garde temporelle par RÉFÉRENCE 1,2 s (synchronique, insensible aux
 *     closures React), navigation interdite pendant l'envoi d'un média ;
 *   · la touche Entrée dans un champ des étapes 1-2 ne publie plus ;
 *   · un envoi terminé après démontage ne corrompt plus le formulaire.
 */

import { useCallback, useEffect, useState, useRef } from "react";
import {
  Megaphone,
  Newspaper,
  Loader2,
  AlertCircle,
  Plus,
  Send,
  Pencil,
  Trash2,
  Eye,
  EyeOff,
  Radio,
  Calendar,
  AlertTriangle,
  X,
  Check,
  Clock,
  Star,
  Image as ImageIcon,
  Video as VideoIcon,
  UploadCloud,
  Link2,
} from "lucide-react";
import { ANNONCE_CATEGORIES } from "@/lib/staff-space/constants";
import { envoyerMediaFichier } from "@/lib/staff-space/upload-chunks-client";
import { texteBrute } from "@/lib/staff-space/texte-riche";
import { EditeurRiche } from "@/components/staff-space/editeur-riche";
import {
  analyserLienVideo,
  estLienVideoPlateforme,
  estUrlFichierVideo,
} from "@/lib/video-embed";
import { TexteRichePublic } from "@/components/annonces/texte-riche";
import { Pagination } from "@/components/staff-space/pagination";

interface Annonce {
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
  isPublished: boolean;
  publishedAt: string | null;
  publishAt: string | null;
  relayedToYeshua: boolean;
  relayedAt: string | null;
  createdAt: string;
}

const ICONE_CATEGORIES: Record<string, React.ComponentType<{ className?: string }>> = {
  generale: Megaphone,
  live: Radio,
  evenement: Calendar,
  urgence: AlertTriangle,
};

/** ⭐ V4.53 — les deux types de publication (rédaction). */
const TYPES_PUBLICATION = [
  {
    valeur: "annonce",
    libelle: "Annonce",
    description: "Communiqué officiel du ministère",
    icone: Megaphone,
    couleur: "#C9A227",
  },
  {
    valeur: "actualite",
    libelle: "Actualité",
    description: "Information, bonne nouvelle, compte rendu",
    icone: Newspaper,
    couleur: "#8C5FA8",
  },
] as const;

const FORM_VIDE = {
  title: "",
  lead: "",
  content: "",
  category: "generale",
  type: "annonce",
  imageUrl: "",
  videoUrl: "",
  authorName: "",
  isFeatured: false,
  isPublished: true,
  publishAt: "",
  relayYeshua: false,
};

const PAR_PAGE = 20;

/** datetime-local lisible d'une date ISO ("2026-09-12T20:30"). */
function versDatetimeLocal(iso: string | null): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const decalage = d.getTimezoneOffset() * 60000;
  return new Date(d.getTime() - decalage).toISOString().slice(0, 16);
}

/** Taille lisible d'un fichier ("3,4 Mo"). */
function tailleLisible(octets: number): string {
  if (octets >= 1024 * 1024) return `${(octets / (1024 * 1024)).toFixed(1).replace(".", ",")} Mo`;
  if (octets >= 1024) return `${Math.round(octets / 1024)} Ko`;
  return `${octets} o`;
}

/* ═══════════════════════════════════════════════════════════════════════
   ⭐ V4.53 — CHAMP MÉDIA : upload d'image de couverture ou de VIDÉO vers
   le stockage GitHub. Barre de progression réelle, aperçu, retrait du
   média. L'URL obtenue est enregistrée AVEC la publication (POST/PATCH) —
   rien n'est écrit en base par l'upload seul.
   ⭐ V4.59 — l'envoi passe par upload-chunks-client : ≤ 3,5 Mo en un seul
   POST, au-delà en MORCEAUX de 3 Mo (init → chunks → finish) — Vercel
   plafonne chaque requête à 4,5 Mo et l'envoi unique faisait échouer toute
   vidéo (« Réponse illisible du serveur »). Erreurs explicites.
   ═══════════════════════════════════════════════════════════════════════ */

function ChampMedia({
  kind,
  valeur,
  onChange,
  apiBase,
  label,
  aide,
  accept,
  surEnvoiChange,
}: {
  kind: "image" | "video";
  valeur: string;
  onChange: (url: string) => void;
  apiBase: string;
  label: string;
  aide: string;
  accept: string;
  /** ⭐ V4.62 — remonte l'état d'envoi au parent (navigation verrouillée
      pendant l'upload, fermeture prévenue). */
  surEnvoiChange?: (enCours: boolean) => void;
}) {
  const [enCours, setEnCours] = useState(false);
  const [progression, setProgression] = useState(0);
  const [infoEnvoi, setInfoEnvoi] = useState("");
  const [erreurLocale, setErreurLocale] = useState("");
  const [nomFichier, setNomFichier] = useState("");
  // ⭐ V4.57 — LIEN YouTube / TikTok : champ local du lien tapé (pré-rempli
  // si la valeur actuelle est déjà un lien de plateforme). La saisie n'est
  // poussée dans le formulaire qu'au clic « Utiliser ce lien » (ou Entrée),
  // avec validation : un lien invalide est refusé avec un message clair.
  const [saisieLien, setSaisieLien] = useState(
    valeur && estLienVideoPlateforme(valeur) ? valeur : ""
  );
  const [erreurLien, setErreurLien] = useState("");
  const refFichier = useRef<HTMLInputElement>(null);
  // ⭐ V4.62 — un envoi qui se termine APRÈS démontage ne doit plus
  // toucher au formulaire (closure périmée).
  const refMonte = useRef(true);
  useEffect(() => () => {
    refMonte.current = false;
  }, []);
  // ⭐ V4.62 — remontée de l'état d'envoi vers le parent.
  useEffect(() => {
    surEnvoiChange?.(enCours);
  }, [enCours, surEnvoiChange]);

  const envoyer = (fichier: File) => {
    setErreurLocale("");
    setNomFichier(fichier.name);
    setEnCours(true);
    setProgression(0);
    setInfoEnvoi("");
    /* ⭐ V4.59 — envoi AUTO : ≤ 3,5 Mo → un seul POST ; au-delà → morceaux
       de 3 Mo (contourne le plafond de 4,5 Mo par requête de Vercel qui
       faisait échouer toute vidéo avec « Réponse illisible du serveur »).
       Les erreurs sont désormais explicites (cause + code HTTP). */
    envoyerMediaFichier({
      apiBase,
      fichier,
      kind,
      onProgress: (pourcentage, info) => {
        setProgression(pourcentage);
        if (info) setInfoEnvoi(info);
      },
    })
      .then((resultat) => {
        setProgression(100);
        // ⭐ V4.62 — composant démonté (fenêtre fermée) : on n'écrit plus.
        if (refMonte.current) onChange(resultat.url);
      })
      .catch((error: unknown) => {
        setErreurLocale(
          error instanceof Error && error.message
            ? error.message
            : "L'envoi a échoué — réessayez."
        );
      })
      .finally(() => setEnCours(false));
  };

  return (
    <div className="px-3 py-3 rounded-lg border border-[#c9a227]/40 bg-[#faf6ef]">
      <label className="flex items-center gap-2 text-xs font-semibold text-[#1e0f2b] mb-1">
        {kind === "image" ? (
          <ImageIcon className="w-3.5 h-3.5 text-[#a3821c]" />
        ) : (
          <VideoIcon className="w-3.5 h-3.5 text-[#6b4480]" />
        )}
        {label}
      </label>
      <p className="text-[10px] text-[#8a8378] mb-2">{aide}</p>

      {/* Aperçu du média déjà enregistré */}
      {valeur ? (
        <div className="relative group/apercu rounded-lg overflow-hidden border border-[#c9a227]/30 bg-white mb-2">
          {kind === "image" ? (
            /* eslint-disable-next-line @next/next/no-img-element */
            <img
              src={valeur}
              alt="Aperçu de la couverture"
              className="w-full max-h-44 object-contain bg-white"
            />
          ) : analyserLienVideo(valeur) ? (
            /* ⭐ V4.57 → V4.65 — LIEN YouTube / TikTok : aperçu en EMBED (un
               <video src="https://youtube…" ne jouerait jamais). Les liens
               TikTok COURTS (vm.tiktok.com, tiktok.com/t/…) n'ont pas d'ID
               numérique → pas d'embed possible : carte d'information. */
            (() => {
              const lien = analyserLienVideo(valeur);
              if (!lien) return null;
              if (!lien.embedUrl) {
                return (
                  <div className="w-full aspect-video bg-black flex flex-col items-center justify-center gap-1.5 text-center px-4">
                    <Link2 className="w-6 h-6 text-[#DDBE55]" />
                    <p className="text-[11px] font-bold text-white">
                      Lien TikTok (format court)
                    </p>
                    <p className="text-[10px] text-white/60">
                      La vidéo s&apos;ouvrira dans TikTok — pas d&apos;aperçu
                      intégré possible pour ce format de lien
                    </p>
                  </div>
                );
              }
              return (
                <iframe
                  src={lien.genre === "youtube"
                    ? `https://www.youtube.com/embed/${lien.id}`
                    : lien.embedUrl}
                  className="w-full aspect-video bg-black"
                  allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                  allowFullScreen
                  title="Aperçu du lien vidéo"
                />
              );
            })()
          ) : estUrlFichierVideo(valeur) ? (
            /* ⭐ V4.65 — FICHIER vidéo stocké (extension média) : lecteur
               <video> comme avant. */
            <video
              src={valeur}
              controls
              preload="metadata"
              className="w-full max-h-44 bg-black"
            />
          ) : (
            /* ⭐ V4.65 — tout AUTRE lien enregistré (ni plateforme connue,
               ni fichier média) : carte d&apos;information — plus jamais un
               lecteur <video> cassé qui refuse de charger. */
            <div className="w-full max-h-44 min-h-24 bg-[#1e0f2b] flex items-center justify-center px-4 py-6 text-center">
              <p className="text-[10px] text-white/70 inline-flex items-center gap-1.5">
                <Link2 className="w-3 h-3 text-[#DDBE55]" />
                Lien vidéo enregistré — il s&apos;ouvrira dans un lecteur
                externe sur le site et l&apos;application
              </p>
            </div>
          )}
          <button
            type="button"
            onClick={() => onChange("")}
            disabled={enCours}
            className="absolute top-2 right-2 w-7 h-7 flex items-center justify-center rounded-full bg-[#1e0f2b]/80 text-white text-xs hover:bg-[#B3452E] transition-colors"
            aria-label="Retirer ce média"
            title="Retirer ce média de la publication"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      ) : null}

      {enCours ? (
        <div className="space-y-1.5">
          <div className="flex items-center gap-2 text-[10px] text-[#8a8378]">
            <Loader2 className="w-3 h-3 animate-spin" />
            {infoEnvoi || "Envoi vers le stockage GitHub"} — {nomFichier} ({progression} %)
          </div>
          <div className="h-1.5 w-full rounded-full bg-[#c9a227]/15 overflow-hidden">
            <div
              className="h-full rounded-full bg-[#C9A227] transition-all duration-300"
              style={{ width: `${progression}%` }}
            />
          </div>
          <p className="text-[10px] text-[#8a8378]">
            Ne fermez pas la fenêtre pendant l&apos;envoi — chaque morceau part
            automatiquement vers le stockage GitHub, puis le fichier est
            assemblé et publié.
          </p>
        </div>
      ) : (
        <>
          <input
            ref={refFichier}
            type="file"
            accept={accept}
            className="sr-only"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) envoyer(f);
              e.target.value = "";
            }}
          />
          <button
            type="button"
            onClick={() => refFichier.current?.click()}
            className="w-full flex items-center justify-center gap-2 px-3 py-2 rounded-lg border border-dashed border-[#c9a227]/60 text-xs font-semibold text-[#a3821c] hover:bg-[#C9A227]/10 transition-colors"
          >
            <UploadCloud className="w-4 h-4" />
            {valeur ? "Remplacer le fichier" : "Choisir un fichier depuis l'ordinateur"}
          </button>

          {kind === "video" && (
            /* ⭐ V4.57 — DEMANDE DU PASTEUR : « au cas où il y a un lien
               YouTube ou TikTok, il faut qu'on puisse joindre ce lien-là
               qui va s'auto-jouer » — alternative à l'envoi de fichier,
               dans le MÊME champ videoUrl (dernier choix gagne). */
            <div className="mt-2 pt-2 border-t border-[#c9a227]/20">
              <div className="flex items-center gap-1.5 text-[10px] text-[#8a8378] mb-1">
                <Link2 className="w-3 h-3 text-[#6b4480]" />
                ou coller un lien YouTube / TikTok — il s&apos;intégrera et jouera
                automatiquement (lecteur intégré, comme sur les plateformes)
              </div>
              <div className="flex gap-1.5">
                <input
                  type="url"
                  value={saisieLien}
                  onChange={(e) => {
                    setSaisieLien(e.target.value);
                    setErreurLien("");
                  }}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      const lien = (e.currentTarget as HTMLInputElement).value.trim();
                      const analyse = analyserLienVideo(lien);
                      if (!analyse) {
                        setErreurLien("Lien YouTube ou TikTok invalide — ex. https://www.youtube.com/watch?v=…, https://youtu.be/… ou https://www.tiktok.com/@user/video/123 (les liens courts vm.tiktok.com/… et tiktok.com/t/… sont aussi acceptés)");
                        return;
                      }
                      onChange(analyse.lienCanonique);
                    }
                  }}
                  placeholder="https://www.youtube.com/watch?v=… ou https://www.tiktok.com/@user/video/123"
                  className="flex-1 px-2.5 py-2 rounded-lg bg-white text-[#1e0f2b] text-xs placeholder:text-[#8a8378]/60 border border-[#c9a227]/40 focus:outline-none focus:border-[#a3821c]"
                />
                <button
                  type="button"
                  onClick={() => {
                    const analyse = analyserLienVideo(saisieLien.trim());
                    if (!analyse) {
                      setErreurLien("Lien YouTube ou TikTok invalide — ex. https://www.youtube.com/watch?v=…, https://youtu.be/… ou https://www.tiktok.com/@user/video/123 (les liens courts vm.tiktok.com/… et tiktok.com/t/… sont aussi acceptés)");
                      return;
                    }
                    setErreurLien("");
                    onChange(analyse.lienCanonique);
                  }}
                  disabled={!saisieLien.trim()}
                  className="px-3 py-2 rounded-lg bg-[#2A0E3D] text-[#DDBE55] text-xs font-bold hover:bg-[#3D1A54] transition-colors disabled:opacity-40 whitespace-nowrap"
                >
                  Utiliser ce lien
                </button>
              </div>
              {erreurLien && (
                <p className="text-[10px] text-[#c05a3c] mt-1 flex items-center gap-1">
                  <AlertCircle className="w-3 h-3" />
                  {erreurLien}
                </p>
              )}
            </div>
          )}
        </>
      )}

      {erreurLocale && (
        <p className="text-[11px] text-[#c05a3c] mt-2 flex items-center gap-1.5">
          <AlertCircle className="w-3.5 h-3.5" />
          {erreurLocale}
        </p>
      )}
    </div>
  );
}

export interface AnnoncesViewProps {
  /** Base des routes API — "/secretariat/api/annonces" ou "/admin/api/annonces". */
  apiBase: string;
  /** Courte description sous le titre (diffère selon l'espace). */
  sousTitre?: string;
}

export function AnnoncesView({ apiBase, sousTitre }: AnnoncesViewProps) {
  const [items, setItems] = useState<Annonce[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [chargement, setChargement] = useState(true);
  const [erreur, setErreur] = useState("");
  const [filtreStatut, setFiltreStatut] = useState<
    "" | "publiee" | "brouillon" | "planifiee"
  >("");
  // ⭐ V4.53 — onglet du registre : Annonces / Actualités.
  const [filtreType, setFiltreType] = useState<"" | "annonce" | "actualite">("");

  const [editeurOuvert, setEditeurOuvert] = useState(false);
  const [editionId, setEditionId] = useState<string | null>(null);
  const [form, setForm] = useState({ ...FORM_VIDE });
  const [enregistrement, setEnregistrement] = useState(false);
  const [erreurForm, setErreurForm] = useState("");
  // ⭐ V4.56 — ÉDITEUR EN ÉTAPES (directive du pasteur : « le formulaire
  // est trop long, on n'arrive à rien — redispose-le en PAYSAGE, en
  // ÉTAPES ») : 0 = Type, 1 = Identification, 2 = Rédaction & médias,
  // 3 = Publication. Le corps du modal scrolle et REMONTE EN HAUT à
  // chaque étape ; disposition 2 colonnes (paysage).
  const [etape, setEtape] = useState(0);
  // ⭐ V4.62 — GARDE TRIPLE contre la publication automatique : la garde
  // V4.61 (état React, 900 ms) ne couvrait que les clics DANS la fenêtre —
  // un clic réflexe postérieur (double-clic espacé, re-rendu lourd de
  // l'étape, mobile) tombait sur « Créer la publication » rendu à la place
  // de « Suivant » et publiait. Le bouton quitte le pied (cf. étape 3) et :
  //   1. `enregistrer` n'agit QUE depuis l'étape Publication ;
  //   2. la fenêtre de garde est lue depuis une RÉFÉRENCE (synchronique,
  //      insensible aux closures React périmées) — 1,2 s ;
  //   3. la navigation entre étapes est interdite pendant l'envoi d'un média.
  const [soumissionBloquee, setSoumissionBloquee] = useState(false);
  const gardeJusqua = useRef(0);
  const refMinuterieGarde = useRef<number | null>(null);
  // ⭐ V4.62 — suivi des envois de médias (photo/vidéo) en cours.
  const [envoisEnCours, setEnvoisEnCours] = useState({ image: false, video: false });
  const mediaEnEnvoi = envoisEnCours.image || envoisEnCours.video;
  const refCorps = useRef<HTMLDivElement>(null);

  /** ⭐ V4.62 — arme la fenêtre de garde : la RÉFÉRENCE fait foi (lecture
      synchronique dans `enregistrer`), l'état ne sert qu'au rendu
      (bouton grisé pendant la fenêtre). */
  const armerGarde = useCallback(() => {
    gardeJusqua.current = Date.now() + 1200;
    setSoumissionBloquee(true);
    if (refMinuterieGarde.current !== null)
      window.clearTimeout(refMinuterieGarde.current);
    refMinuterieGarde.current = window.setTimeout(() => {
      gardeJusqua.current = 0;
      setSoumissionBloquee(false);
      refMinuterieGarde.current = null;
    }, 1200);
  }, []);

  /** ⭐ V4.62 — remontée d'état depuis ChampMedia (callbacks stables). */
  const surEnvoiImage = useCallback((b: boolean) => {
    setEnvoisEnCours((e) => (e.image === b ? e : { ...e, image: b }));
  }, []);
  const surEnvoiVideo = useCallback((b: boolean) => {
    setEnvoisEnCours((e) => (e.video === b ? e : { ...e, video: b }));
  }, []);

  useEffect(() => {
    // Chaque changement d'étape remonte le formulaire en haut —
    // plus jamais un formulaire dont le haut est invisible.
    if (refCorps.current) refCorps.current.scrollTo({ top: 0 });
  }, [etape, editeurOuvert]);

  // ⭐ V4.62 — fenêtre de garde armée à chaque arrivée sur une étape
  // (et à l'ouverture de l'éditeur) : soumission impossible pendant 1,2 s.
  useEffect(() => {
    if (!editeurOuvert) return;
    armerGarde();
    return () => {
      if (refMinuterieGarde.current !== null) {
        window.clearTimeout(refMinuterieGarde.current);
        refMinuterieGarde.current = null;
      }
    };
  }, [etape, editeurOuvert, armerGarde]);

  const charger = useCallback(async () => {
    setChargement(true);
    setErreur("");
    try {
      const params = new URLSearchParams();
      if (filtreStatut) params.set("statut", filtreStatut);
      if (filtreType) params.set("type", filtreType);
      params.set("limit", String(PAR_PAGE));
      params.set("offset", String((page - 1) * PAR_PAGE));
      const res = await fetch(`${apiBase}?${params}`, {
        cache: "no-store",
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Erreur de chargement");
      setItems(data.items || []);
      setTotal(data.total || 0);
    } catch (err) {
      setErreur(err instanceof Error ? err.message : "Erreur inconnue");
    } finally {
      setChargement(false);
    }
  }, [apiBase, filtreStatut, filtreType, page]);

  useEffect(() => {
    charger();
  }, [charger]);

  const ouvrirCreation = (type: "annonce" | "actualite" = "annonce") => {
    setEditionId(null);
    setForm({ ...FORM_VIDE, type });
    setErreurForm("");
    setEnvoisEnCours({ image: false, video: false });
    setEtape(0);
    setEditeurOuvert(true);
  };

  const ouvrirEdition = (annonce: Annonce) => {
    setEditionId(annonce.id);
    setForm({
      title: annonce.title,
      lead: annonce.lead || "",
      content: annonce.content,
      category: annonce.category,
      type: annonce.type || "annonce",
      imageUrl: annonce.imageUrl || "",
      videoUrl: annonce.videoUrl || "",
      authorName: annonce.authorName || "",
      isFeatured: annonce.isFeatured,
      isPublished: annonce.isPublished,
      publishAt: versDatetimeLocal(annonce.publishAt),
      relayYeshua: false,
    });
    setErreurForm("");
    setEnvoisEnCours({ image: false, video: false });
    // ⭐ V4.56 — en édition, le type est déjà défini : on commence à
    // l'étape Identification (l'étape Type apparaît cochée).
    setEtape(1);
    setEditeurOuvert(true);
  };

  /** ⭐ V4.56 — contrôle par étape avant « Suivant » : message court, sous
      les yeux du rédacteur — on ne découvre les erreurs qu'à la fin. */
  const validerEtape = (n: number): string => {
    if (n === 0 && !editionId && !form.type) return "Choisissez le type de publication.";
    if (n === 1 && !form.title.trim())
      return "Le titre est obligatoire — donnez un titre à votre publication.";
    // ⭐ V4.61 — le contenu est du HTML riche : la validation porte sur le
    // TEXTE sans balises (des balises seules ne comptent pas).
    if (n === 2 && !texteBrute(form.content).trim())
      return "Le contenu est obligatoire — rédigez le texte complet.";
    return "";
  };

  /** ⭐ V4.62 — changement d'étape centralisé : interdit pendant l'envoi
      d'un média — quitter l'étape Rédaction démontait ChampMedia et
      interrompait l'upload en cours (la fin d'envoi, sur un composant
      démonté, corrompait aussi le formulaire via une closure périmée). */
  const changerEtape = (n: number) => {
    if (mediaEnEnvoi && etape === 2 && n !== 2) {
      setErreurForm(
        "Attendez la fin de l'envoi du média (photo/vidéo) avant de changer d'étape."
      );
      return;
    }
    setErreurForm("");
    setEtape(Math.max(0, Math.min(3, n)));
  };

  const allerEtapeSuivante = () => {
    const erreurEtape = validerEtape(etape);
    if (erreurEtape) {
      setErreurForm(erreurEtape);
      return;
    }
    changerEtape(etape + 1);
  };

  /** ⭐ V4.62 — fermeture explicite : prévenue si un média part. */
  const fermerEditeur = () => {
    if (
      mediaEnEnvoi &&
      !confirm(
        "Un média est en cours d'envoi — fermer maintenant l'interrompra (il faudra le renvoyer). Fermer quand même ?"
      )
    )
      return;
    setEditeurOuvert(false);
  };

  const enregistrer = async (e: React.FormEvent) => {
    e.preventDefault();
    // ⭐ V4.62 — TRIPLE GARDE contre toute publication non voulue :
    //   · une soumission venue d'une autre étape (touche Entrée dans un
    //     champ, événement fantôme) est ignorée — seule l'étape
    //     « Publication » peut enregistrer ;
    //   · la fenêtre de garde est lue depuis la RÉFÉRENCE (synchronique,
    //     insensible aux closures React périmées) : toute soumission dans
    //     les 1,2 s suivant un changement d'étape est ignorée.
    if (etape !== 3) return;
    if (Date.now() < gardeJusqua.current) return;
    for (const n of [0, 1, 2]) {
      const erreurEtape = validerEtape(n);
      if (erreurEtape) {
        setErreurForm(erreurEtape);
        setEtape(n);
        return;
      }
    }
    if (!form.title.trim() || !texteBrute(form.content).trim()) return;

    setEnregistrement(true);
    setErreurForm("");
    try {
      // publishAt rempli et futur → publication planifiée (le serveur
      // lève isPublished et publiera à l'échéance). Sinon comportement normal.
      const charge = { ...form };
      if (form.publishAt) {
        (charge as Record<string, unknown>).publishAt = form.publishAt;
      } else if (editionId) {
        // édition : retirer une éventuelle planification obsolète
        (charge as Record<string, unknown>).publishAt = null;
      }
      const res = await fetch(
        editionId ? `${apiBase}/${editionId}` : apiBase,
        {
          method: editionId ? "PATCH" : "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(charge),
        }
      );
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Erreur");
      setEditeurOuvert(false);
      charger();
    } catch (err) {
      setErreurForm(err instanceof Error ? err.message : "Erreur inconnue");
    } finally {
      setEnregistrement(false);
    }
  };

  const basculerPublication = async (annonce: Annonce) => {
    const res = await fetch(`${apiBase}/${annonce.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ isPublished: !annonce.isPublished }),
    });
    if (res.ok) charger();
  };

  const relayer = async (annonce: Annonce) => {
    const res = await fetch(`${apiBase}/${annonce.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ relayYeshua: true }),
    });
    if (res.ok) charger();
  };

  const supprimer = async (annonce: Annonce) => {
    if (!confirm(`Supprimer définitivement « ${annonce.title} » ?`)) return;
    const res = await fetch(`${apiBase}/${annonce.id}`, {
      method: "DELETE",
    });
    if (res.ok) charger();
  };

  return (
    <div className="space-y-6">
      {/* En-tête */}
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl md:text-3xl font-bold font-serif text-[#1e0f2b]">
            Annonces &amp; Actualités
          </h1>
          <p className="text-sm text-[#8a8378] mt-1">
            {sousTitre ??
              "Rédaction du Mouvement Christ Libère — annonces officielles et actualités, avec image et vidéo. Chaque publication défile dans le Hero du site et sur la page publique."}
          </p>
        </div>
        <div className="flex gap-2">
          <button
            onClick={() => ouvrirCreation("annonce")}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-white text-[#1e0f2b] text-sm font-semibold hover:bg-white transition-colors"
          >
            <Plus className="w-4 h-4" />
            Annonce
          </button>
          <button
            onClick={() => ouvrirCreation("actualite")}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[#8C5FA8] text-white text-sm font-semibold hover:bg-[#6b4480] transition-colors"
          >
            <Plus className="w-4 h-4" />
            Actualité
          </button>
        </div>
      </div>

      {/* ⭐ V4.53 — Onglets type (Annonces / Actualités) */}
      <div className="flex gap-2">
        {(
          [
            { v: "", l: "Tout" },
            { v: "annonce", l: "Annonces" },
            { v: "actualite", l: "Actualités" },
          ] as const
        ).map((f) => (
          <button
            key={f.v}
            onClick={() => {
              setPage(1);
              setFiltreType(f.v);
            }}
            className={`px-3 py-1.5 rounded-full text-xs font-semibold transition-colors ${
              filtreType === f.v
                ? "bg-white text-[#1e0f2b]"
                : "bg-white border border-[#c9a227]/35 text-[#8a8378] hover:bg-[#C9A227]/10"
            }`}
          >
            {f.l}
          </button>
        ))}
      </div>

      {/* Filtres statut */}
      <div className="flex gap-2">
        {(
          [
            { v: "", l: "Tous les statuts" },
            { v: "publiee", l: "Publiées" },
            { v: "brouillon", l: "Brouillons" },
            { v: "planifiee", l: "Programmées" },
          ] as const
        ).map((f) => (
          <button
            key={f.v}
            onClick={() => {
              setPage(1);
              setFiltreStatut(f.v);
            }}
            className={`px-3 py-1.5 rounded-full text-xs font-semibold transition-colors ${
              filtreStatut === f.v
                ? "bg-white text-[#1e0f2b]"
                : "bg-white border border-[#c9a227]/35 text-[#8a8378] hover:bg-[#C9A227]/10"
            }`}
          >
            {f.l}
          </button>
        ))}
      </div>

      {erreur && (
        <div className="flex items-center gap-2 px-4 py-3 rounded-lg bg-[#B3452E]/10 text-[#c05a3c] text-xs border border-[#B3452E]/30">
          <AlertCircle className="w-4 h-4" />
          {erreur}
        </div>
      )}

      {/* Liste */}
      {chargement ? (
        <div className="flex items-center justify-center py-16 text-[#8a8378]">
          <Loader2 className="w-6 h-6 animate-spin" />
        </div>
      ) : items.length === 0 ? (
        <div className="bg-white rounded-2xl shadow-lg border border-[#c9a227]/35 px-6 py-14 text-center">
          <Megaphone className="w-8 h-8 text-[#1e0f2b]/25 mx-auto mb-3" />
          <p className="text-sm text-[#8a8378]">
            Aucune publication — rédigez la première annonce ou actualité pour
            le ministère.
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {items.map((annonce) => {
            const categorie =
              ANNONCE_CATEGORIES[annonce.category as keyof typeof ANNONCE_CATEGORIES];
            const Icone =
              ICONE_CATEGORIES[annonce.category] || Megaphone;
            const typeInfo =
              TYPES_PUBLICATION.find((t) => t.valeur === annonce.type) ||
              TYPES_PUBLICATION[0];
            const IconeType = typeInfo.icone;
            return (
              <div
                key={annonce.id}
                className="bg-white rounded-2xl shadow-lg border border-[#c9a227]/35 p-4 md:p-5"
              >
                {/* ⭐ V4.53 — couverture miniature si présente */}
                {annonce.imageUrl && (
                  /* eslint-disable-next-line @next/next/no-img-element */
                  <img
                    src={annonce.imageUrl}
                    alt=""
                    className="w-full h-36 object-cover rounded-xl mb-3 border border-[#c9a227]/20"
                  />
                )}
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2 flex-wrap mb-1.5">
                      {/* Type de publication (Annonce / Actualité) */}
                      <span
                        className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[10px] font-bold border"
                        style={{
                          backgroundColor: `${typeInfo.couleur}15`,
                          color: typeInfo.couleur,
                          borderColor: `${typeInfo.couleur}30`,
                        }}
                      >
                        <IconeType className="w-3 h-3" />
                        {typeInfo.libelle}
                      </span>
                      <span
                        className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[10px] font-semibold border"
                        style={{
                          backgroundColor: `${categorie?.couleur ?? "#C9A227"}15`,
                          color: categorie?.couleur ?? "#A3821C",
                          borderColor: `${categorie?.couleur ?? "#C9A227"}30`,
                        }}
                      >
                        <Icone className="w-3 h-3" />
                        {categorie?.libelle ?? annonce.category}
                      </span>
                      {annonce.isFeatured && (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-[#C9A227]/10 text-[#a3821c] border border-[#c9a227]/50">
                          <Star className="w-3 h-3" fill="currentColor" />
                          À la une
                        </span>
                      )}
                      {annonce.isPublished ? (
                        <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-[#5B7052]/10 text-[#3f5039] border border-[#5B7052]/30">
                          Publiée
                          {annonce.publishedAt &&
                            ` le ${new Date(annonce.publishedAt).toLocaleDateString("fr-FR", {
                              day: "numeric",
                              month: "short",
                              year: "numeric",
                            })}`}
                        </span>
                      ) : annonce.publishAt ? (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-[#8C5FA8]/10 text-[#6b4480] border border-[#8C5FA8]/30">
                          <Clock className="w-3 h-3" />
                          Programmée
                          {" "}
                          {new Date(annonce.publishAt).toLocaleString("fr-FR", {
                            day: "numeric",
                            month: "short",
                            hour: "2-digit",
                            minute: "2-digit",
                          })}
                        </span>
                      ) : (
                        <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-[#FAF6EF]/10 text-[#6B6459] border border-[#c9a227]/50">
                          Brouillon
                        </span>
                      )}
                      {annonce.relayedToYeshua && (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-[#C9A227]/10 text-[#a3821c] border border-[#c9a227]/50">
                          <Check className="w-3 h-3" />
                          Relayée dans la Messagerie
                        </span>
                      )}
                    </div>
                    <h2 className="text-sm font-bold font-serif text-[#1e0f2b]">
                      {annonce.title}
                    </h2>
                    {annonce.lead && (
                      <p className="text-xs font-semibold text-[#a3821c] mt-1 line-clamp-2">
                        {annonce.lead}
                      </p>
                    )}
                    {/* ⭐ V4.61 — aperçu en TEXTE NET (balises retirées) */}
                    <p className="text-xs text-[#8a8378] whitespace-pre-wrap leading-relaxed mt-1.5 line-clamp-4">
                      {texteBrute(annonce.content)}
                    </p>
                    {/* Médias attachés + auteur */}
                    <div className="flex items-center gap-3 flex-wrap mt-2 text-[10px] text-[#8a8378]">
                      {annonce.imageUrl && (
                        <span className="inline-flex items-center gap-1 text-[#a3821c]">
                          <ImageIcon className="w-3 h-3" /> Couverture
                        </span>
                      )}
                      {annonce.videoUrl && (
                        <span className="inline-flex items-center gap-1 text-[#6b4480]">
                          <VideoIcon className="w-3 h-3" /> Vidéo jointe
                        </span>
                      )}
                      {annonce.authorName && (
                        <span>
                          Par <span className="font-semibold">{annonce.authorName}</span>
                        </span>
                      )}
                    </div>
                  </div>
                </div>

                {/* Actions */}
                <div className="flex flex-wrap gap-2 mt-4 pt-3 border-t border-[#c9a227]/30">
                  <button
                    onClick={() => ouvrirEdition(annonce)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#c9a227]/60 text-[#a3821c] text-xs font-semibold hover:bg-[#C9A227]/10 transition-colors"
                  >
                    <Pencil className="w-3.5 h-3.5" />
                    Modifier
                  </button>
                  <button
                    onClick={() => basculerPublication(annonce)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#c9a227]/45 text-[#8a8378] text-xs font-semibold hover:bg-[#C9A227]/10 transition-colors"
                  >
                    {annonce.isPublished ? (
                      <>
                        <EyeOff className="w-3.5 h-3.5" />
                        Dépublier
                      </>
                    ) : (
                      <>
                        <Eye className="w-3.5 h-3.5" />
                        Publier
                      </>
                    )}
                  </button>
                  {annonce.isPublished && !annonce.relayedToYeshua && (
                    <button
                      onClick={() => {
                        if (
                          confirm(
                            "Relayer cette publication dans le canal d'annonces de la Messagerie (toute la communauté la recevra) ?"
                          )
                        )
                          relayer(annonce);
                      }}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#8C5FA8] text-white text-xs font-semibold hover:bg-[#6B4480] transition-colors"
                    >
                      <Send className="w-3.5 h-3.5" />
                      Relayer à la communauté
                    </button>
                  )}
                  <button
                    onClick={() => supprimer(annonce)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#B3452E]/30 text-[#c05a3c] text-xs font-semibold hover:bg-[#B3452E]/10 transition-colors ml-auto"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    Supprimer
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* ⭐ V3.67 — Pagination */}
      {!chargement && total > 0 && (
        <Pagination
          total={total}
          page={page}
          parPage={PAR_PAGE}
          onChange={setPage}
        />
      )}

      {/* ── ⭐ V4.56 — ÉDITEUR EN ÉTAPES (directive du pasteur : « le
          formulaire est trop long — en PAYSAGE, en ÉTAPES ») :
          ① Type (annonce = communiqué officiel / actualité = information,
          compte rendu) → ② Identification → ③ Rédaction & médias →
          ④ Publication. Disposition paysage (2 colonnes), corps scrollable
          qui REMONTE en haut à chaque étape. Les champs s'ADAPTENT au
          type : la catégorie (communiqué officiel) n'existe que pour les
          ANNONCES ; l'actualité met l'accent sur le chapeau et l'auteur. */}
      {editeurOuvert && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-2 sm:p-4 bg-[#0B0410]/75 backdrop-blur-sm">
          <form
            onSubmit={enregistrer}
            className="bg-white rounded-2xl shadow-2xl border border-[#c9a227]/50 max-w-5xl w-full flex flex-col max-h-[94vh]"
          >
            {/* En-tête fixe */}
            <div className="flex items-center justify-between gap-3 px-5 md:px-6 py-3.5 border-b border-[#c9a227]/30 shrink-0">
              <div className="min-w-0">
                <h2 className="text-lg font-bold font-serif text-[#1e0f2b] truncate">
                  {editionId
                    ? "Modifier la publication"
                    : form.type === "actualite"
                      ? "Nouvelle actualité"
                      : "Nouvelle annonce"}
                </h2>
                <p className="text-[10px] text-[#8a8378]">
                  {form.type === "actualite"
                    ? "Informations, nouvelles, comptes rendus de la vie du ministère"
                    : "Communiqué officiel du Mouvement Christ Libère"}
                </p>
              </div>
              <button
                type="button"
                onClick={fermerEditeur}
                className="w-8 h-8 flex items-center justify-center rounded-lg text-[#8a8378] hover:bg-[#C9A227]/10 shrink-0"
                aria-label="Fermer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Stepper horizontal */}
            <div className="px-5 md:px-6 py-2.5 border-b border-[#c9a227]/20 shrink-0 overflow-x-auto">
              <div className="flex items-center gap-1.5 min-w-max">
                {[
                  { n: 0, l: "Type" },
                  { n: 1, l: "Identification" },
                  { n: 2, l: "Rédaction" },
                  { n: 3, l: "Publication" },
                ].map((e, i) => {
                  const faite = editionId ? e.n < 1 : e.n < etape;
                  const active = editionId ? e.n === etape : e.n === etape;
                  return (
                    <div key={e.n} className="flex items-center gap-1.5">
                      {i > 0 && <span className="w-4 h-px bg-[#c9a227]/40" />}
                      <button
                        type="button"
                        onClick={() => {
                          if (editionId && e.n === 0) return; // type figé en édition
                          changerEtape(e.n);
                        }}
                        className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[10px] font-bold transition-colors ${
                          active
                            ? "bg-[#8C5FA8] text-white"
                            : faite
                              ? "bg-[#5B7052]/10 text-[#3f5039]"
                              : "text-[#8a8378] hover:bg-[#C9A227]/10"
                        }`}
                      >
                        <span
                          className={`w-4 h-4 rounded-full inline-flex items-center justify-center text-[9px] ${
                            active
                              ? "bg-white/25 text-white"
                              : faite
                                ? "bg-[#5B7052] text-white"
                                : "bg-[#c9a227]/20 text-[#8a8378]"
                          }`}
                        >
                          {faite ? <Check className="w-2.5 h-2.5" /> : e.n + 1}
                        </span>
                        {e.l}
                      </button>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Corps scrollable — remonter en haut à chaque étape */}
            <div ref={refCorps} className="flex-1 overflow-y-auto px-5 md:px-6 py-4 space-y-4">
              {/* ══ ÉTAPE 0 — TYPE ══ */}
              {etape === 0 && !editionId && (
                <div>
                  <label className="block text-xs font-semibold text-[#1e0f2b] mb-2">
                    Que voulez-vous publier ?
                  </label>
                  <div className="grid sm:grid-cols-2 gap-3">
                    {TYPES_PUBLICATION.map((t) => {
                      const IconeType = t.icone;
                      const actif = form.type === t.valeur;
                      const exemple =
                        t.valeur === "annonce"
                          ? "Ex. Live spécial délivrance vendredi 20 h — venue, affluence, consignes."
                          : "Ex. Compte rendu du séminaire de samedi — nouvelles, photos, témoignages.";
                      return (
                        <button
                          key={t.valeur}
                          type="button"
                          onClick={() =>
                            setForm({
                              ...form,
                              type: t.valeur,
                              // L'actualité n'a pas de catégorie officielle :
                              // information générique (différenciation V4.56).
                              category:
                                t.valeur === "actualite"
                                  ? "generale"
                                  : form.category,
                              // Auteur par défaut de la rédaction actualité.
                              authorName:
                                t.valeur === "actualite" && !form.authorName
                                  ? "Secrétariat du Mouvement"
                                  : form.authorName,
                            })
                          }
                          className={`flex items-start gap-3 px-4 py-4 rounded-xl border-2 text-left transition-all ${
                            actif
                              ? "border-[#C9A227] bg-[#C9A227]/5"
                              : "border-[#c9a227]/30 hover:border-[#c9a227]/60"
                          }`}
                        >
                          <IconeType
                            className={`w-6 h-6 mt-0.5 shrink-0 ${actif ? "text-[#a3821c]" : "text-[#8a8378]"}`}
                          />
                          <span className="min-w-0">
                            <span
                              className={`block text-base font-bold ${actif ? "text-[#a3821c]" : "text-[#1e0f2b]"}`}
                            >
                              {t.libelle}
                            </span>
                            <span className="block text-[11px] text-[#8a8378] leading-snug mt-1">
                              {t.description}
                            </span>
                            <span className="block text-[10px] text-[#8a8378]/80 italic mt-1.5">
                              {exemple}
                            </span>
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}
              {etape === 0 && editionId && (
                <p className="text-xs text-[#8a8378]">
                  Type figé en édition : {form.type === "actualite" ? "Actualité" : "Annonce"}.
                </p>
              )}

              {/* ══ ÉTAPE 1 — IDENTIFICATION (paysage : 2 colonnes) ══ */}
              {etape === 1 && (
                <div className="grid md:grid-cols-2 gap-4">
                  <div className="space-y-4">
                    <div>
                      <label className="block text-xs font-semibold text-[#1e0f2b] mb-1.5">
                        Titre *
                      </label>
                      <input
                        type="text"
                        required
                        value={form.title}
                        onChange={(e) => setForm({ ...form, title: e.target.value })}
                        placeholder={
                          form.type === "actualite"
                            ? "Ex. Le séminaire de délivrance a réuni 300 âmes"
                            : "Ex. Live spécial délivrance — vendredi 20 h"
                        }
                        className="w-full px-3 py-2 rounded-lg border border-[#c9a227]/50 bg-[#faf6ef] text-sm text-[#1e0f2b] placeholder:text-[#8a8378] outline-none focus:border-[#C9A227] focus:ring-1 focus:ring-[#C9A227]/40"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-[#1e0f2b] mb-1.5">
                        {form.type === "actualite" ? "Chapeau (accroche) " : "Chapeau "}
                        <span className="font-normal text-[#8a8378]">
                          {form.type === "actualite"
                            ? "(une phrase qui résume la nouvelle — affichée sous le titre)"
                            : "(facultatif — sous-titre affiché sous le titre)"}
                        </span>
                      </label>
                      <input
                        type="text"
                        maxLength={300}
                        value={form.lead}
                        onChange={(e) => setForm({ ...form, lead: e.target.value })}
                        placeholder="Une phrase d'accroche qui résume la publication…"
                        className="w-full px-3 py-2 rounded-lg border border-[#c9a227]/50 bg-[#faf6ef] text-sm text-[#1e0f2b] placeholder:text-[#8a8378] outline-none focus:border-[#C9A227] focus:ring-1 focus:ring-[#C9A227]/40"
                      />
                    </div>
                  </div>

                  <div className="space-y-4">
                    {/* ⭐ V4.56 — LA CATÉGORIE n'existe que pour les ANNONCES
                        (communiqué officiel) : une actualité est une
                        information générique, sans catégorie. */}
                    {form.type === "annonce" ? (
                      <div>
                        <label className="block text-xs font-semibold text-[#1e0f2b] mb-1.5">
                          Catégorie du communiqué
                        </label>
                        <div className="grid grid-cols-4 gap-1.5">
                          {Object.entries(ANNONCE_CATEGORIES).map(([v, c]) => {
                            const Icone = ICONE_CATEGORIES[v];
                            const actif = form.category === v;
                            return (
                              <button
                                key={v}
                                type="button"
                                title={c.libelle}
                                onClick={() => setForm({ ...form, category: v })}
                                className={`flex flex-col items-center gap-1 px-1.5 py-2.5 rounded-lg border-2 text-[10px] font-semibold transition-all ${
                                  actif
                                    ? "border-[#C9A227] bg-[#C9A227]/5 text-[#a3821c]"
                                    : "border-[#c9a227]/30 text-[#8a8378] hover:border-[#c9a227]/60"
                                }`}
                              >
                                {Icone && <Icone className="w-3.5 h-3.5" />}
                                {c.libelle.split(" ")[0]}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    ) : (
                      <div className="px-3 py-2.5 rounded-lg border border-[#8C5FA8]/25 bg-[#8C5FA8]/5">
                        <p className="text-[11px] text-[#6b4480] leading-relaxed">
                          <span className="font-bold">Actualité</span> — information,
                          nouvelle ou compte rendu : pas de catégorie officielle
                          (contrairement aux annonces).
                        </p>
                      </div>
                    )}
                    <div>
                      <label className="flex items-center gap-1.5 text-xs font-semibold text-[#1e0f2b] mb-1.5">
                        <Link2 className="w-3.5 h-3.5 text-[#a3821c]" />
                        Auteur affiché{" "}
                        <span className="font-normal text-[#8a8378]">
                          (ex. Secrétariat, Sœur Afrika)
                        </span>
                      </label>
                      <input
                        type="text"
                        maxLength={80}
                        value={form.authorName}
                        onChange={(e) =>
                          setForm({ ...form, authorName: e.target.value })
                        }
                        placeholder="Ex. Secrétariat du Mouvement"
                        className="w-full px-3 py-2 rounded-lg border border-[#c9a227]/50 bg-[#faf6ef] text-sm text-[#1e0f2b] placeholder:text-[#8a8378] outline-none focus:border-[#C9A227] focus:ring-1 focus:ring-[#C9A227]/40"
                      />
                    </div>
                  </div>
                </div>
              )}

              {/* ══ ÉTAPE 2 — RÉDACTION & MÉDIAS (paysage : 2 colonnes) ══ */}
              {etape === 2 && (
                <div className="grid md:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-semibold text-[#1e0f2b] mb-1.5">
                      {form.type === "actualite"
                        ? "La nouvelle, le compte rendu *"
                        : "Le communiqué complet *"}
                    </label>
                    {/* ⭐ V4.61 — ÉDITEUR DE TEXTE RICHE : gras, italique,
                        souligné, titres, puces, citations… La mise en forme
                        se voit ici et reste mise en forme sur le site
                        public (HTML sanitisé à l'enregistrement). */}
                    <EditeurRiche
                      value={form.content}
                      onChange={(html) => setForm({ ...form, content: html })}
                      placeholder={
                        form.type === "actualite"
                          ? "Racontez la nouvelle : ce qui s'est passé, quand, avec qui… le compte rendu complet de l'événement…"
                          : "Rédigez le texte complet du communiqué officiel — il sera visible sur la page publique, dans le Hero du site et, si relayée, dans la communauté Messagerie…"
                      }
                    />
                  </div>
                  <div className="space-y-3">
                    <ChampMedia
                      kind="image"
                      apiBase={apiBase}
                      surEnvoiChange={surEnvoiImage}
                      label={
                        form.type === "actualite"
                          ? "Photo (compte rendu)"
                          : "Image de couverture"
                      }
                      aide="Affichée dans le Hero, la page publique et le registre — 15 Mo max."
                      accept="image/jpeg,image/png,image/webp,image/gif"
                      valeur={form.imageUrl}
                      onChange={(url) =>
                        setForm((f) => ({ ...f, imageUrl: url }))
                      }
                    />
                    <ChampMedia
                      kind="video"
                      apiBase={apiBase}
                      surEnvoiChange={surEnvoiVideo}
                      label={
                        form.type === "actualite"
                          ? "Reportage vidéo (facultatif)"
                          : "Vidéo de la publication"
                      }
                      aide="MP4/WebM/MOV — 200 Mo maximum (le fichier est publié en GitHub Releases)."
                      accept="video/mp4,video/webm,video/quicktime,video/x-m4v,video/x-matroska"
                      valeur={form.videoUrl}
                      onChange={(url) =>
                        setForm((f) => ({ ...f, videoUrl: url }))
                      }
                    />
                  </div>
                </div>
              )}

              {/* ══ ÉTAPE 3 — PUBLICATION ══ */}
              {etape === 3 && (
                <div className="space-y-2.5">
                  <label className="flex items-center gap-3 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={form.isFeatured}
                      onChange={(e) =>
                        setForm({ ...form, isFeatured: e.target.checked })
                      }
                      className="w-4 h-4 accent-[#C9A227]"
                    />
                    <span className="text-xs font-semibold text-[#1e0f2b] inline-flex items-center gap-1.5">
                      <Star className="w-3.5 h-3.5 text-[#C9A227]" fill="currentColor" />
                      À la une
                      <span className="text-[#8a8378] font-normal">
                        (passe en tête du défilement du Hero sur la page d&apos;accueil)
                      </span>
                    </span>
                  </label>

                  <label className="flex items-center gap-3 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={form.isPublished}
                      onChange={(e) =>
                        setForm({
                          ...form,
                          isPublished: e.target.checked,
                          publishAt: e.target.checked ? "" : form.publishAt,
                        })
                      }
                      className="w-4 h-4 accent-[#C9A227]"
                    />
                    <span className="text-xs font-semibold text-[#1e0f2b]">
                      Publier immédiatement
                      <span className="text-[#8a8378] font-normal">
                        {" "}
                        (sinon : enregistrer comme brouillon)
                      </span>
                    </span>
                  </label>

                  {!form.isPublished && (
                    <div className="px-3 py-2.5 rounded-lg border border-[#8C5FA8]/25 bg-[#8C5FA8]/5">
                      <label className="flex items-center gap-2 text-xs font-semibold text-[#6b4480] mb-1.5">
                        <Clock className="w-3.5 h-3.5" />
                        Programmer la publication (facultatif)
                      </label>
                      <input
                        type="datetime-local"
                        value={form.publishAt}
                        onChange={(e) =>
                          setForm({ ...form, publishAt: e.target.value })
                        }
                        className="w-full px-3 py-2 rounded-lg border border-[#c9a227]/50 bg-[#faf6ef] text-sm text-[#1e0f2b] outline-none focus:border-[#C9A227] focus:ring-1 focus:ring-[#C9A227]/40 [color-scheme:dark]"
                      />
                      <p className="text-[10px] text-[#8a8378] mt-1">
                        À l&apos;heure indiquée, la publication passera
                        automatiquement en « Publiée » — elle défilera alors dans
                        le Hero du site et apparaîtra sur la page publique, sans
                        action de votre part.
                      </p>
                    </div>
                  )}

                  <label className="flex items-center gap-3 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={form.relayYeshua}
                      onChange={(e) => setForm({ ...form, relayYeshua: e.target.checked })}
                      className="w-4 h-4 accent-[#8C5FA8]"
                    />
                    <span className="text-xs font-semibold text-[#1e0f2b]">
                      {form.type === "actualite"
                        ? "Partager la nouvelle dans la Messagerie"
                        : "Relayer dans la Messagerie"}
                      <span className="text-[#8a8378] font-normal">
                        {" "}
                        (canal d&apos;annonces — toute la communauté)
                      </span>
                    </span>
                  </label>

                  {/* Récapitulatif + APERÇU DU RENDU avant enregistrement
                      (⭐ V4.61 : le contenu peut être mis en forme — l'aperçu
                      montre exactement ce que le public verra) */}
                  <div className="mt-3 px-3.5 py-3 rounded-xl bg-[#FAF6EF] border border-[#c9a227]/30">
                    <p className="text-[10px] font-bold text-[#a3821c] uppercase tracking-wider mb-1.5">
                      Récapitulatif
                    </p>
                    <p className="text-xs text-[#1e0f2b] font-semibold truncate">
                      {form.title || "—"}
                    </p>
                    <p className="text-[10px] text-[#8a8378] mt-1">
                      {form.type === "actualite" ? "Actualité" : "Annonce"} ·{" "}
                      {texteBrute(form.content).length} caractères ·{" "}
                      {form.imageUrl ? "avec photo" : "sans photo"}
                      {form.videoUrl ? " · avec vidéo" : ""}
                    </p>
                    {texteBrute(form.content).trim() && (
                      <div className="mt-2.5 pt-2.5 border-t border-[#c9a227]/20 max-h-56 overflow-y-auto">
                        <p className="text-[10px] font-bold text-[#8C5FA8] uppercase tracking-wider mb-1">
                          Aperçu du rendu public
                        </p>
                        <TexteRichePublic
                          html={form.content}
                          className="text-xs text-[#1E0F2B]/85 leading-relaxed"
                        />
                      </div>
                    )}
                  </div>
                  {/* ⭐ V4.62 — ACTION FINALE dans le corps de l'étape :
                      le bouton ne remplace plus « Suivant » à la même
                      position du pied — un clic réflexe ne peut plus
                      déclencher la publication par mégarde. Il se lit
                      APRÈS le récapitulatif, comme une signature. */}
                  <div className="pt-2 space-y-1.5">
                    <button
                      type="submit"
                      disabled={enregistrement || soumissionBloquee}
                      className="w-full inline-flex items-center justify-center gap-2 px-5 py-3 rounded-xl bg-[#C9A227] text-white text-sm font-bold shadow-md hover:bg-[#a3821c] transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
                    >
                      {enregistrement ? (
                        <Loader2 className="w-4 h-4 animate-spin" />
                      ) : (
                        <Check className="w-4 h-4" />
                      )}
                      {editionId
                        ? "Enregistrer les modifications"
                        : "Créer la publication"}
                    </button>
                    <p className="text-[10px] text-[#8a8378] text-center leading-snug">
                      {soumissionBloquee
                        ? "Un instant — la validation s'active dans une seconde."
                        : "La publication ne se fait QUE par ce bouton — jamais automatiquement."}
                    </p>
                  </div>
                </div>
              )}

              {erreurForm && (
                <p className="text-xs text-[#c05a3c] flex items-center gap-1.5">
                  <AlertCircle className="w-3.5 h-3.5" />
                  {erreurForm}
                </p>
              )}
            </div>

            {/* Pied fixe : navigation entre étapes */}
            <div className="flex items-center justify-between gap-2 px-5 md:px-6 py-3.5 border-t border-[#c9a227]/30 shrink-0">
              {etape > (editionId ? 1 : 0) ? (
                <button
                  type="button"
                  onClick={() => changerEtape(etape - 1)}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-sm text-[#8a8378] hover:text-[#1e0f2b] hover:bg-[#C9A227]/10 transition-colors"
                >
                  ← Retour
                </button>
              ) : (
                <span />
              )}

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={fermerEditeur}
                  className="px-4 py-2 rounded-lg text-sm text-[#8a8378] hover:text-[#1e0f2b]"
                >
                  Annuler
                </button>
                {etape < 3 ? (
                  <button
                    type="button"
                    onClick={allerEtapeSuivante}
                    className="inline-flex items-center gap-2 px-5 py-2 rounded-lg bg-[#8C5FA8] text-white text-sm font-semibold hover:bg-[#6B4480] transition-colors"
                  >
                    Suivant →
                  </button>
                ) : (
                  /* ⭐ V4.62 — PLUS AUCUN bouton ici : la position où
                     « Suivant » était reste vide à l'étape Publication —
                     un clic réflexe ne peut plus tomber sur le bouton de
                     publication (déplacé dans le récapitulatif). */
                  <p className="text-[10px] text-[#8a8378] max-w-[210px] text-right leading-snug">
                    Aucune publication automatique — le bouton de validation
                    se trouve dans le récapitulatif ci-dessus.
                  </p>
                )}
              </div>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
