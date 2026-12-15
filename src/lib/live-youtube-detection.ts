/**
 * ⭐ V4.59 — DÉTECTION AUTOMATIQUE DES LIVES LANCÉS DEPUIS YOUTUBE.
 * ============================================================================
 *
 * Demande du pasteur : « même si on ne programme pas le live depuis le
 * back-office et que le live est lancé du côté de YouTube — vu que la clé
 * du stream est déjà paramétrée dans le back-office — il faut qu'il y ait
 * des push notifications au niveau du web comme au niveau de l'application
 * mobile pour que les utilisateurs sachent qu'un live est en cours. Et
 * lorsqu'on clique "accéder et suivre le live", la personne doit suivre le
 * live sans aller forcément sur YouTube. Et dès lors que le live termine
 * du côté de YouTube, le même processus d'enregistrement se fait : le lien
 * est récupéré et enregistré dans le back-office pour que la vidéo soit
 * lisible depuis le site public comme depuis l'application mobile. »
 *
 * CE QUE FAIT CE MOTEUR (une « passe », ~2-10 s, idempotente) :
 *
 *   ① DÉTECTION — interroger YouTube : quels broadcasts sont EN DIRECT
 *      maintenant ? Deux sources, par ordre de préférence :
 *        a) OAuth par compte (liveBroadcasts.list mine:true — 1 unité
 *           d'API/appel, comptes YoutubeAccount actifs + repli env) ;
 *        b) repli API key (search.list eventType=live — 100 unités,
 *           throttlé ≥ 15 min pour ne pas griller le quota).
 *   ② ADOPTION / CRÉATION — pour chaque broadcast en direct :
 *        - un LiveStream SCHEDULED du même serviteur dans la fenêtre ±3 h
 *          → ADOPTÉ : statut LIVE, startedAt réel, youtubeUrl, miniature ;
 *        - aucune ligne (ou ligne terminée depuis > 30 min) → NOUVELLE
 *          ligne LiveStream {status: LIVE, autoSource: "YOUTUBE"} ;
 *        - transition → PUSH MOBILE (FCM, canal « directs_ministere »,
 *          l'app ouvre la page du live au tap) + PUSH WEB (VAPID).
 *          Les utilisateurs qui n'ont PAS programmé le live dans le
 *          back-office sont prévenus exactement comme un live programmé.
 *   ③ FIN DE DIRECT — chaque ligne autoSource=YOUTUBE encore LIVE dont le
 *      broadcast n'est plus en direct → ENDED + endedAt, puis capture du
 *      replay : la VOD YouTube garde le MÊME videoId →
 *      appliquerUrlReplaySurLiveEtVideo crée l'entrée Vidéo (Replay) —
 *      lisible sur le site public ET dans l'app mobile (module Vidéos).
 *      Si YouTube n'a pas encore fini de traiter la VOD, la récupération
 *      différée existante (live-replay-recovery.ts) termine le travail.
 *
 * COLONNES RUNTIME (même approche que youtubeIngestUrl / youtubeRecovery*
 * : ALTER TABLE IF NOT EXISTS, AUCUNE modification du modèle Prisma, zéro
 * risque pour les requêtes existantes qui sélectionnent toutes les
 * colonnes) :
 *   - LiveStream."autoSource"         : "YOUTUBE" pour un live détecté ;
 *   - LiveStream."youtubeBroadcastId" : videoId du broadcast (idempotence).
 *
 * DÉCLENCHÉ PAR — ⭐ V4.60 : UNIQUEMENT le mercredi, fenêtre du direct :
 *   - cron vercel.json « detect-live-youtube » toutes les 4 minutes,
 *     du mercredi 21h00 GMT au jeudi 04h00 GMT (direct du mercredi
 *     22h GMT + fin de direct + capture du replay) ;
 *   - AUCUN autre déclencheur : fini le cron toutes les minutes et le
 *     déclenchement opportuniste des routes publiques (supprimés — ils
 *     gardaient la base Neon et le backend éveillés 24 h/24).
 *
 * VERROU HORAIRE DUR (défense en profondeur) : même si un planificateur
 * quelconque (Vercel, externe, appel manuel) touche la route hors
 * fenêtre, la passe retourne IMMÉDIATEMENT {horsFenetre: true} —
 * ZÉRO accès base, ZÉRO appel YouTube. Neon dort tout le reste de la
 * semaine. Fenêtre ajustable via LIVE_WATCH_DAY_UTC (défaut 3 =
 * mercredi), LIVE_WATCH_START_UTC (défaut 21) et LIVE_WATCH_END_UTC
 * (défaut 4, heure du lendemain).
 *
 * GARANTIES : best-effort intégral (aucune exception ne remonte aux
 * routes), idempotent (verrou globalThis par process + transition avec
 * garde de statut), throttle search.list API key en base (SiteSetting,
 * quota YouTube).
 */

