"use client";

import { useState } from "react";
import Image from "next/image";
import { PageHero } from "@/components/site/page-hero";
import { HeroConfig } from "@/lib/hero-defaults";
import { PremiumSectionHeading } from "@/components/premium/section-heading";
import { SectionDivider, QuoteBlock } from "@/components/premium/section-divider";
import {
  FileText,
  Banknote,
  ShieldCheck,
  Loader2,
  AlertCircle,
  HandCoins,
  Wheat,
  Gift,
  Smartphone,
  Globe,
  Mail,
  User,
  Clock3,
  MessageCircle,
} from "lucide-react";
import {
  CONTACTS_DON_DEFAUTS,
  lienWa,
  type ContactDon,
  type ContactsDon,
} from "@/lib/contacts-don-partages";
import { cn } from "@/lib/utils";

/**
 * ⭐ V3.82 — Page publique « Contribuer » : vraies passerelles de paiement.
 *
 * Refonte complète de l'ancien formulaire de simulation :
 *   ① intention claire — Offrande / Dîme / Don (les trois catégories
 *      retrouvées telles quelles au niveau de la trésorerie) ;
 *   ② montant en FCFA (suggestions + libre) ;
 *   ③ coordonnées — email obligatoire (envoi du reçu), nom optionnel ;
 *   ④ DEUX canaux réels, deux boutons distincts :
 *        · FedaPay — Côte d'Ivoire / Afrique de l'Ouest (Mobile Money
 *          MTN, Orange, Moov, Wave + cartes régionales) ;
 *        · Paystack — international (Visa / Mastercard, partout).
 *   ⑤ redirection immédiate vers la page de paiement du prestataire ;
 *      la confirmation n'appartient qu'au webhook signé (jamais au
 *      retour navigateur) — voir /contribuer/merci.
 */

type TypeDon = "offrande" | "dime" | "don";
type ProviderId = "fedapay" | "paystack";

/**
 * ⭐ V4.51 — PAIEMENTS EN LIGNE SUSPENDUS (demande pastorale) : les
 * passerelles FedaPay / Paystack sont branchées mais les fonctionnalités
 * de paiement ne sont PAS encore ouvertes. Un bandeau l'annonce sur la
 * page, les deux canaux sont désactivés et l'API /api/dons/initier
 * refuse toute création (garde serveur). Passer à `true` — front ET
 * API en même temps — pour rouvrir le flux complet.
 */
const PAIEMENT_EN_LIGNE_ACTIF = false;

const TYPES_DON: Array<{
  id: TypeDon;
  label: string;
  sousTitre: string;
  verset: string;
  reference: string;
  icon: typeof HandCoins;
}> = [
  {
    id: "offrande",
    label: "Offrande",
    sousTitre: "Un cœur reconnaissant",
    verset: "« Offrez à Dieu des sacrifices d'actions de grâces. »",
    reference: "Psaume 50:14",
    icon: HandCoins,
  },
  {
    id: "dime",
    label: "Dîme",
    sousTitre: "La part fidèle",
    verset: "« Apportez tout le dixième à la maison du trésor. »",
    reference: "Malachie 3:10",
    icon: Wheat,
  },
  {
    id: "don",
    label: "Don",
    sousTitre: "Un soutien libre",
    verset: "« Dieu aime celui qui donne avec joie. »",
    reference: "2 Corinthiens 9:7",
    icon: Gift,
  },
];

const MONTANTS_SUGGERES = [2000, 5000, 10000, 25000];

const CANAUX: Array<{
  id: ProviderId;
  titre: string;
  zone: string;
  detail: string;
  bouton: string;
  chargement: string;
  icon: typeof Smartphone;
}> = [
  {
    id: "fedapay",
    titre: "FedaPay",
    zone: "Côte d'Ivoire · Afrique de l'Ouest",
    detail:
      "Mobile Money (MTN, Orange, Moov, Wave) et cartes bancaires régionales.",
    // ⭐ V3.83 — Libellé simple « Payer » (directive) : la carte elle-même
    // précise la zone et le prestataire — le bouton reste sobre.
    bouton: "Payer",
    // ⭐ V3.85 — le widget FedaPay s'ouvre SUR LA PAGE (modèle Academia-Helm).
    chargement: "Ouverture du paiement…",
    icon: Smartphone,
  },
  {
    id: "paystack",
    titre: "Paystack",
    zone: "International",
    detail:
      "Cartes Visa / Mastercard émises n'importe où dans le monde — règlement en FCFA.",
    bouton: "Payer",
    chargement: "Redirection en cours…",
    icon: Globe,
  },
];

