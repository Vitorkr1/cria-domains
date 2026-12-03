# Hospedagem e importação no Render

1. No Render, conecte o novo repositório privado e escolha New > Blueprint, com render.yaml. Revise a estimativa: mantenha ambos os recursos free. Não aceite upgrade pago sem autorização.
2. Defina APP_ORIGIN como a URL HTTPS definitiva do serviço, sem barra final. O DATABASE_URL será ligado ao Postgres pelo blueprint. O build executa npm ci --include=dev e npm run build; o início aplica migrações com trava transacional. Health check: /api/health.
3. Aguarde o deploy e confira o health check. Não há usuário ou senha padrão.
4. Para criar o usuário sem depender do console pago, clone o repositório no seu computador, rode npm ci e copie .env.example para .env. Configure DATABASE_URL com a **External Database URL** do Postgres Render. Configure DATABASE_SSL=true e o certificado CA se exigido pelo endpoint. Não desative a validação TLS. Autorize apenas seu IP nas regras de acesso externo ao banco.
5. Execute npm run user:create. Guarde o Workspace ID apresentado. Digite uma senha forte no prompt protegido. Nunca coloque senhas no comando, no GitHub ou no chat.
6. Guarde o seed privado fora do checkout. Rode `npm run data:import -- /caminho/seed.private.json WORKSPACE_ID --dry-run`. Confira contagem e subtotal. Depois repita sem --dry-run. O comando opera diretamente no banco Render; não é preciso enviar o arquivo ao GitHub nem ao disco do servidor web.
7. Entre no aplicativo e confira 12 domínios, quatro custos pendentes e cobranças não informadas. Confira o aviso do domínio em múltiplos painéis. Cadastre clientes apenas depois de confirmar os vínculos reais.
8. Restrinja novamente o acesso externo ao Postgres. Remova a URL externa do ambiente local quando terminar; mantenha backup seguro. Não exclua a base até verificar a restauração.

O plano free de Postgres expira 30 dias após criação, e o serviço web gratuito pode hibernar após 15 minutos ocioso. Não há garantia de alertas em segundo plano. Para operação contínua, solicite autorização para um plano adequado e backups. Este pacote prepara a implantação, mas não contrata recursos nem realiza deploy pago.

Documentação oficial consultada: https://render.com/docs/blueprint-spec e https://render.com/docs/free.
