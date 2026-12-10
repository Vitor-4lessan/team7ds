import { keepPreviousData, useInfiniteQuery, useQuery } from "@tanstack/react-query";
import type { DiscordLinkCode, DivisionMoveResult } from "@shared/api-types";
import type {
  AdminField,
  AdminPermission,
  MemberFlag,
  MemberStatus,
  NotificationTab,
  OverrideChoice,
  SubadminPermission,
} from "@shared/constants";
import type { AddContactBody, SettingsPatch } from "@shared/schemas";
import { api } from "@/lib/api";
import { useApiMutation } from "@/lib/mutation";
import { invalidateAfter, keys, POLL_MS } from "@/lib/query";

export const useModSettings = () => useQuery({ queryKey: keys.modSettings, queryFn: api.modSettings });
export const useModSlots = () => useQuery({ queryKey: keys.modSlots, queryFn: api.modSlots });
export const useModSheet = () => useQuery({ queryKey: keys.modSheet, queryFn: api.modSheet, refetchInterval: POLL_MS });
export const useDivisions = () => useQuery({ queryKey: keys.modDivisions, queryFn: api.modDivisions });
export const useDiscordStatus = () =>
  useQuery({ queryKey: keys.modDiscord, queryFn: api.discordStatus, refetchInterval: POLL_MS });
export const usePermissions = () => useQuery({ queryKey: keys.modPermissions, queryFn: api.permissions });
export const useBanRequests = (status: "PENDING" | "ALL") =>
  useQuery({ queryKey: [...keys.modBans, status], queryFn: () => api.banRequests(status) });
export function useNotifications(tab: NotificationTab) {
  return useInfiniteQuery({
    queryKey: keys.notifications(tab),
    queryFn: ({ pageParam }) => api.notifications({ tab, before: pageParam }),
    initialPageParam: undefined as number | undefined,
    getNextPageParam: (last) => last.nextCursor ?? undefined,
    refetchInterval: tab === "PENDING" ? POLL_MS : false,
  });
}

export function useModMembers(status: MemberStatus | "ALL", q: string, noDivision = false) {
  return useInfiniteQuery({
    queryKey: [...keys.modMembers(status, q), noDivision],
    queryFn: ({ pageParam }) =>
      api.modMembers({
        status: status === "ALL" ? undefined : status,
        q: q || undefined,
        noDivision,
        before: pageParam,
      }),
    initialPageParam: undefined as number | undefined,
    getNextPageParam: (last) => last.nextCursor ?? undefined,
    placeholderData: keepPreviousData,
  });
}

const settingsKeys = [keys.modSettings, keys.staffSummary, keys.staffEvaluation, keys.public];

export const usePatchSettings = () =>
  useApiMutation<SettingsPatch>({
    fn: (body) => api.patchSettings(body),
    invalidate: settingsKeys,
    success: "Configuração salva.",
  });

export const usePatchSlot = () =>
  useApiMutation<{ id: number; body: Parameters<typeof api.patchSlot>[1] }>({
    fn: ({ id, body }) => api.patchSlot(id, body),
    invalidate: [keys.modSlots, keys.staffEvaluation],
    success: "Vaga salva.",
  });

export const useSetAdminFields = () =>
  useApiMutation<AdminField[]>({
    fn: (fields) => api.setAdminFields(fields),
    invalidate: [keys.modSettings, keys.staff],
    success: "Campos visíveis ao Administrador salvos.",
  });

export const useMemberStatus = () =>
  useApiMutation<{ id: number; status: "ACTIVE" | "INACTIVE" }>({
    fn: ({ id, status }) => api.patchMember(id, { status }),
    invalidate: [...invalidateAfter.memberChange, keys.modDivisions],
    success: (_d, v) => (v.status === "ACTIVE" ? "Membro ativado." : "Membro inativado."),
  });

export const useMemberAdmin = () =>
  useApiMutation<{ id: number; admin: boolean }>({
    fn: ({ id, admin }) => api.patchMember(id, { admin }),
    invalidate: invalidateAfter.memberChange,
    success: (_d, v) => (v.admin ? "Cargo de Administrador concedido." : "Cargo de Administrador removido."),
  });

export const useConfirmMemberIntegration = () =>
  useApiMutation<number>({
    fn: (id) => api.confirmIntegration(id),
    invalidate: invalidateAfter.memberChange,
    success: "Integração confirmada.",
  });

export const useCreateDivision = () =>
  useApiMutation<{ name: string; capacity: number }>({
    fn: (b) => api.createDivision(b),
    invalidate: [keys.modDivisions],
    success: "Divisão criada.",
  });

export const usePatchDivision = () =>
  useApiMutation<{ id: number; body: Parameters<typeof api.patchDivision>[1] }>({
    fn: ({ id, body }) => api.patchDivision(id, body),
    invalidate: [keys.modDivisions],
    success: "Divisão atualizada.",
  });

export const useDeleteDivision = () =>
  useApiMutation<number>({
    fn: (id) => api.deleteDivision(id),
    invalidate: [keys.modDivisions],
    success: "Divisão removida.",
  });

export const usePreviewMove = () =>
  useApiMutation<{ toDivisionId: number | null; playerIds: number[] }, DivisionMoveResult>({
    fn: (b) => api.moveToDivision({ ...b, preview: true }),
    invalidate: [],
  });

export const useMoveMembers = () =>
  useApiMutation<{ toDivisionId: number | null; playerIds: number[] }, DivisionMoveResult>({
    fn: (b) => api.moveToDivision(b),
    invalidate: invalidateAfter.divisionChange,
    success: "Integrantes movidos.",
  });

