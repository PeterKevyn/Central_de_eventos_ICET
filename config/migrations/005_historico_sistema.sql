ALTER TABLE historico_alteracoes ALTER COLUMN autor_id DROP NOT NULL;
ALTER TABLE historico_alteracoes ADD CONSTRAINT historico_autoria_check
    CHECK (autor_id IS NOT NULL OR
        (acao = 'encerrada_por_inicio' AND (detalhes->>'origem' = 'sistema') IS TRUE));
