# Guia técnico da Central de Eventos do ICET

## Como uma ação chega ao PostgreSQL

Ao salvar uma atividade, o navegador lê o formulário em `public/js/forms.js`. Na edição, apenas os campos alterados entram na requisição. Se houver imagem, o formulário inclui os campos em uma parte chamada `dados` e o arquivo em `imagem`. O módulo `public/js/api.js` envia a requisição usando Fetch.

O Express recebe a requisição em `app.js`. O roteador de eventos autentica a sessão, exige o perfil de organizador e valida os campos. O serviço verifica se o evento pertence ao organizador e se os horários são compatíveis. A gravação ocorre em uma transação no PostgreSQL. O controlador devolve o registro em JSON, e a interface usa a resposta para atualizar a tela ou exibir o erro.

Os diretórios em `modules/` agrupam responsabilidades dentro do mesmo processo Node.js. Os controladores ficam em `routes.js`, e as regras e consultas ficam nos serviços. As operações sobre atividades estão no módulo de eventos, e as de usuários estão principalmente no módulo de autenticação.

## Inventário de arquivos

Os caminhos partem da raiz do repositório. O inventário cobre os arquivos do projeto, incluindo configuração e materiais locais. As dependências instaladas em `node_modules/` são gerenciadas pelo npm.

### Raiz

| Arquivo | Função |
| --- | --- |
| `README.md` | Guia de instalação, configuração, inicialização e testes. |
| `DOCUMENTACAO.md` | Requisitos do produto, regras de negócio e critérios de aceite. |
| `MODELAGEM-E-API.md` | Especificação de referência do modelo relacional e da API. |
| `GUIA-TECNICO.md` | Este inventário e roteiro das operações implementadas. |
| `package.json` | Declara a versão mínima do Node.js, dependências e comandos npm. |
| `package-lock.json` | Fixa as versões e a integridade das dependências usadas por npm ci. |
| `.gitignore` | Define as exclusões do Git, incluindo dependências, ambiente local e materiais da pasta docs. |
| `.env.example` | Modelo de configuração com porta, origem, conexão PostgreSQL, limite de imagem e SMTP. |
| `.env` | Configuração local carregada pelo dotenv. Pode conter credenciais. |
| `server.js` | Monta a aplicação com as dependências reais, abre a porta HTTP e inicia a manutenção da fila. |
| `app.js` | A fábrica createApp reúne os roteadores Express, serve public, interpreta JSON e cookies, verifica a origem das operações de escrita e padroniza erros. |
| `config.js` | Lê o ambiente e valida porta HTTP, porta SMTP, tamanho máximo de imagem e origem da aplicação. |
| `db.js` | Cria o pool de conexões PostgreSQL. transaction executa BEGIN e COMMIT ou faz ROLLBACK em caso de erro. |

### Configuração e banco

| Arquivo | Função |
| --- | --- |
| `config/create-admin.js` | Cria uma conta administrativa a partir de ADMIN_NAME, ADMIN_EMAIL e ADMIN_PASSWORD e grava o hash da senha. |
| `config/migrate.js` | Aplica arquivos SQL em ordem, em uma transação com bloqueio. Confere o checksum das migrações anteriores e registra as novas em schema_migrations. |
| `config/migrations/001_usuarios.sql` | Cria usuários, sessões e autorizações de organizador. |
| `config/migrations/002_eventos_atividades.sql` | Cria eventos e atividades com períodos, estados, vínculo de propriedade e campos binários para imagens. |
| `config/migrations/003_inscricoes_historico.sql` | Cria inscrições, sequência da fila, notificações e histórico. Restrições relacionam cada estado aos campos de confirmação, cancelamento ou encerramento. |
| `config/migrations/004_indices.sql` | Indexa catálogo, sessões, fila e histórico. Um índice único parcial impede duas inscrições ativas do mesmo aluno na mesma atividade. |
| `config/migrations/005_historico_sistema.sql` | Permite autoria nula no histórico para o encerramento automático por início da atividade, com origem registrada como sistema. |

