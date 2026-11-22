# Importação Área VIP — resultados

## Projeto exportado do Google AI Studio importado
- O projeto React/Vite exportado do link fornecido deve ser executável no Preview do Humanos AI.
- A página pública responsiva deve preservar a apresentação da Barbearia Área VIP, serviços, profissionais, preços e localização presentes no export original.
- O agendamento deve preservar a seleção de serviço, profissional, data e horário, a confirmação e o acompanhamento de status expostos no aplicativo original.
- A área do cliente deve preservar perfil, agendamentos, histórico, assinaturas e dados pessoais.
- Os planos VIP devem permanecer visíveis com benefícios e fluxo de adesão/pagamento.
- O painel administrativo e as rotas `/api/*` exportadas devem permanecer disponíveis para clientes, agendamentos, serviços, profissionais, pagamentos e assinaturas.

## Portabilidade e segurança aplicadas
- O pacote publicado não deve carregar senhas, códigos de recuperação ou chaves secretas do arquivo de teste original.
- A chave secreta do Stripe, credenciais de e-mail e chave Gemini devem ser lidas exclusivamente de variáveis do ambiente do projeto.
- A rota `GET /manus-routes.json` deve responder com JSON válido e declarar a rota principal.
- O projeto deve declarar um comando de desenvolvimento na porta 3000 e concluir `npm run build`.

## Configuração externa pendente
- Para pagamentos reais, configurar `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`, `VITE_STRIPE_PUBLISHABLE_KEY` e os IDs/links de preço no ambiente do projeto.
- Para recuperação de senha por e-mail, configurar Resend ou SMTP/Gmail no ambiente do projeto.
- Para IA Gemini e login Google, configurar as credenciais correspondentes e os domínios autorizados nos provedores.
- Migrar o seed local para o banco gerenciado antes de uso operacional com dados reais.
