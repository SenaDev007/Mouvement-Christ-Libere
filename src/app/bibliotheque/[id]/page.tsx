/**
 * Page publique — /bibliotheque/[id]
 * ⭐ V4.64 — VRAIE PAGE DE LECTURE (retour pasteur) : à la place du modal,
 * chaque ouvrage dispose de sa propre page dédiée —
 *   · toutes les informations professionnelles (couverture, catégorie,
 *     espace du serviteur, auteur, éditeur, ISBN, pages, taille, langue,
 *     année, mots-clés, description) ;
 *   · le lecteur PDF INTÉGRÉ À LA PAGE : une feuille A4 PORTRAIT centrée
 *     dans laquelle on fait défiler et on lit le livre directement ;
 *   · boutons Télécharger et « Ouvrir dans un nouvel onglet ».
 *
 * ⭐ V4.65 — TOUTES les actions fichier passent par la route PROXY
 * /api/books/<id>/file : l'URL brute raw.githubusercontent.com est servie
 * avec x-frame-options: deny (cadre du lecteur vide) et en
 * application/octet-stream (téléchargement sous le nom technique
 * pdf-1796…pdf). Via le proxy : lecture intégrée toujours fonctionnelle,
 * téléchargement nommé « Titre du livre.pdf », compteur downloadCount
 * incrémenté (via ?dl=1) — les statistiques affichent enfin les vrais
 * téléchargements.
 */

import Image from "next/image";
import Link from "next/link";
import { notFound } from "next/navigation";
import type { Metadata } from "next";
import {
  ArrowLeft,
  BookOpen,
  Download,
  ExternalLink,
  FileText,
  Calendar,
  Languages,
  Building2,
  Hash,
  User,
  type LucideIcon,
} from "lucide-react";
import { db } from "@/lib/db";
import { LecteurPdf } from "./lecteur-pdf";

export const dynamic = "force-dynamic";

/** ⭐ V4.40 — Taille lisible en français (ex. « 2,4 Mo »). */
function formatTaille(octets: number | null | undefined): string {
  if (octets == null || octets <= 0) return "";
  if (octets < 1024) return `${octets} o`;
  const ko = octets / 1024;
  if (ko < 1024) return `${ko.toFixed(ko < 10 ? 1 : 0).replace(".", ",")} Ko`;
  const mo = ko / 1024;
  return `${mo.toFixed(mo < 10 ? 1 : 0).replace(".", ",")} Mo`;
}

/** ⭐ V4.64 — mêmes dégradés de catégorie que la grille de la bibliothèque. */
const CATEGORY_COLORS: Record<string, string> = {
  Enseignements: "from-blue-600 to-indigo-800",
  Prières: "from-amber-600 to-orange-800",
  Révélations: "from-purple-600 to-violet-800",
  Délivrance: "from-red-600 to-rose-800",
  "Vie Chrétienne": "from-green-600 to-emerald-800",
  Prophéties: "from-cyan-600 to-blue-800",
  Jeunesse: "from-pink-600 to-fuchsia-800",
  Autres: "from-gray-600 to-slate-800",
};

/** ⭐ V4.64 — identité d'espace (même scission que la page /bibliotheque). */
const ESPACE_DEFS: Record<
  string,
  { nom: string; accent: string; accentClair: string }
> = {
  kongo: { nom: "Espace Pasteur Kongo", accent: "#C9A227", accentClair: "#A3821C" },
  afrika: { nom: "Espace Afrika Pamela DALI", accent: "#B87AEB", accentClair: "#7C3AED" },
  collectif: { nom: "Ouvrages du ministère", accent: "#8FA3C8", accentClair: "#5A7099" },
};

