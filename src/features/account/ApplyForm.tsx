import { zodResolver } from "@hookform/resolvers/zod";
import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { Controller, useForm, type FieldPath } from "react-hook-form";
import { useNavigate } from "react-router";
import { Alert } from "@/components/common/Alert";
import { ChoiceGroup } from "@/components/common/ChoiceGroup";
import { FormField } from "@/components/common/FormField";
import { PasswordField } from "@/components/common/PasswordField";
import { Button } from "@/components/ui/button";
import { api } from "@/lib/api";
import { ApiError, errorMessage } from "@/lib/errors";
import { GAME_PLATFORM } from "@/lib/labels";
import { LIMITS } from "@shared/constants";
import { deriveKey } from "@shared/kdf";
import {
  applicationFormSchema,
  CONTACTS_PATH,
  CONTACTS_REQUIRED_MESSAGE,
  deriveCommPlatform,
  toApplicationApiBody,
  type ApplicationFormValues,
} from "@shared/schemas";
import { failureOf, type Failure } from "./formUtils";

type Name = FieldPath<ApplicationFormValues>;
/** Ordem visual dos campos (WhatsApp antes de Discord): define o "primeiro inválido". */
const ORDER: Array<Name | typeof CONTACTS_PATH> = [
  "name",
  "age",
  "nick",
  "uid",
  "gamePlatform",
  CONTACTS_PATH,
  "whatsappNumber",
  "whatsappName",
  "discordUsername",
  "discordDisplay",
  "password",
  "passwordConfirm",
];
const LABELS: Record<string, string> = {
  name: "Nome",
  age: "Idade",
  nick: "Nick",
  uid: "UID do Blood Strike",
  gamePlatform: "Plataforma de jogo",
  [CONTACTS_PATH]: "Meios de contato",
  whatsappNumber: "Número do WhatsApp",
  whatsappName: "Nome no WhatsApp",
  discordUsername: "Usuário do Discord",
  discordDisplay: "Nome no Discord",
  password: "Senha",
  passwordConfirm: "Confirmar senha",
};

function focusField(name: string) {
  const id = name === CONTACTS_PATH ? "f-whatsappNumber" : `f-${name}`;
  const el = document.getElementById(id);
  (el?.matches("input,textarea,button") ? el : el?.querySelector<HTMLElement>('[role="radio"]'))?.focus();
}

function Section({ n, title, children, id }: { n: string; title: string; children: ReactNode; id?: string }) {
  return (
    <fieldset id={id} className="min-w-0 space-y-4 border-0 p-0">
      <legend className="t7-kicker mb-3 w-full border-b border-border pb-2">
        <span className="text-red">{`// ${n}`}</span> {title}
      </legend>
      {children}
    </fieldset>
  );
}