/** Libellés des types de don (description du paiement FedaPay). */
const LIBELLES_TYPES: Record<TypeDon, string> = {
  offrande: "Offrande",
  dime: "Dîme",
  don: "Don",
};

// ── ⭐ V3.85/V3.87 — Widget FedaPay checkout.js (modèle Academia-Helm) ─────
// Le script officiel est chargé UNE fois par page, à la demande, et le widget
// s'ouvre en surcouche SUR LA PAGE : le donateur ne quitte plus le site.
//
// ⭐ V3.87 — FORME RÉELLE du callback onComplete (lue dans le source de
// checkout.js v1.1.7) : le widget appelle
//   onComplete({ reason: "CHECKOUT_COMPLETED" | "DIALOG DISMISSED",
//                transaction: { id, status, … } })
// L'identifiant de transaction est dans retour.transaction.id (et SON statut
// dans retour.transaction.status — "approved" / "transferred" / "declined" /
// "pending"), PAS au premier niveau de l'objet.
interface RetourWidgetFedapay {
  reason?: string;
  transaction?: {
    id?: string | number;
    status?: string;
    [cle: string]: unknown;
  };
  [cle: string]: unknown;
}

interface FenetreFedaPay {
  FedaPay?: {
    init: (options: Record<string, unknown>) => {
      open: () => void;
    };
  };
}

let promesseCheckout: Promise<void> | null = null;

function chargerCheckoutFedapay(): Promise<void> {
  if (promesseCheckout) return promesseCheckout;
  promesseCheckout = new Promise((resoudre, rejeter) => {
    const fenetre = window as unknown as FenetreFedaPay;
    if (fenetre.FedaPay) {
      resoudre();
      return;
    }
    const script = document.createElement("script");
    script.src = "https://cdn.fedapay.com/checkout.js?v=1.1.7";
    script.async = true;
    script.onload = () => resoudre();
    script.onerror = () =>
      rejeter(new Error("Chargement du module FedaPay impossible."));
    document.head.appendChild(script);
  });
  return promesseCheckout;
}

/** Regroupement des milliers à espace fine insécable — « 10 000 ». */
function formaterFcfa(montant: number): string {
  return Math.round(Math.abs(montant))
    .toString()
    .replace(/\B(?=(\d{3})+(?!\d))/g, "\u202F");
}