import { db } from "@/lib/db";
import { annoncerLiveEnCours } from "@/lib/live-announcement-relay";
import { notifierUtilisateursWebLive } from "@/lib/web-push-live";

// ─────────────────────────────────────────────────────────────────────────
//  Constantes
// ─────────────────────────────────────────────────────────────────────────

const CLE_DERNIERE_RECHERCHE_API = "live_detection_search_derniere";

/** Minimum entre deux search.list API-key (100 unités d'API — quota). */
const INTERVALLE_RECHERCHE_API_MS = 15 * 60_000;

/** Fenêtre d'adoption d'un live programmé par un broadcast YouTube (±3 h). */
const FENETRE_ADOPTION_MS = 3 * 60 * 60 * 1000;

/** Une ligne ENDED avec le même videoId plus récente que ce délai → rouvrir. */
const DELAI_REOUVERTURE_MS = 30 * 60_000;

/** Une ligne créée il y a moins de 5 min n'est JAMAIS considérée terminée
 *  (le listing YouTube peut laguer quelques secondes après la création). */
const DELAI_GRACE_FIN_MS = 5 * 60_000;

let colonnesOk = false;
/** Verrou globalThis : une seule passe à la fois par instance serverless. */
const g = globalThis as unknown as { __liveDetectionEnVol?: Promise<ResumePasse> | null };

export interface ResumePasse {
  broadcastsActifs: number;
  livesCrees: string[];
  livesAdoptes: string[];
  livesTermines: string[];
  replaysCreees: string[];
  erreurs: string[];
  /** ⭐ V4.60 — true si la passe est sortie AVANT tout accès base/YouTube
   *  (hors fenêtre du mercredi 22h GMT). La veille ne travaille que dans
   *  la fenêtre : Neon et le backend dorment le reste de la semaine. */
  horsFenetre: boolean;
}

// ─────────────────────────────────────────────────────────────────────────
//  ⓪ VERROU HORAIRE — la veille ne vit QUE le soir du direct
// ─────────────────────────────────────────────────────────────────────────

/**
 * Fenêtre de veille (UTC/GMT) : du mercredi LIVE_WATCH_START_UTC h au
 * jeudi LIVE_WATCH_END_UTC h. Défaut : mercredi 21h00 → jeudi 04h00 —
 * le direct a lieu le mercredi à 22h GMT ; la fenêtre couvre le début
 * (même si YouTube/le serviteur démarre un peu tôt) et la fin (détection
 * de l'arrêt + capture du replay dans la foulée).
 *
 * Hors fenêtre → false : l'appelant retourne sans TOUCHER la base ni
 * YouTube. C'est le garant du sommeil de Neon le reste de la semaine.
 */
