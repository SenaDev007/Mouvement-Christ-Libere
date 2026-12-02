/**
 * ⭐ V4.55 — ICÔNE OFFICIELLE WHATSAPP (glyphe vectoriel du logo).
 *
 * Demande explicite du pasteur : remplacer l'icône générique par
 * l'icône OFFICIELLE de WhatsApp sur les cartes de contact (page
 * /contribuer, bannière DONATION, aperçu back-office). Le glyphe est le
 * tracé vectoriel du logo WhatsApp ; la pastille utilise la couleur
 * officielle #25D366.
 */
export function IconeWhatsApp({
  className,
  pastille = false,
}: {
  className?: string;
  /** true → la pastille ronde verte officielle derrière le glyphe blanc. */
  pastille?: boolean;
}) {
  const glyphe = (
    <svg
      viewBox="0 0 32 32"
      className={pastille ? "w-[62%] h-[62%] text-white" : className}
      fill="currentColor"
      aria-hidden="true"
      focusable="false"
    >
      <path d="M16.004 3.2c-7.06 0-12.8 5.74-12.8 12.8 0 2.26.6 4.46 1.72 6.4L3.2 28.8l6.56-1.68a12.76 12.76 0 0 0 6.24 1.6h.004c7.06 0 12.8-5.74 12.8-12.8s-5.74-12.8-12.8-12.8zm0 23.48h-.004a10.64 10.64 0 0 1-5.42-1.48l-.39-.23-4.02 1.03 1.07-3.92-.25-.4a10.63 10.63 0 0 1-1.63-5.68c0-5.87 4.78-10.64 10.65-10.64 2.84 0 5.51 1.11 7.52 3.12a10.57 10.57 0 0 1 3.11 7.53c0 5.88-4.78 10.65-10.64 10.65zm5.84-7.97c-.32-.16-1.89-.93-2.18-1.04-.29-.11-.5-.16-.72.16-.21.32-.83 1.04-1.02 1.25-.19.21-.37.24-.69.08-.32-.16-1.35-.5-2.57-1.59-.95-.85-1.59-1.9-1.78-2.22-.19-.32-.02-.49.14-.65.14-.14.32-.37.48-.56.16-.19.21-.32.32-.53.11-.21.05-.4-.03-.56-.08-.16-.72-1.73-.98-2.37-.26-.62-.52-.54-.72-.55h-.61c-.21 0-.56.08-.85.4-.29.32-1.11 1.09-1.11 2.65 0 1.56 1.14 3.07 1.3 3.28.16.21 2.24 3.42 5.42 4.8.76.33 1.35.52 1.81.67.76.24 1.45.21 2 .13.61-.09 1.89-.77 2.16-1.52.27-.75.27-1.39.19-1.52-.08-.13-.29-.21-.61-.37z" />
    </svg>
  );

  if (!pastille) return glyphe;

  // Pastille ronde officielle (vert WhatsApp #25D366).
  return (
    <span
      className={`inline-flex items-center justify-center rounded-full bg-[#25D366] ${className}`}
    >
      {glyphe}
    </span>
  );
}
