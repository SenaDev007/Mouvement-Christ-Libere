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
   le stockage GitHub via {apiBase}/upload (multipart, même pattern que
   l'enregistrement des directs V4.52). Barre de progression réelle (XHR),
   aperçu, retrait du média. L'URL obtenue est enregistrée AVEC la
   publication (POST/PATCH) — rien n'est écrit en base par l'upload seul.
   ═══════════════════════════════════════════════════════════════════════ */

function ChampMedia({
  kind,
  valeur,
  onChange,
  apiBase,
  label,
  aide,
  accept,
}: {
  kind: "image" | "video";
  valeur: string;
  onChange: (url: string) => void;
  apiBase: string;
  label: string;
  aide: string;
  accept: string;
}) {
  const [enCours, setEnCours] = useState(false);
  const [progression, setProgression] = useState(0);
  const [erreurLocale, setErreurLocale] = useState("");
  const [nomFichier, setNomFichier] = useState("");
  const refFichier = useRef<HTMLInputElement>(null);

  const envoyer = (fichier: File) => {
    setErreurLocale("");
    setNomFichier(fichier.name);
    setEnCours(true);
    setProgression(0);
    const fd = new FormData();
    fd.append("kind", kind);
    fd.append("file", fichier);
    const xhr = new XMLHttpRequest();
    xhr.open("POST", `${apiBase}/upload`);
    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable) {
        setProgression(Math.min(99, Math.round((e.loaded / e.total) * 100)));
      }
    };
    xhr.onload = () => {
      setEnCours(false);
      try {
        const data = JSON.parse(xhr.responseText || "{}");
        if (xhr.status >= 200 && xhr.status < 300 && data.url) {
          setProgression(100);
          onChange(data.url);
        } else {
          setErreurLocale(data.error || "L'envoi a échoué — réessayez.");
        }
      } catch {
        setErreurLocale("Réponse illisible du serveur — réessayez.");
      }
    };
    xhr.onerror = () => {
      setEnCours(false);
      setErreurLocale("Connexion impossible au serveur — vérifiez le réseau.");
    };
    xhr.send(fd);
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
          ) : (
            <video
              src={valeur}
              controls
              preload="metadata"
              className="w-full max-h-44 bg-black"
            />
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
            Envoi vers le stockage GitHub — {nomFichier} ({progression} %)
          </div>
          <div className="h-1.5 w-full rounded-full bg-[#c9a227]/15 overflow-hidden">
            <div
              className="h-full rounded-full bg-[#C9A227] transition-all duration-300"
              style={{ width: `${progression}%` }}
            />
          </div>
          <p className="text-[10px] text-[#8a8378]">
            Les gros fichiers (vidéos de plus de 75 Mo) partent automatiquement
            dans les versions GitHub — ne fermez pas la fenêtre pendant
            l&apos;envoi.
          </p>
        </div>
      ) : (
        <>
          <input
            ref={refFichier}
            type="file"
            accept={accept}
            className="hidden"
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
    setEditeurOuvert(true);
  };

  const enregistrer = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.title.trim() || !form.content.trim()) return;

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
                          Relayée Yeshua Connect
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
                    <p className="text-xs text-[#8a8378] whitespace-pre-wrap leading-relaxed mt-1.5 line-clamp-4">
                      {annonce.content}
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
                            "Relayer cette publication dans le canal d'annonces de Yeshua Connect (toute la communauté la recevra) ?"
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

      {/* ── Éditeur (rédaction professionnelle) ── */}
      {editeurOuvert && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#0B0410]/75 backdrop-blur-sm overflow-y-auto">
          {/* Fond OPAQUE + bordure or (V3.90) : le modal se détache
              nettement de l'écran. */}
          <form
            onSubmit={enregistrer}
            className="bg-white rounded-2xl shadow-2xl border border-[#c9a227]/50 max-w-2xl w-full p-6 space-y-4 my-8"
          >
            <div className="flex items-start justify-between">
              <h2 className="text-lg font-bold font-serif text-[#1e0f2b]">
                {editionId
                  ? "Modifier la publication"
                  : form.type === "actualite"
                    ? "Nouvelle actualité"
                    : "Nouvelle annonce"}
              </h2>
              <button
                type="button"
                onClick={() => setEditeurOuvert(false)}
                className="w-8 h-8 flex items-center justify-center rounded-lg text-[#8a8378] hover:bg-[#C9A227]/10"
                aria-label="Fermer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* ── ① Type de publication : Annonce ou Actualité ── */}
            <div>
              <label className="block text-xs font-semibold text-[#1e0f2b] mb-1.5">
                Type de publication *
              </label>
              <div className="grid grid-cols-2 gap-2">
                {TYPES_PUBLICATION.map((t) => {
                  const IconeType = t.icone;
                  const actif = form.type === t.valeur;
                  return (
                    <button
                      key={t.valeur}
                      type="button"
                      onClick={() => setForm({ ...form, type: t.valeur })}
                      className={`flex items-start gap-2.5 px-3 py-3 rounded-xl border-2 text-left transition-all ${
                        actif
                          ? "border-[#C9A227] bg-[#C9A227]/5"
                          : "border-[#c9a227]/30 hover:border-[#c9a227]/60"
                      }`}
                    >
                      <IconeType
                        className={`w-5 h-5 mt-0.5 shrink-0 ${actif ? "text-[#a3821c]" : "text-[#8a8378]"}`}
                      />
                      <span className="min-w-0">
                        <span
                          className={`block text-sm font-bold ${actif ? "text-[#a3821c]" : "text-[#1e0f2b]"}`}
                        >
                          {t.libelle}
                        </span>
                        <span className="block text-[10px] text-[#8a8378] leading-snug">
                          {t.description}
                        </span>
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* ── ② Titre + chapeau ── */}
            <div>
              <label className="block text-xs font-semibold text-[#1e0f2b] mb-1.5">
                Titre *
              </label>
              <input
                type="text"
                required
                value={form.title}
                onChange={(e) => setForm({ ...form, title: e.target.value })}
                placeholder="Ex. Live spécial délivrance — vendredi 20 h"
                className="w-full px-3 py-2 rounded-lg border border-[#c9a227]/50 bg-[#faf6ef] text-sm text-[#1e0f2b] placeholder:text-[#8a8378] outline-none focus:border-[#C9A227] focus:ring-1 focus:ring-[#C9A227]/40"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#1e0f2b] mb-1.5">
                Chapeau{" "}
                <span className="font-normal text-[#8a8378]">
                  (sous-titre affiché sous le titre)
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

            {/* ── ③ Médias : couverture + vidéo (stockage GitHub) ── */}
            <div className="grid md:grid-cols-2 gap-3">
              <ChampMedia
                kind="image"
                apiBase={apiBase}
                label="Image de couverture"
                aide="Affichée dans le Hero, la page publique et le registre — 15 Mo max."
                accept="image/jpeg,image/png,image/webp,image/gif"
                valeur={form.imageUrl}
                onChange={(url) => setForm({ ...form, imageUrl: url })}
              />
              <ChampMedia
                kind="video"
                apiBase={apiBase}
                label="Vidéo de la publication"
                aide="Annonce vidéo : MP4/WebM/MOV — jusqu'à 2 Go (stockage GitHub)."
                accept="video/mp4,video/webm,video/quicktime,video/x-m4v,video/x-matroska"
                valeur={form.videoUrl}
                onChange={(url) => setForm({ ...form, videoUrl: url })}
              />
            </div>

            {/* ── ④ Contenu ── */}
            <div>
              <label className="block text-xs font-semibold text-[#1e0f2b] mb-1.5">
                Contenu *
              </label>
              <textarea
                required
                rows={7}
                value={form.content}
                onChange={(e) => setForm({ ...form, content: e.target.value })}
                placeholder="Rédigez le texte complet de la publication — il sera visible sur la page publique, dans le Hero du site et, si relayée, dans la communauté Yeshua Connect…"
                className="w-full px-3 py-2 rounded-lg border border-[#c9a227]/50 bg-[#faf6ef] text-sm text-[#1e0f2b] placeholder:text-[#8a8378] resize-none outline-none focus:border-[#C9A227] focus:ring-1 focus:ring-[#C9A227]/40"
              />
            </div>

            {/* ── ⑤ Signature + mise en avant ── */}
            <div className="grid md:grid-cols-2 gap-3">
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
              <div>
                <label className="block text-xs font-semibold text-[#1e0f2b] mb-1.5">
                  Catégorie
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
                        className={`flex flex-col items-center gap-1 px-1.5 py-2 rounded-lg border-2 text-[10px] font-semibold transition-all ${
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
            </div>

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
                      // Publication immédiate = pas de planification.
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

              {/* ⭐ V3.67 — Programmation de la publication */}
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
                  Relayer dans Yeshua Connect
                  <span className="text-[#8a8378] font-normal">
                    {" "}
                    (canal d&apos;annonces — toute la communauté)
                  </span>
                </span>
              </label>
            </div>

            {erreurForm && <p className="text-xs text-[#c05a3c]">{erreurForm}</p>}

            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setEditeurOuvert(false)}
                className="px-4 py-2 rounded-lg text-sm text-[#8a8378] hover:text-[#1e0f2b]"
              >
                Annuler
              </button>
              <button
                type="submit"
                disabled={enregistrement}
                className="inline-flex items-center gap-2 px-5 py-2 rounded-lg bg-white text-[#1e0f2b] text-sm font-semibold hover:bg-[#4E2268] transition-colors disabled:opacity-50"
              >
                {enregistrement && <Loader2 className="w-4 h-4 animate-spin" />}
                {editionId ? "Enregistrer" : "Créer la publication"}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
