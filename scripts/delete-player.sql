-- Excluir uma conta (quem esqueceu a senha). A pessoa se cadastra de novo depois;
-- se o recrutamento estiver fechado, abra-o antes (ver arquitetura do back-end, seção 11).
--
-- 1) Edite o UID abaixo (2 ocorrências: troque SEU_UID pelo UID do jogador).
-- 2) Rode: npx wrangler d1 execute DB --remote --file scripts/delete-player.sql
--    (use --local no computador de desenvolvimento).
--
-- O que acontece: a vaga que o jogador ocupa vai para "Aguardando liberação"; depois o jogador é apagado
-- (sessões e tentativas vão junto; os eventos do histórico ficam, sem o vínculo com a conta).
-- O Fundador nunca é apagado por este arquivo. A linha na planilha do Google é apagada à mão.

UPDATE slots SET state = 'WAITING_RELEASE'
WHERE id IN (
  SELECT slot_id FROM attempts
  WHERE state = 'ASSIGNED' AND player_id = (SELECT id FROM players WHERE uid = 'SEU_UID' AND is_founder = 0)
);

DELETE FROM players WHERE uid = 'SEU_UID' AND is_founder = 0;
