/**
 * ⭐ V4.54 — Contacts de DON : types, défauts et lien WhatsApp — module
 * SANS dépendance serveur (utilisable par les composants client ET par
 * src/lib/parametres.ts côté serveur, qui lit la table SiteSetting).
 *
 * Directive du pasteur : « les numéros ne doivent pas être codés en dur »
 * — la source de vérité est /admin/parametres (SiteSetting « contacts_don »)
 * ; ces défauts ne servent QUE de repli (valeur absente / illisible) et
 * correspondent aux numéros de l'affiche officielle « DONATION ».
 */

export interface ContactDon {
  /** Nom affiché (ex. « Sœur Reine »). */
  nom: string;
  /** Numéro affiché tel quel (ex. « +225 07 88 88 03 53 »). */
  telephone: string;
}

export interface ContactsDon {
  reine: ContactDon;
  afrika: ContactDon;
}

/** Défauts de repli = numéros de l'affiche officielle (Arise Afrika · Ésaïe 61). */
export const CONTACTS_DON_DEFAUTS: ContactsDon = {
  reine: { nom: "Sœur Reine", telephone: "+225 07 88 88 03 53" },
  afrika: { nom: "Sœur Afrika", telephone: "+225 01 42 76 20 17" },
};

/**
 * ⭐ V4.73 — Affiche « DONATION » officielle du dépôt (repli). Constante
 * partagée client-safe : le composant back-office l'utilise pour
 * distinguer une affiche PERSONNALISÉE de l'affiche officielle en repli
 * (et n'activer « Retirer l'image » que dans le premier cas), la lib
 * serveur la renvoie quand la clé SiteSetting est absente/retirée.
 */
export const AFFICHE_DONATION_DEFAUT = "/affiche-donation.jpg";

/**
 * Lien WhatsApp (wa.me) depuis un numéro affiché — chiffres seuls.
 * Retourne null si le numéro est vide ou trop court (< 6 chiffres).
 */
export function lienWa(telephone: string): string | null {
  const chiffres = (telephone || "").replace(/\D/g, "");
  if (chiffres.length < 6) return null;
  return `https://wa.me/${chiffres}`;
}
