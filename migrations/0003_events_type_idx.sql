-- Índice para as consultas por tipo de evento (revisão de liderança de divisão e contagem de entradas recentes):
-- sem ele, cada ciclo do cron varria todos os eventos da divisão. Só cria índice: nenhum dado é alterado.
CREATE INDEX IF NOT EXISTS `events_type_division_at_idx` ON `events` (`type`,`division_id`,`at`);
