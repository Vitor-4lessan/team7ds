// Nomes em português das permissões (tela do Fundador). Só texto; a regra mora no servidor.
import type { AdminPermission, MemberFlag, SubadminPermission } from "@shared/constants";

export const ADMIN_PERMISSION_LABEL: Record<AdminPermission, { label: string; help: string; group: string }> = {
  viewDashboard: { group: "Resumo", label: "Ver o resumo", help: "Indicadores do recrutamento." },
  viewApplications: { group: "Recrutamento", label: "Ver inscrições", help: "Lista e detalhe dos cadastros." },
  decideApplications: {
    group: "Recrutamento",
    label: "Decidir inscrições",
    help: "Aprovar, recusar ou reabrir cadastros.",
  },
  viewEvaluations: { group: "Recrutamento", label: "Ver avaliações", help: "Fila, vagas e candidatos em avaliação." },
  registerEvaluationResults: {
    group: "Recrutamento",
    label: "Registrar resultado de avaliação",
    help: "Aprovado, reprovado ou ausente.",
  },
  authorizeRetakes: {
    group: "Recrutamento",
    label: "Autorizar nova tentativa",
    help: "Reabre a avaliação de quem foi reprovado.",
  },
  manageRecruitmentSlots: {
    group: "Recrutamento",
    label: "Gerenciar vagas de avaliação",
    help: "Nome, convite e liberação das vagas.",
  },
  toggleRecruitment: {
    group: "Recrutamento",
    label: "Abrir/pausar recrutamento",
    help: "Liga ou desliga os novos cadastros.",
  },
  viewMembers: { group: "Membros", label: "Ver membros", help: "Lista de membros de todas as divisões." },
  changeMemberStatus: {
    group: "Membros",
    label: "Ativar/inativar membros",
    help: "Banir NÃO está aqui: só via pedido de banimento.",
  },
  manageMemberFlags: {
    group: "Membros",
    label: "Marcar acompanhamento",
    help: "No clã (jogo), WhatsApp, Discord e tag.",
  },
  assignMembersToDivisions: {
    group: "Membros",
    label: "Alocar em divisões",
    help: "Mover, retirar e transferir integrantes.",
  },
  reviewBanRequests: { group: "Membros", label: "Decidir pedidos de banimento", help: "Aprovar ou recusar. Sensível." },
  viewMemberHistory: {
    group: "Histórico",
    label: "Ver histórico de membros",
    help: "Eventos de cadastro, avaliação e membros.",
  },
  viewGlobalHistory: { group: "Histórico", label: "Ver histórico geral", help: "Inclui eventos do sistema." },
  viewDivisionManagement: {
    group: "Divisões",
    label: "Ver gestão de divisões",
    help: "Ocupação, líderes e fila de espera.",
  },
  manageDivisionCapacity: {
    group: "Divisões",
    label: "Alterar capacidade",
    help: "Nunca abaixo do número de integrantes.",
  },
  manageDivisionActivation: {
    group: "Divisões",
    label: "Ativar/desativar divisões",
    help: "Desativar divisão ocupada é só do Fundador.",
  },
  manageIntegrations: {
    group: "Integrações",
    label: "Gerenciar integrações",
    help: "Reconstruir a planilha e tratar falhas.",
  },
  retryDiscordJobs: {
    group: "Integrações",
    label: "Repetir tarefas do Discord",
    help: "Recoloca tarefas com falha na fila.",
  },
  viewDiscordStatus: {
    group: "Integrações",
    label: "Ver status do Discord",
    help: "Bot, fila e falhas (sem IDs nem tokens).",
  },
  viewSheetStatus: { group: "Integrações", label: "Ver status da planilha", help: "Pendências e falhas de envio." },
  retrySheetSync: {
    group: "Integrações",
    label: "Repetir envio à planilha",
    help: "Nova tentativa dos itens com falha.",
  },
  viewNotifications: { group: "Notificações", label: "Ver notificações", help: "Central de avisos acionáveis." },
  resolveNotifications: {
    group: "Notificações",
    label: "Resolver notificações",
    help: "Marcar avisos como resolvidos.",
  },
};

export const SUBADMIN_PERMISSION_LABEL: Record<SubadminPermission, { label: string; help: string }> = {
  viewDivisionMembers: { label: "Ver membros da divisão", help: "Só os da própria divisão." },
  viewDivisionMemberDetails: {
    label: "Ver detalhes dos membros",
    help: "Respeita os campos pessoais que o Fundador liberou.",
  },
  changeDivisionMemberStatus: { label: "Ativar/inativar membros", help: "Nunca banir; nunca sobre Administrador." },
  manageDivisionMemberFlags: { label: "Marcar acompanhamento", help: "Flags dos membros da divisão." },
  requestMemberBan: { label: "Pedir banimento", help: "Só pede; quem decide é o Fundador." },
  viewDivisionMemberHistory: { label: "Ver histórico dos membros", help: "Dos membros da divisão." },
  viewOwnDivisionHistory: { label: "Ver histórico da divisão", help: "Eventos da própria divisão." },
  requestMemberTransfer: { label: "Pedir transferência", help: "Só pede; não executa." },
  resolveDivisionNotifications: { label: "Receber e resolver avisos", help: "Avisos da própria divisão." },
};

export const FLAG_LABEL: Record<MemberFlag, string> = {
  inGameClan: "Está no clã (no jogo)",
  whatsappJoined: "Entrou no WhatsApp",
  discordJoined: "Entrou no Discord",
  gameTagApplied: "Tag do clã aplicada",
};

export const DISCORD_SYNC_LABEL = {
  NOT_LINKED: "Não vinculado",
  PENDING: "Sincronizando…",
  SYNCED: "Sincronizado",
  FAILED: "Falha ao sincronizar",
  UNLINK_PENDING: "Desvinculando…",
} as const;
