# Cria Domains · CriaTech

Aplicativo de gestão em React/Vite, Express e PostgreSQL. O servidor entrega a interface e a API na mesma origem. Dados isolados por espaço de trabalho; cadastro público desativado.

## Instalação local

Node 22.12+ e PostgreSQL 16+. Execute `npm ci`, copie `.env.example` para `.env`, configure DATABASE_URL e rode `npm run db:migrate`. Execute `npm run user:create` em terminal interativo para criar o espaço e seu usuário. A senha tem no mínimo 12 caracteres e não aparece na tela. Inicie com `npm run dev` e abra http://localhost:5173.

`npm run build` gera a interface. `npm start` aplica migrações e inicia o servidor. Em produção use NODE_ENV=production e APP_ORIGIN com a URL HTTPS exata, sem barra final.

## Funcionalidades e regras

- CRUD de clientes, provedores, domínios e lançamentos financeiros.
- Renovação manual confirmada altera vencimento e registra histórico e despesa paga em transação única. Não executa operações nos registradores.
- Alertas internos de vencimento em até 60 dias, vencidos, dados pendentes, múltiplos painéis e lançamentos atrasados. Atualizados ao abrir/recarregar o painel; sem envio de e-mail automático.
- Valores em centavos inteiros. Campos desconhecidos são nulos. Custo anual conhecido é subtotal; lucro projetado só é calculado com todos os custos e cobranças dos domínios ativos preenchidos. Receita mensal é multiplicada por 12 apenas para projeção anual. Saldo realizado inclui apenas pagamentos confirmados, em todo o período.
- Exportações CSV usam centavos, separador ponto e vírgula, UTF-8 BOM e proteção contra fórmulas. Campo vazio representa nulo.
- Histórico mostra 300 eventos recentes; exportação inclui todos. Registros vinculados não podem ser excluídos; inative domínios para preservar o histórico.
- O calendário agrupa os vencimentos por mês em todos os anos cadastrados.

## Render

Consulte [docs/RENDER.md](docs/RENDER.md). O blueprint usa planos free e nenhum serviço foi contratado automaticamente. Revise a estimativa de preço antes de confirmar qualquer criação. Planos gratuitos servem para avaliação, não para armazenamento definitivo de dados de clientes.

## Dados privados

Nenhum inventário real é incluído neste repositório. O arquivo privado fornecido separadamente pode ser importado com `npm run data:import -- /caminho/seed.private.json WORKSPACE_ID --dry-run` e depois sem `--dry-run`. A importação é transacional e idempotente por chave e checksum; conflitos cancelam tudo sem sobrescrever registros. Cliente e cobrança ficam nulos quando não informados. O script não inventa nomes de clientes.

## Segurança e operação

Senhas com scrypt e salt individual, sessões aleatórias com hash no banco, cookie HttpOnly/SameSite=Strict/Secure em produção, CSRF com origem exata e token por sessão, validação Zod, consultas parametrizadas, limites de requisições e bloqueio de conta após cinco falhas. Sessões expiram em sete dias. Limites por IP são locais a cada processo; o bloqueio por conta é persistente. Todos os usuários de um mesmo espaço têm acesso de gestão. Não há papéis distintos ou portal do cliente.

Para recuperação administrativa execute `npm run user:reset` em terminal seguro: todas as sessões do usuário serão revogadas. Mantenha acesso ao banco e console restrito. Backups devem incluir o banco inteiro (há dados pessoais no histórico). Use pg_dump/pg_restore, teste restauração em banco separado e configure retenção e backups antes de produção. TLS externo do banco valida certificados; configure DATABASE_SSL=true e DATABASE_CA_FILE quando necessário. A conexão interna Render usa rede privada.

## Validação

`npm test` executa regras. Para integração, defina TEST_DATABASE_URL apontando **exclusivamente para banco descartável** e rode `npm run check`. O teste de integração apaga o schema public desse banco. CI cria um PostgreSQL temporário para isso. Não defina TEST_DATABASE_URL com banco de produção.

## API

`POST /api/auth/login`, `GET /api/auth/me`, `POST /api/auth/logout`, `POST /api/auth/password`, `GET /api/overview`; GET/POST e PUT/DELETE por ID em `/api/clients`, `/api/providers`, `/api/domains`, `/api/payments`; `POST /api/domains/:id/renew`; `GET /api/export/{domains,payments,history}`. Mutações exigem Origin e x-csrf-token. O schema de entrada está em server/rules.js. `/api/health` verifica a conexão com o banco.
