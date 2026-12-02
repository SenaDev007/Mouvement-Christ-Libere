import type { Metadata } from "next";
import { AdminShell } from "@/components/admin/admin-shell";

/**
 * ⭐ V3.80/V4.55 — Layout du BACK-OFFICE : « Back-office Christ Libère ».
 *
 * L'ancien layout admin était un composant client (« use client ») — il ne
 * pouvait PAS exporter de metadata Next.js. Il est scindé :
 *  · CE fichier (serveur) porte les métadonnées du back-office ;
 *  · src/components/admin/admin-shell.tsx (client) contient la sidebar et
 *    tout le rendu.
 *
 * ⭐ V4.55 — SUPPRESSION DE LA PWA (directive du pasteur : « nous avons
 * déjà une application mobile ») : plus de manifest, plus de bouton
 * « Installer l'application », plus de service worker.
 */
export const metadata: Metadata = {
  // ⭐ V3.93 — Spéc SEO : NOINDEX en plus de l'en-tête X-Robots-Tag
  // (next.config.ts). La balise meta protège même si un lien externe
  // pointe directement vers www.mouvementchristlibere.com/admin/*
  // (le header host-conditionnel ne s'applique qu'au sous-domaine admin).
  robots: { index: false, follow: false },
};

export default function AdminLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return <AdminShell>{children}</AdminShell>;
}
