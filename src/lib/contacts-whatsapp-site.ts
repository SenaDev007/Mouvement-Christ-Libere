/**
 * ⭐ V4.69 — Contacts WhatsApp PUBLICS du site (widget flottant coin droit).
 *
 * ⭐ V4.70 — REDIRECTION INTERCESSION (demande explicite du pasteur) : ce
 * module héberge désormais AUSSI les constructeurs de messages WhatsApp
 * pré-remplis utilisés par trois écrans :
 *   1. Back-office /admin/intercession → clic sur le téléphone d'une
 *      demande → bouton « Redirection WhatsApp » qui ouvre WhatsApp
 *      AVEC LE DEMANDEUR (message pré-rempli = sa demande + invitation à
 *      écrire directement à la Servante Afrika / Pamela avec son lien
 *      wa.me) : l'équipe redirige ainsi un grand nombre de personnes sans
 *      rien retaper ;
 *   2. Page publique /intercession → la personne peut EN PLUS du
 *      formulaire (qui part vers le back-office) envoyer son message
 *      pré-rempli au numéro WhatsApp de la Servante Afrika ;
 *   3. Page publique /rendez-vous → la demande part aussi sur le
 *      WhatsApp du serviteur CHOISI (Sœur Afrika ou Pasteur KONGO).
 *
 * Module TOUJOURS SANS dépendance serveur : constantes + fonctions pures,
 * AUCUN fetch. Politique de sommeil V4.68 : quand il n'y a personne
 * connecté, Neon et Railway dorment — tout ce qui touche WhatsApp ne se
 * déclenche qu'au CLIC de l'utilisateur (liens wa.me), jamais au rendu.
 *
 * Sur la « vérification » qu'un numéro est WhatsApp : sans API Business
 * (qui imposerait un backend réveillé), la pratique standard est le lien
 * wa.me lui-même — WhatsApp vérifie à l'ouverture du lien et signale
 * l'absence du numéro dans l'application. Côté site, on valide au moins
 * que le numéro est exploitable (≥ 6 chiffres, chiffresWa()).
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

/**
 * ⭐ V4.70 — Numéros WhatsApp du ministère en CHIFFRES SEULS (format
 * wa.me), communiqués expressément par le pasteur pour la redirection :
 *   · Servante Afrika (Pamela) : https://wa.me/2250142762017
 *   · Pasteur KONGO            : https://wa.me/2250712333350
 * Constantes figées (jamais de lecture SiteSetting au rendu → sommeil
 * Neon préservé).
 */
export const AFRIKA_WA = "2250142762017";
export const KONGO_WA = "2250712333350";

/**
 * Chiffres seuls d'un numéro affiché (ex. « +225 01 42 76 20 17 » →
 * « 2250142762017 »). Retourne null si le numéro est vide ou trop court
 * (< 6 chiffres) — c'est la vérification minimale exploitables côté site ;
 * la vérification WhatsApp réelle se fait dans l'application à l'ouverture
 * du lien wa.me.
 */
export function chiffresWa(telephone: string): string | null {
  const chiffres = (telephone || "").replace(/\D/g, "");
  if (chiffres.length < 6) return null;
  return chiffres;
}

/**
 * Lien wa.me avec message PRÉ-REMPLI (?text= encodé) — ouvre la
 * conversation avec `telephone` et place `message` dans le champ de
 * saisie. Retourne null si le numéro n'est pas exploitable.
 */
export function lienWaMessage(telephone: string, message: string): string | null {
  const chiffres = chiffresWa(telephone);
  if (!chiffres) return null;
  return `https://wa.me/${chiffres}?text=${encodeURIComponent(message)}`;
}

/* ════════════════════════════════════════════════════════════════════
 * ⭐ V4.70 — CONSTRUCTEURS DE MESSAGES PRÉ-REMPLIS (texte WhatsApp :
 * *gras* rendu nativement par l'application).
 * ════════════════════════════════════════════════════════════════════ */

const SEPARATEUR = "———————";

/**
 * ⭐ V4.70 — Back-office intercession : message envoyé AU DEMANDEUR quand
 * l'équipe clique « Redirection WhatsApp ». Structure demandée par le
 * pasteur : ① sa demande de prière (sujet + message + nom), ② invitation
 * à écrire directement à la Servante Afrika (Pamela) avec son lien wa.me.
 */