export function passeDansFenetre(now: Date = new Date()): boolean {
  const jour = Number(process.env.LIVE_WATCH_DAY_UTC ?? "3"); // 3 = mercredi
  const hDebut = Number(process.env.LIVE_WATCH_START_UTC ?? "21"); // 21h GMT
  const hFin = Number(process.env.LIVE_WATCH_END_UTC ?? "4"); // 04h GMT (jeudi)
  const jourActuel = now.getUTCDay();
  const heure = now.getUTCHours();
  if (jourActuel === jour) return heure >= hDebut; // mercredi à partir de 21h
  if (jourActuel === (jour + 1) % 7) return heure < hFin; // jeudi jusqu'à 04h
  return false; // tout le reste de la semaine : la fenêtre est fermée
}

// ─────────────────────────────────────────────────────────────────────────
//  Colonnes runtime + throttle
// ─────────────────────────────────────────────────────────────────────────

async function assurerColonnesDetection(): Promise<void> {
  if (colonnesOk) return;
  await db.$executeRawUnsafe(
    `ALTER TABLE "LiveStream" ADD COLUMN IF NOT EXISTS "autoSource" TEXT`,
  );
  await db.$executeRawUnsafe(
    `ALTER TABLE "LiveStream" ADD COLUMN IF NOT EXISTS "youtubeBroadcastId" TEXT`,
  );
  colonnesOk = true;
}

async function lireDerniereRechercheApi(): Promise<number> {
  try {
    const ligne = await db.siteSetting.findUnique({
      where: { key: CLE_DERNIERE_RECHERCHE_API },
    });
    const n = ligne ? Number(ligne.value) : 0;
    return Number.isFinite(n) ? n : 0;
  } catch {
    return 0;
  }
}

async function noterRechercheApi(): Promise<void> {
  try {
    await db.siteSetting.upsert({
      where: { key: CLE_DERNIERE_RECHERCHE_API },
      create: { key: CLE_DERNIERE_RECHERCHE_API, value: Date.now().toString() },
      update: { value: Date.now().toString() },
    });
  } catch {
    /* non bloquant */
  }
}

/**
 * Point d'entrée de la passe (cron du mercredi). ⭐ V4.60 : le verrou
 * horaire est évalué AVANT toute autre instruction — hors fenêtre du
 * mercredi 22h GMT, retour immédiat : ni base (Neon reste endormie),
 * ni YouTube, ni log. La signature garde `origine` pour les journaux
 * ("cron" | "manuel").
 */
export async function lancerDetectionPasse(
  origine: "cron" | "manuel" = "cron",
): Promise<ResumePasse> {
  // ⓪ VERROU HORAIRE — première instruction, AUCUN accès base/YouTube.
  if (!passeDansFenetre()) {
    return {
      broadcastsActifs: 0,
      livesCrees: [],
      livesAdoptes: [],
      livesTermines: [],
      replaysCreees: [],
      erreurs: [],
      horsFenetre: true,
    };
  }
  if (g.__liveDetectionEnVol) {
    return g.__liveDetectionEnVol; // dédoublonnage par process
  }
  const passe = executerPasse(origine).finally(() => {
    g.__liveDetectionEnVol = null;
  });
  g.__liveDetectionEnVol = passe;
  return passe;
}

// ─────────────────────────────────────────────────────────────────────────
//  ① DÉTECTION — liste des broadcasts EN DIRECT
// ─────────────────────────────────────────────────────────────────────────

export interface BroadcastActif {
  videoId: string;
  titre: string;
  description: string;
  debut: Date | null;
  miniature: string | null;
  /** Serviteur propriétaire du canal (null si repli API key générique). */
  servantId: string | null;
  sourceCompte: "oauth-db" | "oauth-env" | "api-key";
}

/** Regex locale — identique à extractYoutubeId de lib/youtube.ts, sans
 *  importer googleapis au chargement du module. */
function extraireIdYoutube(url: string): string | null {
  const match = url.match(
    /(?:youtube\.com\/(?:watch\?v=|embed\/|shorts\/|live\/)|youtu\.be\/)([A-Za-z0-9_-]{11})/,
  );
  return match ? match[1] : null;
}

/**
 * Broadcasts en direct via OAuth — un appel liveBroadcasts.list (1 unité)
 * PAR compte (comptes DB + repli environnement). Déduit le servantId du
 * compte pour rattacher le LiveStream au bon serviteur.
 */
