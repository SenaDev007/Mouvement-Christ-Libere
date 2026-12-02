import { NextRequest, NextResponse, after } from "next/server";
import { db } from "@/lib/db";
import { ensureStaffSpaces } from "@/lib/ensure-schema";
import { exigerSession } from "@/lib/staff-space/session";
import { ANNONCE_CATEGORIES_VALEURS } from "@/lib/staff-space/constants";
import { PUBLICATION_TYPE_VALEURS } from "@/lib/staff-space/constants";
import { relayerAnnonceMinistere, notifierPublicationAnnonce } from "@/lib/staff-space/annonce-relay";
import { publierAnnoncesEchues } from "@/lib/staff-space/annonces";
import { sanitiserHtmlRiche, texteBrute } from "@/lib/staff-space/texte-riche";
import {
  uploadToGithub,
  isGithubStorageConfigured,
} from "@/lib/github-storage";

/**
 * ⭐ V3.89 — Handlers PARTAGÉS des annonces du ministère.
 *
 * La V3.66 avait créé le registre des annonces pour le SEUL secrétariat
 * (rôles SECRETARY / SUPER_ADMIN). Directive du pasteur : « même depuis le
 * back-office, que les super admins soient aussi capables de créer des
 * annonces exactement comme le secrétaire le fait depuis l'interface
 * secrétariat ».
 *
 * Toute la logique (liste, création, mise à jour, suppression, relais
 * Yeshua Connect, programmation publishAt) vit ICI, UNE SEULE FOIS :
 *   · /secretariat/api/annonces        → ROLES_SECRETARIAT ;
 *   · /admin/api/annonces (V3.89)      → super admins du back-office.
 * Les deux interfaces partagent le MÊME composant
 * (src/components/staff-space/annonces-view.tsx) et la MÊME table
 * MinistryAnnouncement — une annonce créée au back-office apparaît
 * immédiatement dans le registre du secrétariat (et réciproquement).
 */

/** Étiquette d'audit selon l'espace appelant (traçabilité). */
function prefixeAudit(roles: readonly string[]): string {
  return roles.includes("SECRETARY") ? "[secretariat/api/annonces]" : "[admin/api/annonces]";
}

// ─────────────────────────────────────────────────────────────────────
// GET — liste (filtres catégorie / statut, pagination)
// ─────────────────────────────────────────────────────────────────────
export async function handlerListerAnnonces(
  request: NextRequest,
  rolesAutorises: readonly string[]
): Promise<NextResponse> {
  const garde = exigerSession(request, rolesAutorises);
  if ("reponse" in garde) return garde.reponse;

  try {
    await ensureStaffSpaces();

    // ⭐ V3.67 — publications planifiées arrivées à échéance.
    await publierAnnoncesEchues();

    const url = new URL(request.url);
    const categorie = url.searchParams.get("categorie") || "";
    const type = url.searchParams.get("type") || ""; // annonce | actualite
    const statut = url.searchParams.get("statut") || ""; // publiee | brouillon | planifiee
    const limit = Math.min(parseInt(url.searchParams.get("limit") || "100"), 200);
    const offset = parseInt(url.searchParams.get("offset") || "0");

    const where: Record<string, unknown> = {};
    if (categorie && ANNONCE_CATEGORIES_VALEURS.includes(categorie)) {
      where.category = categorie;
    }
    // ⭐ V4.53 — onglet du registre : Annonces / Actualités.
    if (type && PUBLICATION_TYPE_VALEURS.includes(type)) {
      where.type = type;
    }
    if (statut === "publiee") where.isPublished = true;
    if (statut === "brouillon") where.isPublished = false;
    if (statut === "planifiee") {
      where.isPublished = false;
      where.publishAt = { not: null };
    }

    const [items, total] = await Promise.all([
      db.ministryAnnouncement.findMany({
        where,
        orderBy: [{ publishedAt: "desc" }, { createdAt: "desc" }],
        take: limit,
        skip: offset,
      }),
      db.ministryAnnouncement.count({ where }),
    ]);

    return NextResponse.json({ items, total });
  } catch (error) {
    console.error(`${prefixeAudit(rolesAutorises)} GET error:`, error);
    return NextResponse.json(
      { error: "Erreur lors de la récupération des annonces" },
      { status: 500 }
    );
  }
}

