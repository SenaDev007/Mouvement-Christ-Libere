/**
 * ⭐ V4.54 — PARAMÈTRES DU SITE (table SiteSetting, clé/valeur).
 *
 * Directive du pasteur : « les numéros ne doivent pas être codés en dur,
 * on suppose qu'on puisse changer de numéro après ». Les contacts de don
 * sont stockés sous la clé unique « contacts_don » (JSON) et éditables
 * depuis le back-office (/admin/parametres) — les pages utilisatrices
 * (bannière DONATION de la landing, page /contribuer, mobile via le
 * bundle /api/app/sync) lisent TOUJOURS cette valeur, avec repli sur les
 * défauts de l'affiche officielle si la clé est absente/illisible.
 */

import { db } from "@/lib/db";
import { ensureStaffSpaces } from "@/lib/ensure-schema";
import {
  AFFICHE_DONATION_DEFAUT,
  CONTACTS_DON_DEFAUTS,
  lienWa,
  type ContactDon,
  type ContactsDon,
} from "@/lib/contacts-don-partages";

export const CLE_CONTACTS_DON = "contacts_don";

// ⭐ V4.55 — L'AFFICHE « DONATION » elle-même est éditable : la page
// /contribuer affiche l'image enregistrée ici (upload au back-office,
// stockage GitHub) — directive du pasteur : « il faut que l'image de
// l'affiche soit éditable dans le back-office pour qu'on puisse plus
// tard la changer ». Défaut = affiche officielle du dépôt public.
// ⭐ V4.73 — la constante vit dans contacts-don-partages.ts (client-safe)
// pour que le composant back-office distingue personnalisée vs repli.
export const CLE_AFFICHE_DONATION = "affiche_donation";
export { AFFICHE_DONATION_DEFAUT };

// ⭐ V4.54 — types, défauts et lien WhatsApp VIVENT dans le module
// partagé client-safe (contacts-don-partages.ts) : ce fichier serveur
// les réexporte (une seule source pour le repli de l'affiche).
export { CONTACTS_DON_DEFAUTS, lienWa as lienWhatsApp };
export type { ContactDon, ContactsDon };

/** Valide/normalise un objet contacts reçu du back-office. */
function normaliserContacts(brut: unknown): ContactsDon | null {
  if (!brut || typeof brut !== "object") return null;
  const obj = brut as Partial<Record<keyof ContactsDon, unknown>>;
  const unContact = (v: unknown, defaut: ContactDon): ContactDon | null => {
    if (!v || typeof v !== "object") return null;
    const c = v as { nom?: unknown; telephone?: unknown };
    if (typeof c.telephone !== "string" || !c.telephone.trim()) return null;
    return {
      nom:
        typeof c.nom === "string" && c.nom.trim()
          ? c.nom.trim().substring(0, 60)
          : defaut.nom,
      telephone: c.telephone.trim().substring(0, 30),
    };
  };
  const reine = unContact(obj.reine, CONTACTS_DON_DEFAUTS.reine);
  const afrika = unContact(obj.afrika, CONTACTS_DON_DEFAUTS.afrika);
  if (!reine || !afrika) return null;
  return { reine, afrika };
}

/**
 * Lit les contacts de don (back-office d'abord, défauts sinon). Ne jette
 * JAMAIS : base injoignable ou valeur illisible → défauts de l'affiche.
 */
export async function lireContactsDon(): Promise<ContactsDon> {
  try {
    await ensureStaffSpaces();
    const ligne = await db.siteSetting.findUnique({
      where: { key: CLE_CONTACTS_DON },
      select: { value: true },
    });
    if (ligne?.value) {
      const normalises = normaliserContacts(JSON.parse(ligne.value));
      if (normalises) return normalises;
    }
  } catch (e) {
    console.warn(
      "[parametres] Lecture contacts_don impossible, défauts utilisés :",
      e instanceof Error ? e.message : e
    );
  }
  return CONTACTS_DON_DEFAUTS;
}

/** Enregistre les contacts de don (upsert — appelé par /admin/api/parametres). */
export async function enregistrerContactsDon(contacts: ContactsDon): Promise<void> {
  await ensureStaffSpaces();
  await db.siteSetting.upsert({
    where: { key: CLE_CONTACTS_DON },
    update: { value: JSON.stringify(contacts) },
    create: { key: CLE_CONTACTS_DON, value: JSON.stringify(contacts) },
  });
}

/**
 * ⭐ V4.55 — Lit l'URL de l'AFFICHE « DONATION » (back-office d'abord,
 * affiche officielle du dépôt sinon). Ne jette JAMAIS.
 */
export async function lireAfficheDonation(): Promise<string> {
  try {
    await ensureStaffSpaces();
    const ligne = await db.siteSetting.findUnique({
      where: { key: CLE_AFFICHE_DONATION },
      select: { value: true },
    });
    if (ligne?.value?.trim()) return ligne.value.trim();
  } catch (e) {
    console.warn(
      "[parametres] Lecture affiche_donation impossible, défaut utilisé :",
      e instanceof Error ? e.message : e
    );
  }
  return AFFICHE_DONATION_DEFAUT;
}

/** Enregistre l'URL de l'affiche (upsert — appelé par /admin/api/parametres). */
export async function enregistrerAfficheDonation(url: string): Promise<void> {
  await ensureStaffSpaces();
  await db.siteSetting.upsert({
    where: { key: CLE_AFFICHE_DONATION },
    update: { value: url.trim().substring(0, 600) },
    create: { key: CLE_AFFICHE_DONATION, value: url.trim().substring(0, 600) },
  });
}

/**
 * ⭐ V4.73 — RETIRE l'affiche enregistrée (directive du pasteur : « il
 * faut qu'il y ait des fonctionnalités pour pouvoir retirer l'image »).
 * Supprime la ligne SiteSetting « affiche_donation » : /contribuer et le
 * mobile retombent IMMÉDIATEMENT sur l'affiche officielle du dépôt
 * (AFFICHE_DONATION_DEFAUT). Le fichier GitHub d'origine n'est pas
 * effacé — il reste réutilisable si on le ré-uploade.
 */
export async function retirerAfficheDonation(): Promise<void> {
  await ensureStaffSpaces();
  await db.siteSetting.deleteMany({
    where: { key: CLE_AFFICHE_DONATION },
  });
}
