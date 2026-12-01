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
  CONTACTS_DON_DEFAUTS,
  lienWa,
  type ContactDon,
  type ContactsDon,
} from "@/lib/contacts-don-partages";

export const CLE_CONTACTS_DON = "contacts_don";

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
