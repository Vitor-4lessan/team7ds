import { useState, type ReactNode } from "react";
import { ADMIN_FIELDS, EVAL_PLATFORMS, LIMITS, type AdminField } from "@shared/constants";
import type { ModSettings, ModSlot } from "@shared/api-types";
import type { SettingsPatch } from "@shared/schemas";
import { inviteLinkSchema, slotPatchSchema } from "@shared/schemas";
import { ConfirmDialog } from "@/components/common/ConfirmDialog";
import { FormField } from "@/components/common/FormField";
import { PageHeader } from "@/components/common/PageHeader";
import { RecruitmentPill } from "@/components/common/RecruitmentPill";
import { Badge, StatusBadge } from "@/components/common/StatusBadge";
import { SwitchField } from "@/components/common/SwitchField";
import { ErrorState, LoadingState } from "@/components/common/states";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { useMe } from "@/features/account/hooks";
import { SaveBar } from "@/features/mod/SaveBar";
import { useModSettings, useModSlots, usePatchSettings, usePatchSlot, useSetAdminFields } from "@/features/mod/hooks";
import { useSetRecruitment } from "@/features/staff/hooks";
import { ApiError } from "@/lib/errors";
import { EVAL_PLATFORM } from "@/lib/labels";
import { can } from "@/lib/permissions";
import { usePageTitle } from "@/lib/page";

const serverField = (e: unknown, key: string) => (e instanceof ApiError ? e.fields?.[key] : undefined);
const linkError = (v: string) => {
  const r = inviteLinkSchema.safeParse(v);
  return r.success ? undefined : r.error.issues[0]?.message;
};

function Section({
  n,
  title,
  id,
  children,
  badge,
}: {
  n: string;
  title: string;
  id: string;
  children: ReactNode;
  badge?: ReactNode;
}) {
  return (
    <section id={id} aria-labelledby={`${id}-titulo`} className="t7-card">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <h2 id={`${id}-titulo`} className="t7-kicker">
          {`// ${n} ${title}`}
        </h2>
        {badge}
      </div>
      {children}
    </section>
  );
}

function RecruitmentSection({ s, allowed }: { s: ModSettings; allowed: boolean }) {
  const set = useSetRecruitment();
  const [open, setOpen] = useState(false);
  const next = !s.recruitmentOpen;
  return (
    <Section n="01" title="RECRUTAMENTO" id="s-recrutamento">
      <div className="flex flex-wrap items-center gap-4">
        <RecruitmentPill state={s.recruitmentOpen ? "open" : "closed"} />
        {allowed ? (
          <Button variant={s.recruitmentOpen ? "destructive" : "primary"} onClick={() => setOpen(true)}>
            {s.recruitmentOpen ? "Pausar" : "Retomar"}
          </Button>
        ) : null}
      </div>
      <ConfirmDialog
        open={open}
        onOpenChange={setOpen}
        title={next ? "Retomar o recrutamento?" : "Pausar o recrutamento?"}
        summary={
          next
            ? "Visitantes voltarão a poder enviar novos cadastros."
            : "Visitantes não conseguirão enviar novos cadastros."
        }
        confirmLabel={next ? "Retomar" : "Pausar"}
        variant={next ? "primary" : "destructive"}
        onConfirm={() => set.mutateAsync(next)}
      />
    </Section>
  );
}

