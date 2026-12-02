"use client";

/**
 * ⭐ V4.55 — PAGE « SOUTENIR » REFONDUE (directive du pasteur : « je ne
 * veux plus voir l'ancien héros ni le formulaire de don — il ne reste
 * que ce que nous avons fait avec l'affiche »).
 *
 * Cette page ne contient PLUS :
 *   · l'ancien héros (PageHero) — supprimé ;
 *   · le formulaire de don (type, montants, nom/email, passerelles
 *     FedaPay/Paystack) et toute la stack de PAIEMENT EN LIGNE —
 *     supprimés définitivement.
 *
 * Elle contient UNIQUEMENT :
 *   · l'AFFICHE « DONATION » — image ÉDITABLE au back-office
 *     (/admin/parametres → upload, SiteSetting « affiche_donation ») ;
 *   · les contacts WhatsApp du secrétariat — ÉDITABLES au back-office
 *     (/admin/parametres) avec l'ICÔNE OFFICIELLE de WhatsApp ;
 *   · les textes exacts de l'affiche.
 */

import {
  CONTACTS_DON_DEFAUTS,
  lienWa,
  type ContactDon,
  type ContactsDon,
} from "@/lib/contacts-don-partages";
import { IconeWhatsApp } from "@/components/site/icone-whatsapp";

interface ContribuerViewProps {
  /** Affiche « DONATION » éditable (/admin/parametres → SiteSetting). */
  afficheDonation: string;
  /** Contacts de don éditables (/admin/parametres → SiteSetting). */
  contactsDon?: ContactsDon;
}

export function ContribuerView({
  afficheDonation,
  contactsDon,
}: ContribuerViewProps) {
  // Cartes WhatsApp (défauts = affiche officielle), jamais de lien invalide.
  const contacts = contactsDon ?? CONTACTS_DON_DEFAUTS;
  const cartesContacts: ContactDon[] = [contacts.reine, contacts.afrika].filter(
    (c) => c && c.telephone && lienWa(c.telephone)
  );

  return (
    <div className="min-h-screen bg-[#2A0E3D] relative overflow-hidden">
      {/* Halos violet/or style affiche */}
      <div className="absolute -top-24 left-1/4 w-[420px] h-[420px] bg-[#C9A227]/10 rounded-full blur-[130px] pointer-events-none" />
      <div className="absolute top-1/3 right-0 w-96 h-96 bg-[#8C5FA8]/15 rounded-full blur-[120px] pointer-events-none" />
      <div className="absolute bottom-0 left-0 w-80 h-80 bg-[#C9A227]/10 rounded-full blur-[110px] pointer-events-none" />

      <div className="container mx-auto max-w-4xl px-4 py-14 md:py-20 relative z-10">
        {/* ── En-tête : les EXACTS textes de l'affiche ── */}
        <div className="text-center">
          <p className="text-[10px] uppercase tracking-[0.25em] text-[#DDBE55]/80 font-sans font-bold mb-3">
            Arise Afrika · Ésaïe 61 — Mouvement Christ Libéré
          </p>
          <h1 className="font-serif font-black text-5xl sm:text-6xl md:text-7xl tracking-tight text-transparent bg-clip-text bg-gradient-to-b from-[#DDBE55] via-[#C9A227] to-[#A3821C] drop-shadow-[0_2px_6px_rgba(0,0,0,0.45)]">
            DONATION
          </h1>
          <p className="font-serif italic text-base sm:text-lg md:text-xl text-[#FAF6EF]/90 mt-5 leading-relaxed">
            Pour tous vos dons et soutiens pour l&apos;œuvre de Dieu.
          </p>
        </div>

        {/* ── L'AFFICHE (image éditable au back-office) ── */}
        <div className="mt-10 rounded-3xl border-[3px] border-[#C9A227] bg-gradient-to-br from-[#3D1A54] via-[#2A0E3D] to-[#1A0826] p-4 sm:p-6 md:p-8 shadow-2xl relative overflow-hidden">
          {/* Rayons dorés discrets (comme l'affiche) */}
          <div
            className="absolute inset-0 opacity-[0.07] pointer-events-none"
            style={{
              background:
                "repeating-conic-gradient(from 0deg at 50% 0%, #C9A227 0deg 4deg, transparent 4deg 14deg)",
            }}
          />
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={afficheDonation}
            alt="Affiche DONATION du Mouvement Christ Libère — contacts WhatsApp du secrétariat pour vos dons et soutiens"
            className="relative w-full rounded-2xl shadow-xl"
          />
        </div>

        {/* ── Contacts WhatsApp (logo officiel — éditables au back-office) ── */}
        <div className="mt-10 max-w-md mx-auto space-y-3.5">
          {cartesContacts.map((contact) => {
            const lien = lienWa(contact.telephone) || "#";
            return (
              <a
                key={`${contact.nom}-${contact.telephone}`}
                href={lien}
                target="_blank"
                rel="noopener noreferrer"
                className="flex items-center gap-4 px-5 py-4 rounded-2xl bg-[#FAF3DC] border-2 border-[#C9A227] shadow-lg hover:bg-white transition-colors"
              >
                <IconeWhatsApp pastille className="w-11 h-11 shrink-0" />
                <span className="min-w-0">
                  <span className="block font-serif text-lg sm:text-xl font-black text-[#2A0E3D] leading-tight">
                    {contact.telephone}
                  </span>
                  <span className="block text-xs font-semibold text-[#A3821C] uppercase tracking-wide mt-0.5">
                    {contact.nom} · WhatsApp
                  </span>
                </span>
              </a>
            );
          })}
        </div>

        {/* ── Signature + verset ── */}
        <div className="text-center mt-10">
          <p className="font-serif italic text-sm sm:text-base text-[#DDBE55]">
            « Ensemble, soutenons l&apos;œuvre de Dieu ! »
          </p>
          <p className="font-serif italic text-xs sm:text-sm text-[#FAF6EF]/70 mt-4 leading-relaxed max-w-xl mx-auto">
            « Que chacun donne comme il l&apos;a résolu en son cœur, sans
            tristesse ni contrainte ; car Dieu aime celui qui donne avec
            joie. » — 2 Corinthiens 9:7
          </p>
        </div>
      </div>
    </div>
  );
}
