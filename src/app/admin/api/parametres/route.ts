import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { ensureStaffSpaces } from "@/lib/ensure-schema";
import { exigerSession } from "@/lib/staff-space/session";
import {
  CLE_CONTACTS_DON,
  lireContactsDon,
  enregistrerContactsDon,
  lireAfficheDonation,
  enregistrerAfficheDonation,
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
 *   GET   /admin/api/parametres     → { contacts: ContactsDon }
 *   PATCH /admin/api/parametres     → { contacts: ContactsDon } (sauvegarde)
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

    // ⭐ V4.55 — deux réglages en un : les contacts ET l'affiche.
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

    const afficheUrlBrute = body?.afficheDonationUrl;
    if (
      typeof afficheUrlBrute !== "string" ||
      !afficheUrlBrute.trim().startsWith("/")
    ) {
      return NextResponse.json(
        {
          error:
            "Affiche invalide — uploadez d'abord la nouvelle affiche (URL interne attendue).",
        },
        { status: 400 }
      );
    }

    await enregistrerContactsDon(contacts);
    await enregistrerAfficheDonation(afficheUrlBrute);

    try {
      await db.auditLog.create({
        data: {
          action: "PARAMETRES_CONTACTS_DON",
          userId: garde.session.userId,
          metadata: {
            cle: CLE_CONTACTS_DON,
            reine: contacts.reine.telephone,
            afrika: contacts.afrika.telephone,
            affiche: afficheUrlBrute.trim(),
          } as never,
        },
      });
    } catch {
      // Audit best-effort.
    }

    return NextResponse.json({
      contacts,
      afficheDonationUrl: afficheUrlBrute.trim(),
    });
  } catch (error) {
    console.error("[admin/api/parametres] PATCH error:", error);
    return NextResponse.json(
      { error: "Erreur lors de l'enregistrement des paramètres" },
      { status: 500 }
    );
  }
}