### API e regras de negócio

| Arquivo | Função |
| --- | --- |
| `utils/http.js` | Define HttpError, encaminha exceções de rotas assíncronas e valida corpos de requisição e e-mails. |
| `modules/admin/service.js` | Autoriza um e-mail a ativar o perfil de organizador. Repetir a autorização recupera o registro existente. |
| `modules/auth/access.js` | Os middlewares authenticated e profile recuperam a identidade pela sessão e exigem o perfil permitido pela rota. |
| `modules/auth/mail.js` | Configura o Nodemailer e envia por SMTP o código de ativação. |
| `modules/auth/password.js` | Valida a senha e produz seu hash com Argon2. |
| `modules/auth/routes.js` | Controladores de cadastro, login, logout, consulta da conta e ativação. Validam os campos, limitam tentativas e gerenciam o cookie icet_session. |
| `modules/auth/service.js` | Cadastra alunos, verifica credenciais, mantém sessões e confirma a mudança de perfil. Implementa também a ativação temporária em desenvolvimento. |
| `modules/eventos/routes.js` | Monta rotas públicas, de gestão e de histórico. Valida parâmetros, recebe arquivos, chama o serviço e devolve JSON ou imagem. |
| `modules/eventos/validation.js` | Valida campos, identificadores, paginação e períodos de eventos, atividades e inscrições. |
| `modules/eventos/upload.js` | O Multer lê o formulário multipart em memória. O Sharp verifica o conteúdo JPEG ou PNG antes da gravação dos bytes. |
| `modules/eventos/service.js` | Implementa criação, consulta, edição, publicação, cancelamento e exclusão lógica. Verifica propriedade, períodos e capacidade e registra mudanças. |
| `modules/inscricoes/routes.js` | Controladores das inscrições e notificações do aluno e dos relatórios de inscritos do organizador. |
| `modules/inscricoes/service.js` | Decide confirmação ou espera, trata cancelamentos e conflitos, consulta inscrições e relatórios, marca notificações como lidas e encerra esperas vencidas. |
| `modules/inscricoes/queue.js` | promoteQueue avalia a fila quando há vaga, confere conflitos, promove alunos elegíveis e registra histórico e notificação. |
| `modules/inscricoes/maintenance.js` | Executa a verificação de esperas ao iniciar e agenda a próxima 60 segundos após concluir a anterior. |

### Interface no navegador

| Arquivo | Função |
| --- | --- |
| `public/index.html` | Página inicial que carrega o CSS e o módulo JavaScript. Contém navegação, área de conteúdo, avisos e diálogo de confirmação. |
| `public/css/app.css` | Define a apresentação responsiva das páginas, formulários, cartões, tabelas e estados visuais. |
| `public/js/package.json` | Declara o tipo module para que o Node.js interprete os módulos do front-end nos testes. |
| `public/js/app.js` | Controla navegação por hash, sessão e eventos de clique e envio. render seleciona a tela, refreshUser consulta a conta e busy controla ações em andamento. |
| `public/js/api.js` | api chama fetch com o prefixo /api/v1 e as credenciais da mesma origem. Serializa JSON ou envia FormData e converte falhas em ApiError. |
| `public/js/forms.js` | rememberInitialValues guarda os valores iniciais. resourcePayload compara a edição com esses valores, converte horários e monta JSON ou multipart. Também verifica a escolha entre remover e substituir a imagem. |
| `public/js/ui.js` | Funções compartilhadas para escapar texto HTML, exibir horários de Manaus, converter datas de formulário, paginar resultados e confirmar ações. |
| `public/js/account-views.js` | Gera as telas de login, cadastro, conta, ativação e autorização administrativa. |
| `public/js/event-views.js` | Renderiza catálogo, programação, atividade, inscrições e notificações do aluno. Escolhe a imagem própria da atividade ou a logo do evento. |
| `public/js/manage-views.js` | Renderiza o painel do organizador, editor de eventos e atividades, histórico e lista de inscritos. |