// ─────────────────────────────────────────────────────────────────────
// POST — création
// ─────────────────────────────────────────────────────────────────────
export async function handlerCreerAnnonce(
  request: NextRequest,
  rolesAutorises: readonly string[]
): Promise<NextResponse> {
  const garde = exigerSession(request, rolesAutorises);
  if ("reponse" in garde) return garde.reponse;
  const { userId } = garde.session;

  try {
    await ensureStaffSpaces();

    const body = await request.json();
    const {
      title,
      content,
      category,
      type,
      lead,
      imageUrl,
      videoUrl,
      authorName,
      isFeatured,
      isPublished,
      publishAt,
      relayYeshua,
    } = body as {
      title?: string;
      content?: string;
      category?: string;
      type?: string;
      lead?: string;
      imageUrl?: string;
      videoUrl?: string;
      authorName?: string;
      isFeatured?: boolean;
      isPublished?: boolean;
      publishAt?: string;
      relayYeshua?: boolean;
    };

    if (!title?.trim() || !texteBrute(String(content || "")).trim()) {
      return NextResponse.json(
        { error: "Titre et contenu sont requis" },
        { status: 400 }
      );
    }
    // ⭐ V4.61 — contenu riche : le HTML est SANITISÉ serveur (whitelist
    // stricte de balises de mise en forme, aucun attribut) — le rendu
    // public re-sanitise en profondeur (défense en profondeur).
    const contenuPropre = sanitiserHtmlRiche(String(content));

    const categorie =
      category && ANNONCE_CATEGORIES_VALEURS.includes(category) ? category : "generale";

    // ⭐ V4.53 — type de publication (Annonce | Actualité), champs média.
    const typePublication =
      type && PUBLICATION_TYPE_VALEURS.includes(type) ? type : "annonce";

    // ⭐ V3.67 — publication planifiée : publishAt dans le futur → brouillon
    // PROGRAMMÉ (bascule automatique à l'échéance) ; publishAt passé ou
    // absent → publication immédiate.
    let datePlanifiee: Date | null = null;
    if (publishAt && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(publishAt)) {
      const d = new Date(publishAt);
      if (!Number.isNaN(d.getTime())) datePlanifiee = d;
    }
    const planifiee =
      datePlanifiee !== null && datePlanifiee.getTime() > Date.now();
    const publier = planifiee ? false : isPublished !== false;

    const annonce = await db.ministryAnnouncement.create({
      data: {
        title: title.trim().substring(0, 200),
        content: contenuPropre,
        category: categorie,
        type: typePublication,
        // ⭐ V4.53 — chapeau, image de couverture, vidéo, auteur affiché :
        // champ libre limité (les URL viennent du stockage GitHub).
        lead: typeof lead === "string" && lead.trim() ? lead.trim().substring(0, 300) : null,
        imageUrl: typeof imageUrl === "string" && imageUrl.trim() ? imageUrl.trim().substring(0, 600) : null,
        videoUrl: typeof videoUrl === "string" && videoUrl.trim() ? videoUrl.trim().substring(0, 600) : null,
        authorName: typeof authorName === "string" && authorName.trim() ? authorName.trim().substring(0, 80) : null,
        isFeatured: isFeatured === true,
        isPublished: publier,
        publishedAt: publier ? new Date() : null,
        publishAt: planifiee ? datePlanifiee : null,
        authorId: userId,
      },
    });

    // Journal d'audit (source = espace appelant).
    try {
      await db.auditLog.create({
        data: {
          action: "ANNONCE_CREATE",
          userId,
          targetId: annonce.id,
          metadata: {
            titre: annonce.title,
            categorie,
            type: typePublication,
            publiee: publier,
            planifieePour: planifiee ? datePlanifiee?.toISOString() : null,
            source: rolesAutorises.includes("SECRETARY") ? "secretariat" : "back-office",
          },
        },
      });
    } catch (e) {
      console.warn(`${prefixeAudit(rolesAutorises)} AuditLog impossible :`, e);
    }

    // Relais Yeshua Connect (best-effort, après la réponse).
    if (publier && relayYeshua) {
      const payload = {
        titre: annonce.title,
        contenu: annonce.content,
        categorie: annonce.category,
      };
      after(async () => {
        const resultat = await relayerAnnonceMinistere(payload);
        if (resultat.ok) {
          await db.ministryAnnouncement
            .update({
              where: { id: annonce.id },
              data: { relayedToYeshua: true, relayedAt: new Date() },
            })
            .catch(() => {});
        }
      });
    }

    // ⭐ V3.120 — Publication immédiate → NOTIFICATION PUSH mobile pour
    // tous les membres abonnés (que l'annonce soit relayée dans Yeshua
    // Connect ou non — directive du pasteur). Les annonces programmées
    // (publishAt) sont notifiées par publierAnnoncesEchues à leur bascule.
    if (publier) {
      after(async () => {
        await notifierPublicationAnnonce({
          titre: annonce.title,
          contenu: annonce.content,
          categorie: annonce.category,
          // ⭐ V4.55 — le libellé du push distingue annonce/actualité.
          type: annonce.type,
        });
      });
    }

    return NextResponse.json({ item: annonce }, { status: 201 });
  } catch (error) {
    console.error(`${prefixeAudit(rolesAutorises)} POST error:`, error);
    return NextResponse.json(
      { error: "Erreur lors de la création de l'annonce" },
      { status: 500 }
    );
  }
}