const AUTOMATIONS: Array<{ key: keyof SettingsPatch; label: string; help: string }> = [
  {
    key: "autoAllocationEnabled",
    label: "Distribuição automática em divisões",
    help: "Desligada: aprovados esperam na fila até alguém alocar à mão. Cada divisão também tem o seu próprio interruptor.",
  },
  {
    key: "discordSyncEnabled",
    label: "Sincronização de cargos no Discord",
    help: "Desligada: o bot não cria nem entrega tarefas de cargo/expulsão (desvincular continua funcionando).",
  },
  {
    key: "msgServerWelcomeEnabled",
    label: "Mensagem de boas-vindas ao servidor",
    help: "Enviada quando a pessoa recebe o cargo geral. O texto e o canal ficam em Integrações.",
  },
  {
    key: "msgClanWelcomeEnabled",
    label: "Mensagem de boas-vindas ao clã",
    help: "Enviada quando a pessoa recebe o cargo do clã.",
  },
  {
    key: "msgDivisionWelcomeEnabled",
    label: "Mensagem de boas-vindas à divisão",
    help: "Enviada no chat da divisão quando a pessoa recebe o cargo da divisão.",
  },
  { key: "msgAdminNoticeEnabled", label: "Aviso de novo Administrador", help: "Mensagem no chat dos Administradores." },
  { key: "msgSubadminNoticeEnabled", label: "Aviso de novo Subadministrador", help: "Mensagem no chat da divisão." },
  {
    key: "registrationNoticeEnabled",
    label: "Aviso de novo cadastro no Discord",
    help: "Código, apelido, UID e plataforma (sem contatos) no canal da equipe.",
  },
  { key: "techLogEnabled", label: "Registro técnico no Discord", help: "Códigos de erro do bot (nunca segredos)." },
];

function Automation({ s }: { s: ModSettings }) {
  const patch = usePatchSettings();
  const initial = s as unknown as Record<string, boolean>;
  const [v, setV] = useState<Record<string, boolean>>(() =>
    Object.fromEntries(AUTOMATIONS.map((a) => [a.key, initial[a.key] === true])),
  );
  const body = Object.fromEntries(
    AUTOMATIONS.filter((a) => v[a.key] !== initial[a.key]).map((a) => [a.key, v[a.key]]),
  ) as SettingsPatch;
  return (
    <Section n="02" title="AUTOMAÇÕES" id="s-automacoes">
      <p className="mb-4 text-sm text-text-2">
        Interruptores de automação. Segurança (assinaturas, limites, Fundador único) não tem interruptor.
      </p>
      <div className="space-y-4">
        {AUTOMATIONS.map((a) => (
          <SwitchField
            key={a.key}
            label={a.label}
            help={a.help}
            checked={v[a.key] === true}
            onCheckedChange={(x) => setV({ ...v, [a.key]: x })}
          />
        ))}
      </div>
      <SaveBar
        dirty={Object.keys(body).length > 0}
        pending={patch.isPending}
        error={patch.error}
        onSave={() => patch.mutate(body)}
      />
    </Section>
  );
}

function Routing({ s }: { s: ModSettings }) {
  const patch = usePatchSettings();
  const [w, setW] = useState(s.whatsappEnabled);
  const [d, setD] = useState(s.discordEnabled);
  const body = {
    ...(w !== s.whatsappEnabled ? { whatsappEnabled: w } : {}),
    ...(d !== s.discordEnabled ? { discordEnabled: d } : {}),
  };
  return (
    <Section n="03" title="ENCAMINHAMENTO AO TESTE" id="s-encaminhamento">
      <p className="mb-4 text-sm text-text-2">Desligado, os candidatos continuam na fila, sem receber vaga.</p>
      <div className="space-y-4">
        <SwitchField label="Novos encaminhamentos pelo WhatsApp" checked={w} onCheckedChange={setW} />
        <SwitchField label="Novos encaminhamentos pelo Discord" checked={d} onCheckedChange={setD} />
      </div>
      <SaveBar
        dirty={Object.keys(body).length > 0}
        pending={patch.isPending}
        error={patch.error}
        onSave={() => patch.mutate(body)}
      />
    </Section>
  );
}

