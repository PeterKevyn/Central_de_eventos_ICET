CREATE TABLE eventos (
    id uuid PRIMARY KEY,
    organizador_id uuid NOT NULL REFERENCES usuarios(id) ON DELETE RESTRICT,
    titulo varchar(160) NOT NULL CHECK (length(btrim(titulo)) > 0),
    descricao text NOT NULL CHECK (length(btrim(descricao)) > 0),
    logo_dados bytea,
    logo_tipo_mime varchar(100),
    inicio_em timestamptz NOT NULL,
    fim_em timestamptz NOT NULL,
    estado text NOT NULL DEFAULT 'rascunho'
        CHECK (estado IN ('rascunho', 'publicado', 'cancelado')),
    criado_em timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
    atualizado_em timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
    excluido_em timestamptz,
    CHECK (inicio_em < fim_em),
    CHECK ((logo_dados IS NULL) = (logo_tipo_mime IS NULL)),
    CHECK (logo_dados IS NULL OR octet_length(logo_dados) > 0),
    CHECK (logo_tipo_mime IS NULL OR logo_tipo_mime IN ('image/jpeg', 'image/png'))
);

CREATE TABLE atividades (
    id uuid PRIMARY KEY,
    evento_id uuid NOT NULL REFERENCES eventos(id) ON DELETE RESTRICT,
    titulo varchar(160) NOT NULL CHECK (length(btrim(titulo)) > 0),
    descricao text NOT NULL CHECK (length(btrim(descricao)) > 0),
    imagem_dados bytea,
    imagem_tipo_mime varchar(100),
    tipo varchar(60) NOT NULL CHECK (length(btrim(tipo)) > 0),
    local varchar(160) NOT NULL CHECK (length(btrim(local)) > 0),
    ministrante varchar(120) NOT NULL CHECK (length(btrim(ministrante)) > 0),
    inicio_em timestamptz NOT NULL,
    fim_em timestamptz NOT NULL,
    capacidade integer CHECK (capacidade IS NULL OR capacidade > 0),
    inscricoes_abrem_em timestamptz NOT NULL,
    inscricoes_encerram_em timestamptz NOT NULL,
    estado text NOT NULL DEFAULT 'rascunho'
        CHECK (estado IN ('rascunho', 'publicado', 'cancelado')),
    criado_em timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
    atualizado_em timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
    excluido_em timestamptz,
    CHECK (inicio_em < fim_em),
    CHECK (inscricoes_abrem_em < inscricoes_encerram_em
        AND inscricoes_encerram_em <= inicio_em),
    CHECK ((imagem_dados IS NULL) = (imagem_tipo_mime IS NULL)),
    CHECK (imagem_dados IS NULL OR octet_length(imagem_dados) > 0),
    CHECK (imagem_tipo_mime IS NULL OR imagem_tipo_mime IN ('image/jpeg', 'image/png'))
);