### Testes e protótipos

| Arquivo | Função |
| --- | --- |
| `test-support/database.js` | Prepara banco de teste com migrações. Usa PGlite em memória por padrão ou um esquema temporário PostgreSQL com TEST_POSTGRES=1. |
| `tests/auth.test.js` | Verifica cadastro, sessões, autorização administrativa e ativação por e-mail. |
| `tests/temporary-activation.test.js` | Verifica as condições de ativação temporária e sua desativação em produção ou com SMTP configurado. |
| `tests/events.test.js` | Exercita gestão, publicação, capacidade e imagens de eventos e atividades. |
| `tests/registrations.test.js` | Verifica concorrência, lista de espera, cancelamentos, notificações e relatórios. |
| `tests/frontend.test.js` | Verifica formulários, apresentação de imagens, ativação e navegação no histórico. |
| `tests/migrations.test.js` | Verifica migrações e restrições de integridade, incluindo imagens binárias e inscrições. |
| `wireframes/README.md` | Orienta a visualização do protótipo e descreve as telas simuladas. |
| `wireframes/preview.html` | Prévia navegável das telas demonstrativas com dados fictícios. |
| `wireframes/icet-wireframes.html` | Fragmento editável do protótipo visual. |

Os arquivos `.gitkeep` em `config/migrations/`, `modules/admin/`, `modules/atividades/`, `modules/auth/`, `modules/eventos/`, `modules/inscricoes/`, `modules/usuarios/`, `public/css/`, `public/js/` e `utils/` servem para versionar os diretórios mesmo quando vazios.

Na pasta local `docs/`, `diagrama-de-contexto.svg` e `diagrama-de-contexto.png` representam o contexto do sistema em formato vetorial e raster. `diagrama-entidade-relacionamento.svg` e `diagrama-entidade-relacionamento.png` representam as relações do banco. `Previa-Central-de-Eventos-do-ICET.docx` é o documento de prévia do projeto. Essa pasta é ignorada pelo Git.

## CRUD de eventos e atividades

Todas as rotas abaixo começam com `/api/v1`. Na tabela, a coleção de eventos é `/organizador/eventos` e a de atividades é `/organizador/eventos/:eventoId/atividades`. **Item** significa a coleção seguida do UUID do evento ou da atividade. As operações de gestão exigem uma sessão de organizador e verificam a propriedade do evento.

| Operação | Requisição | Efeito no banco e na interface |
| --- | --- | --- |
| Criar | `POST` na coleção | Insere um rascunho em `eventos` ou `atividades`. Devolve HTTP 201 e os dados com o novo ID. |
| Consultar | `GET` na coleção ou no item | Lista os recursos do organizador ou recupera os detalhes de um registro. No catálogo público, os mesmos caminhos sem `/organizador` consultam recursos publicados. |
| Consultar imagem | `GET` no item seguido de `/logo` (evento) ou `/imagem` (atividade) | Lê os bytes e responde com o tipo MIME da imagem. |
| Atualizar | `PATCH` no item | Atualiza os campos enviados, inclusive imagem ou logo. A API verifica datas e regras de capacidade antes de salvar. |
| Publicar | `POST` no item seguido de `/publicacao` | Atualiza o estado para publicado. Para publicar o evento, primeiro publique ao menos uma de suas atividades. |
| Cancelar | `POST` no item seguido de `/cancelamento` | Atualiza o estado para cancelado e cancela inscrições ativas afetadas. O corpo pode incluir `motivo`. |
| Excluir | `DELETE` no item | Faz exclusão lógica, grava `excluido_em`, trata as inscrições afetadas e devolve HTTP 204. Excluir um evento também afeta suas atividades. |

O organizador pode consultar os registros preservados por `GET /organizador/historico/eventos`, acrescentar `/:eventoId` para abrir o evento e `/:eventoId/atividades` para listar suas atividades.

