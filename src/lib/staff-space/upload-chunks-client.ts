"use client";

/**
 * lib/staff-space/upload-chunks-client.ts — ⭐ V4.59
 *
 * ENVOI D'UN MÉDIA (image / vidéo) vers le stockage GitHub du ministère,
 * en contournant le plafond de 4,5 Mo par requête de Vercel :
 *
 *   - fichier ≤ 3,5 Mo  → POST unique `${apiBase}/upload` (chemin rapide,
 *     barre de progression réelle via XHR — comportement V4.53 conservé) ;
 *   - fichier > 3,5 Mo  → ENVOI PAR MORCEAUX : init → tranches de 3 Mo
 *     (3 tentatives chacune) → finish. La progression est calculée sur les
 *     tranches terminées.
 *
 * Les erreurs renvoient un message EXPLICITE (code HTTP + cause) — jamais
 * plus « Réponse illisible du serveur » sans explication.
 */

export interface ResultatMediaUpload {
  url: string;
  size: number;
  storage: string;
  kind: string;
}

export interface OptionsEnvoiMedia {
  apiBase: string;
  fichier: File;
  kind: "image" | "video";
  /**
   * Progression 0–100 (arrondi) + info courte : « Envoi direct » ou
   * « Envoi par morceaux (3/13) ». Cette info sert aussi de MARQUEUR DE
   * VERSION : si elle n'apparaît pas pendant un gros fichier, le navigateur
   * exécute encore un ancien code (recharger la page avec Ctrl+F5).
   */
  onProgress?: (pourcentage: number, info?: string) => void;
}

/** Tranche envoyée au serveur : 3 Mo (< 4,5 Mo Vercel, marge multipart). */
const TAILLE_MORCEAU = 3 * 1024 * 1024;
/** En dessous de ce seuil, envoi unique (moins d'aller-retours). */
const SEUIL_ENVOI_UNIQUE = 3.5 * 1024 * 1024;
/** Tentatives par tranche (micro-coupures réseau / rate limit GitHub). */
const TENTATIVES_PAR_MORCEAU = 3;

/* ── Plafonds du stockage du site (⭐ V4.64 — contrôle AVANT transfert) ── */

/** Image de couverture : 15 Mo. */
const PLAFOND_IMAGE = 15 * 1024 * 1024;
/** Vidéo : 400 Mo — ⭐ V4.77 assemblage SUR DISQUE côté serveur (streamé
 * vers GitHub Releases) ; au-delà, le studio du live bascule sur le
 * relais R2 (jusqu'à 2 Go). */
const PLAFOND_VIDEO = 400 * 1024 * 1024;

/** Taille lisible (« 312 Mo ») pour les messages d'erreur. */
function tailleLisibleOctets(octets: number): string {
  return `${Math.round(octets / (1024 * 1024))} Mo`;
}

/* ── Lecture robuste de l'erreur serveur ─────────────────────────────── */

function messageSelonStatut(statut: number): string {
  if (statut === 413) return "Fichier trop volumineux pour l'envoi (limite serveur).";
  if (statut === 401 || statut === 403) return "Session expirée ou accès refusé — reconnectez-vous.";
  if (statut === 429) return "Trop de requêtes à la suite — attendez quelques secondes et réessayez.";
  if (statut === 502 || statut === 504) return "Le serveur a mis trop de temps à répondre — réessayez.";
  if (statut === 503) return "Service d'envoi indisponible (stockage non configuré).";
  return `Erreur serveur (HTTP ${statut}).`;
}

function lireErreur(statut: number, texte: string): string {
  if (texte) {
    try {
      const data = JSON.parse(texte) as { error?: string };
      if (data && typeof data.error === "string" && data.error.trim()) return data.error;
    } catch {
      // Réponse non JSON : page HTML d'erreur d'infrastructure.
      if (texte.trimStart().startsWith("<")) {
        return `Le pare-feu du site a bloqué la requête (HTTP ${statut}) — réessayez dans une minute.`;
      }
      if (texte.trim()) return `Réponse illisible du serveur (HTTP ${statut}) — réessayez.`;
    }
  }
  return messageSelonStatut(statut);
}

/* ── Chemin rapide : envoi unique (petits fichiers) ───────────────────── */

function envoiUnique(
  apiBase: string,
  fichier: File,
  kind: "image" | "video",
  onProgress?: (pourcentage: number, info?: string) => void
): Promise<ResultatMediaUpload> {
  return new Promise((resolve, reject) => {
    const fd = new FormData();
    fd.append("kind", kind);
    fd.append("file", fichier);
    const xhr = new XMLHttpRequest();
    xhr.open("POST", `${apiBase}/upload`);
    onProgress?.(0, "Envoi direct");
    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable && onProgress) {
        onProgress(Math.min(99, Math.round((e.loaded / e.total) * 100)), "Envoi direct");
      }
    };
    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) {
        try {
          const data = JSON.parse(xhr.responseText || "{}") as
            (Partial<ResultatMediaUpload> & { error?: string });
          if (data.url) {
            onProgress?.(100, "Envoi direct");
            resolve(data as ResultatMediaUpload);
            return;
          }
          reject(new Error(data.error || "L'envoi a échoué — réessayez."));
        } catch {
          reject(new Error(lireErreur(xhr.status, xhr.responseText)));
        }
      } else {
        reject(new Error(lireErreur(xhr.status, xhr.responseText)));
      }
    };
    xhr.onerror = () => reject(new Error("Connexion impossible au serveur — vérifiez le réseau."));
    xhr.send(fd);
  });
}

