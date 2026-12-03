import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { ensureStaffSpaces } from "@/lib/ensure-schema";
import { exigerSession } from "@/lib/staff-space/session";
import {
  CLE_CONTACTS_DON,
  CLE_AFFICHE_DONATION,
  lireContactsDon,
  enregistrerContactsDon,
  lireAfficheDonation,
  enregistrerAfficheDonation,
  retirerAfficheDonation,
  AFFICHE_DONATION_DEFAUT,
  CONTACTS_DON_DEFAUTS,
  type ContactsDon,
} from "@/lib/parametres";

/**
 * ⭐ V4.54 — Back-office : PARAMÈTRES DU SITE (table SiteSetting).
 *
 * Premier réglage exposé : les CONTACTS DE DON (Sœur Reine / Sœur Afrika)
 * — directive du pasteur : « les numéros ne doivent pas être codés en
 * dur, on suppose qu'on puisse changer de numéro après ». La bannière
 * DONATION de la landing, la page /contribuer et le mobile (bundle sync)
 * lisent TOUJOURS ces valeurs — plus jamais les constantes du code.
 *
 *   GET    /admin/api/parametres     → { contacts, afficheDonationUrl }
 *   PATCH  /admin/api/parametres     → { contacts, afficheDonationUrl? }
 *                                     (l'affiche est optionnelle : absente
 *                                      = contacts seuls, affiche inchangée)
 *   DELETE /admin/api/parametres     → RETIRER L'AFFICHE (V4.73) : la clé
 *                                      « affiche_donation » est supprimée,
 *                                      repli sur l'affiche officielle du
 *                                      dépôt (contacts conservés).
 *
 * ⚠️ Rôles : SUPER_ADMIN (garde exigerSession — 401/403 JSON ; route
 * déclarée dans ADMIN_API_AVEC_GARDE_PROPRE du proxy).
 */
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const ROLES_ADMIN_PARAMETRES = ["SUPER_ADMIN"] as const;

/** Valide/normalise le corps PATCH (les DEUX contacts doivent être valides). */
function validerContacts(brut: unknown): ContactsDon | null {
  if (!brut || typeof brut !== "object") return null;
  const obj = brut as Partial<Record<keyof ContactsDon, unknown>>;
  const c = (v: unknown, defaut: { nom: string; telephone: string }) => {
    if (!v || typeof v !== "object") return null;
    const x = v as { nom?: unknown; telephone?: unknown };
    if (typeof x.telephone !== "string" || x.telephone.replace(/\D/g, "").length < 6) {
      return null;
    }
    return {
      nom:
        typeof x.nom === "string" && x.nom.trim()
          ? x.nom.trim().substring(0, 60)
          : defaut.nom,
      telephone: x.telephone.trim().substring(0, 30),
    };
  };
  const reine = c(obj.reine, CONTACTS_DON_DEFAUTS.reine);
  const afrika = c(obj.afrika, CONTACTS_DON_DEFAUTS.afrika);
  return reine && afrika ? { reine, afrika } : null;
}

/**
 * ⭐ V4.74 — CORRECTIF « Affiche invalide — URL interne attendue » :
 * V4.71 a migré l'upload vers le stockage GitHub du ministère, qui
 * renvoie des URL COMPLÈTES (raw.githubusercontent.com via Contents API
 * ≤ 50 Mo, github.com/…/releases/download/… via Release assets au-delà)
 * — mais ce PATCH exigeait encore une URL interne « /… » : chaque
 * remplacement d'affiche était rejeté avec « Affiche invalide ». Sont
 * désormais acceptées :
 *   · « /… » — URL interne (repli officiel du dépôt, proxys) ;
 *   · https://raw.githubusercontent.com/… — stockage GitHub repo ;
 *   · https://github.com/…/releases/download/… — stockage GitHub release.
 */
function estUrlAfficheValide(url: string): boolean {
  if (url.startsWith("/")) return true;
  if (url.startsWith("https://raw.githubusercontent.com/")) return true;
  if (
    url.startsWith("https://github.com/") &&
    url.includes("/releases/download/")
  ) {
    return true;
  }
  return false;
}