// ─────────────────────────────────────────────────────────────────────
// PATCH — mise à jour / (dé)publication / planification / relais
// ─────────────────────────────────────────────────────────────────────
export async function handlerModifierAnnonce(
  request: NextRequest,
  rolesAutorises: readonly string[],
  id: string
): Promise<NextResponse> {
  const garde = exigerSession(request, rolesAutorises);
  if ("reponse" in garde) return garde.reponse;
  const { userId } = garde.session;

  try {
    await ensureStaffSpaces();

    const body = await request.json();
    const {
      title,
      content,
      category,
      type,
      lead,
      imageUrl,
      videoUrl,
      authorName,
      isFeatured,
      isPublished,
      publishAt,
      relayYeshua,
    } = body as {
      title?: string;
      content?: string;
      category?: string;
      type?: string;
      lead?: string | null;
      imageUrl?: string | null;
      videoUrl?: string | null;
      authorName?: string | null;
      isFeatured?: boolean;
      isPublished?: boolean;
      publishAt?: string | null;
      relayYeshua?: boolean;
    };

    const annonce = await db.ministryAnnouncement.findUnique({ where: { id } });
    if (!annonce) {
      return NextResponse.json({ error: "Annonce introuvable" }, { status: 404 });
    }

    const data: Record<string, unknown> = {};
    if (title?.trim()) data.title = title.trim().substring(0, 200);
    // ⭐ V4.61 — contenu riche sanitisé serveur (même traitement qu'en POST).
    if (texteBrute(String(content || "")).trim())
      data.content = sanitiserHtmlRiche(String(content));
    if (category && ANNONCE_CATEGORIES_VALEURS.includes(category)) {
      data.category = category;
    }
    // ⭐ V4.53 — champs média de la publication (réécriture complète quand
    // présents dans le corps, y compris pour REMETTRE à null — retirer une
    // vidéo par exemple).
    if (type && PUBLICATION_TYPE_VALEURS.includes(type)) data.type = type;
    if (lead !== undefined) {
      data.lead = typeof lead === "string" && lead.trim() ? lead.trim().substring(0, 300) : null;
    }
    if (imageUrl !== undefined) {
      data.imageUrl =
        typeof imageUrl === "string" && imageUrl.trim() ? imageUrl.trim().substring(0, 600) : null;
    }
    if (videoUrl !== undefined) {
      data.videoUrl =
        typeof videoUrl === "string" && videoUrl.trim() ? videoUrl.trim().substring(0, 600) : null;
    }
    if (authorName !== undefined) {
      data.authorName =
        typeof authorName === "string" && authorName.trim()
          ? authorName.trim().substring(0, 80)
          : null;
    }
    if (typeof isFeatured === "boolean") data.isFeatured = isFeatured;

    // ⭐ V3.67 — planification : publishAt futur → brouillon programmé.
    // Une publication MANUELLE (isPublished=true) annule la planification.
    if (publishAt !== undefined) {
      if (publishAt === null || publishAt === "") {
        data.publishAt = null;
      } else if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(publishAt)) {
        const d = new Date(publishAt);
        if (!Number.isNaN(d.getTime())) {
          if (d.getTime() > Date.now()) {
            data.publishAt = d;
            data.isPublished = false;
            data.publishedAt = null;
          } else {
            // Heure déjà passée → publication immédiate.
            data.publishAt = d;
            data.isPublished = true;
            data.publishedAt = new Date();
          }
        }
      }
    }
    if (typeof isPublished === "boolean") {
      data.isPublished = isPublished;
      data.publishedAt = isPublished ? new Date() : null;
      // Publication manuelle → la planification est retirée.
      if (isPublished) data.publishAt = null;
    }

    const modifiee = await db.ministryAnnouncement.update({
      where: { id },
      data: data as never,
    });

    try {
      await db.auditLog.create({
        data: {
          action: "ANNONCE_UPDATE",
          userId,
          targetId: id,
          metadata: { titre: modifiee.title, publiee: modifiee.isPublished },
        },
      });
    } catch (e) {
      console.warn(`${prefixeAudit(rolesAutorises)} AuditLog impossible :`, e);
    }

    if (relayYeshua && modifiee.isPublished) {
      const payload = {
        titre: modifiee.title,
        contenu: modifiee.content,
        categorie: modifiee.category,
      };
      after(async () => {
        const resultat = await relayerAnnonceMinistere(payload);
        if (resultat.ok) {
          await db.ministryAnnouncement
            .update({
              where: { id },
              data: { relayedToYeshua: true, relayedAt: new Date() },
            })
            .catch(() => {});
        }
      });
    }

    // ⭐ V3.120 — Passage de brouillon à PUBLIÉ (publication manuelle ou
    // planification arrivée à échéance via publishAt passé) → NOTIFICATION
    // PUSH mobile. Une annonce DÉJÀ publiée que l'on modifie ou re-relaye
    // ne renotifie pas (pas de spam).
    if (!annonce.isPublished && modifiee.isPublished) {
      after(async () => {
        await notifierPublicationAnnonce({
          titre: modifiee.title,
          contenu: modifiee.content,
          categorie: modifiee.category,
          // ⭐ V4.55 — le libellé du push distingue annonce/actualité.
          type: modifiee.type,
        });
      });
    }

    return NextResponse.json({ item: modifiee });
  } catch (error) {
    console.error(`${prefixeAudit(rolesAutorises)} PATCH error:`, error);
    return NextResponse.json(
      { error: "Erreur lors de la mise à jour de l'annonce" },
      { status: 500 }
    );
  }
}

