/**
 * GET /api/books/[id]/file — lecture et téléchargement du PDF d'un ouvrage
 * via un PROXY SERVEUR (⭐ V4.65).
 *
 * ============================================================================
 * POURQUOI CE PROXY EST INDISPENSABLE
 * ============================================================================
 * Les PDF de la bibliothèque sont stockés sur raw.githubusercontent.com,
 * qui les sert avec deux en-têtes bloquants (constatés en production, curl -I) :
 *   · x-frame-options: deny       → le navigateur REFUSE d'afficher le PDF
 *     dans l'iframe du lecteur intégré de /bibliotheque/[id] (cadre vide) ;
 *   · content-type: application/octet-stream (+ nosniff)
 *     → le navigateur ne peut pas l'afficher : il TÉLÉCHARGE le fichier
 *     sous son nom technique de stockage (pdf-1796209636821-7ppt1w.pdf),
 *     d'où les « noms bizarres » constatés par les lecteurs.
 *
 * Le proxy retransmet le fichier au navigateur avec les bons en-têtes :
 *   · Content-Type: application/pdf
 *   · Content-Disposition: inline  (lecture intégrée, sans ?dl)
 *   · Content-Disposition: attachment; filename="Titre du livre.pdf"
 *     (téléchargement PROPRE avec ?dl=1)
 *   · incrément du compteur downloadCount quand ?dl=1 — c'est la première
 *     fois que les statistiques de téléchargement bougent (web ET mobile,
 *     l'app Yeshua Connect passant elle aussi par cette route).
 * ============================================================================
 *
 * Usage :
 *   · /api/books/<id>/file          → lecture en ligne (inline)
 *   · /api/books/<id>/file?dl=1     → téléchargement nommé + compteur +1
 */

import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 30;

/** Nom de fichier lisible et sûr, dérivé du titre de l'ouvrage.
 * Interdits Windows (\/:*?"<>|), caractères de contrôle, espaces multiples ;
 * 80 caractères max ; repli « livre.pdf ». Les accents sont conservés pour
 * la variante UTF-8 (filename*) et retirés pour la variante ASCII (filename). */
function nomFichierPdf(titre: string): string {
  const base =
    titre
      .normalize("NFC")
      .replace(/[\u0000-\u001f\u007f\\/:*?"<>|]/g, "")
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, 80)
      .trim() || "livre";
  return `${base}.pdf`;
}

/** Variante ASCII (sans accents) pour l'attribut filename historique. */
function nomFichierAscii(nom: string): string {
  const sansAccents = nom.normalize("NFD").replace(/[\u0300-\u036f]/g, "");
  const ascii = sansAccents.replace(/[^\x20-\x21\x23-\x5B\x5D-\x7E]/g, "_");
  return ascii || "livre.pdf";
}

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params;
  const telechargement = request.nextUrl.searchParams.get("dl") === "1";

  // ── ① Ouvrage publié ? ──────────────────────────────────────────────
  const livre = await db.book.findUnique({ where: { id } }).catch(() => null);
  if (!livre || !livre.isPublished) {
    return NextResponse.json({ error: "Ouvrage introuvable" }, { status: 404 });
  }
  if (!livre.fileUrl) {
    return NextResponse.json(
      { error: "Aucun fichier disponible pour cet ouvrage" },
      { status: 404 }
    );
  }

  // ── ② Téléchargement autorisé ? (la lecture en ligne reste possible) ──
  if (telechargement && livre.isDownloadable === false) {
    return NextResponse.json(
      { error: "Cet ouvrage est réservé à la lecture en ligne" },
      { status: 403 }
    );
  }

  // ── ③ Récupération du PDF côté serveur (les en-têtes anti-iframe de
  // GitHub ne s'appliquent qu'aux navigateurs — un fetch serveur passe). ──
  let amont: Response;
  try {
    amont = await fetch(livre.fileUrl, { redirect: "follow" });
  } catch {
    return NextResponse.json(
      { error: "Fichier momentanément indisponible" },
      { status: 502 }
    );
  }
  if (!amont.ok || !amont.body) {
    return NextResponse.json(
      { error: "Fichier momentanément indisponible" },
      { status: 502 }
    );
  }

  // ── ④ Compteur de téléchargements : incrémenté SEULEMENT pour une
  // demande explicite de téléchargement (?dl=1) — la lecture en ligne ne
  // compte pas. L'échec du compteur ne bloque jamais le téléchargement. ──
  if (telechargement) {
    try {
      await db.book.update({
        where: { id: livre.id },
        data: { downloadCount: { increment: 1 } },
      });
    } catch (err) {
      console.error("[api/books/file] Échec incrément downloadCount :", err);
    }
  }

  // ── ⑤ Retransmission avec les en-têtes professionnels ──────────────
  const nom = nomFichierPdf(livre.title);
  const ascii = nomFichierAscii(nom);
  const disposition = telechargement ? "attachment" : "inline";

  const entetes = new Headers();
  entetes.set("Content-Type", "application/pdf");
  entetes.set(
    "Content-Disposition",
    `${disposition}; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(nom)}`
  );
  entetes.set("Cache-Control", "no-store");
  const longueur = amont.headers.get("content-length");
  if (longueur) entetes.set("Content-Length", longueur);

  return new NextResponse(amont.body, { status: 200, headers: entetes });
}