export async function GET(request: NextRequest) {
  const garde = exigerSession(request, ROLES_ADMIN_PARAMETRES);
  if ("reponse" in garde) return garde.reponse;
  try {
    const contacts = await lireContactsDon();
    const afficheDonationUrl = await lireAfficheDonation();
    return NextResponse.json({ contacts, afficheDonationUrl });
  } catch (error) {
    console.error("[admin/api/parametres] GET error:", error);
    return NextResponse.json(
      { error: "Erreur lors de la lecture des paramètres" },
      { status: 500 }
    );
  }
}

export async function PATCH(request: NextRequest) {
  const garde = exigerSession(request, ROLES_ADMIN_PARAMETRES);
  if ("reponse" in garde) return garde.reponse;
  try {
    await ensureStaffSpaces();

    const body = await request.json();

    // ⭐ V4.55/V4.73 — deux réglages en un : les contacts ET l'affiche.
    // L'affiche est OPTIONNELLE dans le PATCH : absente = contacts seuls
    // (l'affiche enregistrée reste inchangée).
    const contacts = validerContacts(body?.contacts);
    if (!contacts) {
      return NextResponse.json(
        {
          error:
            "Contacts invalides — chaque contact exige un numéro d'au moins 6 chiffres.",
        },
        { status: 400 }
      );
    }

    const afficheUrlBrute =
      typeof body?.afficheDonationUrl === "string"
        ? body.afficheDonationUrl.trim()
        : undefined;
    if (afficheUrlBrute !== undefined && !estUrlAfficheValide(afficheUrlBrute)) {
      return NextResponse.json(
        {
          error:
            "Affiche invalide — uploadez d'abord la nouvelle affiche depuis le bouton « Remplacer l'affiche » puis enregistrez.",
        },
        { status: 400 }
      );
    }

    await enregistrerContactsDon(contacts);
    if (afficheUrlBrute) await enregistrerAfficheDonation(afficheUrlBrute);

    try {
      await db.auditLog.create({
        data: {
          action: "PARAMETRES_CONTACTS_DON",
          userId: garde.session.userId,
          metadata: {
            cle: CLE_CONTACTS_DON,
            reine: contacts.reine.telephone,
            afrika: contacts.afrika.telephone,
            affiche: afficheUrlBrute ?? "(inchangée)",
          } as never,
        },
      });
    } catch {
      // Audit best-effort.
    }

    const afficheFinale = await lireAfficheDonation();
    return NextResponse.json({
      contacts,
      afficheDonationUrl: afficheFinale,
    });
  } catch (error) {
    console.error("[admin/api/parametres] PATCH error:", error);
    return NextResponse.json(
      { error: "Erreur lors de l'enregistrement des paramètres" },
      { status: 500 }
    );
  }
}

/**
 * ⭐ V4.73 — DELETE : RETIRER L'IMAGE (fonctionnalité demandée). La clé
 * « affiche_donation » est supprimée → /contribuer et le mobile retombent
 * immédiatement sur l'affiche officielle du dépôt. Les contacts sont
 * conservés ; l'image GitHub n'est pas effacée (réutilisable).
 */
export async function DELETE(request: NextRequest) {
  const garde = exigerSession(request, ROLES_ADMIN_PARAMETRES);
  if ("reponse" in garde) return garde.reponse;
  try {
    await retirerAfficheDonation();

    try {
      await db.auditLog.create({
        data: {
          action: "PARAMETRES_AFFICHE_DONATION_RETRAIT",
          userId: garde.session.userId,
          metadata: { cle: CLE_AFFICHE_DONATION, repli: AFFICHE_DONATION_DEFAUT } as never,
        },
      });
    } catch {
      // Audit best-effort.
    }

    const contacts = await lireContactsDon();
    return NextResponse.json({
      contacts,
      afficheDonationUrl: AFFICHE_DONATION_DEFAUT,
    });
  } catch (error) {
    console.error("[admin/api/parametres] DELETE error:", error);
    return NextResponse.json(
      { error: "Erreur lors du retrait de l'affiche" },
      { status: 500 }
    );
  }
}
