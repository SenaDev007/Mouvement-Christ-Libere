"use client";

/**
 * ⭐ V4.54/V4.55 — PARAMÈTRES DU SITE (Back-office).
 *
 * Deux réglages ici, tous deux appliqués au site public ET au mobile
 * dès l'enregistrement :
 *
 * 1. CONTACTS DE DON (V4.54) — directive du pasteur : « les numéros ne
 *    doivent pas être codés en dur, on suppose qu'on puisse changer de
 *    numéro après ». La page /contribuer et le mobile lisent ces valeurs.
 *
 * 2. L'AFFICHE « DONATION » (V4.55) — directive du pasteur : « il faut
 *    que l'image de l'affiche soit éditable dans le back-office pour
 *    qu'on puisse plus tard la changer ». Upload → stockage GitHub,
 *    aperçu immédiat. ⭐ V4.73 — « il faut qu'il y ait des fonctionnalités
 *    pour pouvoir retirer l'image » : bouton « Retirer l'image » (DELETE)
 *    — la clé SiteSetting est supprimée et l'affiche officielle du
 *    ministère reprend la main (repli), sur le site et le mobile.
 *
 * L'ICÔNE utilisée est le logo OFFICIEL de WhatsApp (V4.55).
 *
 * Données : GET/PATCH/DELETE /admin/api/parametres, upload → /admin/api/parametres/upload.
 */

import { useCallback, useEffect, useRef, useState } from "react";
import {
  Loader2,
  AlertCircle,
  Check,
  ShieldCheck,
  UploadCloud,
  Trash2,
  Image as ImageIcon,
} from "lucide-react";
import { IconeWhatsApp } from "@/components/site/icone-whatsapp";
import { AFFICHE_DONATION_DEFAUT } from "@/lib/contacts-don-partages";

interface ContactDon {
  nom: string;
  telephone: string;
}

interface ContactsDon {
  reine: ContactDon;
  afrika: ContactDon;
}

const CARTES: {
  cle: keyof ContactsDon;
  titre: string;
  sousTitre: string;
}[] = [
  {
    cle: "reine",
    titre: "Sœur Reine",
    sousTitre: "Contact WhatsApp n°1 de l'affiche « DONATION »",
  },
  {
    cle: "afrika",
    titre: "Sœur Afrika",
    sousTitre: "Contact WhatsApp n°2 de l'affiche « DONATION »",
  },
];

/** Lien wa.me de prévisualisation (chiffres seuls). */
function lienWa(telephone: string): string {
  const chiffres = (telephone || "").replace(/\D/g, "");
  return chiffres.length >= 6 ? `https://wa.me/${chiffres}` : "";
}

