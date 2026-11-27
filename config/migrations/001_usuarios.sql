CREATE TABLE usuarios (
    id uuid PRIMARY KEY,
    nome varchar(120) NOT NULL CHECK (length(btrim(nome)) > 0),
    email varchar(254) NOT NULL UNIQUE
        CHECK (email = lower(btrim(email)) AND length(email) > 0),
    senha_hash text NOT NULL CHECK (length(senha_hash) > 0),
    perfil text NOT NULL DEFAULT 'aluno'
        CHECK (perfil IN ('aluno', 'organizador', 'admin')),
    criado_em timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE sessoes (
    token_hash text PRIMARY KEY CHECK (length(token_hash) > 0),
    usuario_id uuid NOT NULL REFERENCES usuarios(id) ON DELETE RESTRICT,
    criado_em timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
    expira_em timestamptz NOT NULL,
    CHECK (expira_em > criado_em)
);

CREATE TABLE autorizacoes_organizador (
    email varchar(254) PRIMARY KEY
        CHECK (email = lower(btrim(email)) AND length(email) > 0),
    autorizado_por_id uuid NOT NULL REFERENCES usuarios(id) ON DELETE RESTRICT,
    autorizado_em timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
    token_hash text,
    token_expira_em timestamptz,
    ativado_por_id uuid REFERENCES usuarios(id) ON DELETE RESTRICT,
    ativado_em timestamptz,
    CHECK ((token_hash IS NULL) = (token_expira_em IS NULL)),
    CHECK ((ativado_por_id IS NULL) = (ativado_em IS NULL)),
    CHECK (ativado_em IS NULL OR token_hash IS NULL)
);