async function listerBroadcastsOAuth(): Promise<BroadcastActif[]> {
  const { getYouTubeOAuthClientForServant, listerComptesYouTubeActifs } =
    await import("@/lib/youtube");
  const { google } = await import("googleapis");

  const resultats: BroadcastActif[] = [];
  const vus = new Set<string>(); // dédoublonnage par videoId

  // a) Comptes en base (multi-canaux)
  let comptes: ReadonlyArray<{ servantCode: string; servantId: string }> = [];
  try {
    const tous = await listerComptesYouTubeActifs();
    comptes = tous.map((c) => ({ servantCode: c.servantCode, servantId: c.servantId }));
  } catch {
    comptes = [];
  }

  // b) Repli environnement (mono-canal) si aucun compte DB
  const esquisses: Array<{ servantCode: string | null; servantId: string | null }> =
    comptes.length > 0
      ? comptes.map((c) => ({ servantCode: c.servantCode, servantId: c.servantId }))
      : [{ servantCode: null, servantId: null }];

  for (const esquisse of esquisses) {
    try {
      const resolu = await getYouTubeOAuthClientForServant(esquisse.servantCode);
      if (!resolu) continue;
      const youtube = google.youtube({ version: "v3", auth: resolu.client });
      const rep = await youtube.liveBroadcasts.list({
        part: ["id", "snippet", "status"],
        broadcastType: "all",
        mine: true,
        maxResults: 25,
      });
      for (const b of rep.data.items || []) {
        const enDirect =
          b.status?.lifeCycleStatus === "live" ||
          b.status?.lifeCycleStatus === "testing";
        if (!enDirect || !b.id || vus.has(b.id)) continue;
        vus.add(b.id);
        resultats.push({
          videoId: b.id,
          titre: b.snippet?.title || "Live YouTube",
          description: b.snippet?.description || "",
          debut: b.snippet?.actualStartTime ? new Date(b.snippet.actualStartTime) : null,
          miniature: `https://img.youtube.com/vi/${b.id}/hqdefault.jpg`,
          servantId: resolu.compte.servantId ?? esquisse.servantId,
          sourceCompte: resolu.compte.source === "db" ? "oauth-db" : "oauth-env",
        });
      }
    } catch (e) {
      console.warn(
        "[live-detection] liveBroadcasts.list échec pour",
        esquisse.servantCode ?? "env",
        ":",
        e instanceof Error ? e.message : e,
      );
    }
  }

  return resultats;
}

/**
 * Repli API key : search.list eventType=live (100 unités) sur
 * YOUTUBE_CHANNEL_ID — throttlé ≥ 15 min (quota journalier 10 000).
 * Rattache le live au premier serviteur actif (le canal du ministère).
 */
async function listerBroadcastsApiKey(): Promise<BroadcastActif[]> {
  const apiKey = process.env.YOUTUBE_API_KEY;
  const channelId = process.env.YOUTUBE_CHANNEL_ID;
  if (!apiKey || !channelId) return [];

  const derniere = await lireDerniereRechercheApi();
  if (Date.now() - derniere < INTERVALLE_RECHERCHE_API_MS) return [];

  try {
    const { google } = await import("googleapis");
    const youtube = google.youtube({ version: "v3", auth: apiKey });
    const rep = await youtube.search.list({
      part: ["snippet"],
      channelId,
      type: ["video"],
      eventType: "live",
      maxResults: 5,
    });
    await noterRechercheApi();
    const servant = await db.servant.findFirst({ where: { isActive: true } });
    return (rep.data.items || [])
      .filter((i) => i.id?.videoId)
      .map((i) => ({
        videoId: i.id!.videoId!,
        titre: i.snippet?.title || "Live YouTube",
        description: i.snippet?.description || "",
        debut: i.snippet?.publishedAt ? new Date(i.snippet.publishedAt) : null,
        miniature: `https://img.youtube.com/vi/${i.id!.videoId}/hqdefault.jpg`,
        servantId: servant?.id ?? null,
        sourceCompte: "api-key" as const,
      }));
  } catch (e) {
    console.warn(
      "[live-detection] search.list API key échec :",
      e instanceof Error ? e.message : e,
    );
    return [];
  }
}