/** Cadastro de recrutamento (D05: os dois blocos de contato sempre visíveis; o envio deriva a plataforma de comunicação). */
export function ApplyForm({ onClosed }: { onClosed: () => void }) {
  const navigate = useNavigate();
  const qc = useQueryClient();
  const [phase, setPhase] = useState<"idle" | "deriving" | "sending">("idle");
  const [failure, setFailure] = useState<Failure | null>(null);
  const [shake, setShake] = useState(false);
  const [summary, setSummary] = useState<Array<{ name: string; message: string }>>([]);
  const mounted = useRef(true);
  useEffect(() => () => void (mounted.current = false), []);

  const {
    register,
    handleSubmit,
    control,
    watch,
    getValues,
    setError,
    formState: { errors, touchedFields },
  } = useForm<ApplicationFormValues>({
    resolver: zodResolver(applicationFormSchema),
    mode: "onBlur",
    reValidateMode: "onChange",
    defaultValues: {
      name: "",
      nick: "",
      uid: "",
      discordDisplay: "",
      discordUsername: "",
      whatsappName: "",
      whatsappNumber: "",
      password: "",
      passwordConfirm: "",
      website: "",
    },
  });
  const v = watch();
  const busy = phase !== "idle";
  const err = (n: Name): string | undefined => (errors[n] as { message?: string } | undefined)?.message;
  const contactsError = (errors as Record<string, { message?: string } | undefined>)[CONTACTS_PATH]?.message;
  const ok = (n: Name) => !!touchedFields[n] && !errors[n] && !!String(v[n] ?? "").trim();

  useEffect(() => {
    if (failure) document.getElementById("apply-falha")?.focus();
  }, [failure]);

  function showInvalid(extra: Array<{ name: string; message: string }> = []) {
    const list = new Map<string, string>();
    for (const [name, e] of Object.entries(errors))
      if (e && typeof e === "object" && "message" in e && e.message) list.set(name, String(e.message));
    for (const x of extra) list.set(x.name, x.message);
    const items = ORDER.filter((n) => list.has(n)).map((n) => ({ name: n, message: list.get(n) as string }));
    setSummary(items);
    setShake(true);
    setTimeout(() => setShake(false), 300);
    if (items.length > 1) setTimeout(() => document.getElementById("apply-resumo")?.focus(), 0);
    else if (items[0]) setTimeout(() => focusField(items[0]!.name), 0);
  }

  // A validação do esquema para antes dos erros "de seção" quando falta um campo obrigatório; completamos aqui.
  function onInvalid() {
    const values = getValues();
    const extra: Array<{ name: string; message: string }> = [];
    if (!deriveCommPlatform(values)) {
      setError(CONTACTS_PATH as Name, { type: "custom", message: CONTACTS_REQUIRED_MESSAGE });
      extra.push({ name: CONTACTS_PATH, message: CONTACTS_REQUIRED_MESSAGE });
    }
    if (values.password && values.passwordConfirm !== values.password) {
      setError("passwordConfirm", { type: "custom", message: "As senhas não coincidem." });
      extra.push({ name: "passwordConfirm", message: "As senhas não coincidem." });
    }
    showInvalid(extra);
  }

  async function onValid(values: ApplicationFormValues) {
    setFailure(null);
    setSummary([]);
    try {
      setPhase("deriving");
      const key = await deriveKey(values.password, values.uid);
      setPhase("sending");
      await api.createApplication(toApplicationApiBody(values, key, values.website ?? ""));
      qc.clear();
      navigate("/painel", { replace: true, state: { justApplied: true } });
    } catch (e) {
      if (!mounted.current) return;
      if (e instanceof ApiError && e.code === "RECRUITMENT_CLOSED") return onClosed();
      if (e instanceof ApiError && e.fields) {
        const mapped = Object.entries(e.fields).map(
          ([k, message]) => [k === "commPlatform" ? CONTACTS_PATH : k, message] as const,
        );
        for (const [k, message] of mapped) if (k in LABELS) setError(k as Name, { type: "server", message });
        if (mapped.length) setTimeout(() => focusField(ORDER.find((n) => mapped.some(([k]) => k === n)) ?? "name"), 0);
      }
      if (e instanceof ApiError && e.code === "UID_TAKEN")
        setError("uid", { type: "server", message: "Este UID já tem cadastro." });
      setFailure(
        e instanceof ApiError && e.fields ? { message: errorMessage(e), uncertain: false } : failureOf(e, "apply"),
      );
    } finally {
      if (mounted.current) setPhase("idle");
    }
  }

  return (
    <form
      onSubmit={handleSubmit(onValid, onInvalid)}
      noValidate
      data-shake={shake}
      aria-label="Formulário de recrutamento"
      className="space-y-8"
    >
      {summary.length > 1 ? (
        <div id="apply-resumo" tabIndex={-1} data-focus-target="" role="alert" className="t7-alert tone-danger">
          <div>
            <p className="font-semibold">Confira {summary.length} campos antes de enviar:</p>
            <ul className="mt-2 list-disc space-y-1 pl-5 text-sm">
              {summary.map((s) => (
                <li key={s.name}>
                  <a
                    href={`#f-${s.name}`}
                    className="text-text underline"
                    onClick={(e) => {
                      e.preventDefault();
                      focusField(s.name);
                    }}
                  >
                    {LABELS[s.name] ?? s.name}
                  </a>
                  : {s.message}
                </li>
              ))}
            </ul>
          </div>
        </div>
      ) : null}

      <Section n="01" title="Seus dados">
        <div className="grid gap-4 sm:grid-cols-2">
          <FormField
            id="f-name"
            label="Nome"
            required
            autoComplete="name"
            maxLength={LIMITS.nameMax + 20}
            readOnly={busy}
            error={err("name")}
            valid={ok("name")}
            {...register("name")}
          />
          <FormField
            id="f-age"
            label="Idade"
            required
            inputMode="numeric"
            autoComplete="off"
            readOnly={busy}
            error={err("age")}
            valid={ok("age")}
            {...register("age", { setValueAs: (x) => (x === "" || x == null ? undefined : Number(x)) })}
          />
        </div>
      </Section>

      <Section n="02" title="Blood Strike">
        <div className="grid gap-4 sm:grid-cols-2">
          <FormField
            id="f-nick"
            label="Nick"
            required
            autoComplete="nickname"
            readOnly={busy}
            error={err("nick")}
            valid={ok("nick")}
            help={`De ${LIMITS.nickMin} a ${LIMITS.nickMax} caracteres.`}
            {...register("nick")}
          />
          <FormField
            id="f-uid"
            label="UID do Blood Strike (8 a 12 dígitos)"
            required
            mono
            inputMode="numeric"
            autoComplete="username"
            readOnly={busy}
            error={err("uid")}
            valid={ok("uid")}
            {...register("uid")}
          />
        </div>
        <Controller
          control={control}
          name="gamePlatform"
          render={({ field, fieldState }) => (
            <ChoiceGroup
              id="f-gamePlatform"
              label="Plataforma de jogo"
              required
              disabled={busy}
              options={(["PC", "MOBILE", "BOTH"] as const).map((value) => ({ value, label: GAME_PLATFORM[value] }))}
              value={field.value}
              onChange={field.onChange}
              error={fieldState.error?.message}
            />
          )}
        />
      </Section>

      <Section n="03" title="Contato para o teste" id="f-contatos">
        <div>
          <h2 className="font-display text-lg font-bold tracking-wider text-red uppercase">Meios de contato</h2>
          <p className="mt-1 text-sm font-semibold text-text">Preencha pelo menos um dos dois.</p>
          {contactsError ? (
            <p role="alert" className="t7-error mt-2">
              {contactsError}
            </p>
          ) : null}
        </div>
        <div role="group" aria-label="WhatsApp" className="t7-card space-y-4 p-4">
          <p className="t7-kicker">WhatsApp</p>
          <FormField
            id="f-whatsappNumber"
            label="Número (+55 11 99999-9999)"
            type="tel"
            inputMode="tel"
            autoComplete="tel"
            readOnly={busy}
            error={err("whatsappNumber")}
            valid={ok("whatsappNumber")}
            {...register("whatsappNumber")}
          />
          <FormField
            id="f-whatsappName"
            label="Nome no WhatsApp"
            autoComplete="off"
            readOnly={busy}
            error={err("whatsappName")}
            valid={ok("whatsappName")}
            {...register("whatsappName")}
          />
        </div>
        <div role="group" aria-label="Discord" className="t7-card space-y-4 p-4">
          <p className="t7-kicker">Discord</p>
          <FormField
            id="f-discordUsername"
            label="Usuário (ex.: seunome.123)"
            autoComplete="off"
            readOnly={busy}
            error={err("discordUsername")}
            valid={ok("discordUsername")}
            {...register("discordUsername")}
          />
          <FormField
            id="f-discordDisplay"
            label="Nome no Discord"
            autoComplete="off"
            readOnly={busy}
            error={err("discordDisplay")}
            valid={ok("discordDisplay")}
            {...register("discordDisplay")}
          />
        </div>
      </Section>

      <Section n="04" title="Senha">
        <PasswordField
          id="f-password"
          label="Senha"
          required
          autoComplete="new-password"
          readOnly={busy}
          help={`Mínimo de ${LIMITS.passwordMin} caracteres, com pelo menos uma letra e um número.`}
          error={err("password")}
          valid={ok("password")}
          {...register("password")}
        />
        <PasswordField
          id="f-passwordConfirm"
          label="Confirmar senha"
          required
          autoComplete="new-password"
          readOnly={busy}
          error={err("passwordConfirm")}
          valid={ok("passwordConfirm")}
          {...register("passwordConfirm")}
        />
      </Section>

      <Section n="05" title="Envio">
        {/* Campo isca: invisível, fora da tabulação e vazio; um robô que o preencher será barrado no servidor. */}
        <div className="t7-honeypot" aria-hidden="true">
          <input type="text" tabIndex={-1} autoComplete="off" {...register("website")} />
        </div>
        {failure ? (
          <Alert
            id="apply-falha"
            tone="danger"
            tabIndex={-1}
            title={failure.uncertain ? "Nada foi confirmado." : undefined}
          >
            {failure.message}
          </Alert>
        ) : null}
        <Button
          type="submit"
          variant="outline"
          className="w-full"
          loading={busy}
          loadingText={phase === "deriving" ? "Protegendo sua senha…" : "Enviando…"}
        >
          ENVIAR RECRUTAMENTO
        </Button>
      </Section>
    </form>
  );
}
