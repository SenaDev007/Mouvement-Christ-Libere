/**
 * ⭐ V3.66 — Relais des ANNONCES DU MINISTÈRE dans Yeshua Connect.
 * ============================================================================
 *
 * Directive : « la secrétaire sera chargée de faire les annonces… tout ce
 * qui est annonce par rapport au ministère en général ». Depuis l'espace
 * secrétariat, chaque annonce publiée peut être RELAYÉE dans le canal
 * d'annonces de la communauté (lives, événements, communiqués urgents).
 *
 * Même philosophie que le relais des lives V3.36 (live-announcement-relay) :
 *   - find-or-create du canal ANNOUNCEMENT + utilisateur système ;
 *   - message structuré signé « Annonces Christ Libère » ;
 *   - AUCUNE erreur ici ne fait échouer la publication dans le
 *     secrétariat (le registre du secrétariat reste la source de vérité).
 *
 * ⭐ V3.120 — La NOTIFICATION PUSH n'est plus ici : elle est envoyée à
 * CHAQUE publication d'une annonce (relais ou non) par
 * `notifierPublicationAnnonce` — cf. annonces-api.ts et annonces.ts.
 */

import { db } from "@/lib/db";
import { sendPushToUser } from "@/lib/push-notifications";
import { ANNONCE_CATEGORIES } from "@/lib/staff-space/constants";
import { texteBrute } from "@/lib/staff-space/texte-riche";

/** Utilisateur SYSTÈME qui signe les messages (find-or-create). */
const BOT_EMAIL = "annonces@system.christ-libere";
const BOT_NAME = "Annonces Christ Libère";

/** Libellés humains des catégories d'annonces (emoji d'en-tête). */
const ENTETES: Record<string, string> = {
  generale: "📢 ANNONCE — Christ Libère",
  live: "🔴 LIVE — Christ Libère",
  evenement: "📅 ÉVÉNEMENT — Christ Libère",
  urgence: "⚠️ COMMUNIQUÉ URGENT — Christ Libère",
};

export interface AnnonceMinistere {
  titre: string;
  contenu: string;
  categorie: string;
  /** ⭐ V4.55 — annonce ou actualité (le libellé du push s'adapte). */
  type?: string;
}

/** Message structuré publié dans le canal d'annonces. */
function formaterMessageAnnonceMinistere(a: AnnonceMinistere): string {
  const entete = ENTETES[a.categorie] || ENTETES.generale;
  const lignes: string[] = [entete, "", `Titre : ${a.titre}`];
  if (a.contenu?.trim()) {
    // ⭐ V4.61 — le contenu peut être du HTML riche : le canal Yeshua
    // Connect reçoit du TEXTE NET (balises retirées, puces conservées).
    lignes.push("", texteBrute(a.contenu).substring(0, 1500));
  }
  return lignes.join("\n");
}

/** Find-or-create du canal d'annonces (même logique que V3.36). */
async function assurerCanalAnnonces(): Promise<{ id: string } | null> {
  const existants = await db.channel.findMany({
    where: { type: "ANNOUNCEMENT" },
    orderBy: [{ createdAt: "asc" }],
    select: { id: true, name: true },
  });
  if (existants.length > 0) {
    const nomme = existants.find((c) => /annonce/i.test(c.name || ""));
    return nomme ?? existants[0];
  }

  let communaute = await db.community.findFirst({
    orderBy: { createdAt: "asc" },
    select: { id: true },
  });
  if (!communaute) {
    communaute = await db.community.create({
      data: { name: "Christ Libère", isPublic: true },
      select: { id: true },
    });
  }

  try {
    return await db.channel.create({
      data: {
        communityId: communaute.id,
        name: "Annonces",
        description:
          "Annonces officielles du Mouvement Christ Libère : lives programmés, " +
          "événements et informations importantes. Canal de diffusion — la " +
          "secrétariat du ministère y publie.",
        type: "ANNOUNCEMENT",
        order: 10,
      },
      select: { id: true },
    });
  } catch {
    return db.channel.findFirst({
      where: { type: "ANNOUNCEMENT" },
      orderBy: { createdAt: "asc" },
      select: { id: true },
    });
  }
}

