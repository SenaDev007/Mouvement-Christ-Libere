import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { auth } from "@/auth";
import { ensureChannelAvatarUrl, ensureChannelIsDirectColumn, ensureChannelIsIntercessionColumn, ensureMessageDeletionTable, ensureVoiceVideoColumns, ensureV29Schema, ensureUserBlockTable } from "@/lib/ensure-schema";

/** Rôles pouvant voir les canaux RESTRICTED (pasteurs / modération). */
const PRIVILEGED_ROLES = new Set(["SUPER_ADMIN", "ADMIN", "MODERATOR"]);

/** ⭐ V3.30 — Rôles voyant le canal dédié d'intercession « Sujets de
 * prière » (directive pasteur : seulement les admins et super admins —
 * ni les MODERATORs, ni les membres, ni les déposants eux-mêmes). */
const ROLES_CANAL_INTERCESSION = new Set(["SUPER_ADMIN", "ADMIN"]);

/**
 * GET /api/yeshua-connect/conversations
 *
 * Récupère tous les canaux de communication visibles pour l'utilisateur
 * courant, avec le dernier message + le nombre de membres.
 *
 * - 🔒 Authentification requise (NextAuth).
 * - 🔒 Les canaux RESTRICTED (type === "RESTRICTED" ou isRestricted === true)
 *   ne sont retournés que si l'utilisateur est SUPER_ADMIN, ADMIN ou MODERATOR.
 * - 🔒 ⭐ V3.20 — CONFIDENTIALITÉ DES PRIVÉS : les conversations DIRECT
 *   (isDirect = true, créées via /conversations/dm) ne sont retournées
 *   qu'à leurs DEUX membres — PAS MÊME aux admins (directive : « un
 *   message privé entre deux membres ne devrait même pas être vu par les
 *   admins »). Auparavant : findMany global → tout le monde voyait tous
 *   les privés des autres dans sa sidebar.
 *
 * Response: Array<{
 *   id: string;
 *   type: ConversationType;  // mappé depuis ChannelType
 *   name: string;
 *   description?: string;
 *   isEncrypted: boolean;
 *   createdAt: string;
 *   updatedAt: string;
 *   lastMessageAt?: string;
 *   lastMessagePreview?: string;
 *   lastMessageSenderId?: string;
 *   participants: ChatParticipant[];
 *   unreadCount: number;  // ⭐ V2.1 — calculé via ChannelMember.lastReadAt
 *   lastReadAt?: string;  // ⭐ V2.1 — date du dernier message lu (pour sync client)
 * }>
 */
