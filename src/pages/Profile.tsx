import { LogOut } from "lucide-react";
import { DescriptionList } from "@/components/common/DescriptionList";
import { PageHeader } from "@/components/common/PageHeader";
import { StatusBadge } from "@/components/common/StatusBadge";
import { Container } from "@/components/layout/Container";
import { Button } from "@/components/ui/button";
import { Contacts } from "@/features/account/Contacts";
import { DiscordLink } from "@/features/account/DiscordLink";
import { PushSettings } from "@/features/account/PushSettings";
import { useLogout, useMe } from "@/features/account/hooks";
import { formatDate } from "@/lib/format";
import { COMM_PLATFORM, GAME_PLATFORM, labelOf, roleCode } from "@/lib/labels";
import { usePageTitle } from "@/lib/page";

export default function ProfilePage() {
  usePageTitle("Perfil");
  const { me } = useMe();
  const { logout, loggingOut } = useLogout();
  if (!me) return null;
  return (
    <Container className="py-8 md:py-12">
      <PageHeader title="Perfil" description="Seus dados no clã. Só os contatos podem ser completados aqui." />
      <div className="space-y-6">
        <section aria-labelledby="identidade" className="t7-card">
          <p className="t7-kicker mb-2">// 01</p>
          <h2 id="identidade" className="t7-h3 mb-4">
            Identidade
          </h2>
          <DescriptionList
            items={[
              { label: "Nick", value: me.nick },
              { label: "UID do Blood Strike", value: me.uid, mono: true },
              { label: "Código do cadastro", value: me.code, mono: true },
              { label: "Data do cadastro", value: formatDate(me.createdAt) },
              { label: "Plataforma de jogo", value: labelOf(GAME_PLATFORM, me.gamePlatform) },
              { label: "Plataforma de comunicação", value: labelOf(COMM_PLATFORM, me.commPlatform) },
            ]}
          />
        </section>
        <section aria-labelledby="situacao" className="t7-card">
          <p className="t7-kicker mb-2">// 02</p>
          <h2 id="situacao" className="t7-h3 mb-4">
            Situação no clã
          </h2>
          <DescriptionList
            items={[
              { label: "Situação como membro", value: <StatusBadge axis="member" code={me.memberStatus} /> },
              { label: "Cargo", value: <StatusBadge axis="role" code={roleCode(me.role, me.isFounder)} /> },
              {
                label: "Divisão",
                value:
                  me.division?.name ??
                  (me.waitingDivision ? "Aprovado(a): aguardando vaga em divisão" : "Não atribuída"),
              },
              {
                label: "Situação da integração",
                value: <StatusBadge axis="integration" code={me.integrationStatus} />,
              },
            ]}
          />
        </section>
        <Contacts me={me} />
        {/* Sem Discord informado, não há o que vincular */}
        {me.contacts.discord ? <DiscordLink me={me} /> : null}
        <PushSettings />
        <Button variant="ghost" onClick={logout} loading={loggingOut} loadingText="Saindo…">
          <LogOut aria-hidden="true" className="size-4" />
          Sair da conta
        </Button>
      </div>
    </Container>
  );
}
