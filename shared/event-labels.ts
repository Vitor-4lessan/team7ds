// Rótulos em português dos eventos (planilha de histórico e telas). Um único lugar; nada aqui contém dado sensível.
import type { EventScope, EventType } from "./constants";

export const EVENT_LABELS: Record<EventType, string> = {
  APPLICATION_RECEIVED: "Cadastro recebido",
  APPLICATION_APPROVED: "Cadastro aprovado",
  APPLICATION_REJECTED: "Cadastro recusado",
  APPLICATION_REOPENED: "Cadastro reaberto",
  RECRUITMENT_OPENED: "Recrutamento aberto",
  RECRUITMENT_PAUSED: "Recrutamento pausado",
  PLATFORM_CHOSEN: "Plataforma de avaliação escolhida",
  QUEUED: "Entrou na fila de avaliação",
  SLOT_ASSIGNED: "Encaminhado a uma vaga",
  RESULT_APPROVED: "Aprovado na avaliação",
  RESULT_REJECTED: "Reprovado na avaliação",
  RESULT_ABSENT: "Ausente na avaliação",
  ATTEMPT_AUTHORIZED: "Nova tentativa autorizada",
  DISCORD_JOINED_MARKED: "Marcou que entrou no Discord",
  SLOT_WAITING_RELEASE: "Vaga aguardando liberação",
  SLOT_RELEASED: "Vaga liberada",
  MEMBER_CREATED: "Tornou-se membro",
  INTEGRATION_CONFIRMED: "Integração confirmada",
  MEMBER_STATUS_CHANGED: "Situação do membro alterada",
  ROLE_CHANGED: "Cargo no site alterado",
  DIVISION_CHANGED: "Divisão alterada",
  SETTINGS_CHANGED: "Configuração alterada",
  WELCOME_RESULT: "Resultado da boas-vindas",
  SHEET_FAILED: "Falha ao enviar à planilha",
  SHEET_RECOVERED: "Planilha voltou a funcionar",
  PERMISSION_GRANTED: "Permissão concedida",
  PERMISSION_REVOKED: "Permissão revogada",
  PERMISSION_DEFAULT_CHANGED: "Padrão de permissão alterado",
  SUBADMIN_ASSIGNED: "Subadmin designado",
  SUBADMIN_REMOVED: "Subadmin removido",
  SUBADMIN_PERMISSION_CHANGED: "Permissão de Subadmin alterada",
  FLAGS_CHANGED: "Marcações de acompanhamento alteradas",
  BAN_REQUESTED: "Banimento solicitado",
  BAN_APPROVED: "Banimento aprovado",
  BAN_REJECTED: "Pedido de banimento recusado",
  TRANSFER_REQUESTED: "Transferência solicitada",
  DIVISION_WAITLISTED: "Aguardando divisão",
  DIVISION_ALLOCATED: "Alocado em divisão",
  DIVISION_DEACTIVATED: "Divisão desativada",
  DIVISION_LEADERSHIP_REVIEW_DUE: "Revisão de liderança necessária",
  DIVISION_LEADERSHIP_REVIEW_REARMED: "Revisão de liderança rearmada",
  DISCORD_LINKED: "Discord vinculado",
  DISCORD_UNLINKED: "Discord desvinculado",
  CONTACT_ADDED: "Contato adicionado",
  DISCORD_CHANGED: "Discord trocado pela equipe",
  DISCORD_SYNC_QUEUED: "Sincronização do Discord enfileirada",
  DISCORD_SYNC_SUCCEEDED: "Sincronização do Discord concluída",
  DISCORD_SYNC_FAILED: "Falha na sincronização do Discord",
  DISCORD_JOB_DEAD: "Tarefa do Discord encerrada com erro",
};

export const SCOPE_LABELS: Record<EventScope, string> = {
  APPLICATION: "Cadastro",
  EVALUATION: "Avaliação",
  MEMBER: "Membro",
  SYSTEM: "Sistema",
};

/** Só estas chaves do detalhe viram texto (lista fechada: nunca despeja o JSON bruto, que poderia ter dados sensíveis). */
const SAFE_KEYS = [
  "platform",
  "slot",
  "before",
  "after",
  "division",
  "from",
  "to",
  "mode",
  "members",
  "entries",
  "permission",
  "result",
  "setting",
  "pending",
  "auto",
] as const;

export function describeEvent(type: string, detailJson: string | null, note: string | null): string {
  const parts: string[] = [];
  if (detailJson) {
    try {
      const d: unknown = JSON.parse(detailJson);
      if (d && typeof d === "object" && !Array.isArray(d)) {
        const o = d as Record<string, unknown>;
        for (const k of SAFE_KEYS) {
          const v = o[k];
          if (typeof v === "string" || typeof v === "number") parts.push(`${k}: ${String(v).slice(0, 60)}`);
        }
        for (const k of ["inGameClan", "whatsappJoined", "discordJoined", "gameTagApplied"])
          if (k in o) parts.push(`${k}: ${o[k] === 1 ? "sim" : "não"}`);
      }
    } catch {
      /* detalhe ilegível: ignora */
    }
  }
  if (note) parts.push(`nota: ${note.slice(0, 120)}`);
  void type;
  return parts.join(" · ");
}
