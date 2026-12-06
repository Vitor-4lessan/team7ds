import { zodResolver } from "@hookform/resolvers/zod";
import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { useForm } from "react-hook-form";
import { Link, useNavigate } from "react-router";
import { Alert } from "@/components/common/Alert";
import { FormField } from "@/components/common/FormField";
import { PasswordField } from "@/components/common/PasswordField";
import { Button } from "@/components/ui/button";
import { api } from "@/lib/api";
import { keys } from "@/lib/query";
import { deriveKey } from "@shared/kdf";
import { loginFormSchema, type LoginFormValues } from "@shared/schemas";
import { failureOf, safeFrom, type Failure } from "./formUtils";

/** Entrar com UID e senha. A senha só existe aqui, na memória do formulário; ao servidor vai apenas a chave derivada. */
export function LoginForm({ from, registerOpen }: { from: string | null; registerOpen: boolean }) {
  const navigate = useNavigate();
  const qc = useQueryClient();
  const [phase, setPhase] = useState<"idle" | "deriving" | "sending">("idle");
  const [failure, setFailure] = useState<Failure | null>(null);
  const mounted = useRef(true);
  useEffect(() => () => void (mounted.current = false), []);
  const {
    register,
    handleSubmit,
    watch,
    setFocus,
    formState: { errors, touchedFields },
  } = useForm<LoginFormValues>({
    resolver: zodResolver(loginFormSchema),
    mode: "onBlur",
    reValidateMode: "onChange",
    defaultValues: { uid: "", password: "" },
  });
  const v = watch();
  const busy = phase !== "idle";

  useEffect(() => {
    if (failure) document.getElementById("login-falha")?.focus();
  }, [failure]);

  async function onValid(values: LoginFormValues) {
    setFailure(null);
    try {
      setPhase("deriving");
      const key = await deriveKey(values.password, values.uid);
      setPhase("sending");
      await api.login({ uid: values.uid, key });
      qc.clear();
      await qc.fetchQuery({ queryKey: keys.me, queryFn: api.me });
      navigate(safeFrom(from) ?? "/painel", { replace: true });
    } catch (e) {
      if (mounted.current) setFailure(failureOf(e, "login"));
    } finally {
      if (mounted.current) setPhase("idle");
    }
  }

  return (
    <form
      onSubmit={handleSubmit(onValid, (errs) => {
        const first = errs.uid ? "uid" : "password";
        setTimeout(() => setFocus(first), 0);
      })}
      noValidate
      aria-label="Entrar"
      className="space-y-4"
    >
      <FormField
        id="l-uid"
        label="UID do Blood Strike"
        mono
        required
        inputMode="numeric"
        autoComplete="username"
        readOnly={busy}
        error={errors.uid?.message}
        valid={!!touchedFields.uid && !errors.uid && !!v.uid}
        {...register("uid")}
      />
      <PasswordField
        id="l-password"
        label="Senha"
        required
        autoComplete="current-password"
        readOnly={busy}
        error={errors.password?.message}
        {...register("password")}
      />
      {failure ? (
        <Alert
          id="login-falha"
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
        loadingText={phase === "deriving" ? "Protegendo sua senha…" : "Entrando…"}
      >
        ENTRAR
      </Button>
      {registerOpen ? (
        <p className="text-center text-sm text-text-2">
          Ainda não tem conta?{" "}
          <Link to="/recrutamento" className="text-red underline underline-offset-4">
            Quero me cadastrar
          </Link>
        </p>
      ) : null}
    </form>
  );
}
