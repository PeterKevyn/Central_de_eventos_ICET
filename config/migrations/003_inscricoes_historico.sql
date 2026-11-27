CREATE SEQUENCE inscricoes_ordem_fila_seq;

CREATE TABLE inscricoes (
    id uuid PRIMARY KEY,
    aluno_id uuid NOT NULL REFERENCES usuarios(id) ON DELETE RESTRICT,
    atividade_id uuid NOT NULL REFERENCES atividades(id) ON DELETE RESTRICT,
    estado text NOT NULL CHECK (estado IN ('em_espera', 'confirmada', 'cancelada', 'encerrada')),
    ordem_fila bigint UNIQUE CHECK (ordem_fila > 0),
    criado_em timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
    confirmado_em timestamptz,
    cancelado_em timestamptz,
    cancelado_por_id uuid REFERENCES usuarios(id) ON DELETE RESTRICT,
    motivo_cancelamento varchar(500),
    encerrado_em timestamptz,
    motivo_encerramento text CHECK (motivo_encerramento IN ('CONFLITO_DE_HORARIO', 'ATIVIDADE_INICIADA')),
    CHECK (estado <> 'em_espera' OR (ordem_fila IS NOT NULL AND confirmado_em IS NULL)),
    CHECK (estado <> 'confirmada' OR confirmado_em IS NOT NULL),
    CHECK (
        (estado = 'cancelada' AND cancelado_em IS NOT NULL AND cancelado_por_id IS NOT NULL)
        OR (estado <> 'cancelada' AND cancelado_em IS NULL AND cancelado_por_id IS NULL
            AND motivo_cancelamento IS NULL)
    ),
    CHECK (
        (estado = 'encerrada' AND encerrado_em IS NOT NULL
            AND motivo_encerramento IS NOT NULL AND ordem_fila IS NOT NULL)
        OR (estado <> 'encerrada' AND encerrado_em IS NULL AND motivo_encerramento IS NULL)
    )
);

CREATE TABLE notificacoes (
    id uuid PRIMARY KEY,
    inscricao_id uuid NOT NULL REFERENCES inscricoes(id) ON DELETE RESTRICT,
    tipo text NOT NULL CHECK (tipo = 'VAGA_CONFIRMADA'),
    criado_em timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
    lido_em timestamptz,
    UNIQUE (inscricao_id, tipo)
);

CREATE TABLE historico_alteracoes (
    id uuid PRIMARY KEY,
    entidade text NOT NULL CHECK (entidade IN ('evento', 'atividade', 'inscricao')),
    entidade_id uuid NOT NULL,
    acao text NOT NULL CHECK (length(btrim(acao)) > 0),
    autor_id uuid NOT NULL REFERENCES usuarios(id) ON DELETE RESTRICT,
    registrado_em timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
    detalhes jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(detalhes) = 'object')
);