/* ── Envoi par morceaux ──────────────────────────────────────────────── */

async function postJson(url: string, corps: Record<string, unknown>): Promise<Record<string, unknown>> {
  const reponse = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(corps),
  });
  const texte = await reponse.text();
  let donnees: Record<string, unknown> = {};
  try {
    donnees = JSON.parse(texte || "{}") as Record<string, unknown>;
  } catch {
    // réponse non JSON — lerreur ci-dessous portera le code HTTP
  }
  if (!reponse.ok) {
    throw new Error(lireErreur(reponse.status, texte));
  }
  return donnees;
}

async function envoyerUnMorceau(
  apiBase: string,
  uploadId: string,
  index: number,
  tranche: Blob
): Promise<void> {
  let derniereErreur = "";
  for (let tentative = 1; tentative <= TENTATIVES_PAR_MORCEAU; tentative++) {
    try {
      const fd = new FormData();
      fd.append("uploadId", uploadId);
      fd.append("index", String(index));
      fd.append("morceau", tranche, `part-${index}`);
      const reponse = await fetch(`${apiBase}/upload/chunk`, { method: "POST", body: fd });
      const texte = await reponse.text();
      if (reponse.ok) return;
      derniereErreur = lireErreur(reponse.status, texte);
    } catch (error) {
      derniereErreur =
        error instanceof Error ? error.message : "Connexion impossible au serveur.";
    }
    if (tentative < TENTATIVES_PAR_MORCEAU) {
      await new Promise((r) => setTimeout(r, 800 * tentative));
    }
  }
  throw new Error(
    `Transfert du morceau ${index + 1} impossible après ${TENTATIVES_PAR_MORCEAU} tentatives (${derniereErreur}).`
  );
}

async function envoiParMorceaux(
  apiBase: string,
  fichier: File,
  kind: "image" | "video",
  onProgress?: (pourcentage: number, info?: string) => void
): Promise<ResultatMediaUpload> {
  const nbMorceaux = Math.ceil(fichier.size / TAILLE_MORCEAU);

  onProgress?.(0, `Envoi par morceaux (0/${nbMorceaux})`);
  const init = await postJson(`${apiBase}/upload/init`, {
    kind,
    tailleTotale: fichier.size,
    nbMorceaux,
    nomOriginal: fichier.name,
  });
  const uploadId = String(init.uploadId || "");
  if (!uploadId) throw new Error("Le serveur n'a pas accepté le transfert — réessayez.");

  for (let index = 0; index < nbMorceaux; index++) {
    const tranche = fichier.slice(index * TAILLE_MORCEAU, (index + 1) * TAILLE_MORCEAU);
    await envoyerUnMorceau(apiBase, uploadId, index, tranche);
    onProgress?.(
      Math.min(99, Math.round(((index + 1) / (nbMorceaux + 1)) * 100)),
      `Envoi par morceaux (${index + 1}/${nbMorceaux})`
    );
  }

  onProgress?.(99, "Assemblage du fichier sur le serveur…");
  const fin = await postJson(`${apiBase}/upload/finish`, {
    uploadId,
    kind,
    nomOriginal: fichier.name,
    nbMorceaux,
    tailleTotale: fichier.size,
  });
  const url = String(fin.url || "");
  if (!url) throw new Error("L'assemblage du fichier n'a pas abouti — réessayez.");
  onProgress?.(100);

  return {
    url,
    size: Number(fin.size || fichier.size),
    storage: String(fin.storage || "github"),
    kind,
  };
}

/* ── Point d'entrée ──────────────────────────────────────────────────── */

/**
 * Envoie un média vers `${apiBase}` — auto : envoi unique ou par morceaux.
 * Renvoie { url, size, storage } ; la progression va de 0 à 100.
 */
export async function envoyerMediaFichier({
  apiBase,
  fichier,
  kind,
  onProgress,
}: OptionsEnvoiMedia): Promise<ResultatMediaUpload> {
  // ⭐ V4.64 — contrôle AVANT tout transfert : échec immédiat et explicite
  // dès la sélection du fichier (plus d'envoi de plusieurs minutes qui
  // échoue à 95 % sur un refus de taille — plafonds réels du site).
  const plafond = kind === "image" ? PLAFOND_IMAGE : PLAFOND_VIDEO;
  if (fichier.size > plafond) {
    throw new Error(
      kind === "image"
        ? `Image trop volumineuse (${tailleLisibleOctets(fichier.size)}) — 15 Mo maximum pour la couverture.`
        : `Vidéo trop volumineuse (${tailleLisibleOctets(fichier.size)}) — 400 Mo maximum pour l'envoi direct. Compressez la vidéo (MP4/H.264) ou coupez un extrait plus court, puis réessayez.`
    );
  }
  if (fichier.size <= SEUIL_ENVOI_UNIQUE) {
    return envoiUnique(apiBase, fichier, kind, onProgress);
  }
  return envoiParMorceaux(apiBase, fichier, kind, onProgress);
}
