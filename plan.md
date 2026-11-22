# Plano de importação — Área VIP

## Objetivo
Importar o aplicativo exportado do Google AI Studio para um projeto Web gerenciado no Humanos AI, preservando a experiência visual Noir Dourado, os fluxos públicos e administrativos e a capacidade de transporte do código.

## Implementação
Reutilizar o React/Vite exportado, incluindo o shell `src/App.tsx`, o mirror compilado em `public/mirror` e as imagens fornecidas. Manter as APIs relativas `/api/*` implementadas no middleware do Vite, com persistência local inicial em `data/db.json` para permitir Preview e transporte do pacote. Habilitar server e database no projeto gerenciado; deixar integrações externas (Stripe, e-mail, Gemini e Google Login) configuráveis por ambiente, sem chaves embutidas no código publicado. Servir `public/manus-routes.json` com a rota principal e preservar o manifesto/PWA existentes.

## Estrutura
- `src/`: shell React, estilos e integração Firebase original.
- `public/`: imagens, logo, PWA e o mirror compilado que contém a experiência completa exportada.
- `vite.config.ts`: servidor Vite e endpoints `/api/*` usados pelo mirror.
- `data/`: seed portátil sem credenciais pessoais; em produção deve ser substituído pelo banco gerenciado.
- `app.config.ts`: metadados de branding do projeto.

## Design
A direção escolhida é Noir Dourado: luxo discreto de uma barbearia premium, com contraste cinematográfico e acabamento artesanal. O fundo quase preto transmite exclusividade e mantém o foco; o dourado `#D4AF37` sinaliza valor, confiança e ações. O layout continua vertical e mobile-first, com molduras douradas, cartões escuros, fotografia da equipe/serviços e feedback imediato em toasts. A voz é confiante e próxima, com mensagens como “Seu próximo corte começa aqui” e “Agende com quem entende do seu estilo”.