function SlotEditor({ slot }: { slot: ModSlot }) {
  const patch = usePatchSlot();
  const [name, setName] = useState(slot.name);
  const [url, setUrl] = useState(slot.inviteUrl ?? "");
  const [order, setOrder] = useState(String(slot.sortOrder));
  const [enabled, setEnabled] = useState(slot.enabled);
  const body = {
    ...(name.trim() !== slot.name ? { name: name.trim() } : {}),
    ...(url.trim() !== (slot.inviteUrl ?? "") ? { inviteUrl: url.trim() === "" ? null : url.trim() } : {}),
    ...(Number(order) !== slot.sortOrder ? { sortOrder: Number(order) } : {}),
    ...(enabled !== slot.enabled ? { enabled } : {}),
  };
  const dirty = Object.keys(body).length > 0;
  const check = dirty ? slotPatchSchema.safeParse(body) : null;
  const issue = (k: string) =>
    (check && !check.success ? check.error.issues.find((i) => i.path[0] === k)?.message : undefined) ??
    serverField(patch.error, k);
  return (
    <li className="space-y-3 border border-border p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="t7-mono text-sm">Vaga {slot.position}</p>
        <StatusBadge axis="slot" code={slot.enabled ? slot.state : "DISABLED"} />
      </div>
      <div className="grid gap-3 sm:grid-cols-[1fr_96px]">
        <FormField
          id={`sn-${slot.id}`}
          label="Nome"
          value={name}
          onChange={(e) => setName(e.target.value)}
          error={issue("name")}
          help={`De ${LIMITS.slotNameMin} a ${LIMITS.slotNameMax} caracteres.`}
        />
        <FormField
          id={`so-${slot.id}`}
          label="Ordem"
          inputMode="numeric"
          value={order}
          onChange={(e) => setOrder(e.target.value)}
          error={issue("sortOrder")}
        />
      </div>
      <FormField
        id={`sl-${slot.id}`}
        label="Link de convite"
        mono
        value={url}
        onChange={(e) => setUrl(e.target.value)}
        placeholder="https://"
        error={issue("inviteUrl") ?? (url.trim() ? linkError(url) : undefined)}
        help="Pode ficar vazio. Aceita links https de chat.whatsapp.com, discord.gg ou discord.com."
      />
      <SwitchField label="Vaga ativa" checked={enabled} onCheckedChange={setEnabled} />
      <SaveBar
        dirty={dirty && !!check?.success}
        pending={patch.isPending}
        error={patch.error && !(patch.error instanceof ApiError && patch.error.fields) ? patch.error : null}
        label="Salvar vaga"
        onSave={() => patch.mutate({ id: slot.id, body })}
      />
    </li>
  );
}

function Slots({ slots }: { slots: ModSlot[] }) {
  return (
    <Section n="04" title="VAGAS" id="s-vagas">
      <div className="grid gap-6 lg:grid-cols-2">
        {EVAL_PLATFORMS.map((kind) => (
          <div key={kind}>
            <h3 className="t7-h3 mb-3">{EVAL_PLATFORM[kind]}</h3>
            <ul className="m-0 list-none space-y-3 p-0">
              {slots
                .filter((s) => s.kind === kind)
                .sort((a, b) => a.position - b.position)
                .map((s) => (
                  <SlotEditor key={`${s.id}-${s.name}-${s.inviteUrl}-${s.sortOrder}-${s.enabled}`} slot={s} />
                ))}
            </ul>
          </div>
        ))}
      </div>
    </Section>
  );
}

function Links({ s }: { s: ModSettings }) {
  const patch = usePatchSettings();
  const [d, setD] = useState(s.discordInviteUrl);
  const [w, setW] = useState(s.whatsappCommunityUrl);
  const body = {
    ...(d.trim() !== s.discordInviteUrl ? { discordInviteUrl: d.trim() } : {}),
    ...(w.trim() !== s.whatsappCommunityUrl ? { whatsappCommunityUrl: w.trim() } : {}),
  };
  const dErr = d.trim() !== s.discordInviteUrl ? linkError(d) : undefined;
  const wErr = w.trim() !== s.whatsappCommunityUrl ? linkError(w) : undefined;
  return (
    <Section n="05" title="LINKS OFICIAIS" id="s-links">
      <div className="space-y-4">
        <FormField
          id="l-discord"
          label="Discord"
          mono
          value={d}
          onChange={(e) => setD(e.target.value)}
          error={dErr ?? serverField(patch.error, "discordInviteUrl")}
        />
        <FormField
          id="l-whatsapp"
          label="WhatsApp"
          mono
          value={w}
          onChange={(e) => setW(e.target.value)}
          error={wErr ?? serverField(patch.error, "whatsappCommunityUrl")}
        />
      </div>
      <SaveBar
        dirty={Object.keys(body).length > 0 && !dErr && !wErr}
        pending={patch.isPending}
        error={patch.error instanceof ApiError && patch.error.fields ? null : patch.error}
        onSave={() => patch.mutate(body)}
      />
    </Section>
  );
}

