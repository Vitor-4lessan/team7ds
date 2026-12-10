import type { MeResponse } from "@shared/api-types";
import { deriveKey } from "@shared/kdf";
import { useState } from "react";
import { Alert } from "@/components/common/Alert";
import { DescriptionList } from "@/components/common/DescriptionList";
import { FormField } from "@/components/common/FormField";
import { PasswordField } from "@/components/common/PasswordField";
import { Button } from "@/components/ui/button";
import { useAddContact } from "@/features/mod/hooks";
import { ApiError, errorMessage } from "@/lib/errors";

type Kind = "DISCORD" | "WHATSAPP";

/**
 * Contatos da conta. Quem escolheu só um canal no cadastro pode passar a usar o outro depois de entrar no clã:
 * informa os dois campos e confirma com a senha. Trocar um contato JÁ informado é com a administração (o Discord, por exemplo,
 * é trocado por Fundador, Administrador ou Subadmin da divisão, que libera um novo vínculo).
 */
export function Contacts({ me }: { me: Pick<MeResponse, "uid" | "contacts" | "memberStatus"> }) {
  const add = useAddContact();
  const [kind, setKind] = useState<Kind | null>(null);
  const [a, setA] = useState("");
  const [b, setB] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const isMember = me.memberStatus === "ACTIVE" || me.memberStatus === "INACTIVE";
  const missing: Kind | null = !me.contacts.discord ? "DISCORD" : !me.contacts.whatsapp ? "WHATSAPP" : null;
  const label = missing === "DISCORD" ? "Discord" : "WhatsApp";

  const reset = () => {
    setKind(null);
    setA("");
    setB("");
    setPassword("");
    setError(null);
  };

  async function submit() {
    if (!kind) return;
    if (!a.trim() || !b.trim() || !password) {
      setError("Preencha os dois campos e a sua senha.");
      return;
    }
    setError(null);
    try {
      const key = await deriveKey(password, me.uid);
      await add.mutateAsync(
        kind === "DISCORD"
          ? { key, discordDisplay: a.trim(), discordUsername: b.trim() }
          : { key, whatsappName: a.trim(), whatsappNumber: b.trim() },
      );
      reset();
    } catch (e) {
      setError(e instanceof ApiError && e.code === "INVALID_CREDENTIALS" ? "Senha incorreta." : errorMessage(e));
    }
  }

  return (
    <section aria-labelledby="contatos" className="t7-card">
      <p className="t7-kicker mb-2">// 03</p>
      <h2 id="contatos" className="t7-h3 mb-4">
        Contatos
      </h2>
      <DescriptionList
        items={[
          {
            label: "Discord",
            value: me.contacts.discord
              ? `${me.contacts.discord.display} (${me.contacts.discord.username})`
              : "Não informado",
          },
          {
            label: "WhatsApp",
            value: me.contacts.whatsapp
              ? `${me.contacts.whatsapp.name} (${me.contacts.whatsapp.number})`
              : "Não informado",
          },
        ]}
      />
      {missing ? (
        <div className="mt-4 space-y-4">
          {!isMember ? (
            <p className="t7-help">Quando você for aprovado(a) e entrar no clã, poderá adicionar o {label} aqui.</p>
          ) : kind === null ? (
            <Button variant="outline" onClick={() => setKind(missing)}>
              Adicionar {label}
            </Button>
          ) : (
            <div className="space-y-3">
              <FormField
                id="contato-a"
                label={kind === "DISCORD" ? "Nome de exibição do Discord" : "Nome do WhatsApp"}
                value={a}
                onChange={(e) => setA(e.target.value)}
                autoComplete="off"
              />
              <FormField
                id="contato-b"
                label={kind === "DISCORD" ? "Usuário do Discord" : "Número do WhatsApp (com DDD)"}
                value={b}
                onChange={(e) => setB(e.target.value)}
                inputMode={kind === "DISCORD" ? "text" : "tel"}
                autoComplete="off"
              />
              <PasswordField
                id="contato-senha"
                label="Sua senha"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                autoComplete="current-password"
              />
              {error ? <Alert tone="danger">{error}</Alert> : null}
              <div className="flex flex-wrap gap-3">
                <Button loading={add.isPending} loadingText="Salvando…" onClick={() => void submit()}>
                  Salvar {label}
                </Button>
                <Button variant="ghost" onClick={reset}>
                  Cancelar
                </Button>
              </div>
            </div>
          )}
        </div>
      ) : null}
      <p className="t7-help mt-4">
        Para trocar um contato que já está aqui (por exemplo, o Discord), avise a administração: Fundador, Administrador
        ou Subadmin da sua divisão.
      </p>
    </section>
  );
}