// ─────────────────────────────────────────────────────────────────────────
//  ② ADOPTION / CRÉATION
// ─────────────────────────────────────────────────────────────────────────

async function notifierLiveEnCours(
  liveId: string,
  titre: string,
  servantNom: string | null,
): Promise<void> {
  const nom = servantNom || "Serviteur de Dieu";
  // Push MOBILE (FCM) — l'app ouvre la page du live au tap (existant V4.72).
  await annoncerLiveEnCours({ liveId, titre, servantNom: nom }).catch(() => {});
  // Push WEB (VAPID) — restauré V4.59 pour les lives YouTube détectés.
  await notifierUtilisateursWebLive({
    title: "🔴 Un live est en cours",
    body: `${nom} — ${titre} — touchez pour rejoindre`,
    url: `/live/${liveId}`,
    tag: "live_en_cours",
  }).catch(() => {});
}

/** Crée une ligne LiveStream « YOUTUBE » pour un broadcast détecté. */
async function creerLiveDepuisBroadcast(
  b: BroadcastActif,
): Promise<{ id: string; titre: string; servantNom: string | null } | null> {
  // Le modèle exige servantId : repli sur le premier serviteur actif.
  let servantId = b.servantId;
  let servantNom: string | null = null;
  if (servantId) {
    const s = await db.servant.findUnique({
      where: { id: servantId },
      select: { shortName: true },
    });
    servantNom = s?.shortName ?? null;
  } else {
    const premier = await db.servant.findFirst({
      where: { isActive: true },
      select: { id: true, shortName: true },
    });
    if (!premier) {
      console.warn("[live-detection] Aucun serviteur actif — live non créé");
      return null;
    }
    servantId = premier.id;
    servantNom = premier.shortName;
  }

  const maintenant = new Date();
  const live = await db.liveStream.create({
    data: {
      servantId,
      title: b.titre,
      description: b.description,
      scheduledAt: b.debut ?? maintenant,
      startedAt: b.debut ?? maintenant,
      status: "LIVE",
      youtubeUrl: `https://www.youtube.com/watch?v=${b.videoId}`,
      thumbnailUrl: b.miniature,
      streamToYoutube: true,
    },
  });
  await marquerAutoSource(live.id, b.videoId);
  return { id: live.id, titre: b.titre, servantNom };
}

/** Pose autoSource/youtubeBroadcastId (colonnes runtime — SQL brut). */
async function marquerAutoSource(liveId: string, videoId: string): Promise<void> {
  try {
    await db.$executeRawUnsafe(
      `UPDATE "LiveStream" SET "autoSource" = 'YOUTUBE', "youtubeBroadcastId" = $1, "updatedAt" = now() WHERE "id" = $2`,
      videoId,
      liveId,
    );
  } catch (e) {
    console.warn("[live-detection] marquerAutoSource échec :", e instanceof Error ? e.message : e);
  }
}

async function adopterLiveProgramme(
  liveId: string,
  b: BroadcastActif,
  servantNom: string | null,
): Promise<{ id: string; titre: string } | null> {
  // Transition AVEC GARDE : un autre process qui aurait déjà adopté le live
  // (statut plus SCHEDULED) → updateMany renvoie 0 → pas de double push.
  const maintenu = await db.liveStream.updateMany({
    where: { id: liveId, status: "SCHEDULED" },
    data: {
      status: "LIVE",
      startedAt: b.debut ?? new Date(),
      youtubeUrl: `https://www.youtube.com/watch?v=${b.videoId}`,
      ...(b.miniature ? { thumbnailUrl: b.miniature } : {}),
    },
  });
  if (maintenu.count === 0) return null;
  await marquerAutoSource(liveId, b.videoId);
  return { id: liveId, titre: b.titre };
}