const FIELD_LABEL: Record<AdminField, string> = {
  name: "Nome",
  age: "Idade",
  discord: "Discord",
  whatsapp: "WhatsApp",
};

function AdminFields({ s }: { s: ModSettings }) {
  const save = useSetAdminFields();
  const [sel, setSel] = useState<AdminField[]>(s.adminVisibleFields);
  const [open, setOpen] = useState(false);
  const same = sel.length === s.adminVisibleFields.length && sel.every((f) => s.adminVisibleFields.includes(f));
  return (
    <Section
      n="06"
      title="CAMPOS VISÍVEIS AO ADMINISTRADOR"
      id="s-campos"
      badge={<Badge tone="brand">Exclusivo do Fundador</Badge>}
    >
      <fieldset className="space-y-2 border-0 p-0">
        <legend className="sr-only">Campos que o Administrador pode ver</legend>
        {ADMIN_FIELDS.map((f) => (
          <label key={f} className="flex min-h-11 cursor-pointer items-center gap-3">
            <Checkbox
              checked={sel.includes(f)}
              onCheckedChange={(v) => setSel((cur) => (v === true ? [...cur, f] : cur.filter((x) => x !== f)))}
            />
            {FIELD_LABEL[f]}
          </label>
        ))}
      </fieldset>
      <SaveBar dirty={!same} pending={false} error={null} onSave={() => setOpen(true)} />
      <ConfirmDialog
        open={open}
        onOpenChange={setOpen}
        title="Alterar os campos visíveis ao Administrador?"
        summary={
          sel.length
            ? `O Administrador passará a ver: ${sel.map((f) => FIELD_LABEL[f]).join(", ")}.`
            : 'O Administrador deixará de ver Nome, Idade, Discord e WhatsApp (verá "Oculto").'
        }
        confirmLabel="Salvar campos"
        onConfirm={() => save.mutateAsync(sel)}
      />
    </Section>
  );
}

export default function SettingsPage() {
  usePageTitle("Configurações");
  const { me } = useMe();
  const settings = useModSettings();
  const slots = useModSlots();
  const s = settings.data;
  // O formulário de cada seção recomeça quando os valores do servidor mudam (depois de salvar ou de outra pessoa alterar).
  const sig = (v: unknown) => JSON.stringify(v);
  return (
    <div>
      <PageHeader title="Configurações" description="Cada seção tem o seu botão Salvar e envia só o que mudou." />
      {settings.isPending ? (
        <LoadingState rows={4} rowClassName="h-32" />
      ) : settings.isError || !s ? (
        <ErrorState error={settings.error} onRetry={() => void settings.refetch()} />
      ) : (
        <div className="space-y-6">
          <RecruitmentSection s={s} allowed={can(me, "toggleRecruitment")} />
          <Automation key={sig(AUTOMATIONS.map((a) => (s as unknown as Record<string, unknown>)[a.key]))} s={s} />
          <Routing key={sig([s.whatsappEnabled, s.discordEnabled])} s={s} />
          {slots.isPending ? (
            <LoadingState rows={2} rowClassName="h-32" />
          ) : slots.isError ? (
            <ErrorState error={slots.error} onRetry={() => void slots.refetch()} />
          ) : (
            <Slots slots={slots.data} />
          )}
          <Links key={sig([s.discordInviteUrl, s.whatsappCommunityUrl])} s={s} />
          {can(me, "founder") ? <AdminFields key={sig(s.adminVisibleFields)} s={s} /> : null}
        </div>
      )}
    </div>
  );
}