/** Find-or-create de l'utilisateur système (même logique que V3.36). */
async function assurerUtilisateurSysteme(): Promise<{ id: string } | null> {
  const existant = await db.user.findUnique({
    where: { email: BOT_EMAIL },
    select: { id: true },
  });
  if (existant) return existant;
  try {
    return await db.user.create({
      data: {
        email: BOT_EMAIL,
        name: BOT_NAME,
        role: "MEMBER",
        isVerified: true,
        acceptedTerms: new Date(),
        notifMessages: false,
        notifAnnouncements: false,
        notifCommunity: false,
        notifLive: false,
      },
      select: { id: true },
    });
  } catch {
    return db.user.findUnique({ where: { email: BOT_EMAIL }, select: { id: true } });
  }
}

/** Push best-effort aux membres abonnés aux annonces. */
async function notifierMembres(titre: string, corps: string): Promise<void> {
  try {
    const membres = await db.user.findMany({
      where: { pushEnabled: true, notifAnnouncements: true },
      select: { id: true },
      take: 500,
    });
    await Promise.all(
      membres.map((m) =>
        sendPushToUser(m.id, {
          title: titre,
          body: corps,
          data: { type: "annonce_ministere" },
          // ⭐ V4.55 — canal Android « annonces_ministere » : importance
          // MAX avec sonnerie (créé par l'app mobile) — la notification
          // SONNE même quand l'application est fermée (directive du
          // pasteur : « une push notification avec une sonnerie »).
          androidChannelId: "annonces_ministere",
        }),
      ),
    );
  } catch (e) {
    console.warn(
      "[annonce-ministere] Push membres impossible :",
      e instanceof Error ? e.message : e,
    );
  }
}

/**
 * ⭐ V3.120 — NOTIFICATION PUSH de publication d'une annonce du ministère.
 *
 * Directive du pasteur (2026-11-21) : « quand des annonces du ministère
 * sont publiées, les utilisateurs doivent recevoir une notification sur
 * leur mobile » — que l'annonce soit relayée dans Yeshua Connect ou non.
 *
 * Appelée à CHAQUE publication :
 *   · création publiée immédiatement (annonces-api.ts — POST) ;
 *   · (dé)publication manuelle d'un brouillon (annonces-api.ts — PATCH) ;
 *   · bascule automatique d'une annonce PROGRAMMÉE arrivée à échéance
 *     (annonces.ts — publierAnnoncesEchues).
 *
 * BEST-EFFORT intégral : n'échoue JAMAIS vers l'appelant.
 */
export async function notifierPublicationAnnonce(
  annonce: AnnonceMinistere
): Promise<void> {
  // ⭐ V4.55 — annonces ET actualités (même flux rédaction V4.53) : le
  // libellé du push s'adapte au type de publication.
  const estActualite = annonce.type === "actualite";
  const categorieLibelle = estActualite
    ? "Actualité"
    : (ANNONCE_CATEGORIES as Record<string, { libelle: string }>)[
        annonce.categorie
      ]?.libelle || "Annonce";
  await notifierMembres(
    `${estActualite ? "📰" : "📢"} ${categorieLibelle} : ${annonce.titre}`.substring(
      0,
      100
    ),
    // ⭐ V4.61 — contenu riche : le push reçoit du texte net (sans balises).
    texteBrute(annonce.contenu).substring(0, 140),
  );
}

/**
 * Publie une annonce du ministère dans le canal d'annonces Yeshua Connect.
 * BEST-EFFORT intégral : n'JETTE JAMAIS.
 */
export async function relayerAnnonceMinistere(
  annonce: AnnonceMinistere
): Promise<{ ok: boolean }> {
  try {
    const canal = await assurerCanalAnnonces();
    const bot = await assurerUtilisateurSysteme();
    if (!canal || !bot) {
      console.error("[annonce-ministere] Canal ou bot introuvable — relais ignoré");
      return { ok: false };
    }

    await db.message.create({
      data: {
        channelId: canal.id,
        userId: bot.id,
        content: formaterMessageAnnonceMinistere(annonce),
        type: "TEXT",
      },
    });

    await db.channel
      .update({ where: { id: canal.id }, data: { lastMessageAt: new Date() } })
      .catch(() => {});

    console.log(`[annonce-ministere] « ${annonce.titre} » relayée dans le canal ${canal.id}`);
    return { ok: true };
  } catch (e) {
    console.error(
      "[annonce-ministere] Échec du relais (l'annonce reste publiée dans le secrétariat) :",
      e instanceof Error ? e.message : e,
    );
    return { ok: false };
  }
}
