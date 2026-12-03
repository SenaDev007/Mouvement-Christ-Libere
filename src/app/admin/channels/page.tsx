import { db } from "@/lib/db";
import { ensureChannelIsDirectColumn, ensureChannelIsIntercessionColumn } from "@/lib/ensure-schema";
import { ChannelsAdminClient, type AdminChannelItem } from "@/components/admin/channels-admin-client";

export const dynamic = "force-dynamic";

/**
 * ⭐ V2.5 — Module Canaux du back-office.
 *
 * - Création / modification en modal professionnel (plus de page /new)
 * - Photo des canaux (Channel.avatarUrl)
 * - Synchronisation directe avec Yeshua Connect : la messagerie lit
 *   exactement cette même table Channel via /api/yeshua-connect/conversations
 *
 * ⭐ V4.81 — Les MESSAGES PRIVÉS ne figurent plus dans la liste :
 * les conversations 1-à-1 créées par la messagerie de l'application
 * (Channel.isDirect = true) sont des données de messagerie privée, pas
 * des canaux administrables — elles sont filtrées à la source. Les
 * canaux réels (texte, vocal, vidéo, annonces, restreints) restent tous
 * visibles et éditables.
 */
export default async function AdminChannelsPage() {
  // ⭐ V3.20 — Auto-réparation colonne isDirect (findMany sans select).
  await ensureChannelIsDirectColumn();
  // ⭐ V3.30 — Auto-réparation colonne isIntercession (findMany sans select
  // → renvoie toutes les colonnes scalaires, dont la nouvelle).
  await ensureChannelIsIntercessionColumn();
  const [channels, communities] = await Promise.all([
    db.channel.findMany({
      // ⭐ V4.81 — isDirect: false → on retire les conversations privées
      // (messages privés de la messagerie mobile) de la liste des canaux.
      where: { isDirect: false },
      orderBy: [{ communityId: "asc" }, { order: "asc" }],
      include: {
        community: { select: { id: true, name: true } },
        _count: { select: { messages: true, members: true } },
      },
    }),
    db.community.findMany({ orderBy: { name: "asc" } }),
  ]);

  const items: AdminChannelItem[] = channels.map((c) => ({
    id: c.id,
    name: c.name,
    description: c.description,
    communityId: c.communityId,
    communityName: c.community.name,
    type: c.type,
    isEncrypted: c.isEncrypted,
    isRestricted: c.isRestricted,
    order: c.order,
    avatarUrl: c.avatarUrl,
    memberCount: c._count.members,
    messageCount: c._count.messages,
  }));

  const communityOptions = communities.map((c) => ({ id: c.id, name: c.name }));

  return (
    <ChannelsAdminClient
      channels={items}
      communities={communityOptions}
    />
  );
}
