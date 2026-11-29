import type { Metadata, Viewport } from "next";
// ⭐ V4.48 — POLICES AUTO-HÉBERGÉES (src/fonts/, next/font/local) :
// remplace next/font/google. Pourquoi : Google a changé la forme des URL
// de kits de polices (/l/font?kit=… sans extension) et Turbopack/
// next/font ne les traite plus — tout build Vercel échouait sans aucun
// changement de code (issue vercel/next.js #99114). Auto-hébergement =
// même typographie, mêmes variables CSS, build hermétique (aucun fetch
// réseau Google) et plus rapide. Réactiver next/font/google quand le
// correctif upstream sera publié dans une version stable.
import localFont from "next/font/local";
import "./globals.css";
import { Toaster } from "@/components/ui/toaster";
import { Toaster as SonnerToaster } from "@/components/ui/sonner";
import { ServantProvider } from "@/components/site/servant-context";
import { ScrollProgress } from "@/components/magic/scroll-progress";
import { NextAuthProvider } from "@/components/auth/next-auth-provider";
import { LayoutShell } from "@/components/site/layout-shell";
import { PageLoader } from "@/components/site/page-loader";
// ⭐ V3.84 — PWA : toast de proposition d'installation (« Site public
// Christ Libère ») — remplace le bouton retiré de la barre de navigation.
// Auto-gardé : invisible sur /admin, /secretariat, /tresorerie, /login,
// /register, si l'application est déjà installée, ou après « Ne plus
// afficher » (mémoire locale) / fermeture (mémoire de session).
import { InstallToast } from "@/components/pwa/install-toast";
import { ServiceWorkerRegister } from "@/components/offline/sw-register";

// ⭐ V3.97 — POLICES DU DESIGN WIN AGRO : Playfair Display (titres serif)
// + DM Sans (corps) — la typographie du design Win Agro, appliquée à la
// palette Christ Libère. Cormorant et Inter restent chargées pour les
// rares usages directs (var(--font-cormorant) du motion-footer).
// ⭐ V4.48 — fichiers variables auto-hébergés (un fichier couvre toutes
// les graisses, Playfair a aussi son italique) : mêmes variables CSS
// qu'avant, donc AUCUN autre fichier du projet ne change.
const playfair = localFont({
  variable: "--font-playfair",
  src: [
    { path: "../fonts/PlayfairDisplay.woff2", weight: "400 900", style: "normal" },
    { path: "../fonts/PlayfairDisplay-Italic.woff2", weight: "400 900", style: "italic" },
  ],
  display: "swap",
});

const dmSans = localFont({
  variable: "--font-dm-sans",
  src: [{ path: "../fonts/DMSans.woff2", weight: "300 700", style: "normal" }],
  display: "swap",
});

const cormorant = localFont({
  variable: "--font-cormorant",
  src: [
    { path: "../fonts/CormorantGaramond.woff2", weight: "400 700", style: "normal" },
  ],
  display: "swap",
});

const inter = localFont({
  variable: "--font-inter",
  src: [
    { path: "../fonts/InterVariable.woff2", weight: "300 700", style: "normal" },
  ],
  display: "swap",
});

