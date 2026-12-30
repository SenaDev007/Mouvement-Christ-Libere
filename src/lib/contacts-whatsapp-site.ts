/**
 * ⭐ V4.69 — Contacts WhatsApp PUBLICS du site (widget flottant coin droit).
 *
 * Module SANS dépendance serveur : le widget WhatsApp est rendu sur
 * TOUTES les pages publiques — il ne doit donc JAMAIS déclencher de
 * requête base de données au rendu, sinon chaque visite d'un simple
 * lecteur réveillerait Neon (politique de sommeil V4.68 : « quand il
 * n'y a personne connecté, la base Neon et le backend Railway doivent
 * dormir »). Les numéros sont donc des CONSTANTES client-safe,
 * communiquées expressément par le pasteur pour ce widget :
 *   · Sœur Afrika   — https://wa.me/2250142762017
 *   · Pasteur KONGO — https://wa.me/2250712333350
 *
 * (Contrairement aux contacts de DON — SiteSetting « contacts_don »,
 * éditables au back-office via src/lib/parametres.ts — ces numéros-ci
 * sont volontairement figés : un fetch au rendu réveillerait Neon à
 * chaque page publique consultée.)
 */

export interface ContactWhatsAppSite {
  /** Clé stable (ordre, tests). */
  code: "afrika" | "kongo";
  /** Nom affiché dans le panneau de choix. */
  nom: string;
  /** Rôle affiché sous le nom (ex. « Servante », « Pasteur »). */
  role: string;
  /** Numéro affiché tel quel (lisible sous le nom). */
  telephone: string;
}

/**
 * Ordre d'affichage du panneau : Sœur Afrika d'abord, Pasteur KONGO
 * ensuite (demande du pasteur — la personne CHOISIT son correspondant
 * puis est redirigée directement dans son WhatsApp via wa.me).
 */
export const CONTACTS_WHATSAPP_SITE: ContactWhatsAppSite[] = [
  {
    code: "afrika",
    nom: "Sœur Afrika",
    role: "Servante",
    telephone: "+225 01 42 76 20 17",
  },
  {
    code: "kongo",
    nom: "Pasteur KONGO",
    role: "Pasteur",
    telephone: "+225 07 12 33 33 50",
  },
];