// ─────────────────────────────────────────────────────────────────────
// DELETE — suppression
// ─────────────────────────────────────────────────────────────────────
export async function handlerSupprimerAnnonce(
  request: NextRequest,
  rolesAutorises: readonly string[],
  id: string
): Promise<NextResponse> {
  const garde = exigerSession(request, rolesAutorises);
  if ("reponse" in garde) return garde.reponse;
  const { userId } = garde.session;

  try {
    await ensureStaffSpaces();

    const annonce = await db.ministryAnnouncement.findUnique({ where: { id } });
    if (!annonce) {
      return NextResponse.json({ error: "Annonce introuvable" }, { status: 404 });
    }

    await db.ministryAnnouncement.delete({ where: { id } });

    try {
      await db.auditLog.create({
        data: {
          action: "ANNONCE_DELETE",
          userId,
          targetId: id,
          metadata: { titre: annonce.title, categorie: annonce.category },
        },
      });
    } catch (e) {
      console.warn(`${prefixeAudit(rolesAutorises)} AuditLog impossible :`, e);
    }

    return NextResponse.json({ success: true });
  } catch (error) {
    console.error(`${prefixeAudit(rolesAutorises)} DELETE error:`, error);
    return NextResponse.json(
      { error: "Erreur lors de la suppression de l'annonce" },
      { status: 500 }
    );
  }
}

// ─────────────────────────────────────────────────────────────────────
// ⭐ V4.53 — UPLOAD MÉDIA (image de couverture / vidéo) → STOCKAGE GITHUB
//
// Le back-office fonctionne comme une rédaction : chaque publication peut
// porter une IMAGE DE COUVERTURE et un FICHIER VIDÉO (annonce vidéo)
// uploadés depuis l'éditeur. Le fichier part en multipart/form-data vers
// CETTE route (même pattern que l'enregistrement des directs V4.52) et
// rejoint le stockage GitHub du ministère — Contents API (≤ 50 Mo en
// pratique, raw.githubusercontent.com) ou GitHub Releases (> 50 Mo, jusqu'à
// 2 Go par fichier).
//
// Rien n'est écrit en base ici : la route renvoie l'URL, c'est l'éditeur
// qui l'enregistre avec la publication (PATCH/POST). Suppression du
// fichier du stockage possible via admin/api/storage/delete.
// ─────────────────────────────────────────────────────────────────────