## Contas, inscrições e notificações

| Recurso e acesso | Requisição | Operação efetiva |
| --- | --- | --- |
| Conta, visitante | `POST /auth/cadastro` | Cria um aluno com nome, e-mail normalizado e hash de senha. |
| Sessão, visitante ou usuário conectado | `POST /auth/login` · `GET /auth/me` · `POST /auth/logout` | O login cria a sessão e envia o cookie. A consulta recupera a conta atual. O logout exclui a sessão e limpa o cookie. |
| Autorização, administrador | `POST /admin/organizadores` | Registra a autorização por e-mail. Devolve 201 quando criada e 200 quando já existe. |
| Autorizações próprias, administrador | `GET /admin/organizadores` · `DELETE /admin/organizadores/:email` | Lista e-mails com data e situação. Revogar remove a autorização e, se já ativada, restaura o perfil de aluno e encerra suas sessões na mesma transação. |
| Ativação, aluno autorizado | `POST /auth/organizador/solicitar-verificacao` · `POST /auth/organizador/confirmar-email` | Solicita verificação e confirma o código. A confirmação atualiza o perfil e a autorização e invalida as sessões anteriores. |
| Inscrição, aluno | `POST /eventos/:eventoId/atividades/:atividadeId/inscricoes` | Cria uma inscrição para o aluno da sessão. O serviço verifica prazos, duplicidade, conflito de horário e disponibilidade. O estado pode ser confirmada ou em espera. |
| Inscrições próprias, aluno | `GET /me/inscricoes` · `GET /me/inscricoes/:inscricaoId` | Lista ou detalha as inscrições do titular. |
| Cancelamento, aluno | `POST /me/inscricoes/:inscricaoId/cancelamento` | Atualiza o estado da inscrição e preserva o histórico. Uma vaga liberada pode promover o próximo aluno elegível. |
| Relatórios, organizador | `GET /organizador/eventos/:eventoId/atividades/:atividadeId/inscricoes` · `GET /organizador/eventos/:eventoId/resumo-inscricoes` | Consulta a lista por atividade ou o resumo do evento sob responsabilidade do organizador. |
| Notificações, aluno | `GET /me/notificacoes` · `PATCH /me/notificacoes/:notificacaoId` | A promoção na fila cria a notificação. O aluno consulta suas notificações e envia `{"lida":true}` para registrar a leitura. |

A API não oferece exclusão pública de contas, inscrições ou notificações. O histórico de alterações é alimentado pelos serviços durante operações de negócio. O histórico exibido ao organizador permite consultar eventos e atividades preservados.

## Roteiro para acompanhar o CRUD

1. Inicie o sistema conforme o [README](README.md). Cadastre um aluno, faça login e consulte a conta. Para testar a gestão, use a autorização administrativa e o fluxo de ativação. Entre novamente com a conta promovida.
2. Como organizador, crie um evento, crie uma atividade dentro do período dele e altere o título da atividade. Publique a atividade e depois o evento. Abra o catálogo para localizar o título atualizado.
3. Entre com outra conta de aluno e faça a inscrição durante o período configurado. Consulte a inscrição na área do aluno e a lista de inscritos na área do organizador.
4. No PostgreSQL, execute a consulta abaixo para comparar os dados das telas. O `LEFT JOIN` também mostra eventos e atividades que ainda não receberam inscrições.

```sql
SELECT e.titulo AS evento, a.titulo AS atividade, a.estado AS estado_atividade,
       i.estado AS estado_inscricao, a.excluido_em
FROM eventos AS e
LEFT JOIN atividades AS a ON a.evento_id = e.id
LEFT JOIN inscricoes AS i ON i.atividade_id = a.id
ORDER BY e.titulo, a.titulo;
```

5. Em um registro de demonstração, exclua a atividade como organizador e repita a consulta. Confira a data em `excluido_em`, o estado da inscrição afetada e a disponibilidade do registro no histórico do organizador.
