CREATE INDEX sessoes_expira_em_idx ON sessoes(expira_em);
CREATE INDEX sessoes_usuario_idx ON sessoes(usuario_id);
CREATE INDEX eventos_organizador_inicio_idx ON eventos(organizador_id, inicio_em, id);
CREATE INDEX eventos_catalogo_idx ON eventos(inicio_em, id)
    WHERE estado = 'publicado' AND excluido_em IS NULL;
CREATE INDEX atividades_evento_inicio_idx ON atividades(evento_id, inicio_em, id);
CREATE UNIQUE INDEX inscricoes_ativas_unique ON inscricoes(aluno_id, atividade_id)
    WHERE estado IN ('confirmada', 'em_espera');
CREATE INDEX inscricoes_fila_idx ON inscricoes(atividade_id, ordem_fila)
    WHERE estado = 'em_espera';
CREATE INDEX inscricoes_atividade_estado_idx ON inscricoes(atividade_id, estado, criado_em, id);
CREATE INDEX inscricoes_aluno_historico_idx ON inscricoes(aluno_id, criado_em DESC, id DESC);
CREATE INDEX historico_entidade_idx ON historico_alteracoes(entidade, entidade_id, registrado_em);
