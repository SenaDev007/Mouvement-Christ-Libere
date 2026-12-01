"use client";

/**
 * ⭐ V4.54 — PARAMÈTRES DU SITE : contacts de don (Back-office).
 *
 * Directive du pasteur : « les numéros ne doivent pas être codés en dur,
 * on suppose qu'on puisse changer de numéro après ». Ici, le nom et le
 * numéro de chaque contact (Sœur Reine / Sœur Afrika) sont EDITABLES —
 * la bannière DONATION de la landing, la page /contribuer et le mobile
 * lisent TOUJOURS ces valeurs (plus jamais les constantes du code).
 *
 * Données : GET/PATCH /admin/api/parametres (clé « contacts_don »).
 */

import { useCallback, useEffect, useState } from "react";
import {
  MessageCircle,
  Loader2,
  AlertCircle,
  Check,
  Phone,
  ShieldCheck,
} from "lucide-react";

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
  couleur: string;
}[] = [
  {
    cle: "reine",
    titre: "Sœur Reine",
    sousTitre: "Contact WhatsApp n°1 de l'affiche « DONATION »",
    couleur: "#C9A227",
  },
  {
    cle: "afrika",
    titre: "Sœur Afrika",
    sousTitre: "Contact WhatsApp n°2 de l'affiche « DONATION »",
    couleur: "#8C5FA8",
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
  const [chargement, setChargement] = useState(true);
  const [enregistrement, setEnregistrement] = useState(false);
  const [erreur, setErreur] = useState("");
  const [succes, setSucces] = useState(false);

  const charger = useCallback(async () => {
    setChargement(true);
    setErreur("");
    try {
      const res = await fetch("/admin/api/parametres", { cache: "no-store" });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Erreur de chargement");
      if (data.contacts) setContacts(data.contacts);
    } catch (err) {
      setErreur(err instanceof Error ? err.message : "Erreur inconnue");
    } finally {
      setChargement(false);
    }
  }, []);

  useEffect(() => {
    charger();
  }, [charger]);

  const enregistrer = async (e: React.FormEvent) => {
    e.preventDefault();
    setEnregistrement(true);
    setErreur("");
    setSucces(false);
    try {
      const res = await fetch("/admin/api/parametres", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ contacts }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Erreur");
      if (data.contacts) setContacts(data.contacts);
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
          Paramètres — Contacts de don
        </h1>
        <p className="text-sm text-[#8a8378] mt-1">
          Ces contacts alimentent la bannière « DONATION » de la page
          d&apos;accueil, la page /contribuer et l&apos;application mobile.
          Changez un numéro ici : il est mis à jour PARTOUT immédiatement —
          plus jamais codé en dur dans le site.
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
          Contacts enregistrés — la bannière DONATION, la page /contribuer et
          le mobile affichent déjà ces numéros.
        </div>
      )}

      <form onSubmit={enregistrer} className="space-y-4 max-w-2xl">
        {CARTES.map((carte) => {
          const contact = contacts[carte.cle];
          const apercu = lienWa(contact?.telephone || "");
          return (
            <div
              key={carte.cle}
              className="bg-white rounded-2xl shadow-lg border border-[#c9a227]/35 p-5"
            >
              <div className="flex items-center gap-2 mb-3">
                <span
                  className="flex items-center justify-center w-9 h-9 rounded-full text-white"
                  style={{ backgroundColor: carte.couleur }}
                >
                  <Phone className="w-4 h-4" />
                </span>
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

              {/* Aperçu du lien wa.me en direct */}
              <div className="mt-3 flex items-center gap-2 text-[11px]">
                {apercu ? (
                  <a
                    href={apercu}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 text-[#5B7052] font-semibold hover:underline"
                  >
                    <MessageCircle className="w-3.5 h-3.5" />
                    Tester le lien WhatsApp : {apercu}
                  </a>
                ) : (
                  <span className="text-[#8a8378]">
                    Numéro trop court — le lien WhatsApp se formera dès qu&apos;un
                    numéro valide est saisi.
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
            Enregistrer les contacts
          </button>
          <span className="inline-flex items-center gap-1.5 text-[11px] text-[#8a8378]">
            <ShieldCheck className="w-3.5 h-3.5" />
            Appliqué au site public dès l&apos;enregistrement (sans redéploiement).
          </span>
        </div>
      </form>
    </div>
  );
}
