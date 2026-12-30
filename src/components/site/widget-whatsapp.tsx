"use client";

import { useEffect, useState } from "react";
import { IconeWhatsApp } from "@/components/site/icone-whatsapp";
import { CONTACTS_WHATSAPP_SITE } from "@/lib/contacts-whatsapp-site";
import { lienWa } from "@/lib/contacts-don-partages";

/**
 * ⭐ V4.69 — WIDGET WHATSAPP PUBLIC (bouton flottant coin droit + panneau
 * de choix du correspondant).
 *
 * Demande du pasteur : sur le site PUBLIC, un widget WhatsApp avec le
 * logo officiel, ancré dans le coin droit, pour que toute personne
 * voulant entrer en contact avec l'un des services puisse le faire
 * DIRECTEMENT. Au clic sur l'icône : le panneau affiche les noms
 * (Sœur Afrika / Pasteur KONGO) — la personne choisit son correspondant
 * puis est redirigée dans son WhatsApp via le lien officiel wa.me.
 *
 * Contraintes respectées :
 *  · ZÉRO requête serveur / base de données : composant 100 % client,
 *    liens wa.me statiques (politique de sommeil Neon/Railway V4.68 —
 *    le widget ne doit jamais réveiller Neon au rendu d'une page) ;
 *  · Masqué sur les pages immersives /live/* et /yeshua-connect
 *    (décidé dans layout-shell.tsx, même logique que le footer) ;
 *  · Icône = glyphe vectoriel officiel (IconeWhatsApp, V4.55) sur
 *    pastille verte #25D366 ;
 *  · Fermeture : croix, clic hors panneau ou touche Échap ;
 *  · Aucune dépendance serveur, aucun état global — simple, léger,
 *    rendu identique mobile et desktop (safe-area iOS respectée).
 */
export function WidgetWhatsApp() {
  const [ouvert, setOuvert] = useState(false);

  // Échap = fermeture clavier (accessibilité), uniquement panneau ouvert.
  useEffect(() => {
    if (!ouvert) return;
    const surTouche = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOuvert(false);
    };
    window.addEventListener("keydown", surTouche);
    return () => window.removeEventListener("keydown", surTouche);
  }, [ouvert]);

  return (
    <div
      className="fixed right-4 bottom-[max(1.25rem,env(safe-area-inset-bottom))] sm:right-6 sm:bottom-6 z-[70] print:hidden"
      data-widget-whatsapp
    >
      {/* Voile invisible : clic hors panneau = fermeture (desktop + tactile). */}
      {ouvert && (
        <button
          type="button"
          aria-hidden="true"
          tabIndex={-1}
          onClick={() => setOuvert(false)}
          className="fixed inset-0 z-[65] cursor-default"
        />
      )}

      {/* ── Panneau de choix du correspondant ─────────────────────────── */}
      {ouvert && (
        <div
          role="dialog"
          aria-label="Choisissez votre correspondant WhatsApp"
          className="absolute right-0 bottom-[calc(100%+0.85rem)] z-[70] w-[min(19rem,calc(100vw-2rem))] origin-bottom-right overflow-hidden rounded-2xl border border-[#8A8378]/20 bg-[#1C0F2D]/95 shadow-2xl shadow-black/50 backdrop-blur-md animate-in fade-in-0 zoom-in-95 slide-in-from-bottom-2 duration-200"
        >
          {/* En-tête */}
          <div className="flex items-start justify-between gap-2 border-b border-[#8A8378]/15 px-4 py-3">
            <div className="min-w-0">
              <p className="text-sm font-bold text-white">
                Écrivez-nous sur WhatsApp
              </p>
              <p className="mt-0.5 text-xs text-[#B8B0C6]">
                Choisissez votre correspondant
              </p>
            </div>
            <button
              type="button"
              onClick={() => setOuvert(false)}
              aria-label="Fermer le panneau WhatsApp"
              className="shrink-0 rounded-full p-1.5 text-[#B8B0C6] transition-colors hover:bg-white/10 hover:text-white"
            >
              <svg
                viewBox="0 0 24 24"
                className="h-4 w-4"
                fill="none"
                stroke="currentColor"
                strokeWidth={2}
                strokeLinecap="round"
                aria-hidden="true"
              >
                <path d="M18 6 6 18M6 6l12 12" />
              </svg>
            </button>
          </div>

          {/* Correspondants (Sœur Afrika d'abord — ordre du pasteur) */}
          <div className="flex flex-col gap-1 p-2">
            {CONTACTS_WHATSAPP_SITE.map((contact) => {
              const lien = lienWa(contact.telephone);
              if (!lien) return null;
              return (
                <a
                  key={contact.code}
                  href={lien}
                  target="_blank"
                  rel="noopener noreferrer"
                  onClick={() => setOuvert(false)}
                  className="group flex items-center gap-3 rounded-xl px-2.5 py-2.5 transition-colors hover:bg-[#25D366]/10 focus-visible:bg-[#25D366]/10 focus-visible:outline-none"
                >
                  <IconeWhatsApp pastille className="h-11 w-11 shrink-0" />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[15px] font-semibold text-white">
                      {contact.nom}
                    </span>
                    <span className="block truncate text-xs text-[#B8B0C6]">
                      {contact.role} · {contact.telephone}
                    </span>
                  </span>
                  <svg
                    viewBox="0 0 24 24"
                    className="h-4 w-4 shrink-0 text-[#25D366] transition-transform duration-200 group-hover:translate-x-0.5"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth={2}
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    aria-hidden="true"
                  >
                    <path d="M5 12h14M13 6l6 6-6 6" />
                  </svg>
                </a>
              );
            })}
          </div>

          {/* Note bas de panneau */}
          <p className="border-t border-[#8A8378]/15 px-4 py-2.5 text-center text-[11px] leading-snug text-[#8A8378]">
            Vous serez redirigé directement dans votre WhatsApp.
          </p>
        </div>
      )}

      {/* ── Bouton flottant (logo officiel WhatsApp) ──────────────────── */}
      <button
        type="button"
        onClick={() => setOuvert((v) => !v)}
        aria-expanded={ouvert}
        aria-haspopup="dialog"
        aria-label="Nous écrire sur WhatsApp"
        className="relative flex h-14 w-14 items-center justify-center rounded-full bg-[#25D366] text-white shadow-xl shadow-black/40 transition-transform duration-200 hover:scale-105 active:scale-95"
      >
        {!ouvert && (
          <span
            aria-hidden="true"
            className="absolute inset-0 rounded-full bg-[#25D366] opacity-30 animate-ping motion-reduce:animate-none"
          />
        )}
        <IconeWhatsApp className="relative h-8 w-8 text-white" />
      </button>
    </div>
  );
}