export const metadata: Metadata = {
  // ⭐ V3.50 — Domaine canonique pour résoudre les URLs relatives des
  // métadonnées (og:image, twitter:image) en URLs absolues.
  metadataBase: new URL("https://www.mouvementchristlibere.com"),
  title: "Mouvement Christ Libère | Enseignements, lives & communauté",
  description:
    "Mouvement Christ Libère : enseignements bibliques, lives et témoignages avec Afrika et le Pasteur Kongo. Marchez avec Yeshoua, où que vous soyez.",
  keywords: [
    "Mouvement Christ Libère",
    "Christ Libère",
    "Afrika Alkebulane Pamela Dali",
    "Pasteur Kongo",
    "Yeshoua",
    "enseignements bibliques",
    "témoignages chrétiens",
    "chofar",
    "rassemblement des dispersés d'Israël",
    "communauté de foi",
  ],
  authors: [{ name: "Mouvement Christ Libère" }],
  // ⭐ V4.09 — PWA : l'application installée s'appelle désormais
  //  « Christ Libère » (fini « Site public Christ Libère ») et s'OUVRE
  //  SUR LA PAGE PRINCIPALE DE L'APPLICATION (/app) — page principale avec
  //  boutons + menu hamburger, exactement comme la landing du site public.
  //  NB : l'id du manifest reste "/" → les installations existantes
  //  conservent leur identité et récupèrent le nouveau start_url au
  //  rafraîchissement du manifest (cache court 1 h) ; iOS fige le libellé
  //  au moment de l'installation → réinstaller pour le nouveau titre.
  //  · Le back-office garde SON manifest dédié (« Back-office Christ
  //    Libère », start_url /admin/dashboard) → deux apps distinctes.
  //  · appleWebApp : iOS « Ajouter à l'écran d'accueil » → ouverture PLEIN
  //    ÉCRAN (standalone) ; nécessaire aussi pour les notifications push
  //    iOS (≥ 16.4) qui n'existent que dans la PWA installée.
  applicationName: "Christ Libère",
  appleWebApp: {
    capable: true,
    statusBarStyle: "default",
    title: "Christ Libère",
  },
  // ⭐ V3.76 — LOGO « AriseAfrika » MIS À JOUR (2026-09-13) : favicon + icônes
  // LIÉS. Le suffixe ?v=2026-09-13 force le re-téléchargement par les navigateurs
  // qui avaient mis en cache l'ancienne icône (cache immutable 1 an de la
  // config précédente) : le lien <link rel="icon"> émis par Next.js prend le
  // pas sur la requête conventionnelle /favicon.ico.
  manifest: "/manifest.webmanifest",
  icons: {
    icon: [
      { url: "/favicon.ico?v=2026-09-13", sizes: "48x48", type: "image/x-icon" },
      { url: "/icon-32.png?v=2026-09-13", sizes: "96x96", type: "image/png" },
    ],
    apple: [
      { url: "/apple-icon.png?v=2026-09-13", sizes: "180x180", type: "image/png" },
    ],
  },
  openGraph: {
    title: "Mouvement Christ Libère — Au son du chofar",
    description:
      "Enseignements bibliques, lives et témoignages d'Afrika Alkebulane et du Pasteur Kongo — au service du rassemblement des dispersés d'Israël.",
    type: "website",
    locale: "fr_FR",
    siteName: "Mouvement Christ Libère",
    // ⭐ V3.50 — Image de partage (WhatsApp / Facebook / X) : 1200x630
    // régénérée avec le nouveau logo (avant : og-image.png jamais référencé).
    images: [
      {
        url: "/og-image.png?v=2026-09-13",
        width: 1200,
        height: 630,
        alt: "Mouvement Christ Libère — Afrika & Pasteur Kongo",
      },
    ],
  },
  twitter: {
    card: "summary_large_image",
    title: "Mouvement Christ Libère — Au son du chofar",
    description:
      "Enseignements bibliques, lives et témoignages d'Afrika Alkebulane et du Pasteur Kongo — au service du rassemblement des dispersés d'Israël.",
    images: ["/og-image.png?v=2026-09-13"],
  },
};

// ⭐ V3.41 — CLAVIER MOBILE (Yeshua Connect + tous les formulaires du
// site) : par défaut, Android Chrome fait « resizes-visual » — le clavier
// recouvre la mise en page sans la redimensionner (dvh ne suit pas le
// clavier). `interactiveWidget: "resizes-content"` fait redimensionner le
// LAYOUT (et les unités dvh) à l'ouverture du clavier → la zone de saisie
// remonte au-dessus du clavier au lieu d'être recouverte. iOS Safari
// ignore cette option (le hook visualViewport de MessagingView prend le
// relais). Aucun effet sur desktop.
export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  interactiveWidget: "resizes-content",
  // ⭐ V3.50 — Couleur de la barre d'outils du navigateur mobile (Android
  // Chrome / Windows Phone) : pourpre profond du Mouvement, aligné sur le
  // theme_color du manifest PWA.
  themeColor: "#2A0E3D",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="fr" className="dark" suppressHydrationWarning>
      <body
        className={`${playfair.variable} ${dmSans.variable} ${cormorant.variable} ${inter.variable} font-sans antialiased min-h-screen flex flex-col`}
      >
        <ScrollProgress />
        <PageLoader />
        <NextAuthProvider>
          <ServantProvider>
            <LayoutShell>
              {children}
            </LayoutShell>
          </ServantProvider>
        </NextAuthProvider>
        {/* ⭐ V3.24 — DOUBLE Toaster :
            1. Toaster shadcn/Radix (hook use-toast) — existant.
            2. Toaster SONNER — AJOUTÉ : les pages qui appellent
               `toast()` depuis "sonner" (ex. /register) n'étaient
               JAMAIS affichées car ce composant n'était pas monté.
               Conséquence : les erreurs de validation du formulaire
               d'inscription étaient invisibles (« le bouton Créer ne
               fait rien »). Le Toaster sonner est désormais rendu
               pour TOUS les appels toast de sonner de l'application. */}
        <Toaster />
        <SonnerToaster richColors position="top-center" closeButton />
        {/* ⭐ V3.84 — Proposition d'installation PWA du site public :
            toast avec « Installer » + « Ne plus afficher » (voir
            install-toast.tsx pour les conditions d'affichage). */}
        <InstallToast />
        {/* ⭐ V4.10 — SERVICE WORKER « CHRIST LIBÈRE » (scope /) : mode
            hors ligne de l'application (toutes les pages + images) et
            notifications push. Rendu nul, aucun impact visuel. */}
        <ServiceWorkerRegister />
      </body>
    </html>
  );
}
