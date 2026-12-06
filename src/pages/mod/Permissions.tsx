import {
  ADMIN_PERMISSIONS,
  CRITICAL_ADMIN_PERMISSIONS,
  SUBADMIN_PERMISSIONS,
  type AdminPermission,
  type OverrideChoice,
} from "@shared/constants";
import { useState } from "react";
import { ConfirmDialog } from "@/components/common/ConfirmDialog";
import { PageHeader } from "@/components/common/PageHeader";
import { SwitchField } from "@/components/common/SwitchField";
import { EmptyState, ErrorState, LoadingState } from "@/components/common/states";
import {
  useSetPermissionDefault,
  useSetPermissionOverride,
  useSetSubadminPermission,
  usePermissions,
} from "@/features/mod/hooks";
import { ADMIN_PERMISSION_LABEL, SUBADMIN_PERMISSION_LABEL } from "@/lib/permissionLabels";
import { usePageTitle } from "@/lib/page";

const CHOICES: Array<{ value: OverrideChoice; label: string }> = [
  { value: "INHERIT", label: "Herdar o padrão" },
  { value: "ALLOW", label: "Permitir" },
  { value: "DENY", label: "Negar" },
];

const GROUPS = [...new Set(ADMIN_PERMISSIONS.map((p) => ADMIN_PERMISSION_LABEL[p].group))];

export default function PermissionsPage() {
  usePageTitle("Permissões");
  const q = usePermissions();
  const setDefault = useSetPermissionDefault();
  const setOverride = useSetPermissionOverride();
  const setSub = useSetSubadminPermission();
  const [pendingDefault, setPendingDefault] = useState<{ permission: AdminPermission; enabled: boolean } | null>(null);

  const toggleDefault = (permission: AdminPermission, enabled: boolean) => {
    // permissões sensíveis pedem confirmação ao LIGAR; desligar é sempre direto
    if (enabled && CRITICAL_ADMIN_PERMISSIONS.includes(permission)) setPendingDefault({ permission, enabled });
    else setDefault.mutate({ permission, enabled });
  };

  return (
    <div className="space-y-10">
      <PageHeader
        title="Permissões"
        description="Tudo começa desligado. Só você concede. Um Administrador vale pelo padrão global, a menos que tenha uma exceção. Subadministradores recebem permissões por pessoa e por divisão. Conta inativa ou banida perde todos os poderes (as escolhas ficam guardadas)."
      />
      {q.isPending ? (
        <LoadingState rows={4} />
      ) : q.isError || !q.data ? (
        <ErrorState error={q.error} onRetry={() => void q.refetch()} />
      ) : (
        <>
          <section aria-labelledby="p-padrao" className="space-y-4">
            <h2 id="p-padrao" className="t7-kicker">
              // PADRÃO GLOBAL DOS ADMINISTRADORES
            </h2>
            {GROUPS.map((g) => (
              <div key={g} className="t7-card space-y-3">
                <h3 className="font-semibold">{g}</h3>
                {q.data.defaults
                  .filter((d) => ADMIN_PERMISSION_LABEL[d.code].group === g)
                  .map((d) => (
                    <SwitchField
                      key={d.code}
                      label={ADMIN_PERMISSION_LABEL[d.code].label}
                      help={ADMIN_PERMISSION_LABEL[d.code].help}
                      checked={d.defaultEnabled}
                      onCheckedChange={(v) => toggleDefault(d.code, v)}
                      disabled={setDefault.isPending}
                    />
                  ))}
              </div>
            ))}
          </section>

          <section aria-labelledby="p-admins" className="space-y-4">
            <h2 id="p-admins" className="t7-kicker">
              // EXCEÇÕES POR ADMINISTRADOR
            </h2>
            {q.data.admins.length === 0 ? (
              <EmptyState title="Nenhum Administrador.">
                Dê o cargo em Membros. Quem recebe o cargo começa sem nenhuma permissão.
              </EmptyState>
            ) : (
              q.data.admins.map((a) => (
                <details key={a.player.id} className="t7-card">
                  <summary className="cursor-pointer font-semibold">
                    {a.player.nick} · {a.player.code}{" "}
                    <span className="t7-help">({a.effective.length} permissões em vigor)</span>
                  </summary>
                  <div className="mt-4 space-y-3">
                    {ADMIN_PERMISSIONS.map((code) => (
                      <div
                        key={code}
                        className="flex flex-wrap items-center justify-between gap-3 border-t border-border pt-3"
                      >
                        <div>
                          <p>{ADMIN_PERMISSION_LABEL[code].label}</p>
                          <p className="t7-help">{a.effective.includes(code) ? "Em vigor" : "Sem acesso"}</p>
                        </div>
                        <select
                          className="t7-input w-auto"
                          aria-label={`Exceção para ${ADMIN_PERMISSION_LABEL[code].label} — ${a.player.nick}`}
                          value={a.overrides[code]}
                          onChange={(e) =>
                            setOverride.mutate({
                              playerId: a.player.id,
                              permission: code,
                              choice: e.target.value as OverrideChoice,
                            })
                          }
                          disabled={setOverride.isPending}
                        >
                          {CHOICES.map((c) => (
                            <option key={c.value} value={c.value}>
                              {c.label}
                            </option>
                          ))}
                        </select>
                      </div>
                    ))}
                  </div>
                </details>
              ))
            )}
          </section>

          <section aria-labelledby="p-subs" className="space-y-4">
            <h2 id="p-subs" className="t7-kicker">
              // SUBADMINISTRADORES (POR DIVISÃO)
            </h2>
            {q.data.subadmins.length === 0 ? (
              <EmptyState title="Nenhum Subadministrador.">Designe em Divisões (até 2 por divisão).</EmptyState>
            ) : (
              q.data.subadmins.map((s) => (
                <details key={s.assignmentId} className="t7-card">
                  <summary className="cursor-pointer font-semibold">
                    {s.player.nick} · {s.division.name}{" "}
                    <span className="t7-help">({s.permissions.length} permissões)</span>
                  </summary>
                  <div className="mt-4 space-y-3">
                    {SUBADMIN_PERMISSIONS.map((code) => (
                      <SwitchField
                        key={code}
                        label={SUBADMIN_PERMISSION_LABEL[code].label}
                        help={SUBADMIN_PERMISSION_LABEL[code].help}
                        checked={s.permissions.includes(code)}
                        onCheckedChange={(v) =>
                          setSub.mutate({ assignmentId: s.assignmentId, permission: code, enabled: v })
                        }
                        disabled={setSub.isPending}
                      />
                    ))}
                  </div>
                </details>
              ))
            )}
          </section>
        </>
      )}
      <ConfirmDialog
        open={pendingDefault !== null}
        onOpenChange={(o) => !o && setPendingDefault(null)}
        title="Liberar permissão sensível?"
        summary={
          pendingDefault ? (
            <>
              “{ADMIN_PERMISSION_LABEL[pendingDefault.permission].label}” passará a valer para TODOS os Administradores
              que não tenham exceção. {ADMIN_PERMISSION_LABEL[pendingDefault.permission].help}
            </>
          ) : null
        }
        confirmLabel="Liberar para os Administradores"
        variant="destructive"
        onConfirm={() => setDefault.mutateAsync(pendingDefault!)}
      />
    </div>
  );
}