export function ParametresContactsView() {
  const [contacts, setContacts] = useState<ContactsDon>({
    reine: { nom: "", telephone: "" },
    afrika: { nom: "", telephone: "" },
  });
  const [affiche, setAffiche] = useState("");
  const [afficheInitiale, setAfficheInitiale] = useState("");
  const [chargement, setChargement] = useState(true);
  const [enregistrement, setEnregistrement] = useState(false);
  const [erreur, setErreur] = useState("");
  const [succes, setSucces] = useState(false);

  // Upload de l'affiche (progression réelle).
  const [enCoursUpload, setEnCoursUpload] = useState(false);
  const [progression, setProgression] = useState(0);
  const [erreurUpload, setErreurUpload] = useState("");
  const refFichier = useRef<HTMLInputElement>(null);

  // ⭐ V4.73 — retrait de l'affiche personnalisée (retour au repli).
  const [retrait, setRetrait] = useState(false);

  const charger = useCallback(async () => {
    setChargement(true);
    setErreur("");
    try {
      const res = await fetch("/admin/api/parametres", { cache: "no-store" });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Erreur de chargement");
      if (data.contacts) setContacts(data.contacts);
      if (data.afficheDonationUrl) {
        setAffiche(data.afficheDonationUrl);
        setAfficheInitiale(data.afficheDonationUrl);
      }
    } catch (err) {
      setErreur(err instanceof Error ? err.message : "Erreur inconnue");
    } finally {
      setChargement(false);
    }
  }, []);

  useEffect(() => {
    charger();
  }, [charger]);

  const envoyerAffiche = (fichier: File) => {
    setErreurUpload("");
    setEnCoursUpload(true);
    setProgression(0);
    const fd = new FormData();
    fd.append("file", fichier);
    const xhr = new XMLHttpRequest();
    xhr.open("POST", "/admin/api/parametres/upload");
    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable) {
        setProgression(Math.min(99, Math.round((e.loaded / e.total) * 100)));
      }
    };
    xhr.onload = () => {
      setEnCoursUpload(false);
      try {
        const data = JSON.parse(xhr.responseText || "{}");
        if (xhr.status >= 200 && xhr.status < 300 && data.url) {
          setProgression(100);
          setAffiche(data.url);
        } else {
          setErreurUpload(data.error || "L'envoi a échoué — réessayez.");
        }
      } catch {
        setErreurUpload("Réponse illisible du serveur — réessayez.");
      }
    };
    xhr.onerror = () => {
      setEnCoursUpload(false);
      setErreurUpload("Connexion impossible au serveur — vérifiez le réseau.");
    };
    xhr.send(fd);
  };

  /**
   * ⭐ V4.73 — RETIRER L'IMAGE : DELETE /admin/api/parametres supprime la
   * clé SiteSetting « affiche_donation » → l'affiche officielle du
   * ministère (repli du dépôt) reprend la main partout, immédiatement.
   * Les contacts et le fichier GitHub ne sont pas touchés.
   */
  const retirerAffiche = async () => {
    if (
      !window.confirm(
        "Retirer l'affiche enregistrée ? La page /contribuer et l'application mobile repasseront sur l'affiche officielle du ministère (vous pourrez en uploader une autre à tout moment)."
      )
    ) {
      return;
    }
    setRetrait(true);
    setErreurUpload("");
    try {
      const res = await fetch("/admin/api/parametres", { method: "DELETE" });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Le retrait a échoué — réessayez.");
      setAffiche(data.afficheDonationUrl || AFFICHE_DONATION_DEFAUT);
      setAfficheInitiale(data.afficheDonationUrl || AFFICHE_DONATION_DEFAUT);
      setSucces(true);
      setTimeout(() => setSucces(false), 4000);
    } catch (err) {
      setErreurUpload(err instanceof Error ? err.message : "Erreur inconnue");
    } finally {
      setRetrait(false);
    }
  };

  const enregistrer = async (e: React.FormEvent) => {
    e.preventDefault();
    // ⭐ V4.73 — l'URL n'est envoyée QUE si l'utilisateur a uploadé une
    // nouvelle affiche (affiche ≠ afficheInitiale) : après un retrait,
    // « Enregistrer » ne réinscrit PAS le repli comme affiche
    // personnalisée — les contacts seuls sont mis à jour.
    const afficheChangee = Boolean(affiche.trim()) && affiche !== afficheInitiale;
    setEnregistrement(true);
    setErreur("");
    setSucces(false);
    try {
      const res = await fetch("/admin/api/parametres", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          contacts,
          ...(afficheChangee ? { afficheDonationUrl: affiche } : {}),
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Erreur");
      if (data.contacts) setContacts(data.contacts);
      if (data.afficheDonationUrl) {
        setAffiche(data.afficheDonationUrl);
        setAfficheInitiale(data.afficheDonationUrl);
      }
      setSucces(true);
      setTimeout(() => setSucces(false), 4000);
    } catch (err) {
      setErreur(err instanceof Error ? err.message : "Erreur inconnue");
    } finally {
      setEnregistrement(false);
    }
  };

  if (chargement) {
    return (
      <div className="flex items-center justify-center py-16 text-[#8a8378]">
        <Loader2 className="w-6 h-6 animate-spin" />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* En-tête */}
      <div>
        <h1 className="text-2xl md:text-3xl font-bold font-serif text-[#1e0f2b]">
          Paramètres — Dons & affiche
        </h1>
        <p className="text-sm text-[#8a8378] mt-1">
          Ces réglages alimentent la page /contribuer (affiche + contacts
          WhatsApp) et l&apos;application mobile. Changez un numéro ou
          remplacez l&apos;affiche ici : c&apos;est mis à jour PARTOUT
          immédiatement — rien n&apos;est codé en dur.
        </p>
      </div>

      {erreur && (
        <div className="flex items-center gap-2 px-4 py-3 rounded-lg bg-[#B3452E]/10 text-[#c05a3c] text-xs border border-[#B3452E]/30">
          <AlertCircle className="w-4 h-4" />
          {erreur}
        </div>
      )}
      {succes && (
        <div className="flex items-center gap-2 px-4 py-3 rounded-lg bg-[#5B7052]/10 text-[#3f5039] text-xs border border-[#5B7052]/30">
          <Check className="w-4 h-4" />
          Enregistré — la page /contribuer et le mobile affichent déjà ces
          valeurs.
        </div>
      )}

      <form onSubmit={enregistrer} className="space-y-4 max-w-2xl">
        {/* ── AFFICHE « DONATION » éditable (V4.55) ── */}
        <div className="bg-white rounded-2xl shadow-lg border border-[#c9a227]/35 p-5">
          <div className="flex items-center gap-2 mb-3">
            <span className="flex items-center justify-center w-9 h-9 rounded-full text-white bg-[#C9A227]">
              <ImageIcon className="w-4 h-4" />
            </span>
            <div>
              <h2 className="text-sm font-bold font-serif text-[#1e0f2b]">
                Affiche « DONATION »
              </h2>
              <p className="text-[10px] text-[#8a8378]">
                L&apos;image affichée sur la page /contribuer — remplaçable
                ou retirable ici quand vous voulez.
              </p>
            </div>
          </div>

          {affiche ? (
            <div className="relative rounded-lg overflow-hidden border border-[#c9a227]/30 mb-3 bg-[#faf6ef]">
              <img
                src={affiche}
                alt="Affiche DONATION actuelle"
                className="w-full max-h-72 object-contain"
              />
            </div>
          ) : (
            <p className="text-xs text-[#8a8378] mb-3">
              Aucune affiche enregistrée — l&apos;affiche officielle du
              ministère est utilisée en repli.
            </p>
          )}

          {/* ⭐ V4.73 — statut : personnalisée ou affiche officielle (repli) */}
          {affiche === AFFICHE_DONATION_DEFAUT ? (
            <p className="text-[11px] text-[#8a8378] mb-3 flex items-center gap-1.5">
              <ImageIcon className="w-3.5 h-3.5 text-[#a3821c]" />
              Affiche officielle du ministère en repli — uploadez une image
              pour la personnaliser.
            </p>
          ) : (
            <p className="text-[11px] text-[#5B7052] mb-3 flex items-center gap-1.5">
              <Check className="w-3.5 h-3.5" />
              Affiche personnalisée active sur la page /contribuer et le
              mobile.
            </p>
          )}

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
                accept="image/jpeg,image/png,image/webp"
                className="sr-only"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) envoyerAffiche(f);
                  e.target.value = "";
                }}
              />
              <button
                type="button"
                onClick={() => refFichier.current?.click()}
                className="w-full flex items-center justify-center gap-2 px-3 py-2 rounded-lg border border-dashed border-[#c9a227]/60 text-xs font-semibold text-[#a3821c] hover:bg-[#C9A227]/10 transition-colors"
              >
                <UploadCloud className="w-4 h-4" />
                {affiche && affiche !== afficheInitiale
                  ? "Remplacer encore (la nouvelle est prête)"
                  : "Remplacer l'affiche (JPG/PNG/WebP, 15 Mo max)"}
              </button>
              {/* ⭐ V4.73 — RETIRER L'IMAGE (fonctionnalité demandée) :
                  actif uniquement quand une affiche PERSONNALISÉE est
                  enregistrée (≠ repli officiel). */}
              {affiche && affiche !== AFFICHE_DONATION_DEFAUT && (
                <button
                  type="button"
                  onClick={retirerAffiche}
                  disabled={retrait}
                  className="w-full mt-2 flex items-center justify-center gap-2 px-3 py-2 rounded-lg bg-[#B3452E]/10 text-[#c05a3c] border border-[#B3452E]/30 text-xs font-semibold hover:bg-[#B3452E]/20 transition-colors disabled:opacity-50"
                >
                  {retrait ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <Trash2 className="w-4 h-4" />
                  )}
                  {retrait ? "Retrait en cours…" : "Retirer l'image (revenir à l'affiche officielle)"}
                </button>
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

        {/* ── CONTACTS WhatsApp (logo officiel) ── */}
        {CARTES.map((carte) => {
          const contact = contacts[carte.cle];
          const apercu = lienWa(contact?.telephone || "");
          return (
            <div
              key={carte.cle}
              className="bg-white rounded-2xl shadow-lg border border-[#c9a227]/35 p-5"
            >
              <div className="flex items-center gap-2 mb-3">
                <IconeWhatsApp pastille className="w-9 h-9 shrink-0" />
                <div>
                  <h2 className="text-sm font-bold font-serif text-[#1e0f2b]">
                    {carte.titre}
                  </h2>
                  <p className="text-[10px] text-[#8a8378]">{carte.sousTitre}</p>
                </div>
              </div>

              <div className="grid sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-[#1e0f2b] mb-1.5">
                    Nom affiché
                  </label>
                  <input
                    type="text"
                    maxLength={60}
                    value={contact?.nom || ""}
                    onChange={(e) =>
                      setContacts({
                        ...contacts,
                        [carte.cle]: { ...contact, nom: e.target.value },
                      })
                    }
                    placeholder={carte.titre}
                    className="w-full px-3 py-2 rounded-lg border border-[#c9a227]/50 bg-[#faf6ef] text-sm text-[#1e0f2b] outline-none focus:border-[#C9A227] focus:ring-1 focus:ring-[#C9A227]/40"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#1e0f2b] mb-1.5">
                    Numéro (WhatsApp)
                  </label>
                  <input
                    type="tel"
                    maxLength={30}
                    value={contact?.telephone || ""}
                    onChange={(e) =>
                      setContacts({
                        ...contacts,
                        [carte.cle]: { ...contact, telephone: e.target.value },
                      })
                    }
                    placeholder="+225 07 88 88 03 53"
                    className="w-full px-3 py-2 rounded-lg border border-[#c9a227]/50 bg-[#faf6ef] text-sm text-[#1e0f2b] outline-none focus:border-[#C9A227] focus:ring-1 focus:ring-[#C9A227]/40"
                  />
                </div>
              </div>

              <div className="mt-3 flex items-center gap-2 text-[11px]">
                {apercu ? (
                  <a
                    href={apercu}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 text-[#5B7052] font-semibold hover:underline"
                  >
                    <IconeWhatsApp className="w-3.5 h-3.5 text-[#25D366]" />
                    Tester le lien WhatsApp : {apercu}
                  </a>
                ) : (
                  <span className="text-[#8a8378]">
                    Numéro trop court — le lien WhatsApp se formera dès
                    qu&apos;un numéro valide est saisi.
                  </span>
                )}
              </div>
            </div>
          );
        })}

        <div className="flex items-center gap-3">
          <button
            type="submit"
            disabled={enregistrement}
            className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[#8C5FA8] text-white text-sm font-semibold hover:bg-[#6B4480] transition-colors disabled:opacity-50"
          >
            {enregistrement && <Loader2 className="w-4 h-4 animate-spin" />}
            Enregistrer (contacts + nouvelle affiche uploadée)
          </button>
          <span className="inline-flex items-center gap-1.5 text-[11px] text-[#8a8378]">
            <ShieldCheck className="w-3.5 h-3.5" />
            Appliqué au site et au mobile dès l&apos;enregistrement.
          </span>
        </div>
      </form>
    </div>
  );
}
