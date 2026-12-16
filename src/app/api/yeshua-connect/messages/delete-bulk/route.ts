import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { auth } from "@/auth";
import { ensureMessageDeletionTable } from "@/lib/ensure-schema";

/** Rôles pouvant supprimer n'importe quel message POUR TOUS (modération). */
const PRIVILEGED_ROLES = new Set(["SUPER_ADMIN", "ADMIN", "MODERATOR"]);

/** Plafond de sécurité : 200 messages par appel (l'UI n'en propose pas plus). */
const MAX_IDS = 200;

/**
 * POST /api/yeshua-connect/messages/delete-bulk
 *
 * ⭐ V4.66 — SUPPRESSION MULTIPLE façon Telegram/WhatsApp : l'utilisateur
 * sélectionne plusieurs messages (texte, audio, image, vidéo, document,
 * verset, sondage… — tous les types) puis les supprime en UNE action.
 *
 * Body: { ids: string[], forEveryone?: boolean }
 *
 *  - forEveryone=false (défaut) → « SUPPRIMER POUR MOI » pour CHAQUE
 *    message sélectionné, quel que soit son auteur : lignes
 *    MessageDeletion pour l'utilisateur courant — les autres membres
 *    continuent de voir tous ces messages.
 *
 *  - forEveryone=true → « SUPPRIMER POUR TOUS » : chaque message doit
 *    être de l'utilisateur OU l'utilisateur doit être privilégié
 *    (SUPER_ADMIN / ADMIN / MODERATOR). Les messages non autorisés sont
 *    IGNORÉS (pas d'échec global) et renvoyés dans `deniedIds` — comme
 *    WhatsApp qui retire silencieusement les options non permises.
 *
 * Réponse: { success, deletedIds, deniedIds, scope }
 */
export async function POST(req: NextRequest) {
  try {
    const session = await auth();
    if (!session?.user) {
      return NextResponse.json({ error: "Non authentifié" }, { status: 401 });
    }
    const userId = session.user.id;
    if (!userId) {
      return NextResponse.json({ error: "Non authentifié" }, { status: 401 });
    }
    const isPrivileged = PRIVILEGED_ROLES.has(session.user.role || "");

    const body = await req.json().catch(() => ({}));
    const ids: unknown = body?.ids;
    const forEveryone = body?.forEveryone === true;

    if (!Array.isArray(ids) || ids.length === 0) {
      return NextResponse.json({ error: "Aucun message sélectionné" }, { status: 400 });
    }
    const cleanIds = Array.from(new Set(ids.filter((v): v is string => typeof v === "string" && v.length > 0)));
    if (cleanIds.length === 0) {
      return NextResponse.json({ error: "Aucun message sélectionné" }, { status: 400 });
    }
    if (cleanIds.length > MAX_IDS) {
      return NextResponse.json(
        { error: `Trop de messages d'un coup (${cleanIds.length}) — maximum ${MAX_IDS}` },
        { status: 400 },
      );
    }

    // Vérifier les messages existants (et leur auteur + canal pour l'audit)
    const messages = await db.message.findMany({
      where: { id: { in: cleanIds } },
      select: { id: true, userId: true, channelId: true, isDeleted: true },
    });
    const byId = new Map(messages.map((m) => [m.id, m]));

    if (forEveryone) {
      const allowedIds = messages
        .filter((m) => m.userId === userId || isPrivileged)
        .map((m) => m.id);
      const deniedIds = cleanIds.filter((id) => !allowedIds.includes(id));

      if (allowedIds.length > 0) {
        await db.message.updateMany({
          where: { id: { in: allowedIds } },
          data: { isDeleted: true, content: "🗑️ Message supprimé" },
        });

        // Audit : une ligne par message (même motif que la suppression unitaire).
        try {
          await db.auditLog.createMany({
            data: allowedIds.map((id) => ({
              action: "MESSAGE_DELETE",
              userId,
              targetId: id,
              channelId: byId.get(id)?.channelId,
              metadata: {
                forEveryone: true,
                bulk: true,
                count: allowedIds.length,
                isAuthor: byId.get(id)?.userId === userId,
                moderatorAction: byId.get(id)?.userId !== userId,
              },
            })),
          });
        } catch (e) {
          console.error("[audit-log/delete-bulk] Error:", e);
        }
      }

      return NextResponse.json({
        success: true,
        scope: "everyone",
        deletedIds: allowedIds,
        deniedIds,
      });
    }

    // ─── « POUR MOI » : lignes MessageDeletion pour l'utilisateur courant ───
    await ensureMessageDeletionTable();
    try {
      // ON CONFLICT DO NOTHING : les doublons (message déjà caché) sont
      // ignorés — l'opération est idempotente, comme DELETE pour tous.
      await db.$executeRawUnsafe(
        `INSERT INTO "MessageDeletion" ("messageId", "userId")
         SELECT x, $2::text
         FROM unnest($1::text[]) AS t(x)
         ON CONFLICT ("messageId", "userId") DO NOTHING`,
        cleanIds,
        userId,
      );
    } catch (e) {
      console.error("[yeshua-connect/delete-bulk for-me] Error:", e);
      return NextResponse.json(
        { error: "Impossible de supprimer ces messages pour le moment" },
        { status: 500 },
      );
    }

    // Tous les messages existants sont cachés pour l'utilisateur ; les
    // ids inconnus (déjà purgés) sont simplement ignorés.
    return NextResponse.json({
      success: true,
      scope: "me",
      deletedIds: cleanIds.filter((id) => byId.has(id)),
      deniedIds: [],
    });
  } catch (error) {
    console.error("[yeshua-connect/delete-bulk] Error:", error);
    return NextResponse.json({ error: "Erreur" }, { status: 500 });
  }
}