export async function GET(_req: NextRequest) {
  try {
    // 🔒 Authentification NextAuth
    const session = await auth();
    if (!session?.user) {
      return NextResponse.json({ error: "Non authentifié" }, { status: 401 });
    }
    const userId = session.user.id;
    const userRole = session.user.role;
    const canSeeRestricted = PRIVILEGED_ROLES.has(userRole || "");
    const canSeeIntercession = ROLES_CANAL_INTERCESSION.has(userRole || "");

    // ⭐ V2.6.1 — Auto-réparation : si `db:push` n'a pas été lancé en prod,
    // la colonne avatarUrl (V2.5) manque et tout le findMany échoue (500
    // → Yeshua Connect s'affiche vide). Idempotent + mémoïsé par instance.
    await ensureChannelAvatarUrl();
    // ⭐ V3.20 — Auto-réparation colonne isDirect (confidentialité des
    // privés) : le findMany ci-dessous sélectionne TOUTES les colonnes
    // scalaires → sans ceci, 500 si la base n'est pas migrée.
    await ensureChannelIsDirectColumn();
    // ⭐ V2.7 — Auto-réparation colonne videoMode (le findMany renvoie toutes
    // les colonnes scalaires → sans ceci, 500 si la base n'est pas migrée)
    await ensureVoiceVideoColumns();
    // ⭐ V2.9 — Présence (User.lastSeenAt) : sans Socket.io déployé, le
    // « N en ligne » et les badges de présence reposent sur cette colonne.
    await ensureV29Schema();

    // ⭐ V4.21 — MESSAGES PROGRAMMÉS SUPPRIMÉS : le dispatch opportuniste qui
    // vivait ici (1 scan ScheduledMessage par poll de sidebar, 82 150 scans
    // en 9,5 jours) est retiré — c'était l'un des plus gros réveils de la
    // base Neon (facture 158 $/3 mois). Plus aucun scan ici : la route ne
    // fait que son travail (canaux, unread, présence).

    // ⭐ V3.5 — Blocage des membres : sans la table UserBlock, les requêtes
    // ci-dessous échoueraient — l'auto-réparation la crée au premier appel.
    // (échec DDL purement loggué → l'application retombe sur « aucun bloc »)
    let iBlockIds = new Set<string>();
    let blockMeIds = new Set<string>();
    try {
      await ensureUserBlockTable();
      const [iBlockRows, blockMeRows] = await Promise.all([
        db.$queryRawUnsafe<Array<{ blockedId: string }>>(
          `SELECT "blockedId" FROM "UserBlock" WHERE "blockerId" = $1`, userId,
        ),
        db.$queryRawUnsafe<Array<{ blockerId: string }>>(
          `SELECT "blockerId" FROM "UserBlock" WHERE "blockedId" = $1`, userId,
        ),
      ]);
      iBlockIds = new Set(iBlockRows.map((r) => r.blockedId));
      blockMeIds = new Set(blockMeRows.map((r) => r.blockerId));
    } catch {
      // table absente — traité comme « aucun blocage » (dégradation douce)
    }
    // ⭐ V2.9 — Marquer l'utilisateur comme EN LIGNE (ce GET est appelé au
    // chargement, au focus et par le polling de secours toutes les ~10 s →
    // il sert aussi de heartbeat de présence, en plus du POST /presence).
    const now = new Date();
    const PRESENCE_WINDOW_MS = 90_000; // 90 s
    await db.user.update({
      where: { id: userId },
      data: { lastSeenAt: now },
    }).catch(() => {
      // colonne absente (instance froide avant ensure) — non bloquant
    });

    // ⭐ V3.30 — Auto-réparation colonne isIntercession (le findMany
    // ci-dessous renvoie toutes les colonnes scalaires → 500 si absente,
    // et le filtre du canal dédié repose dessus).
    await ensureChannelIsIntercessionColumn();

    // ⭐ V4.66 — « SUPPRIMER POUR MOI » PERSISTÉ : l'aperçu de la liste
    // (lastMessagePreview) ne doit pas révéler un message que
    // l'utilisateur a retiré de son fil. On charge d'abord la liste, puis
    // on remplace le dernier message par le prochain visible quand c'est
    // nécessaire (best-effort, table MessageDeletion absente = aucun filtre).
    await ensureMessageDeletionTable();
    const deletedForMeIds = new Set<string>();
    try {
      const rows = await db.$queryRawUnsafe<Array<{ messageId: string }>>(
        `SELECT "messageId" FROM "MessageDeletion" WHERE "userId" = $1`,
        userId,
      );
      for (const r of rows) deletedForMeIds.add(r.messageId);
    } catch {
      // table absente / instance froide — aucun masquage (dégradation douce)
    }

    // Charger les canaux + membres + dernier message en une seule requête
    const channels = await db.channel.findMany({
      // Filtrer les canaux RESTRICTED pour les utilisateurs non privilégiés.
      // ⭐ V3.30 — Et le canal dédié d'intercession pour tous SAUF les
      // SUPER_ADMIN/ADMIN (les déposants ne doivent même pas le voir).
      where: canSeeRestricted
        ? canSeeIntercession
          ? {}
          : { isIntercession: false }
        : { isRestricted: false, type: { not: "RESTRICTED" }, isIntercession: false },
      orderBy: [{ communityId: "asc" }, { order: "asc" }],
      include: {
        members: {
          include: {
            user: { select: { id: true, name: true, avatarUrl: true, role: true, lastSeenAt: true } },
          },
        },
        messages: {
          orderBy: { createdAt: "desc" },
          take: 1,
          include: {
            user: { select: { id: true, name: true } },
          },
        },
        community: { select: { id: true, name: true } },
      },
    });

    // ⭐ V3.20 — CONFIDENTIALITÉ : un PRIVÉ (isDirect) n'est listé qu'à ses
    // 2 membres — SANS exception pour les rôles privilégiés. Les canaux
    // et groupes publics restent visibles de tous (modèle communauté).
    const visibleChannels = channels.filter((ch) => {
      if (!ch.isDirect) return true;
      return ch.members.some((m) => m.userId === userId);
    });

    // ⭐ V4.66 — APERÇU COHÉRENT : si le dernier message d'un canal fait
    // partie de ceux que l'utilisateur a supprimés POUR LUI, on le remplace
    // par le prochain message qu'il a réellement le droit de voir (sinon
    // la liste affiche un aperçu d'un message absent du fil).
    const affectedChannels = visibleChannels.filter(
      (ch) => ch.messages[0] && deletedForMeIds.has(ch.messages[0].id),
    );
    if (affectedChannels.length > 0) {
      const notIn = Array.from(deletedForMeIds);
      await Promise.all(
        affectedChannels.map(async (ch) => {
          const next = await db.message.findMany({
            where: { channelId: ch.id, isDeleted: false, id: { notIn } },
            orderBy: { createdAt: "desc" },
            take: 1,
            include: { user: { select: { id: true, name: true } } },
          });
          (ch as unknown as { messages: unknown[] }).messages = next;
        }),
      );
    }

    // ⭐ V2.1 — Pré-charger le lastReadAt de l'utilisateur courant pour
    // tous les canaux dont il est membre, en une seule requête.
    const myMemberships = await db.channelMember.findMany({
      where: { userId },
      select: { channelId: true, lastReadAt: true },
    });
    const lastReadMap = new Map<string, Date | null>();
    for (const m of myMemberships) {
      lastReadMap.set(m.channelId, m.lastReadAt);
    }

    // ⭐ V2.1 — Pour chaque canal, compter les messages non lus en une seule
    // requête agrégée (createdAt > lastReadAt AND senderId != userId).
    // On lance les compteurs en parallèle pour ne pas sérialiser les requêtes.
    const unreadCountEntries = await Promise.all(
      visibleChannels.map(async (ch) => {
        const lastReadAt = lastReadMap.get(ch.id) ?? null;
        // Si pas de lastReadAt ET l'utilisateur est membre, on compte tous les
        // messages qu'il n'a jamais "lus". Pour un modérateur non-membre on
        // reste à 0 (il n'est pas censé avoir des unread sur un canal qu'il
        // ne suit pas activement).
        if (!lastReadAt) {
          // Vérifier s'il est membre — si oui, tous les messages sont non lus
          const isMember = ch.members.some((m) => m.userId === userId);
          if (!isMember) return [ch.id, 0] as const;
        }
        const count = await db.message.count({
          where: {
            channelId: ch.id,
            isDeleted: false,
            // ⚠️ Le champ Prisma s'appelle `userId` (FK vers User), pas
            // `senderId` (qui est uniquement un alias côté frontend).
            // On exclut les messages de l'utilisateur courant du compteur
            // d'unread (ses propres messages sont toujours "lus").
            userId: { not: userId },
            ...(lastReadAt ? { createdAt: { gt: lastReadAt } } : {}),
          },
        });
        return [ch.id, count] as const;
      }),
    );
    const unreadCounts = new Map<string, number>(unreadCountEntries);

    // Mapper vers le format ChatConversation attendu par le frontend
    const conversations = visibleChannels.map((ch) => {
      const lastMsg = ch.messages[0];
      // Mapper ChannelType → ConversationType
      let convType: "CHANNEL" | "GROUP" | "DIRECT" | "PASTORS" | "VOICE";
      if (ch.type === "VOICE") convType = "VOICE";
      else if (ch.type === "ANNOUNCEMENT") convType = "CHANNEL";
      else if (ch.type === "RESTRICTED") convType = "PASTORS";
      else if (ch.members.length > 2) convType = "GROUP";
      else convType = "DIRECT";

      const lastReadAt = lastReadMap.get(ch.id) ?? null;
      const unreadCount = unreadCounts.get(ch.id) ?? 0;

      return {
        id: ch.id,
        type: convType,
        // ⭐ V3.7 — Canal restreint (cercle des pasteurs) : le client n'ouvre
        // l'onglet « Inviter » qu'aux administrateurs principaux
        // (SUPER_ADMIN/ADMIN), qui ajoutent qui ils veulent.
        isRestricted: ch.isRestricted === true || ch.type === "RESTRICTED",
        // ⭐ V3.20 — Privé 1-1 : le front masque l'onglet Inviter et traite
        // la conversation comme confidentielle (bulles, titre interlocuteur).
        isDirect: ch.isDirect === true,
        name: ch.name,
        description: ch.description ?? undefined,
        // ⭐ V2.5 — Photo du canal (uploadée depuis le back-office)
        avatarUrl: ch.avatarUrl ?? undefined,
        // ⭐ V2.7 — Mode vidéo du canal vocal (bascule admin façon WhatsApp)
        videoMode: ch.videoMode === true,
        createdBy: ch.members[0]?.userId ?? "",
        createdAt: ch.createdAt.toISOString(),
        updatedAt: ch.updatedAt.toISOString(),
        lastMessageAt: lastMsg?.createdAt.toISOString(),
        lastMessagePreview: lastMsg?.content?.substring(0, 80) ?? undefined,
        lastMessageSenderId: lastMsg?.userId,
        participants: ch.members.map((m) => ({
          userId: m.user.id,
          role: m.role,
          // ⭐ V3.13 — Rôle GLOBAL du compte (UserRole) : les super admins
          // (Afrika, Pasteur Kongo) figurent dans la section « Admin » de
          // TOUS les canaux avec l'icône distinctive, même si leur rôle
          // de canal est simple « MEMBER » — « eux ne doivent pas être mis
          // dans la catégorie des membres ».
          userRole: m.user.role,
          joinedAt: m.joinedAt.toISOString(),
          muted: false,
          name: m.user.name ?? "Membre",
          avatarUrl: m.user.avatarUrl ?? undefined,
          roleLabel: m.role,
          // ⭐ V3.5 — Statut de blocage (sécurité des privés) : grise/active
          // les actions « message privé » / « appeler » du panneau des membres.
          blockedByMe: iBlockIds.has(m.user.id),
          hasBlockedMe: blockMeIds.has(m.user.id),
          // ⭐ V2.9 — Présence RÉELLE (fini le `online: false` figé) :
          // User.lastSeenAt < 90 s = en ligne. Le client la rafraîchit via
          // le heartbeat /presence + ce GET. Sans Socket.io, c'est la
          // source de vérité des « N en ligne ».
          online: !!(m.user as { lastSeenAt?: Date | null }).lastSeenAt
            && (now.getTime() - new Date((m.user as { lastSeenAt?: Date | null }).lastSeenAt!).getTime()) < PRESENCE_WINDOW_MS,
        })),
        isEncrypted: ch.isEncrypted,
        // ⭐ V2.1 — unreadCount calculé depuis lastReadAt sur ChannelMember
        unreadCount,
        // ⭐ V2.1 — lastReadAt exposé pour permettre au client de calculer
        // les unread en temps réel (messages reçus via Socket.io).
        lastReadAt: lastReadAt?.toISOString() ?? undefined,
      };
    });

    return NextResponse.json(conversations);
  } catch (error) {
    console.error("[yeshua-connect/conversations] Error:", error);
    return NextResponse.json(
      { error: "Erreur lors de la récupération des conversations" },
      { status: 500 },
    );
  }
}