/** Limites : image 15 Mo (couverture) — vidéo 200 Mo (mémoire d'assemblage
 * du serveur ; le fichier final part en GitHub Releases, plafond 2 Go). */
const TAILLE_MAX_IMAGE = 15 * 1024 * 1024;
const TAILLE_MAX_VIDEO = 200 * 1024 * 1024;

const EXTENSIONS_IMAGE = new Set(["jpg", "jpeg", "png", "webp", "gif"]);
const EXTENSIONS_VIDEO = new Set(["mp4", "webm", "mov", "m4v", "mkv", "avi"]);

export async function handlerUploadMediaAnnonce(
  request: NextRequest,
  rolesAutorises: readonly string[]
): Promise<NextResponse> {
  const garde = exigerSession(request, rolesAutorises);
  if ("reponse" in garde) return garde.reponse;

  try {
    await ensureStaffSpaces();

    const form = await request.formData().catch(() => null);
    if (!form) {
      return NextResponse.json(
        { error: "multipart/form-data requis" },
        { status: 400 }
      );
    }

    const kind = String(form.get("kind") || "").toLowerCase(); // image | video
    const fichier = form.get("file");

    if (kind !== "image" && kind !== "video") {
      return NextResponse.json(
        { error: "kind doit valoir « image » ou « video »" },
        { status: 400 }
      );
    }
    if (!(fichier instanceof File)) {
      return NextResponse.json(
        { error: "Fichier manquant" },
        { status: 400 }
      );
    }
    if (!isGithubStorageConfigured()) {
      return NextResponse.json(
        {
          error:
            "Le stockage GitHub n'est pas configuré sur le serveur (GITHUB_STORAGE_TOKEN).",
        },
        { status: 503 }
      );
    }

    // Extension dérivée du nom d'origine (repli par type) — whitelist stricte.
    const extBrute = (fichier.name.split(".").pop() || "")
      .toLowerCase()
      .replace(/[^a-z0-9]/g, "")
      .slice(0, 5);
    const ext = kind === "image"
      ? (EXTENSIONS_IMAGE.has(extBrute) ? extBrute : "jpg")
      : (EXTENSIONS_VIDEO.has(extBrute) ? extBrute : "mp4");

    const buffer = Buffer.from(await fichier.arrayBuffer());
    if (buffer.length === 0) {
      return NextResponse.json({ error: "Fichier vide." }, { status: 400 });
    }
    if (kind === "image" && buffer.length > TAILLE_MAX_IMAGE) {
      return NextResponse.json(
        { error: "Image trop volumineuse — 15 Mo maximum pour la couverture." },
        { status: 413 }
      );
    }
    if (kind === "video" && buffer.length > TAILLE_MAX_VIDEO) {
      return NextResponse.json(
        { error: "Vidéo trop volumineuse — 200 Mo maximum (limite du stockage du site)." },
        { status: 413 }
      );
    }

    const nomFichier = `publication-${kind === "image" ? "cover" : "video"}-${Date.now()}.${ext}`;
    const resultat = await uploadToGithub(
      buffer,
      kind === "image" ? "images" : "videos",
      "annonces",
      nomFichier
    );

    try {
      await db.auditLog.create({
        data: {
          action: "ANNONCE_MEDIA_UPLOAD",
          userId: garde.session.userId,
          metadata: {
            kind,
            taille: buffer.length,
            storage: resultat.storage,
            source: rolesAutorises.includes("SECRETARY") ? "secretariat" : "back-office",
          } as never,
        },
      });
    } catch {
      // Audit best-effort — ne bloque jamais l'upload.
    }

    return NextResponse.json({
      url: resultat.url,
      size: resultat.size,
      storage: resultat.storage,
      kind,
    });
  } catch (error) {
    console.error(`${prefixeAudit(rolesAutorises)} UPLOAD error:`, error);
    const message =
      error instanceof Error ? error.message : "Erreur d'envoi vers le stockage GitHub";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