async function trouverLivre(id: string) {
  return db.book.findFirst({
    where: { id, isPublished: true },
    include: { servant: { select: { code: true, shortName: true } } },
  });
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ id: string }>;
}): Promise<Metadata> {
  const { id } = await params;
  const livre = await trouverLivre(id);
  if (!livre) return { title: "Ouvrage introuvable — Bibliothèque | Christ Libère" };
  return {
    title: `${livre.title} — Bibliothèque | Christ Libère`,
    description: `« ${livre.title} » de ${livre.author} — lecture en ligne gratuite dans la bibliothèque du Mouvement Christ Libère.`,
    alternates: { canonical: `/bibliotheque/${id}` },
  };
}

export default async function PageLectureOuvrage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const livre = await trouverLivre(id);
  if (!livre) notFound();

  const espace =
    ESPACE_DEFS[(livre.servant?.code || "").toLowerCase()] ??
    ESPACE_DEFS.collectif;

  // ⭐ V4.64 — même fiche professionnelle que l'ancien modal : tout ce que
  // le back-office sait sur l'ouvrage, affiché en pastilles.
  const infos = (
    [
      livre.editeur && { icone: Building2, texte: livre.editeur },
      livre.isbn && { icone: Hash, texte: `ISBN ${livre.isbn}` },
      livre.pageCount && {
        icone: FileText,
        texte: `${livre.pageCount} pages`,
      },
      livre.fileSize && {
        icone: Download,
        texte: formatTaille(livre.fileSize),
      },
      livre.language && { icone: Languages, texte: livre.language },
      livre.publishedYear && {
        icone: Calendar,
        texte: String(livre.publishedYear),
      },
    ].filter(Boolean) as Array<{ icone: LucideIcon; texte: string }>
  );

  const motsCles = (livre.tags || "")
    .split(",")
    .map((t) => t.trim())
    .filter(Boolean);

  return (
    <div className="min-h-screen bg-gradient-to-b from-[#faf6ef] via-[#f3ecf8] to-[#faf6ef] text-[#1e0f2b]">
      <div className="max-w-6xl mx-auto px-4 py-8 md:py-12">
        {/* Retour à la bibliothèque */}
        <Link
          href="/bibliotheque"
          className="inline-flex items-center gap-2 text-sm font-semibold text-[#1e0f2b]/60 hover:text-[#a3821c] transition-colors"
        >
          <ArrowLeft className="w-4 h-4" />
          Retour à la bibliothèque
        </Link>

        {/* ── Fiche complète de l'ouvrage ── */}
        <div className="flex flex-col sm:flex-row gap-6 mt-6 mb-8">
          {/* Couverture */}
          <div className="flex-shrink-0 mx-auto sm:mx-0 w-40 md:w-48">
            <div className="relative aspect-[3/4] rounded-2xl overflow-hidden shadow-xl ring-1 ring-[#1e0f2b]/10">
              {livre.coverUrl ? (
                <Image
                  src={livre.coverUrl}
                  alt={livre.title}
                  fill
                  className="object-cover"
                  sizes="200px"
                />
              ) : (
                <div
                  className={`w-full h-full bg-gradient-to-br ${
                    CATEGORY_COLORS[livre.category] || CATEGORY_COLORS.Autres
                  } flex flex-col items-center justify-center p-4`}
                >
                  <BookOpen className="w-9 h-9 text-white/80 mb-3" />
                  <p className="text-white text-xs font-bold text-center line-clamp-3">
                    {livre.title}
                  </p>
                </div>
              )}
            </div>
          </div>

          {/* Informations */}
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-[10px] font-bold uppercase tracking-wide bg-[#1E0F2B]/80 text-white/90 px-2.5 py-1 rounded-md">
                {livre.category}
              </span>
              <span
                className="text-[10px] font-bold uppercase tracking-wide px-2.5 py-1 rounded-md border"
                style={{
                  color: espace.accentClair,
                  borderColor: `${espace.accent}55`,
                  backgroundColor: `${espace.accent}14`,
                }}
              >
                {espace.nom}
              </span>
            </div>

            <h1 className="font-serif text-2xl md:text-3xl font-bold leading-tight mt-3">
              {livre.title}
            </h1>
            <p className="flex items-center gap-1.5 text-sm text-[#1e0f2b]/60 mt-1.5">
              <User className="w-3.5 h-3.5" />
              {livre.author}
              {livre.servant?.shortName ? ` · ${livre.servant.shortName}` : ""}
            </p>

            <div className="flex flex-wrap gap-1.5 mt-4">
              {infos.map(({ icone: Icone, texte }) => (
                <span
                  key={texte}
                  className="inline-flex items-center gap-1 text-[11px] bg-[#2a0e3d]/5 border border-[#1e0f2b]/10 text-[#1e0f2b]/60 px-2 py-1 rounded-md"
                >
                  <Icone className="w-3 h-3 text-[#a3821c]/70" />
                  {texte}
                </span>
              ))}
            </div>

            {motsCles.length > 0 && (
              <div className="flex flex-wrap gap-1.5 mt-2.5">
                {motsCles.map((t) => (
                  <span
                    key={t}
                    className="text-[10px] uppercase tracking-wide bg-[#C9A227]/10 border border-[#c9a227]/45 text-[#a3821c] px-2 py-0.5 rounded-full"
                  >
                    {t}
                  </span>
                ))}
              </div>
            )}

            {livre.description && (
              <p className="text-sm text-[#1e0f2b]/70 leading-relaxed mt-4">
                {livre.description}
              </p>
            )}

            {/* Actions — ⭐ V4.65 : tout passe par le proxy /api/books/<id>/file
                (l'URL brute est x-frame-options: deny + octet-stream). Le
                bouton Télécharger (?dl=1) renvoie un « attachment » nommé
                « Titre du livre.pdf » et incrémente le compteur : navigation
                inutile, aucun target=_blank (évitons l'onglet éclair). */}
            <div className="flex flex-wrap items-center gap-3 mt-5">
              {livre.fileUrl && livre.isDownloadable !== false && (
                <a
                  href={`/api/books/${livre.id}/file?dl=1`}
                  className="inline-flex items-center gap-2 bg-gradient-to-r from-[#C9A227] to-[#DDBE55] hover:from-[#DDBE55] hover:to-[#E8D48B] text-[#1E0F2B] font-bold text-sm px-4 py-2 rounded-lg shadow-lg shadow-[#C9A227]/25 transition-colors"
                >
                  <Download className="w-4 h-4" />
                  Télécharger
                </a>
              )}
              {livre.fileUrl && livre.isDownloadable === false && (
                <span className="text-xs text-[#1e0f2b]/50 px-3 py-2 border border-[#1e0f2b]/10 rounded-lg bg-white/60">
                  Lecture en ligne seulement
                </span>
              )}
              {livre.fileUrl && (
                <a
                  href={`/api/books/${livre.id}/file`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-2 text-sm font-semibold text-[#1e0f2b]/60 hover:text-[#a3821c] transition-colors"
                >
                  <ExternalLink className="w-4 h-4" />
                  Ouvrir dans un nouvel onglet
                </a>
              )}
            </div>
          </div>
        </div>

        {/* ── Lecteur intégré à la page : on défile, on lit ── */}
        <section>
          <p className="flex items-center gap-2 text-xs font-bold uppercase tracking-wide text-[#1e0f2b]/50 mb-3">
            <BookOpen className="w-4 h-4 text-[#a3821c]" />
            Lecture en ligne
          </p>
          {livre.fileUrl ? (
            // ⭐ V4.65 — via le proxy : l'iframe s'affiche toujours
            // (l'URL brute est bloquée par x-frame-options: deny).
            <LecteurPdf fileUrl={`/api/books/${livre.id}/file`} titre={livre.title} />
          ) : (
            <div className="bg-white rounded-2xl border border-[#1e0f2b]/10 px-6 py-16 text-center text-sm text-[#1e0f2b]/50">
              Aucun fichier PDF disponible pour cet ouvrage pour
              l&apos;instant — revenez bientôt.
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
