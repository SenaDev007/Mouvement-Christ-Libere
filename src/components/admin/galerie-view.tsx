"use client";

/**
 * ⭐ V4.54 — GALERIE PHOTOS du ministère (Back-office — super admins).
 *
 * Directive du pasteur : « je voudrais qu'on puisse ajouter une autre
 * slide pour la galerie » dans le Hero. Ici on ajoute chaque photo avec
 * SON TEXTE ACCOMPAGNANT (légende) — puis les photos défilent chaque
 * 5 secondes dans la slide « Galerie » du Hero (maintenue une minute),
 * sur la page publique /galerie et sur le mobile (même source).
 *
 * Fonctionnement :
 *   · upload de l'image → /admin/api/galerie/upload (stockage GitHub,
 *     progression réelle) ;
 *   · enregistrement (titre, légende, ordre, publiée) → /admin/api/galerie ;
 *   · édition / suppression / dépublication → /admin/api/galerie/[id].
 *
 * ⭐ V4.80 — SUPPRESSION MULTIPLE : mode « Sélection » (case à cocher sur
 * chaque carte + barre d'actions flottante) → lots de 50 vers la route
 * /admin/api/galerie/bulk-delete, avec modale de confirmation PERSONNALISÉE
 * (AdminModal — plus aucun window.confirm natif) et progression en direct.
 * La suppression unitaire passe elle aussi par une modale personnalisée.
 */

import { useCallback, useEffect, useState, useRef } from "react";
import {
  Images,
  Loader2,
  AlertCircle,
  Plus,
  Pencil,
  Trash2,
  UploadCloud,
  X,
  Check,
  CheckCircle2,
  Eye,
  EyeOff,
  Star,
  MoveUp,
  ListChecks,
} from "lucide-react";
import { AdminModal } from "./admin-modal";

interface PhotoGalerie {
  id: string;
  imageUrl: string;
  titre: string | null;
  legende: string | null;
  ordre: number;
  isPublished: boolean;
  createdAt: string;
}

const FORM_VIDE = {
  imageUrl: "",
  titre: "",
  legende: "",
  ordre: 0,
  isPublished: true,
};