export function ContribuerView({
  hero,
  contactsDon,
}: {
  hero: HeroConfig;
  /* ⭐ V4.54 — contacts de don ÉDITABLES (/admin/parametres → SiteSetting,
     passés par la page serveur) : les numéros de la bannière DONATION ne
     sont plus codés en dur — défauts = affiche officielle en repli. */
  contactsDon?: ContactsDon;
}) {
  // Cartes WhatsApp de la bannière DONATION (défauts = affiche officielle),
  // filtrées pour ne JAMAIS rendre un lien wa.me invalide.
  const contacts = contactsDon ?? CONTACTS_DON_DEFAUTS;
  const cartesContacts: ContactDon[] = [contacts.reine, contacts.afrika].filter(
    (c) => c && c.telephone && lienWa(c.telephone)
  );
  const [typeDon, setTypeDon] = useState<TypeDon>("don");
  const [montantChoisi, setMontantChoisi] = useState<number | null>(5000);
  const [montantLibre, setMontantLibre] = useState("");
  const [email, setEmail] = useState("");
  const [nom, setNom] = useState("");
  const [soumission, setSoumission] = useState<ProviderId | null>(null);
  const [erreur, setErreur] = useState<string | null>(null);
  // ⭐ V3.87 — Phase affichée sur le bouton pendant la confirmation serveur
  // (le widget est terminé, le serveur vérifie auprès de FedaPay ~1-3 s).
  const [phaseConfirmation, setPhaseConfirmation] = useState(false);

  const montantFinal = montantLibre ? parseInt(montantLibre, 10) : montantChoisi;
  const montantOk =
    montantFinal !== null &&
    Number.isInteger(montantFinal) &&
    montantFinal >= 100 &&
    montantFinal <= 5_000_000;

  const emailOk = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email.trim());

  const demarrerPaiement = async (provider: ProviderId) => {
    setErreur(null);
    // ⭐ V4.51 — double protection : le flux est suspendu au niveau UI
    // (bandeau + boutons désactivés) ET ici, au cas où.
    if (!PAIEMENT_EN_LIGNE_ACTIF) {
      setErreur(
        "Le paiement en ligne n'est pas encore disponible — merci de votre patience."
      );
      return;
    }
    if (!montantOk) {
      setErreur(
        "Choisissez un montant valide (nombre entier, entre 100 et 5 000 000 FCFA)."
      );
      return;
    }
    if (!emailOk) {
      setErreur(
        "Une adresse email valide est requise : c'est là que votre reçu sera envoyé."
      );
      return;
    }
    setSoumission(provider);
    try {
      const reponse = await fetch("/api/dons/initier", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          provider,
          type_don: typeDon,
          montant: montantFinal,
          devise: "XOF",
          email: email.trim(),
          nom: nom.trim() || undefined,
        }),
      });
      const corps = (await reponse.json().catch(() => ({}))) as {
        paymentUrl?: string;
        reference?: string;
        mode?: "widget";
        publicKey?: string;
        error?: string;
      };
      if (!reponse.ok || (!corps.paymentUrl && !corps.publicKey)) {
        setSoumission(null);
        setErreur(
          corps.error ||
            "Le paiement n'a pas pu être initié — réessayez dans un instant."
        );
        return;
      }

      // ── ⭐ V3.85 — MODE WIDGET FedaPay (modèle Academia-Helm) ──
      // Le paiement s'ouvre en surcouche SUR LA PAGE : aucune redirection,
      // aucune dépendance à la forme des réponses de l'API serveur FedaPay.
      if (corps.mode === "widget" && corps.publicKey && corps.reference) {
        const referenceDon = corps.reference;
        const montantDon = montantFinal as number;
        try {
          await chargerCheckoutFedapay();
        } catch {
          setSoumission(null);
          setErreur(
            "Le module de paiement FedaPay n'a pas pu être chargé — vérifiez votre connexion puis réessayez."
          );
          return;
        }
        const fenetre = window as unknown as FenetreFedaPay;
        if (!fenetre.FedaPay) {
          setSoumission(null);
          setErreur(
            "Le module de paiement FedaPay est indisponible — réessayez dans un instant."
          );
          return;
        }
        const widget = fenetre.FedaPay.init({
          public_key: corps.publicKey,
          transaction: {
            amount: montantDon,
            // Même format que le flux serveur — le webhook (secours)
            // retrouve la référence interne depuis la description.
            description: `${LIBELLES_TYPES[typeDon]} — ${referenceDon}`.slice(
              0,
              100
            ),
          },
          customer: {
            ...(nom.trim() ? { firstname: nom.trim().slice(0, 80) } : {}),
            email: email.trim(),
          },
          onComplete: (retour: RetourWidgetFedapay) => {
            // Annulation : le donateur a fermé le widget sans payer
            // (valeur exacte du source checkout.js : "DIALOG DISMISSED" ;
            // "USERCANCELLED" conservé pour compatibilité documentaire).
            if (
              retour?.reason === "DIALOG DISMISSED" ||
              retour?.reason === "USERCANCELLED"
            ) {
              setSoumission(null);
              setErreur(
                "Paiement annulé — votre don n'a pas été débité. Vous pouvez réessayer quand vous le souhaitez."
              );
              return;
            }
            // ⭐ V3.87 — Paiement terminé : l'identifiant de transaction vit
            // dans retour.transaction.id (source checkout.js v1.1.7) — c'est
            // LUI que le serveur vérifie auprès de FedaPay avec la clé
            // secrète. Le statut du widget n'est qu'un indice (journalisé,
            // jamais cru — seul FedaPay tranche côté serveur).
            const transactionWidget = retour?.transaction;
            const fedapayRef =
              transactionWidget?.id !== undefined &&
              transactionWidget?.id !== null
                ? String(transactionWidget.id).slice(0, 120)
                : null;
            const statutWidget =
              typeof transactionWidget?.status === "string"
                ? transactionWidget.status.slice(0, 40)
                : null;
            (async () => {
              setPhaseConfirmation(true);
              try {
                // 12 s max : si la confirmation serveur traîne (FedaPay
                // lent), on part quand même vers la page merci — elle
                // re-vérifie d'elle-même toutes les 4 s (V3.87).
                await fetch("/api/dons/fedapay/confirmation", {
                  method: "POST",
                  headers: { "Content-Type": "application/json" },
                  body: JSON.stringify({
                    reference: referenceDon,
                    fedapayRef,
                    statutWidget,
                  }),
                  signal: AbortSignal.timeout(12_000),
                });
              } catch {
                // Best-effort : la page merci scrute le statut réel et le
                // serveur re-vérifie de lui-même auprès de FedaPay (V3.87)
                // — le webhook signé reste le canal de secours.
              } finally {
                window.location.assign(
                  `/contribuer/merci?ref=${encodeURIComponent(referenceDon)}`
                );
              }
            })();
          },
        });
        widget.open();
        return;
      }

      // ── Flux redirection (Paystack, ou FedaPay sans clé publique) ──
      if (corps.paymentUrl) {
        window.location.assign(corps.paymentUrl);
        return;
      }
      setSoumission(null);
      setErreur(
        "Le paiement n'a pas pu être initié — réessayez dans un instant."
      );
    } catch {
      setSoumission(null);
      setErreur(
        "Connexion impossible au serveur — vérifiez votre réseau puis réessayez."
      );
    }
  };

  return (
    <div>
      <PageHero
        imageSrc={hero.backgroundImage}
        kicker={hero.kicker}
        title={hero.title}
        subtitle={hero.subtitle}
        primaryCta={hero.ctaLabel ? { label: hero.ctaLabel, href: hero.ctaHref } : undefined}
        secondaryCta={hero.cta2Label ? { label: hero.cta2Label, href: hero.cta2Href } : undefined}
      />

      {/* ══════════════════════ DONATION — AFFICHE OFFICIELLE ══════════════════════
          ⭐ V4.53 — REFONTE alignée sur l'affiche officielle du ministère :
          violet impérial + or sacré, titre « DONATION », les MÊMES textes
          (« Pour tous vos dons et soutiens pour l'œuvre de Dieu. » /
          « Ensemble, soutenons l'œuvre de Dieu ! ») et les numéros WhatsApp
          CLIQUABLES. ⭐ V4.54 — les NUMÉROS ne sont plus codés en dur :
          ils viennent du back-office (/admin/parametres → SiteSetting,
          passés par la page serveur) — changer un numéro là les met à jour
          ICI, sur la landing et sur le mobile. Le formulaire ci-dessous est
          conservé intégralement (paiements en ligne suspendus). */}
      <section className="py-16 md:py-20 bg-[#2A0E3D] relative overflow-hidden">
        {/* Halos violet/or style affiche */}
        <div className="absolute -top-24 left-1/4 w-[420px] h-[420px] bg-[#C9A227]/10 rounded-full blur-[130px] pointer-events-none" />
        <div className="absolute bottom-0 right-10 w-80 h-80 bg-[#8C5FA8]/15 rounded-full blur-[110px] pointer-events-none" />

        <div className="container mx-auto max-w-5xl px-4 relative z-10">
          <div className="rounded-3xl border-[3px] border-[#C9A227] bg-gradient-to-br from-[#3D1A54] via-[#2A0E3D] to-[#1A0826] p-6 sm:p-10 md:p-12 shadow-2xl relative overflow-hidden">
            {/* Rayons dorés discrets (comme l'affiche) */}
            <div
              className="absolute inset-0 opacity-[0.07] pointer-events-none"
              style={{
                background:
                  "repeating-conic-gradient(from 0deg at 50% 0%, #C9A227 0deg 4deg, transparent 4deg 14deg)",
              }}
            />

            <div className="relative grid lg:grid-cols-2 gap-8 lg:gap-12 items-center">
              {/* Colonne texte — textes exacts de l'affiche */}
              <div className="text-center lg:text-left">
                <p className="text-[10px] uppercase tracking-[0.25em] text-[#DDBE55]/80 font-sans font-bold mb-3">
                  Arise Afrika · Ésaïe 61 — Mouvement Christ Libéré
                </p>
                <h2 className="font-serif font-black text-4xl sm:text-5xl md:text-6xl tracking-tight text-transparent bg-clip-text bg-gradient-to-b from-[#DDBE55] via-[#C9A227] to-[#A3821C] drop-shadow-[0_2px_6px_rgba(0,0,0,0.45)]">
                  DONATION
                </h2>
                <p className="font-serif italic text-base sm:text-lg text-[#FAF6EF]/90 mt-4 leading-relaxed">
                  Pour tous vos dons et soutiens pour l&apos;œuvre de Dieu.
                </p>

                {/* Les numéros — LIENS WHATSAPP CLIQUABLES (éditables au
                    back-office /admin/parametres — V4.54) */}
                <div className="mt-7 space-y-3.5 text-left">
                  {cartesContacts.map((contact) => {
                    const lien = lienWa(contact.telephone) || "#";
                    return (
                      <a
                        key={`${contact.nom}-${contact.telephone}`}
                        href={lien}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="flex items-center gap-4 px-5 py-3.5 rounded-2xl bg-[#FAF3DC] border-2 border-[#C9A227] shadow-lg hover:bg-white transition-colors group"
                      >
                        <span className="flex items-center justify-center w-11 h-11 rounded-full bg-[#5B7052] text-white shrink-0 group-hover:scale-105 transition-transform">
                          <MessageCircle className="w-5 h-5" />
                        </span>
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

                <p className="font-serif italic text-sm sm:text-base text-[#C9A227] mt-6">
                  « Ensemble, soutenons l&apos;œuvre de Dieu ! »
                </p>
                <a
                  href="#don"
                  className="inline-flex items-center gap-2 mt-5 px-6 py-3 rounded-full bg-[#C9A227] text-[#2A0E3D] font-sans font-bold text-sm shadow-xl hover:bg-[#DDBE55] transition-colors"
                >
                  Utiliser le formulaire ci-dessous
                  <Banknote className="w-4 h-4 shrink-0" />
                </a>
              </div>

              {/* Colonne image — l'affiche officielle */}
              <div className="relative mx-auto w-full max-w-md">
                <div className="rounded-2xl overflow-hidden border-2 border-[#C9A227] shadow-2xl">
                  <Image
                    src="/affiche-donation.jpg"
                    alt="Affiche DONATION du Mouvement Christ Libère — contacts WhatsApp du secrétariat pour vos dons et soutiens"
                    width={1080}
                    height={720}
                    className="w-full h-auto"
                    priority
                  />
                </div>
                <p className="text-[10px] text-center text-[#FAF6EF]/60 mt-3 font-sans">
                  Affiche officielle « DONATION » — Arise Afrika · Ésaïe 61
                </p>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* ════════════════════════ FORMULAIRE DE DON ════════════════════════ */}
      <section id="don" className="bg-[#FAF6EF] py-20 md:py-24">
        <div className="container mx-auto max-w-3xl px-4">
          <PremiumSectionHeading
            center
            kicker="Offrande · Dîme · Don"
            title="Faire un don"
            subtitle="Précisez votre intention, choisissez votre montant, puis payez depuis l'Afrique de l'Ouest ou depuis l'étranger. Chaque don est catégorisé et retrouvé tel quel dans la comptabilité du ministère."
          />

          <form
            className="card-gold-top p-6 md:p-10"
            onSubmit={(e) => e.preventDefault()}
          >
            {/* ── ⭐ V4.51 — bandeau « paiements suspendus » : les
                fonctionnalités de paiement en ligne ne sont pas encore
                ouvertes — l'utilisateur doit le savoir d'emblée. ── */}
            {!PAIEMENT_EN_LIGNE_ACTIF && (
              <div
                role="status"
                className="mb-8 flex items-start gap-3 px-5 py-4 rounded-2xl border-2 border-[#C9A227]/45 bg-[#C9A227]/10"
              >
                <AlertCircle className="w-5 h-5 text-[#A3821C] flex-shrink-0 mt-0.5" />
                <div className="min-w-0">
                  <p className="text-sm font-bold text-[#1E0F2B]">
                    Paiement en ligne indisponible pour le moment
                  </p>
                  <p className="text-sm text-[#1E0F2B]/75 leading-relaxed mt-1">
                    Les paiements sécurisés (Mobile Money et carte bancaire)
                    seront ouverts prochainement. En attendant, votre don et
                    votre soutien peuvent être envoyés via WhatsApp aux
                    contacts du secrétariat ci-dessus (Sœur Reine ou Sœur
                    Afrika), remis lors des cultes ou auprès du secrétariat du
                    Mouvement.
                  </p>
                </div>
              </div>
            )}

            {/* ── ① Intention : offrande / dîme / don ── */}
            <fieldset className="mb-8">
              <legend className="text-xs uppercase tracking-[0.18em] text-[#8A8378] font-semibold mb-3">
                <span className="text-[#A3821C] font-bold">①</span>&nbsp; Votre intention
              </legend>
              <div className="grid gap-3">
                {TYPES_DON.map((t) => {
                  const Icon = t.icon;
                  const actif = typeDon === t.id;
                  return (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => setTypeDon(t.id)}
                      aria-pressed={actif}
                      className={cn(
                        "w-full text-left px-5 py-4 rounded-2xl border transition-all group flex items-start gap-4",
                        actif
                          ? "border-[#C9A227] bg-[#C9A227]/10 shadow-[0_0_20px_rgba(201,162,39,0.2)]"
                          : "border-[#8A8378]/30 hover:border-[#C9A227]/50 hover:bg-[#C9A227]/5"
                      )}
                    >
                      <span
                        className={cn(
                          "mt-0.5 w-10 h-10 rounded-xl flex items-center justify-center flex-shrink-0 transition-colors",
                          actif
                            ? "bg-[#C9A227] text-[#1E0F2B]"
                            : "bg-[#8A8378]/10 text-[#8A8378] group-hover:text-[#C9A227] group-hover:bg-[#C9A227]/15"
                        )}
                      >
                        <Icon className="w-5 h-5" />
                      </span>
                      <span className="min-w-0">
                        <span className="flex items-baseline gap-2 flex-wrap">
                          <span
                            className={cn(
                              "font-serif text-lg font-semibold",
                              actif ? "text-[#A3821C]" : "text-[#2A0E3D]"
                            )}
                          >
                            {t.label}
                          </span>
                          <span className="text-xs text-[#8A8378] font-medium">
                            {t.sousTitre}
                          </span>
                        </span>
                        <span className="block mt-1 text-xs text-[#1E0F2B]/60 italic leading-relaxed">
                          {t.verset}&nbsp;
                          <span className="not-italic text-[#8A8378] font-semibold">
                            {t.reference}
                          </span>
                        </span>
                      </span>
                    </button>
                  );
                })}
              </div>
            </fieldset>

            {/* ── ② Montant ── */}
            <fieldset className="mb-8">
              <legend className="text-xs uppercase tracking-[0.18em] text-[#8A8378] font-semibold mb-3">
                <span className="text-[#A3821C] font-bold">②</span>&nbsp; Votre montant
              </legend>
              <div className="grid grid-cols-2 md:grid-cols-4 gap-3 mb-4">
                {MONTANTS_SUGGERES.map((montant) => {
                  const actif = montantChoisi === montant && !montantLibre;
                  return (
                    <button
                      key={montant}
                      type="button"
                      onClick={() => {
                        setMontantChoisi(montant);
                        setMontantLibre("");
                      }}
                      aria-pressed={actif}
                      className={cn(
                        "px-3 py-4 rounded-2xl border text-center transition-all group",
                        actif
                          ? "border-[#C9A227] bg-[#C9A227]/10 shadow-[0_0_20px_rgba(201,162,39,0.2)]"
                          : "border-[#8A8378]/30 hover:border-[#C9A227]/50 hover:bg-[#C9A227]/5"
                      )}
                    >
                      <div
                        className={cn(
                          "font-serif text-xl md:text-2xl font-semibold transition-colors",
                          actif ? "text-[#A3821C]" : "text-[#2A0E3D] group-hover:text-[#C9A227]"
                        )}
                      >
                        {formaterFcfa(montant)}
                      </div>
                      <div className="text-[10px] uppercase tracking-wider text-[#8A8378] font-semibold mt-0.5">
                        FCFA
                      </div>
                    </button>
                  );
                })}
              </div>
              <div className="flex items-center gap-2">
                <input
                  type="number"
                  min={100}
                  max={5000000}
                  step={100}
                  inputMode="numeric"
                  value={montantLibre}
                  onChange={(e) => {
                    setMontantLibre(e.target.value);
                    setMontantChoisi(null);
                  }}
                  placeholder="Ou un montant libre"
                  aria-label="Montant libre en FCFA"
                  className="flex-1 min-w-0 px-4 py-3.5 rounded-2xl border border-[#8A8378]/30 bg-[#FAF6EF] text-[#1E0F2B] placeholder:text-[#8A8378]/60 focus:outline-none focus:border-[#C9A227] focus:ring-2 focus:ring-[#C9A227]/20 transition-all"
                />
                <span className="text-[#8A8378] font-semibold text-sm whitespace-nowrap">
                  FCFA
                </span>
              </div>
              <p className="text-xs text-[#8A8378] mt-2 italic">
                Aucun montant minimum imposé — ce que votre cœur décide, librement.
              </p>
            </fieldset>

            {/* ── ③ Coordonnées ── */}
            <fieldset className="mb-8">
              <legend className="text-xs uppercase tracking-[0.18em] text-[#8A8378] font-semibold mb-3">
                <span className="text-[#A3821C] font-bold">③</span>&nbsp; Vos coordonnées
              </legend>
              <div className="grid md:grid-cols-2 gap-3">
                <div>
                  <label
                    htmlFor="don-email"
                    className="flex items-center gap-1.5 text-xs font-semibold text-[#2A0E3D] mb-1.5"
                  >
                    <Mail className="w-3.5 h-3.5 text-[#C9A227]" />
                    Email <span className="text-[#C9A227]">*</span>
                  </label>
                  <input
                    id="don-email"
                    type="email"
                    required
                    autoComplete="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="vous@exemple.com"
                    className="w-full px-4 py-3.5 rounded-2xl border border-[#8A8378]/30 bg-[#FAF6EF] text-[#1E0F2B] placeholder:text-[#8A8378]/60 focus:outline-none focus:border-[#C9A227] focus:ring-2 focus:ring-[#C9A227]/20 transition-all"
                  />
                </div>
                <div>
                  <label
                    htmlFor="don-nom"
                    className="flex items-center gap-1.5 text-xs font-semibold text-[#2A0E3D] mb-1.5"
                  >
                    <User className="w-3.5 h-3.5 text-[#C9A227]" />
                    Nom <span className="text-[#8A8378] font-normal">(optionnel)</span>
                  </label>
                  <input
                    id="don-nom"
                    type="text"
                    autoComplete="name"
                    maxLength={80}
                    value={nom}
                    onChange={(e) => setNom(e.target.value)}
                    placeholder="Votre nom"
                    className="w-full px-4 py-3.5 rounded-2xl border border-[#8A8378]/30 bg-[#FAF6EF] text-[#1E0F2B] placeholder:text-[#8A8378]/60 focus:outline-none focus:border-[#C9A227] focus:ring-2 focus:ring-[#C9A227]/20 transition-all"
                  />
                </div>
              </div>
              <p className="text-xs text-[#8A8378] mt-2 italic flex items-center gap-1.5">
                <Clock3 className="w-3.5 h-3.5 flex-shrink-0" />
                Votre reçu est envoyé par email dès que le paiement est confirmé.
              </p>
            </fieldset>

            {/* ── ④ Canal de paiement : deux boutons distincts ── */}
            <fieldset>
              <legend className="text-xs uppercase tracking-[0.18em] text-[#8A8378] font-semibold mb-3">
                <span className="text-[#A3821C] font-bold">④</span>&nbsp; Votre moyen de paiement
              </legend>
              <div className="grid md:grid-cols-2 gap-3">
                {CANAUX.map((canal) => {
                  const Icon = canal.icon;
                  const enCours = soumission === canal.id;
                  // ⭐ V4.51 — les canaux restent DÉSACTIVÉS tant que les
                  // paiements en ligne ne sont pas ouverts (drapeau partagé).
                  const pret =
                    PAIEMENT_EN_LIGNE_ACTIF && montantOk && emailOk && !soumission;
                  // ⭐ V3.87 — Pendant la confirmation FedaPay (après la
                  // fermeture du widget), le bouton affiche une phase dédiée
                  // plutôt que « Ouverture du paiement… ».
                  const libellePhase =
                    enCours && phaseConfirmation && canal.id === "fedapay"
                      ? "Confirmation de votre paiement…"
                      : canal.chargement;
                  return (
                    <button
                      key={canal.id}
                      type="button"
                      disabled={!pret || Boolean(soumission)}
                      onClick={() => demarrerPaiement(canal.id)}
                      className={cn(
                        "w-full text-left p-5 rounded-2xl border-2 transition-all group",
                        "border-[#2A0E3D] bg-[#2A0E3D] text-[#FAF6EF] hover:border-[#C9A227] hover:bg-[#341549]",
                        "disabled:opacity-50 disabled:cursor-not-allowed disabled:hover:bg-[#2A0E3D] disabled:hover:border-[#2A0E3D]"
                      )}
                    >
                      <span className="flex items-center justify-between mb-3">
                        <span className="flex items-center gap-2">
                          <Icon className="w-5 h-5 text-[#C9A227]" />
                          <span className="font-serif text-lg font-semibold">
                            {canal.titre}
                          </span>
                        </span>
                        {enCours && (
                          <Loader2 className="w-4 h-4 animate-spin text-[#C9A227]" />
                        )}
                      </span>
                      <span className="block text-[10px] uppercase tracking-[0.15em] font-bold text-[#C9A227] mb-1.5">
                        {canal.zone}
                      </span>
                      <span className="block text-xs text-[#FAF6EF]/75 leading-relaxed mb-4">
                        {canal.detail}
                      </span>
                      <span
                        className={cn(
                          "flex items-center justify-center gap-2 w-full px-4 py-3 rounded-xl font-semibold text-sm transition-colors",
                          "bg-[#2A0E3D] text-[#DDBE55] group-hover:bg-[#3D1A54]"
                        )}
                      >
                        {enCours ? (
                          <>
                            <Loader2 className="w-4 h-4 animate-spin" />
                            {libellePhase}
                          </>
                        ) : !PAIEMENT_EN_LIGNE_ACTIF ? (
                          <>
                            <Banknote className="w-4 h-4" />
                            Indisponible pour le moment
                          </>
                        ) : (
                          <>
                            <Banknote className="w-4 h-4" />
                            {canal.bouton}
                          </>
                        )}
                      </span>
                    </button>
                  );
                })}
              </div>

              {/* Erreur (message du serveur, en français, actionnable) */}
              {erreur && (
                <div
                  role="alert"
                  className="mt-4 flex items-start gap-3 px-4 py-3.5 rounded-2xl border border-red-300 bg-red-50"
                >
                  <AlertCircle className="w-5 h-5 text-red-600 flex-shrink-0 mt-0.5" />
                  <p className="text-sm text-red-800 leading-relaxed">{erreur}</p>
                </div>
              )}

              <p className="text-xs text-[#8A8378] mt-4 text-center italic flex items-center justify-center gap-1.5 flex-wrap">
                <ShieldCheck className="w-3.5 h-3.5 flex-shrink-0" />
                Paiement sécurisé — FedaPay s'ouvre directement ici (Mobile
                Money, carte) ; Paystack vous redirige vers sa plateforme.
                Aucune donnée bancaire ne transite par nos serveurs.
              </p>
            </fieldset>
          </form>

          {/* Transparence */}
          <div className="mt-8 p-6 bg-[#2A0E3D]/5 border border-[#C9A227]/20 rounded-2xl text-center">
            <FileText className="w-6 h-6 text-[#C9A227] mx-auto mb-3" />
            <p className="text-sm text-[#1E0F2B]/80 mb-3 leading-relaxed">
              Offrandes, dîmes et dons sont enregistrés dans la comptabilité du
              ministère, catégorie par catégorie. L&apos;usage des fonds est publié
              chaque année, avec transparence totale.
            </p>
          </div>
        </div>
      </section>

      <SectionDivider variant="ornament" />

      {/* Citation */}
      <section className="bg-[#2A0E3D] py-24 md:py-32 relative overflow-hidden">
        <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-[800px] h-[400px] bg-[#C9A227]/5 blur-[100px] rounded-full pointer-events-none" />
        <div className="relative">
          <QuoteBlock
            text="Que chacun donne comme il l'a résolu en son cœur, sans tristesse ni contrainte ; car Dieu aime celui qui donne avec joie."
            reference="2 Corinthiens 9:7"
            variant="dark"
          />
        </div>
      </section>
    </div>
  );
}