// ─────────────────────────────────────────────────────────────────────────
//  ③ FIN DE DIRECT + REPLAY
// ─────────────────────────────────────────────────────────────────────────

async function terminerLiveAuto(
  liveId: string,
): Promise<{ id: string; titre: string } | null> {
  // Garde de statut : ne terminer que si encore LIVE (pas de course avec
  // le /stop du studio).
  const fini = await db.liveStream.updateMany({
    where: { id: liveId, status: "LIVE" },
    data: { status: "ENDED", endedAt: new Date() },
  });
  if (fini.count === 0) return null;
  const live = await db.liveStream.findUnique({
    where: { id: liveId },
    select: { id: true, title: true },
  });
  return { id: liveId, titre: live?.title ?? "Live" };
}

/** Capture du replay d'un live auto terminé — BEST-EFFORT. */
async function capturerReplay(liveId: string): Promise<string | null> {
  try {
    const live = await db.liveStream.findUnique({
      where: { id: liveId },
      select: { id: true, startedAt: true, youtubeUrl: true, title: true },
    });
    if (!live) return null;

    // 1. URL déjà connue (le VOD YouTube garde le MÊME videoId) → l'appliquer
    //    directement : crée/met à jour l'entrée Vidéo (Replay).
    let url: string | null = live.youtubeUrl || null;

    // 2. URL inconnue → résolution OAuth/search (liveBroadcasts.list, 1 unité).
    if (!url) {
      const { resolveYoutubeReplayUrl } = await import("@/lib/youtube");
      const resolu = await resolveYoutubeReplayUrl(
        live.startedAt ?? new Date(Date.now() - 60_000),
        null,
        live.title,
      );
      url = resolu?.url ?? null;
    }
    if (!url) return null;

    const { appliquerUrlReplaySurLiveEtVideo } = await import("@/lib/live-replay-recovery");
    const ok = await appliquerUrlReplaySurLiveEtVideo(liveId, url);
    return ok ? url : null;
  } catch (e) {
    console.warn(
      "[live-detection] capturerReplay échec (non bloquant) :",
      e instanceof Error ? e.message : e,
    );
    return null;
  }
}

// ─────────────────────────────────────────────────────────────────────────
//  LA PASSE
// ─────────────────────────────────────────────────────────────────────────

