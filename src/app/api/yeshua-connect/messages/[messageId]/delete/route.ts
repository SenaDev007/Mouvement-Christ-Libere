import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { auth } from "@/auth";
import { ensureMessageDeletionTable } from "@/lib/ensure-schema";

/** Rôles pouvant supprimer n'importe quel message POUR TOUS (modération). */
const PRIVILEGED_ROLES = new Set(["SUPER_ADMIN", "ADMIN", "MODERATOR"]);

/**
 * DELETE /api/yeshua-connect/messages/:messageId/delete
 *
 * ⭐ V4.66 — Sémantique WhatsApp/Telegram complète (web + mobile) :
 *
 *  - SANS `?forEveryone=true`  → « SUPPRIMER POUR MOI » :
 *      le message n'est caché QUE pour l'utilisateur courant (table
 *      MessageDeletion) — quel que soit son AUTEUR (comme Telegram :
 *      je peux retirer de MON fil un message de quelqu'un d'autre).
 *      Le message reste intact pour tous les autres membres. Persisté
 *      SERVEUR → le masquage suit l'utilisateur sur tous ses appareils
 *      (web + mobile), et le GET des messages l'exclut automatiquement.
 *
 *  - AVEC `?forEveryone=true` → « SUPPRIMER POUR TOUS » :
 *      réservé à l'AUTEUR du message ou aux rôles privilégiés
 *      (SUPER_ADMIN / ADMIN / MODERATOR) — soft-delete en base
 *      (isDeleted = true) : le message disparaît pour TOUT LE MONDE
 *      (remplacé par « 🗑️ Message supprimé »).
 *
 * - 🔒 Authentification NextAuth requise.
 * - « Pour moi » : l'utilisateur doit avoir accès au canal du message
 *   (membre ou rôle privilégié) — impossible de cacher un message d'un
 *   canal dont on est exclu.
 */
export async function DELETE(
  _req: NextRequest,
  { params }: { params: Promise<{ messageId: string }> },
) {
  try {
    // 🔒 Authentification NextAuth
    const session = await auth();
    if (!session?.user) {
      return NextResponse.json({ error: "Non authentifié" }, { status: 401 });
    }
    const userId = session.user.id;
    if (!userId) {
      return NextResponse.json({ error: "Non authentifié" }, { status: 401 });
    }
    const userRole = session.user.role;

    const { messageId } = await params;
    const url = new URL(_req.url);
    const forEveryone = url.searchParams.get("forEveryone") === "true";

    const message = await db.message.findUnique({
      where: { id: messageId },
      select: { userId: true, channelId: true, content: true },
    });
    if (!message) {
      return NextResponse.json({ error: "Message introuvable" }, { status: 404 });
    }
    const isAuthor = message.userId === userId;
    const isPrivileged = PRIVILEGED_ROLES.has(userRole || "");

    // ─── « SUPPRIMER POUR TOUS » : auteur ou modérateur ───
    if (forEveryone) {
      if (!isAuthor && !isPrivileged) {
        return NextResponse.json(
          { error: "Vous ne pouvez supprimer pour tous que vos propres messages" },
          { status: 403 },
        );
      }
      const updated = await db.message.update({
        where: { id: messageId },
        data: { isDeleted: true, content: "🗑️ Message supprimé" },
      });

      // ⭐ V2.3 — Audit log : tracer la suppression (extrait conservé pour
      // permettre aux modérateurs de voir ce qui a été retiré).
      try {
        await db.auditLog.create({
          data: {
            action: "MESSAGE_DELETE",
            userId,
            targetId: messageId,
            channelId: message.channelId,
            metadata: {
              forEveryone: true,
              isAuthor,
              moderatorAction: !isAuthor,
              originalContentPreview:
                (message.content || "").substring(0, 200) || null,
            },
          },
        });
      } catch (e) {
        // Ne pas casser la suppression si l'audit log échoue
        console.error("[audit-log/delete] Error:", e);
      }

      return NextResponse.json({ success: true, id: updated.id, scope: "everyone" });
    }

    // ─── « SUPPRIMER POUR MOI » : caché pour cet utilisateur uniquement ───
    // Garde d'accès : membre du canal ou rôle privilégié (même logique de
    // lecture que le GET des messages — un exclu d'un canal ne peut pas
    // « supprimer pour lui » un message qu'il ne voit déjà plus).
    if (!isPrivileged) {
      const membership = await db.channelMember.findUnique({
        where: { channelId_userId: { channelId: message.channelId, userId } },
        select: { userId: true },
      });
      if (!membership) {
        const channelInfo = await db.channel.findUnique({
          where: { id: message.channelId },
          select: { isDirect: true, isRestricted: true, type: true },
        });
        // Les canaux publics à auto-join restent permis (le GET auto-joins
        // aussi) ; les privés/restreints sont fermés aux non-membres.
        if (
          channelInfo &&
          (channelInfo.isDirect ||
            channelInfo.isRestricted ||
            channelInfo.type === "RESTRICTED")
        ) {
          return NextResponse.json(
            { error: "Vous n'avez pas accès à ce message" },
            { status: 403 },
          );
        }
      }
    }

    await ensureMessageDeletionTable();
    try {
      await db.$executeRawUnsafe(
        `INSERT INTO "MessageDeletion" ("messageId", "userId")
         VALUES ($1, $2)
         ON CONFLICT ("messageId", "userId") DO NOTHING`,
        messageId,
        userId,
      );
    } catch (e) {
      console.error("[yeshua-connect/delete-for-me] Error:", e);
      return NextResponse.json(
        { error: "Impossible de supprimer ce message pour le moment" },
        { status: 500 },
      );
    }

    return NextResponse.json({ success: true, id: messageId, scope: "me" });
  } catch (error) {
    console.error("[yeshua-connect/delete] Error:", error);
    return NextResponse.json({ error: "Erreur" }, { status: 500 });
  }
}