export function messageRedirectionIntercession(demande: {
  auteur: string;
  sujet: string;
  description: string | null;
}): string {
  const texteDemande = (demande.description || "").trim()
    ? `« ${(demande.description || "").trim()} »`
    : "voir votre note vocale transmise sur le site";
  return [
    `Bonjour ${demande.auteur || ""},`.trim(),
    "",
    "Votre demande de prière déposée sur le site du Mouvement Christ Libère a bien été reçue par l'équipe d'intercession.",
    "",
    SEPARATEUR,
    "*Sujet :* " + (demande.sujet || "—"),
    "*Votre demande :* " + texteDemande,
    SEPARATEUR,
    "",
    "Pour être accompagné(e) plus rapidement, écrivez directement à la *Servante Afrika (Pamela)* sur WhatsApp :",
    `https://wa.me/${AFRIKA_WA}`,
    "",
    "Elle vous répondra personnellement et prendra le temps de prier avec vous.",
    "",
    "Que le Seigneur vous bénisse.",
    "L'équipe d'intercession — Mouvement Christ Libère",
  ].join("\n");
}

/** Champs du formulaire public /intercession (message envoyé à Afrika). */
export interface DemandePriereWa {
  auteur: string;
  pays: string;
  ville: string;
  telephone: string;
  email: string;
  sujet: string;
  description: string;
  categorie: string;
  isUrgent: boolean;
  /** true → la description peut être absente (note vocale transmise). */
  avecAudio: boolean;
}

const CATEGORIES_PRIERE: Record<string, string> = {
  general: "Général",
  sante: "Santé",
  famille: "Famille",
  spiritual: "Spirituel",
  action_graces: "Action de grâces",
};

/**
 * ⭐ V4.70 — Page publique /intercession : message structuré envoyé à LA
 * SERVANTE AFRIKA (wa.me) avec le contenu du formulaire pré-rempli — le
 * formulaire continue parallèlement d'arriver au back-office.
 */
export function messageDemandePriere(f: DemandePriereWa): string {
  const lignes: string[] = [
    "*NOUVELLE DEMANDE DE PRIÈRE — site web*",
    "",
    "*Nom :* " + (f.auteur || "—"),
  ];
  const lieu = [f.ville, f.pays].filter(Boolean).join(", ");
  if (lieu) lignes.push("*Lieu :* " + lieu);
  if (f.telephone) lignes.push("*Téléphone :* " + f.telephone);
  if (f.email) lignes.push("*Email :* " + f.email);
  lignes.push("*Catégorie :* " + (CATEGORIES_PRIERE[f.categorie] || f.categorie));
  if (f.isUrgent) lignes.push("*URGENT*");
  lignes.push(
    "",
    "*Sujet :* " + (f.sujet || "—"),
    "*Message :* " +
      ((f.description || "").trim() ||
        (f.avecAudio ? "voir ma note vocale transmise sur le site" : "—")),
    "",
    "(Envoyé depuis la page Intercession du site Mouvement Christ Libère)",
  );
  return lignes.join("\n");
}

/** Champs du formulaire public /rendez-vous (message au serviteur choisi). */
export interface DemandeRendezVousWa {
  requesterName: string;
  contact: string;
  /** Nom du serviteur choisi (ex. « Sœur Afrika », « Pasteur Kongo »). */
  servantLibelle: string;
  subject: string;
  message: string;
  /** Libellé de l'urgence (ex. « Normale », « Urgente »). */
  urgenceLibelle: string;
  country: string;
  city: string;
}

/**
 * ⭐ V4.70 — Page publique /rendez-vous : message structuré envoyé au
 * serviteur CHOISI par la personne — Sœur Afrika (AFRIKA_WA) ou Pasteur
 * KONGO (KONGO_WA), demande du pasteur.
 */
export function messageDemandeRendezVous(f: DemandeRendezVousWa): string {
  const lignes: string[] = [
    "*NOUVELLE DEMANDE DE RENDEZ-VOUS — site web*",
    "",
    "*Pour :* " + (f.servantLibelle || "—"),
    "*Nom :* " + (f.requesterName || "—"),
    "*Contact :* " + (f.contact || "—"),
  ];
  const lieu = [f.city, f.country].filter(Boolean).join(", ");
  if (lieu) lignes.push("*Lieu :* " + lieu);
  lignes.push(
    "*Objet :* " + (f.subject || "—"),
    "*Urgence :* " + (f.urgenceLibelle || "Normale"),
    "",
    "*Message :* " + ((f.message || "").trim() || "—"),
    "",
    "(Envoyé depuis la page Rendez-vous du site Mouvement Christ Libère)",
  );
  return lignes.join("\n");
}
