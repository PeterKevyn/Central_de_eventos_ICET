# Central de Eventos do ICET

A Central reúne a programação dos eventos do ICET. Alunos podem consultar atividades, fazer inscrições e acompanhar sua posição na fila de espera. Organizadores podem publicar eventos, gerenciar atividades e consultar as listas de inscritos.

# Relatorio tecnico:

[Central de Eventos ICET - Relatório Técnico (1).pdf](https://github.com/PeterKevyn/Central_de_eventos_ICET/blob/main/Central%20de%20Eventos%20ICET%20-%20Relat%C3%B3rio%20T%C3%A9cnico%20(1).pdf)

## Primeira configuração

Use Node.js 20.9.0 ou superior, npm e PostgreSQL. Os comandos abaixo usam PowerShell e devem ser executados na pasta que contém o `package.json`.

1. Instale as dependências e crie o arquivo de configuração local.

   ```powershell
   npm.cmd ci
   if (!(Test-Path .env)) { Copy-Item .env.example .env }
   ```

2. Crie um banco no PostgreSQL (por exemplo, `central_eventos_icet`) e ajuste `DATABASE_URL` no `.env` com o usuário, a senha e o nome do banco. O usuário precisa ter permissão para criar tabelas e índices. Se mudar a porta da aplicação em `PORT`, ajuste também `APP_ORIGIN` para o endereço que usará no navegador.

3. Aplique as migrações ao banco configurado.

   ```powershell
   npm.cmd run db:migrate
   ```

## Iniciar o sistema

Com o PostgreSQL em execução, abra o PowerShell na pasta do projeto e inicie o servidor. Use este comando sempre que quiser abrir a Central após a primeira configuração.

```powershell
npm.cmd start
```

Para desenvolver com reinício automático ao salvar alterações, use o comando abaixo.

```powershell
npm.cmd run dev
```

Quando o terminal informar que o servidor está disponível, abra a [Central de Eventos](http://localhost:3000) no navegador. Se você alterou a porta, use o endereço definido em `APP_ORIGIN`. Para encerrar o servidor, pressione `Ctrl+C` no terminal.

## Testes

Execute `npm.cmd test`. Por padrão, a suíte usa um banco em memória e inicia servidores HTTP locais para testar os fluxos de autenticação, eventos e inscrições.

## Administração

Após aplicar as migrações, abra o PowerShell na pasta que contém o `package.json` e execute o bloco abaixo. Informe um e-mail que ainda não esteja cadastrado e uma senha de 6 a 12 caracteres. A senha fica oculta durante a digitação.

```powershell
try {
    $env:ADMIN_NAME = Read-Host 'Nome do administrador'
    $env:ADMIN_EMAIL = Read-Host 'E-mail do administrador'
    $senhaAdmin = Read-Host 'Senha (6 a 12 caracteres)' -AsSecureString
    $env:ADMIN_PASSWORD = [System.Net.NetworkCredential]::new('', $senhaAdmin).Password
    npm.cmd run admin:create
} finally {
    Remove-Item Env:ADMIN_NAME, Env:ADMIN_EMAIL, Env:ADMIN_PASSWORD -ErrorAction SilentlyContinue
    Remove-Variable senhaAdmin -ErrorAction SilentlyContinue
}
```

Quando o terminal exibir `Conta administrativa criada.`, entre na Central com o e-mail e a senha informados.

A ativação do perfil de organizador depende de autorização administrativa. Para enviar o código de ativação por e-mail, configure `SMTP_HOST`, `SMTP_PORT` e `MAIL_FROM` no `.env`. Se o servidor exigir autenticação, preencha também `SMTP_USER` e `SMTP_PASSWORD`.

Em **Administração → E-mails que autorizei**, cada administrador consulta e revoga suas próprias autorizações. Revogar uma autorização pendente invalida a ativação. Se já estiver ativa, a conta volta ao perfil de aluno e suas sessões são encerradas. Os eventos e inscrições existentes são preservados.

## Documentação do projeto

- [Guia técnico dos arquivos e das operações de CRUD](GUIA-TECNICO.md)
- [Requisitos e regras de negócio](DOCUMENTACAO.md)
- [Modelo de dados e especificação da API](MODELAGEM-E-API.md)
- [Wireframes e instruções de visualização](wireframes/README.md)