export function GalerieView() {
  const [items, setItems] = useState<PhotoGalerie[]>([]);
  const [chargement, setChargement] = useState(true);
  const [erreur, setErreur] = useState("");

  const [editeurOuvert, setEditeurOuvert] = useState(false);
  const [editionId, setEditionId] = useState<string | null>(null);
  const [form, setForm] = useState({ ...FORM_VIDE });
  const [enregistrement, setEnregistrement] = useState(false);
  const [erreurForm, setErreurForm] = useState("");

  // Upload de l'image (progression réelle via XHR).
  const [enCoursUpload, setEnCoursUpload] = useState(false);
  const [progression, setProgression] = useState(0);
  const [erreurUpload, setErreurUpload] = useState("");
  const refFichier = useRef<HTMLInputElement>(null);
  // ⭐ V4.72 — MULTI-FICHIERS : en CRÉATION, plusieurs photos peuvent être
  // choisies d'un coup — chaque fichier part l'un après l'autre (progression
  // globale) et les photos sont créées en série à l'enregistrement. Les URLs
  // sont gardées dans une ref (pas de re-render inutile) ; le compteur
  // sélectionné est affiché sous le bouton.
  const urlsMultiRef = useRef<string[]>([]);
  const [nbSelectionnees, setNbSelectionnees] = useState(0);

  // ─── ⭐ V4.80 — SUPPRESSION MULTIPLE (mode sélection) ───
  // Le pasteur coche plusieurs photos puis les supprime d'un coup (lots
  // séquentiels de 50 → /admin/api/galerie/bulk-delete) — modale de
  // confirmation personnalisée avec progression, même gouvernance que les
  // vidéos (⭐ V3.81).
  const [modeSelection, setModeSelection] = useState(false);
  const [idsSelection, setIdsSelection] = useState<Set<string>>(new Set());
  const [confirmationMultipleOuverte, setConfirmationMultipleOuverte] =
    useState(false);
  const [suppressionEnCours, setSuppressionEnCours] = useState(false);
  const [progressionSuppression, setProgressionSuppression] = useState({
    fait: 0,
    total: 0,
  });
  const [retourSuppressionMultiple, setRetourSuppressionMultiple] = useState<
    string | null
  >(null);

  // ⭐ V4.80 — suppression UNITAIRE : confirmation par modale personnalisée
  // (le window.confirm natif ne s'affiche pas dans la WebView de l'app
  // mobile et casse l'harmonie du back-office).
  const [photoASupprimer, setPhotoASupprimer] = useState<PhotoGalerie | null>(
    null
  );
  const [suppressionUnitaireEnCours, setSuppressionUnitaireEnCours] =
    useState(false);

  const charger = useCallback(async () => {
    setChargement(true);
    setErreur("");
    try {
      const res = await fetch("/admin/api/galerie", { cache: "no-store" });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Erreur de chargement");
      setItems(data.items || []);
    } catch (err) {
      setErreur(err instanceof Error ? err.message : "Erreur inconnue");
    } finally {
      setChargement(false);
    }
  }, []);

  useEffect(() => {
    charger();
  }, [charger]);

  const envoyerFichiers = (fichiers: File[]) => {
    if (fichiers.length === 0) return;
    setErreurUpload("");
    setEnCoursUpload(true);
    setProgression(0);
    setNbSelectionnees(0);
    const urls: string[] = [];
    const total = fichiers.length;
    const envoyerUn = (index: number) => {
      const fd = new FormData();
      fd.append("file", fichiers[index]);
      const xhr = new XMLHttpRequest();
      xhr.open("POST", "/admin/api/galerie/upload");
      const base = (index / total) * 100;
      const tranche = 100 / total;
      xhr.upload.onprogress = (e) => {
        if (e.lengthComputable) {
          setProgression(Math.min(99, Math.round(base + (e.loaded / e.total) * tranche)));
        }
      };
      xhr.onload = () => {
        let url: string | null = null;
        try {
          const data = JSON.parse(xhr.responseText || "{}");
          if (xhr.status >= 200 && xhr.status < 300 && data.url) url = data.url as string;
        } catch {
          // réponse illisible → compté comme échec ci-dessous
        }
        if (url) {
          urls.push(url);
        } else {
          setErreurUpload(
            `L'envoi d'un fichier a échoué (${urls.length}/${total} prêts) — réessayez pour ceux qui manquent.`
          );
        }
        setProgression(Math.round(((index + 1) / total) * 99));
        if (index + 1 < total) {
          envoyerUn(index + 1);
        } else {
          setEnCoursUpload(false);
          if (urls.length > 0) {
            setProgression(100);
            setForm((f) => ({ ...f, imageUrl: urls[0] }));
            urlsMultiRef.current = urls;
            setNbSelectionnees(urls.length);
          }
        }
      };
      xhr.onerror = () => {
        setErreurUpload("Connexion impossible au serveur — vérifiez le réseau.");
        if (index + 1 < total) {
          envoyerUn(index + 1);
        } else {
          setEnCoursUpload(false);
          if (urls.length > 0) {
            setForm((f) => ({ ...f, imageUrl: urls[0] }));
            urlsMultiRef.current = urls;
            setNbSelectionnees(urls.length);
          }
        }
      };
      xhr.send(fd);
    };

    envoyerUn(0);
  };

  const ouvrirCreation = () => {
    // ⭐ V4.80 — sortir du mode sélection : évite que la barre d'actions
    // flottante ne recouvre l'éditeur.
    quitterModeSelection();
    setEditionId(null);
    setForm({ ...FORM_VIDE });
    setErreurForm("");
    setErreurUpload("");
    setProgression(0);
    urlsMultiRef.current = [];
    setNbSelectionnees(0);
    setEditeurOuvert(true);
  };

  const ouvrirEdition = (photo: PhotoGalerie) => {
    setEditionId(photo.id);
    setForm({
      imageUrl: photo.imageUrl,
      titre: photo.titre || "",
      legende: photo.legende || "",
      ordre: photo.ordre,
      isPublished: photo.isPublished,
    });
    setErreurForm("");
    setErreurUpload("");
    setProgression(0);
    urlsMultiRef.current = [];
    setNbSelectionnees(0);
    setEditeurOuvert(true);
  };

  const enregistrer = async (e: React.FormEvent) => {
    e.preventDefault();
    // ⭐ V4.72 — MULTI-FICHIERS (création) : N photos choisies d'un coup →
    // N entrées créées en série (même légende, titre suffixé n/N quand il
    // est renseigné, ordre décalé). Un échec interrompt avec le détail.
    if (!editionId && urlsMultiRef.current.length > 1) {
      const urls = urlsMultiRef.current;
      const total = urls.length;
      setEnregistrement(true);
      setErreurForm("");
      try {
        for (let i = 0; i < total; i++) {
          const suffixe = form.titre ? ` (${i + 1}/${total})` : "";
          const res = await fetch("/admin/api/galerie", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              ...form,
              imageUrl: urls[i],
              titre: form.titre ? `${form.titre}${suffixe}` : form.titre,
              ordre: form.ordre + i,
            }),
          });
          const data = await res.json();
          if (!res.ok) throw new Error(data.error || "Erreur");
        }
        urlsMultiRef.current = [];
        setNbSelectionnees(0);
        setEditeurOuvert(false);
        charger();
      } catch (err) {
        setErreurForm(err instanceof Error ? err.message : "Erreur inconnue");
      } finally {
        setEnregistrement(false);
      }
      return;
    }
    if (!form.imageUrl.trim()) {
      setErreurForm("Uploadez d'abord la photo de la galerie.");
      return;
    }
    setEnregistrement(true);
    setErreurForm("");
    try {
      const res = await fetch(
        editionId ? `/admin/api/galerie/${editionId}` : "/admin/api/galerie",
        {
          method: editionId ? "PATCH" : "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(form),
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

  const basculerPublication = async (photo: PhotoGalerie) => {
    const res = await fetch(`/admin/api/galerie/${photo.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ isPublished: !photo.isPublished }),
    });
    if (res.ok) charger();
  };

  // ⭐ V4.80 — ouverture de la modale de confirmation personnalisée
  const supprimer = (photo: PhotoGalerie) => {
    setPhotoASupprimer(photo);
  };

  const confirmerSuppressionUnitaire = async () => {
    if (!photoASupprimer || suppressionUnitaireEnCours) return;
    setSuppressionUnitaireEnCours(true);
    try {
      const res = await fetch(`/admin/api/galerie/${photoASupprimer.id}`, {
        method: "DELETE",
      });
      if (res.ok) {
        setPhotoASupprimer(null);
        setRetourSuppressionMultiple(
          "Photo supprimée définitivement — elle disparaît du Hero, de la page /galerie et de l'application mobile."
        );
        charger();
      }
    } finally {
      setSuppressionUnitaireEnCours(false);
    }
  };

  // ─── ⭐ V4.80 — sélection multiple ───
  const basculerSelection = (id: string) => {
    setIdsSelection((prev) => {
      const suite = new Set(prev);
      if (suite.has(id)) suite.delete(id);
      else suite.add(id);
      return suite;
    });
  };

  const quitterModeSelection = () => {
    setModeSelection(false);
    setIdsSelection(new Set());
  };

  // Coche / décoche TOUTES les photos visibles.
  const toutSelectionner = () => {
    const idsVisibles = items.map((p) => p.id);
    const toutEstCoche =
      idsVisibles.length > 0 &&
      idsVisibles.every((id) => idsSelection.has(id));
    setIdsSelection((prev) => {
      const suite = new Set(prev);
      for (const id of idsVisibles) {
        if (toutEstCoche) suite.delete(id);
        else suite.add(id);
      }
      return suite;
    });
  };

  // Confirmation → lots séquentiels de 50 vers l'API de suppression
  // multiple, avec progression affichée dans la modale, puis retour visuel.
  const confirmerSuppressionMultiple = async () => {
    const ids = [...idsSelection];
    if (ids.length === 0 || suppressionEnCours) return;
    setSuppressionEnCours(true);
    setProgressionSuppression({ fait: 0, total: ids.length });

    const TAILLE_LOT = 50;
    let supprimees = 0;
    let introuvables = 0;
    for (let depart = 0; depart < ids.length; depart += TAILLE_LOT) {
      const lot = ids.slice(depart, depart + TAILLE_LOT);
      try {
        const res = await fetch("/admin/api/galerie/bulk-delete", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ ids: lot }),
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data?.error || "Erreur de suppression");
        supprimees += data.supprimees || 0;
        introuvables += (data.introuvables || []).length;
      } catch (err) {
        console.error("[galerie] Suppression multiple impossible :", err);
        introuvables += lot.length;
      }
      setProgressionSuppression({
        fait: Math.min(depart + TAILLE_LOT, ids.length),
        total: ids.length,
      });
    }

    setSuppressionEnCours(false);
    setConfirmationMultipleOuverte(false);
    setIdsSelection(new Set());
    setModeSelection(false);
    setRetourSuppressionMultiple(
      `${supprimees} photo${supprimees > 1 ? "s" : ""} supprimée${
        supprimees > 1 ? "s" : ""
      } — elles disparaissent du Hero, de la page /galerie et de l'application mobile.` +
        (introuvables > 0
          ? ` ${introuvables} introuvable${introuvables > 1 ? "s" : ""} (déjà supprimée${
              introuvables > 1 ? "s" : ""
            }).`
          : "")
    );
    charger();
  };

  return (
    <div className="space-y-6">
      {/* En-tête */}
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl md:text-3xl font-bold font-serif text-[#1e0f2b]">
            Galerie photos
          </h1>
          <p className="text-sm text-[#8a8378] mt-1">
            Les photos publiées défilent chaque 5 secondes dans la slide
            « Galerie » du Hero de la page d&apos;accueil (maintenue une
            minute), avec leur légende — puis sur la page publique /galerie
            et dans l&apos;application mobile.
          </p>
        </div>
        <div className="flex items-center gap-2">
          {/* ⭐ V4.80 — bouton du mode sélection (suppression multiple) */}
          <button
            type="button"
            onClick={() =>
              modeSelection ? quitterModeSelection() : setModeSelection(true)
            }
            className={`inline-flex items-center gap-2 px-4 py-2.5 rounded-xl text-sm font-bold transition-colors shadow-md ${
              modeSelection
                ? "bg-white text-[#a3821c]"
                : "bg-[#C9A227]/10 text-[#a3821c] hover:bg-[#f3ecf8]"
            }`}
            title={
              modeSelection
                ? "Quitter le mode sélection"
                : "Suppression multiple — cocher plusieurs photos et les supprimer d'un coup"
            }
          >
            <ListChecks className="w-4 h-4" />
            <span className="hidden sm:inline">
              {modeSelection ? "Quitter la sélection" : "Sélection"}
            </span>
          </button>
          <button
            onClick={ouvrirCreation}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[#8C5FA8] text-white text-sm font-semibold hover:bg-[#6b4480] transition-colors"
          >
            <Plus className="w-4 h-4" />
            Ajouter une photo
          </button>
        </div>
      </div>

      {erreur && (
        <div className="flex items-center gap-2 px-4 py-3 rounded-lg bg-[#B3452E]/10 text-[#c05a3c] text-xs border border-[#B3452E]/30">
          <AlertCircle className="w-4 h-4" />
          {erreur}
        </div>
      )}

      {/* ⭐ V4.80 — Retour de la suppression (unitaire ou multiple) */}
      {retourSuppressionMultiple && (
        <div className="flex items-start gap-3 rounded-xl border border-[#5B7052]/40 bg-[#5B7052]/10 px-4 py-3">
          <CheckCircle2 className="h-4 w-4 shrink-0 text-[#3f5039] mt-0.5" />
          <p className="text-sm font-bold text-[#3f5039] min-w-0 flex-1">
            {retourSuppressionMultiple}
          </p>
          <button
            type="button"
            onClick={() => setRetourSuppressionMultiple(null)}
            className="shrink-0 text-[#3f5039]/60 hover:text-[#3f5039] transition-colors"
            aria-label="Fermer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Liste */}
      {chargement ? (
        <div className="flex items-center justify-center py-16 text-[#8a8378]">
          <Loader2 className="w-6 h-6 animate-spin" />
        </div>
      ) : items.length === 0 ? (
        <div className="bg-white rounded-2xl shadow-lg border border-[#c9a227]/35 px-6 py-14 text-center">
          <Images className="w-8 h-8 text-[#1e0f2b]/25 mx-auto mb-3" />
          <p className="text-sm text-[#8a8378]">
            Aucune photo pour le moment — ajoutez la première photo de la
            galerie avec sa légende.
          </p>
        </div>
      ) : (
        <div className="grid sm:grid-cols-2 xl:grid-cols-3 gap-4">
          {items.map((photo, i) => (
            <div
              key={photo.id}
              onClick={
                modeSelection ? () => basculerSelection(photo.id) : undefined
              }
              className={`bg-white rounded-2xl shadow-lg border overflow-hidden transition-all ${
                modeSelection ? "cursor-pointer" : ""
              } ${
                modeSelection && idsSelection.has(photo.id)
                  ? "border-transparent ring-2 ring-[#C9A227] shadow-md"
                  : "border-[#c9a227]/35"
              }`}
            >
              <div className="relative">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={photo.imageUrl}
                  alt={photo.titre || "Photo de la galerie"}
                  className="w-full h-44 object-cover"
                />
                {/* ⭐ V4.80 — Case à cocher de la suppression multiple */}
                {modeSelection && (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      basculerSelection(photo.id);
                    }}
                    aria-label={
                      idsSelection.has(photo.id)
                        ? "Retirer de la sélection"
                        : "Ajouter à la sélection"
                    }
                    className={`absolute top-2 left-2 z-10 w-9 h-9 rounded-lg flex items-center justify-center border-2 transition-all shadow-md ${
                      idsSelection.has(photo.id)
                        ? "bg-[#C9A227] border-[#C9A227] text-[#1e0f2b] scale-105"
                        : "bg-black/50 border-[#1e0f2b]/90 text-transparent backdrop-blur-sm hover:bg-black/70"
                    }`}
                  >
                    <Check className="w-5 h-5" strokeWidth={3} />
                  </button>
                )}
              </div>
              <div className="p-4">
                <div className="flex items-center gap-2 flex-wrap mb-2">
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-[#C9A227]/10 text-[#a3821c] border border-[#C9A227]/30">
                    <MoveUp className="w-3 h-3" />
                    Ordre {photo.ordre}
                  </span>
                  {photo.isPublished ? (
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-[#5B7052]/10 text-[#3f5039] border border-[#5B7052]/30">
                      <Check className="w-3 h-3" />
                      Publiée
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-[#8A8378]/10 text-[#6B6459] border border-[#8A8378]/30">
                      <EyeOff className="w-3 h-3" />
                      Masquée
                    </span>
                  )}
                  <span className="text-[10px] text-[#8a8378] ml-auto">
                    Photo {i + 1} / {items.length}
                  </span>
                </div>
                {photo.titre && (
                  <h3 className="text-sm font-bold font-serif text-[#1e0f2b]">
                    {photo.titre}
                  </h3>
                )}
                {photo.legende ? (
                  <p className="text-xs text-[#8a8378] leading-relaxed mt-1 line-clamp-3">
                    {photo.legende}
                  </p>
                ) : (
                  <p className="text-xs text-[#8a8378]/70 italic mt-1">
                    Sans texte accompagnant
                  </p>
                )}
                {!modeSelection && (
                  <div className="flex gap-2 mt-3 pt-3 border-t border-[#c9a227]/30">
                    <button
                      onClick={() => ouvrirEdition(photo)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#c9a227]/60 text-[#a3821c] text-xs font-semibold hover:bg-[#C9A227]/10 transition-colors"
                    >
                      <Pencil className="w-3.5 h-3.5" />
                      Modifier
                    </button>
                    <button
                      onClick={() => basculerPublication(photo)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#c9a227]/45 text-[#8a8378] text-xs font-semibold hover:bg-[#C9A227]/10 transition-colors"
                    >
                      {photo.isPublished ? (
                        <>
                          <EyeOff className="w-3.5 h-3.5" />
                          Masquer
                        </>
                      ) : (
                        <>
                          <Eye className="w-3.5 h-3.5" />
                          Publier
                        </>
                      )}
                    </button>
                    <button
                      onClick={() => supprimer(photo)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#B3452E]/30 text-[#c05a3c] text-xs font-semibold hover:bg-[#B3452E]/10 transition-colors ml-auto"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      Supprimer
                    </button>
                  </div>
                )}
              </div>
            </div>
          ))}
        </div>
      )}

      {/* ⭐ V4.80 — Barre d'actions flottante de la suppression multiple */}
      {modeSelection && (
        <div className="fixed bottom-6 left-1/2 -translate-x-1/2 z-[90] w-[calc(100%-2rem)] max-w-2xl px-1">
          <div className="bg-white text-[#1e0f2b] rounded-2xl shadow-2xl border border-[#c9a227]/50 px-4 py-3 flex items-center gap-2 flex-wrap justify-center">
            <span className="text-sm font-bold whitespace-nowrap">
              {idsSelection.size} photo{idsSelection.size > 1 ? "s" : ""}{" "}
              sélectionnée{idsSelection.size > 1 ? "s" : ""}
            </span>
            <span className="w-px h-5 bg-[#2a0e3d]/20 hidden sm:block" />
            <button
              type="button"
              onClick={toutSelectionner}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold border border-[#c9a227]/60 text-[#a3821c] hover:bg-[#C9A227]/10 transition-colors whitespace-nowrap"
            >
              <ListChecks className="w-3.5 h-3.5" />
              {items.length > 0 && items.every((x) => idsSelection.has(x.id))
                ? "Tout désélectionner"
                : `Tout sélectionner (${items.length})`}
            </button>
            <button
              type="button"
              onClick={() => setConfirmationMultipleOuverte(true)}
              disabled={idsSelection.size === 0 || suppressionEnCours}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold bg-state-danger text-ink hover:opacity-90 transition-opacity disabled:opacity-40 disabled:cursor-not-allowed whitespace-nowrap"
            >
              <Trash2 className="w-3.5 h-3.5" />
              Supprimer ({idsSelection.size})
            </button>
            <button
              type="button"
              onClick={quitterModeSelection}
              disabled={suppressionEnCours}
              className="inline-flex items-center justify-center w-8 h-8 rounded-lg text-[#1e0f2b]/60 hover:text-[#1e0f2b] hover:bg-[#2a0e3d]/10 transition-colors disabled:opacity-40"
              aria-label="Quitter le mode sélection"
              title="Quitter le mode sélection"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      {/* ⭐ V4.80 — Modale de confirmation de la suppression multiple */}
      <AdminModal
        open={confirmationMultipleOuverte}
        onClose={() => {
          if (!suppressionEnCours) setConfirmationMultipleOuverte(false);
        }}
        title="Supprimer la sélection ?"
        subtitle={`${idsSelection.size} photo${
          idsSelection.size > 1 ? "s" : ""
        } — action définitive`}
        accentColor="#B3452E"
        size="sm"
      >
        {suppressionEnCours ? (
          <div className="py-6 flex flex-col items-center gap-3">
            <Loader2 className="w-8 h-8 animate-spin text-[#c05a3c]" />
            <p className="text-sm font-bold font-serif text-[#1e0f2b]">
              Suppression en cours… {progressionSuppression.fait}/
              {progressionSuppression.total}
            </p>
            <div className="w-full h-2 rounded-full bg-[#FAF6EF]/15 overflow-hidden">
              <div
                className="h-full bg-[#B3452E] transition-all duration-300"
                style={{
                  width: `${
                    (progressionSuppression.fait /
                      Math.max(progressionSuppression.total, 1)) *
                    100
                  }%`,
                }}
              />
            </div>
            <p className="text-xs text-[#8a8378] text-center">
              Les photos disparaissent du Hero, de la page /galerie et de
              l&apos;application mobile.
            </p>
          </div>
        ) : (
          <div className="space-y-4">
            <div className="flex items-start gap-3 rounded-xl border border-[#B3452E]/30 bg-[#B3452E]/5 p-3">
              <AlertCircle className="w-5 h-5 text-[#c05a3c] shrink-0 mt-0.5" />
              <p className="text-sm text-[#1e0f2b]/80 leading-relaxed">
                Cette action est <b>définitive</b> : {idsSelection.size} photo
                {idsSelection.size > 1 ? "s" : ""} sera
                {idsSelection.size > 1 ? "nt" : ""} supprimée
                {idsSelection.size > 1 ? "s" : ""} du back-office, <b>du site
                public</b> (Hero, page /galerie) <b>et de l&apos;application
                mobile</b>. Elle ne peut pas être annulée.
              </p>
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setConfirmationMultipleOuverte(false)}
                className="px-4 py-2 rounded-xl border border-[#c9a227]/50 text-sm font-semibold text-[#1e0f2b] hover:bg-[#FAF6EF]/10 transition-colors"
              >
                Annuler
              </button>
              <button
                type="button"
                onClick={confirmerSuppressionMultiple}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-state-danger text-ink text-sm font-bold hover:opacity-90 transition-opacity"
              >
                <Trash2 className="w-4 h-4" />
                Supprimer définitivement
              </button>
            </div>
          </div>
        )}
      </AdminModal>

      {/* ⭐ V4.80 — Modale de confirmation de la suppression unitaire */}
      <AdminModal
        open={!!photoASupprimer}
        onClose={() => {
          if (!suppressionUnitaireEnCours) setPhotoASupprimer(null);
        }}
        title="Supprimer cette photo ?"
        subtitle="Action définitive"
        accentColor="#B3452E"
        size="sm"
      >
        <div className="space-y-4">
          <div className="flex items-start gap-3 rounded-xl border border-[#B3452E]/30 bg-[#B3452E]/5 p-3">
            <AlertCircle className="w-5 h-5 text-[#c05a3c] shrink-0 mt-0.5" />
            <p className="text-sm text-[#1e0f2b]/80 leading-relaxed">
              Cette action est <b>définitive</b> : la photo
              {photoASupprimer?.titre
                ? ` « ${photoASupprimer.titre} »`
                : ""}{" "}
              sera supprimée du back-office, <b>du site public</b> (Hero, page
              /galerie) <b>et de l&apos;application mobile</b>. Elle ne peut
              pas être annulée.
            </p>
          </div>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setPhotoASupprimer(null)}
              disabled={suppressionUnitaireEnCours}
              className="px-4 py-2 rounded-xl border border-[#c9a227]/50 text-sm font-semibold text-[#1e0f2b] hover:bg-[#FAF6EF]/10 transition-colors disabled:opacity-40"
            >
              Annuler
            </button>
            <button
              type="button"
              onClick={confirmerSuppressionUnitaire}
              disabled={suppressionUnitaireEnCours}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-state-danger text-ink text-sm font-bold hover:opacity-90 transition-opacity disabled:opacity-50"
            >
              {suppressionUnitaireEnCours ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  Suppression…
                </>
              ) : (
                <>
                  <Trash2 className="w-4 h-4" />
                  Supprimer définitivement
                </>
              )}
            </button>
          </div>
        </div>
      </AdminModal>

      {/* ── Éditeur de photo ── */}
      {editeurOuvert && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#0B0410]/75 backdrop-blur-sm overflow-y-auto">
          <form
            onSubmit={enregistrer}
            className="bg-white rounded-2xl shadow-2xl border border-[#c9a227]/50 max-w-lg w-full p-6 space-y-4 my-8"
          >
            <div className="flex items-start justify-between">
              <h2 className="text-lg font-bold font-serif text-[#1e0f2b]">
                {editionId ? "Modifier la photo" : "Nouvelle photo de galerie"}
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

            {/* ── Upload / aperçu de la photo ── */}
            <div>
              <label className="block text-xs font-semibold text-[#1e0f2b] mb-1.5">
                Photo *
              </label>
              {form.imageUrl ? (
                <div className="relative rounded-lg overflow-hidden border border-[#c9a227]/30 mb-2">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={form.imageUrl}
                    alt="Aperçu"
                    className="w-full max-h-52 object-contain bg-white"
                  />
                  <button
                    type="button"
                    onClick={() => setForm({ ...form, imageUrl: "" })}
                    disabled={enCoursUpload}
                    className="absolute top-2 right-2 w-7 h-7 flex items-center justify-center rounded-full bg-[#1e0f2b]/80 text-white text-xs hover:bg-[#B3452E] transition-colors"
                    aria-label="Retirer cette photo"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              ) : null}
              {enCoursUpload ? (
                <div className="space-y-1.5">
                  <div className="flex items-center gap-2 text-[10px] text-[#8a8378]">
                    <Loader2 className="w-3 h-3 animate-spin" />
                    Envoi vers le stockage GitHub ({progression} %)
                  </div>
                  <div className="h-1.5 w-full rounded-full bg-[#c9a227]/15 overflow-hidden">
                    <div
                      className="h-full rounded-full bg-[#C9A227] transition-all duration-300"
                      style={{ width: `${progression}%` }}
                    />
                  </div>
                </div>
              ) : (
                <>
                  <input
                    ref={refFichier}
                    type="file"
                    accept="image/jpeg,image/png,image/webp,image/gif"
                    multiple={editionId === null}
                    className="sr-only"
                    onChange={(e) => {
                      const fichiers = Array.from(e.target.files ?? []);
                      if (fichiers.length > 0) envoyerFichiers(fichiers);
                      e.target.value = "";
                    }}
                  />
                  <button
                    type="button"
                    onClick={() => refFichier.current?.click()}
                    className="w-full flex items-center justify-center gap-2 px-3 py-2 rounded-lg border border-dashed border-[#c9a227]/60 text-xs font-semibold text-[#a3821c] hover:bg-[#C9A227]/10 transition-colors"
                  >
                    <UploadCloud className="w-4 h-4" />
                    {form.imageUrl
                      ? "Remplacer la photo"
                      : editionId === null
                        ? "Choisir une ou plusieurs photos depuis l'ordinateur (15 Mo max)"
                        : "Choisir une photo depuis l'ordinateur (15 Mo max)"}
                  </button>
                  {nbSelectionnees > 1 && (
                    <p className="text-[11px] text-[#4a7c59] mt-2">
                      {nbSelectionnees} photos prêtes — elles seront créées en série à l'enregistrement.
                    </p>
                  )}
                </>
              )}
              {erreurUpload && (
                <p className="text-[11px] text-[#c05a3c] mt-2 flex items-center gap-1.5">
                  <AlertCircle className="w-3.5 h-3.5" />
                  {erreurUpload}
                </p>
              )}
            </div>

            {/* ── Titre + texte accompagnant ── */}
            <div>
              <label className="block text-xs font-semibold text-[#1e0f2b] mb-1.5">
                Titre court{" "}
                <span className="font-normal text-[#8a8378]">(facultatif)</span>
              </label>
              <input
                type="text"
                maxLength={120}
                value={form.titre}
                onChange={(e) => setForm({ ...form, titre: e.target.value })}
                placeholder="Ex. Culte de délivrance — septembre"
                className="w-full px-3 py-2 rounded-lg border border-[#c9a227]/50 bg-[#faf6ef] text-sm text-[#1e0f2b] placeholder:text-[#8a8378] outline-none focus:border-[#C9A227] focus:ring-1 focus:ring-[#C9A227]/40"
              />
            </div>

            <div>
              <label className="flex items-center gap-1.5 text-xs font-semibold text-[#1e0f2b] mb-1.5">
                <Star className="w-3.5 h-3.5 text-[#a3821c]" />
                Texte accompagnant la photo
                <span className="font-normal text-[#8a8378]">
                  (affiché pendant le défilement du Hero)
                </span>
              </label>
              <textarea
                rows={3}
                maxLength={400}
                value={form.legende}
                onChange={(e) => setForm({ ...form, legende: e.target.value })}
                placeholder="Ex. « Le peuple qui marche dans les ténèbres a vu une grande lumière » — Ésaïe 9:1…"
                className="w-full px-3 py-2 rounded-lg border border-[#c9a227]/50 bg-[#faf6ef] text-sm text-[#1e0f2b] placeholder:text-[#8a8378] resize-none outline-none focus:border-[#C9A227] focus:ring-1 focus:ring-[#C9A227]/40"
              />
            </div>

            {/* ── Ordre + publication ── */}
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-[#1e0f2b] mb-1.5">
                  Ordre de défilement
                </label>
                <input
                  type="number"
                  min={0}
                  max={9999}
                  value={form.ordre}
                  onChange={(e) =>
                    setForm({
                      ...form,
                      ordre: parseInt(e.target.value || "0") || 0,
                    })
                  }
                  className="w-full px-3 py-2 rounded-lg border border-[#c9a227]/50 bg-[#faf6ef] text-sm text-[#1e0f2b] outline-none focus:border-[#C9A227] focus:ring-1 focus:ring-[#C9A227]/40"
                />
                <p className="text-[10px] text-[#8a8378] mt-1">
                  0 d&apos;abord, puis 1, 2… — l&apos;ordre du défilement.
                </p>
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#1e0f2b] mb-1.5">
                  Publication
                </label>
                <label className="flex items-center gap-3 cursor-pointer px-3 py-2 rounded-lg border border-[#c9a227]/50 bg-[#faf6ef] h-[42px]">
                  <input
                    type="checkbox"
                    checked={form.isPublished}
                    onChange={(e) =>
                      setForm({ ...form, isPublished: e.target.checked })
                    }
                    className="w-4 h-4 accent-[#C9A227]"
                  />
                  <span className="text-xs font-semibold text-[#1e0f2b]">
                    Publiée (visible)
                  </span>
                </label>
              </div>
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
                className="inline-flex items-center gap-2 px-5 py-2 rounded-lg bg-[#8C5FA8] text-white text-sm font-semibold hover:bg-[#6B4480] transition-colors disabled:opacity-50"
              >
                {enregistrement && <Loader2 className="w-4 h-4 animate-spin" />}
                {editionId ? "Enregistrer" : "Ajouter à la galerie"}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