export const useRetrySheet = () =>
  useApiMutation<void>({
    fn: () => api.retrySheet(),
    invalidate: [keys.modSheet, keys.staffSummary],
    success: "Nova tentativa enviada.",
  });

export const useSetFlags = () =>
  useApiMutation<{ id: number; flags: Partial<Record<MemberFlag, boolean>> }>({
    fn: ({ id, flags }) => api.setFlags(id, flags),
    invalidate: [keys.modMembersAll, keys.staff],
    success: "Marcação salva.",
  });

export const useChangeMemberDiscord = () =>
  useApiMutation<{ id: number; discordDisplay: string; discordUsername: string }>({
    fn: ({ id, ...body }) => api.changeMemberDiscord(id, body),
    invalidate: [keys.modMembersAll, keys.staff],
    success: "Discord trocado. A pessoa já pode gerar um novo código de vínculo no Perfil.",
  });

export const useAddContact = () =>
  useApiMutation<AddContactBody>({
    fn: (body) => api.addContact(body),
    invalidate: [keys.me, keys.meEvents],
    success: "Contato adicionado.",
  });

export const useRequestBan = () =>
  useApiMutation<{ id: number; reason: string }>({
    fn: ({ id, reason }) => api.requestBan(id, reason),
    invalidate: invalidateAfter.memberChange,
    success: "Pedido de banimento enviado. Quem decide é o Fundador.",
  });

export const useReviewBan = () =>
  useApiMutation<{ id: number; decision: "APPROVE" | "REJECT"; note?: string | undefined }>({
    fn: ({ id, ...b }) => api.reviewBan(id, b),
    invalidate: [...invalidateAfter.divisionChange, keys.modBans, keys.notificationsAll],
    success: (_d, v) => (v.decision === "APPROVE" ? "Banimento aprovado." : "Pedido recusado."),
  });

export const useRequestTransfer = () =>
  useApiMutation<{ id: number; toDivisionId: number | null; note?: string | undefined }>({
    fn: ({ id, ...b }) => api.requestTransfer(id, b),
    invalidate: [keys.notificationsAll],
    success: "Pedido de transferência enviado.",
  });

export const useAssignLeader = () =>
  useApiMutation<{ divisionId: number; playerId: number }>({
    fn: (b) => api.assignLeader(b.divisionId, b.playerId),
    invalidate: [keys.modDivisions, keys.modPermissions, keys.notificationsAll],
    success: "Subadministrador designado. Nenhuma permissão foi concedida: libere em Permissões.",
  });

export const useRemoveLeader = () =>
  useApiMutation<{ divisionId: number; playerId: number }>({
    fn: (b) => api.removeLeader(b.divisionId, b.playerId),
    invalidate: [keys.modDivisions, keys.modPermissions, keys.notificationsAll],
    success: "Subadministrador removido.",
  });

export const useRearmLeadership = () =>
  useApiMutation<number>({
    fn: (id) => api.rearmLeadership(id),
    invalidate: [keys.modDivisions, keys.notificationsAll],
    success: "Revisão de liderança rearmada.",
  });

export const useDeactivateDivision = () =>
  useApiMutation<{ id: number; mode: "MANUAL" | "AUTO" }, { moved: number }>({
    fn: ({ id, mode }) => api.deactivateDivision(id, mode),
    invalidate: invalidateAfter.divisionChange,
    success: (d) => `Divisão desativada. ${d.moved} integrante(s) tratado(s).`,
  });

export const useSetPermissionDefault = () =>
  useApiMutation<{ permission: AdminPermission; enabled: boolean }>({
    fn: (b) => api.setPermissionDefault(b.permission, b.enabled),
    invalidate: [keys.modPermissions],
    success: "Padrão salvo.",
  });

export const useSetPermissionOverride = () =>
  useApiMutation<{ playerId: number; permission: AdminPermission; choice: OverrideChoice }>({
    fn: (b) => api.setPermissionOverride(b.playerId, b.permission, b.choice),
    invalidate: [keys.modPermissions],
    success: "Exceção salva.",
  });

export const useSetSubadminPermission = () =>
  useApiMutation<{ assignmentId: number; permission: SubadminPermission; enabled: boolean }>({
    fn: (b) => api.setSubadminPermission(b.assignmentId, b.permission, b.enabled),
    invalidate: [keys.modPermissions],
    success: "Permissão salva.",
  });

export const useReadNotification = () =>
  useApiMutation<number>({ fn: (id) => api.readNotification(id), invalidate: [keys.notificationsAll, keys.me] });

export const useResolveNotification = () =>
  useApiMutation<{ id: number; note?: string }>({
    fn: ({ id, note }) => api.resolveNotification(id, note),
    invalidate: [keys.notificationsAll, keys.me],
    success: "Aviso resolvido.",
  });

export const useResyncSheet = () =>
  useApiMutation<void>({
    fn: () => api.resyncSheet(),
    invalidate: [keys.modSheet],
    success: "Planilha em reconstrução: todos os cadastros e divisões foram reenfileirados.",
  });

export const useRetryDiscord = () =>
  useApiMutation<number | undefined>({
    fn: (id) => api.retryDiscord(id),
    invalidate: [keys.modDiscord, keys.notificationsAll],
    success: "Tarefas reenfileiradas.",
  });

export const useCreateLinkCode = () =>
  useApiMutation<void, DiscordLinkCode>({ fn: () => api.createLinkCode(), invalidate: [keys.me] });

export const useUnlinkDiscord = () =>
  useApiMutation<string>({
    fn: (key) => api.unlinkDiscord(key),
    invalidate: [keys.me],
    success: "Desvinculação pedida: seus cargos serão removidos e o vínculo desfeito em instantes.",
  });
