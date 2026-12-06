// Porta para o Discord: o resto do bot só conhece esta interface (o adaptador de discord.js fica em ../discord).
export interface MemberSnapshot {
  id: string;
  roleIds: ReadonlySet<string>;
}

export interface DiscordPort {
  /** `null` = a pessoa não está no servidor. */
  getMember(userId: string): Promise<MemberSnapshot | null>;
  addRoles(userId: string, roleIds: string[], reason: string): Promise<void>;
  removeRoles(userId: string, roleIds: string[], reason: string): Promise<void>;
  kick(userId: string, reason: string): Promise<void>;
  sendMessage(channelId: string, content: string, mentionUserId: string | null): Promise<void>;
  /** O bot consegue gerenciar TODOS estes cargos (hierarquia + permissão Manage Roles)? */
  canManageRoles(roleIds: string[]): Promise<boolean>;
  canKick(userId: string): Promise<boolean>;
}
