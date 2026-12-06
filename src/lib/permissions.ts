import type { MeResponse } from "@shared/api-types";
import type { AdminPermission, PermissionName, SubadminPermission } from "@shared/constants";

type WithAccess = Pick<MeResponse, "permissions"> & Partial<Pick<MeResponse, "subadminOf">>;
type MaybeMe = WithAccess | null | undefined;

/**
 * Só confere o nome exato em `me.permissions` (Administrador efetivo; o Fundador recebe todas + `founder`).
 * O servidor continua sendo a autoridade: isto só decide o que mostrar.
 */
export function can(me: MaybeMe, name: PermissionName): boolean {
  return !!me && me.permissions.includes(name);
}

/** Permissão de Subadmin em UMA divisão (o Fundador vale em todas). */
export function canSub(me: MaybeMe, divisionId: number, name: SubadminPermission): boolean {
  if (!me) return false;
  if (me.permissions.includes("founder")) return true;
  return (me.subadminOf ?? []).some((s) => s.divisionId === divisionId && s.permissions.includes(name));
}

/** Subadmin com este grant em ALGUMA divisão. */
export function canSubAny(me: MaybeMe, name: SubadminPermission): boolean {
  if (!me) return false;
  return me.permissions.includes("founder") || (me.subadminOf ?? []).some((s) => s.permissions.includes(name));
}

/** Administrador com a permissão, ou Subadmin com o grant em alguma divisão. */
export const canEither = (me: MaybeMe, admin: AdminPermission | null, sub: SubadminPermission | null): boolean =>
  (admin !== null && can(me, admin)) || (sub !== null && canSubAny(me, sub));

export type NavGroup = "main" | "account" | "staff" | "founder";

export interface NavEntry {
  id: string;
  to: string;
  label: string;
  group: NavGroup;
}

interface Gated extends NavEntry {
  allowed: (me: MaybeMe) => boolean;
}

const ACCOUNT: NavEntry[] = [
  { id: "painel", to: "/painel", label: "Meu processo", group: "account" },
  { id: "perfil", to: "/painel/perfil", label: "Perfil", group: "account" },
];

/** Itens de gestão: cada um aparece só para quem tem o direito (nada de item "cinza": sem direito, nem é montado). */
const STAFF: Gated[] = [
  { id: "resumo", to: "/gestao", label: "Resumo", group: "staff", allowed: (m) => can(m, "viewDashboard") },
  {
    id: "notificacoes",
    to: "/gestao/notificacoes",
    label: "Notificações",
    group: "staff",
    allowed: (m) => canEither(m, "viewNotifications", "resolveDivisionNotifications"),
  },
  {
    id: "inscricoes",
    to: "/gestao/inscricoes",
    label: "Inscrições",
    group: "staff",
    allowed: (m) => can(m, "viewApplications"),
  },
  {
    id: "avaliacoes",
    to: "/gestao/avaliacoes",
    label: "Avaliações",
    group: "staff",
    allowed: (m) => can(m, "viewEvaluations"),
  },
  {
    id: "membros",
    to: "/gestao/membros",
    label: "Membros",
    group: "staff",
    allowed: (m) => canEither(m, "viewMembers", "viewDivisionMembers"),
  },
  {
    id: "divisoes",
    to: "/gestao/divisoes",
    label: "Divisões",
    group: "staff",
    allowed: (m) =>
      canEither(m, "viewDivisionManagement", "viewDivisionMembers") || canSubAny(m, "viewOwnDivisionHistory"),
  },
  {
    id: "banimentos",
    to: "/gestao/banimentos",
    label: "Banimentos",
    group: "staff",
    allowed: (m) => canEither(m, "reviewBanRequests", "requestMemberBan"),
  },
  {
    id: "historico",
    to: "/gestao/historico",
    label: "Histórico",
    group: "staff",
    allowed: (m) => can(m, "viewGlobalHistory") || can(m, "viewMemberHistory"),
  },
  {
    id: "integracoes",
    to: "/gestao/integracoes",
    label: "Integrações",
    group: "staff",
    allowed: (m) => can(m, "viewSheetStatus") || can(m, "viewDiscordStatus") || can(m, "manageIntegrations"),
  },
];

const FOUNDER: Gated[] = [
  {
    id: "permissoes",
    to: "/gestao/permissoes",
    label: "Permissões",
    group: "founder",
    allowed: (m) => can(m, "founder"),
  },
  {
    id: "configuracoes",
    to: "/gestao/configuracoes",
    label: "Configurações",
    group: "founder",
    allowed: (m) => can(m, "founder"),
  },
];

const visible = (me: MaybeMe, list: Gated[]): NavEntry[] =>
  list.filter((i) => i.allowed(me)).map(({ allowed: _a, ...e }) => e);

/** Há ao menos um item de gestão para esta pessoa? */
export const canSeeStaffArea = (me: MaybeMe): boolean =>
  !!me && (visible(me, STAFF).length > 0 || visible(me, FOUNDER).length > 0);

/** Acesso a uma tela pelo id do menu (usado pelas rotas, que usam a MESMA regra do menu). */
export function canOpen(me: MaybeMe, id: string): boolean {
  const entry = [...STAFF, ...FOUNDER].find((i) => i.id === id);
  return !!me && !!entry && entry.allowed(me);
}

/**
 * Menu do cabeçalho (montado só a partir de `me`):
 *  - visitante: Início e Recrutamento;
 *  - quem entrou: Início, Meu processo, Perfil e, com algum direito de gestão, Gestão.
 */
export function headerNav(me: MaybeMe): NavEntry[] {
  const inicio: NavEntry = { id: "inicio", to: "/", label: "Início", group: "main" };
  if (!me) return [inicio, { id: "recrutamento", to: "/recrutamento", label: "Recrutamento", group: "main" }];
  const items: NavEntry[] = [inicio, ...ACCOUNT];
  const first = visible(me, STAFF)[0] ?? visible(me, FOUNDER)[0];
  if (first) items.push({ id: "gestao", to: first.to, label: "Gestão", group: "staff" });
  return items;
}

export interface SideNavGroup {
  id: "staff" | "founder";
  title: string;
  items: NavEntry[];
}

/** Menu lateral (e gaveta): Gestão (por direito) e, só para o Fundador, as telas exclusivas. */
export function sideNav(me: MaybeMe): SideNavGroup[] {
  if (!me) return [];
  const groups: SideNavGroup[] = [];
  const staff = visible(me, STAFF);
  if (staff.length > 0) groups.push({ id: "staff", title: "Gestão", items: staff });
  const founder = visible(me, FOUNDER);
  if (founder.length > 0) groups.push({ id: "founder", title: "Fundador", items: founder });
  return groups;
}