async function executerPasse(origine: string): Promise<ResumePasse> {
  const resume: ResumePasse = {
    broadcastsActifs: 0,
    livesCrees: [],
    livesAdoptes: [],
    livesTermines: [],
    replaysCreees: [],
    erreurs: [],
    horsFenetre: false,
  };

  try {
    await assurerColonnesDetection();

    // ── ① Détection ──
    let broadcasts = await listerBroadcastsOAuth();
    if (broadcasts.length === 0) {
      broadcasts = await listerBroadcastsApiKey();
    }
    resume.broadcastsActifs = broadcasts.length;
    const videoIdsActifs = new Set(broadcasts.map((b) => b.videoId));

    // ── ② Adoption / création ──
    for (const b of broadcasts) {
      try {
        // a) Une ligne porte DÉJÀ ce broadcast ?
        const existante = await db.$queryRawUnsafe<Array<{ id: string; status: string; endedAt: Date | null }>>(
          `SELECT "id", "status"::text AS "status", "endedAt"
             FROM "LiveStream"
            WHERE "youtubeBroadcastId" = $1
               OR "youtubeUrl" LIKE '%' || $1 || '%'
            ORDER BY "createdAt" DESC
            LIMIT 1`,
          b.videoId,
        );

        const ligne = existante[0];
        if (ligne) {
          if (ligne.status === "LIVE") {
            // Déjà en cours (par nous ou par le studio) → rien, pas de push.
            continue;
          }
          if (ligne.status === "SCHEDULED") {
            // Nom du serviteur du live programmé (notification exacte).
            let nomServant: string | null = null;
            try {
              const complete = await db.liveStream.findUnique({
                where: { id: ligne.id },
                select: { servant: { select: { shortName: true } } },
              });
              nomServant = complete?.servant.shortName ?? null;
            } catch {
              nomServant = null;
            }
            const adopte = await adopterLiveProgramme(ligne.id, b, nomServant);
            if (adopte) {
              resume.livesAdoptes.push(adopte.id);
              await notifierLiveEnCours(adopte.id, adopte.titre, nomServant);
            }
            continue;
          }
          // ENDED / CANCELLED : rouvrir si terminé très récemment (le
          // listing YouTube peut laguer) — sinon créer une ligne neuve.
          const termineRecemment =
            ligne.status === "ENDED" &&
            ligne.endedAt &&
            Date.now() - new Date(ligne.endedAt).getTime() < DELAI_REOUVERTURE_MS;
          if (termineRecemment) {
            await db.liveStream.updateMany({
              where: { id: ligne.id, status: "ENDED" },
              data: { status: "LIVE", endedAt: null },
            });
            continue;
          }
          // CANCELLED ou ENDED ancien → nouvelle ligne (le live EST réel).
        }

        const cree = await creerLiveDepuisBroadcast(b);
        if (cree) {
          resume.livesCrees.push(cree.id);
          await notifierLiveEnCours(cree.id, cree.titre, cree.servantNom);
        }
      } catch (e) {
        resume.erreurs.push(`detection ${b.videoId}: ${e instanceof Error ? e.message : e}`);
      }
    }

    // ── ③ Fin de direct des lives auto (autoSource = YOUTUBE) ──
    const liveRows = await db.$queryRawUnsafe<
      Array<{ id: string; "youtubeBroadcastId": string | null; youtubeUrl: string | null; startedAt: Date | null }>
    >(
      `SELECT "id", "youtubeBroadcastId", "youtubeUrl", "startedAt"
         FROM "LiveStream"
        WHERE "status" = 'LIVE' AND "autoSource" = 'YOUTUBE'`,
    );
    for (const row of liveRows) {
      try {
        const videoId =
          row.youtubeBroadcastId ?? extraireIdYoutube(row.youtubeUrl ?? "");
        if (!videoId) continue;
        // Grâce de 5 min : ne jamais tuer un live tout juste détecté (le
        // listing YouTube peut laguer d'un appel à l'autre).
        if (
          row.startedAt &&
          Date.now() - new Date(row.startedAt).getTime() < DELAI_GRACE_FIN_MS
        ) {
          continue;
        }
        if (videoIdsActifs.has(videoId)) continue; // toujours en direct

        const termine = await terminerLiveAuto(row.id);
        if (!termine) continue;
        resume.livesTermines.push(termine.id);
        // Même processus d'enregistrement que les lives back-office :
        // l'entrée Vidéo (Replay) est créée → lisible web + mobile.
        const replay = await capturerReplay(termine.id);
        if (replay) resume.replaysCreees.push(termine.id);
      } catch (e) {
        resume.erreurs.push(`fin ${row.id}: ${e instanceof Error ? e.message : e}`);
      }
    }

    if (
      resume.livesCrees.length ||
      resume.livesAdoptes.length ||
      resume.livesTermines.length ||
      resume.erreurs.length
    ) {
      console.log(
        `[live-detection] passe (${origine}) : ${resume.broadcastsActifs} broadcast(s) en direct, ` +
          `${resume.livesCrees.length} créé(s), ${resume.livesAdoptes.length} adopté(s), ` +
          `${resume.livesTermines.length} terminé(s), ${resume.replaysCreees.length} replay(s), ` +
          `${resume.erreurs.length} erreur(s)`,
      );
    }
  } catch (e) {
    resume.erreurs.push(e instanceof Error ? e.message : String(e));
    console.warn("[live-detection] passe échec :", resume.erreurs);
  }

  return resume;
}
