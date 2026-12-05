# VIVI+

**Projeto pessoal de portfólio:** aplicativo mobile de chamadas de vídeo 1:1 e transmissões ao vivo, com moedas, presentes, VIP e repasse a criadores. Código, nome e arte próprios. Desenvolvido com programação assistida por IA (LLMs).

> **English summary:** full-stack TypeScript project: Expo / React Native app, Fastify API, real-time WebSocket layer, LiveKit (WebRTC) for video, a wallet ledger with separate balances, idempotent purchases, Stripe webhooks with HMAC verification, and 34 server integration tests (HTTP + WebSocket). It is a personal/beta project, not a production service.

## O que este projeto demonstra
- **API REST + WebSocket** em Fastify 5 com validação `zod`, `helmet`, rate limit e CORS.
- **Autenticação segura:** JWT de acesso curto, refresh token com rotação e detecção de reuso, cadastro com verificação de idade (18+), exclusão de conta que anonimiza os dados.
- **Livro-razão financeiro:** saldos separados de moedas e de ganhos do criador, lançamentos em `ledger`, saldo nunca negativo, compras idempotentes.
- **Cobrança por minuto no servidor** durante a chamada, com passe grátis, reconexão de 15 s e encerramento automático por falta de saldo.
- **Pagamentos:** Stripe Checkout com webhook assinado (HMAC), idempotência por evento, validação de valor e moeda, estorno e disputa; provedor *mock* só para desenvolvimento.
- **Vídeo em tempo real** com LiveKit (WebRTC SFU): o servidor só emite o token da sala quando a chamada está ativa.
- **App móvel** em Expo SDK 58 e React Native, com `expo-router`, `zustand`, TanStack Query e TypeScript estrito.
- **Testes e CI:** testes de integração do servidor, testes unitários no app e workflow de CI (typecheck, testes e export do bundle nativo).

## Arquitetura
| Camada | Tecnologia |
|---|---|
| App | Expo SDK 58 + React Native 0.88, expo-router, zustand, TanStack Query, TypeScript estrito |
| Vídeo/áudio | LiveKit (`@livekit/react-native`) |
| Tempo real | WebSocket próprio (`/v1/ws`): mensagens, "digitando", sinalização de chamada, chat e presentes de live |
| API | Fastify 5 + zod, JWT + refresh com rotação |
| Banco | SQLite (dev/testes, `node:sqlite`) e PostgreSQL (produção), com SQL portátil |
| Pagamentos | Stripe Checkout + webhook; provedor mock em desenvolvimento |

### Como uma chamada funciona
1. `POST /v1/calls` (ou `/v1/match`): valida bloqueio, presença, ocupação e saldo; envia `call.incoming` por WebSocket.
2. O destinatário atende (`/accept`); só então o servidor emite o token LiveKit (`GET /calls/:id/rtc`).
3. Cobrança por minuto adiantado, no servidor: um passe de vídeo vira segundos grátis; depois, cada minuto debita o chamador e credita a parte do criador. Sem saldo, a chamada termina com `insufficient_coins`.
4. Queda de conexão: 15 s de tolerância para reconectar antes de encerrar.

### Economia
Moedas (compradas) e ganhos de criador (`earnings`) são saldos separados, ambos com lançamentos em `ledger`. Compras são idempotentes por `provider_ref`. Presentes aceitam `idempotencyKey`.

## Estrutura
```
apps/server             API Fastify, WebSocket, carteira, chamadas, Stripe, testes
apps/mobile             App Expo / React Native
livekit.yaml            Configuração do LiveKit para desenvolvimento
docker-compose.dev.yml  Postgres + LiveKit + API para desenvolvimento
```

## Rodando em desenvolvimento
Requer Node 24+.

```bash
npm install                                  # servidor (workspace)
cp apps/server/.env.example apps/server/.env
npm run test                                 # testes de integração do servidor
npm -w apps/server run seed:demo             # usuários fictícios para demonstração
npm run server                               # API em http://localhost:4000

# App (WebRTC é código nativo: precisa de dev build, não roda no Expo Go)
cd apps/mobile && npm install
npx expo run:ios      # ou run:android
```
Em aparelho físico, aponte `EXPO_PUBLIC_API_URL` e `LIVEKIT_URL` para o IP da sua máquina. O LiveKit pode ser iniciado com o binário oficial usando o `livekit.yaml` deste repositório, ou com `docker-compose.dev.yml`.

> Os valores de `livekit.yaml` e de `.env.example` são apenas para desenvolvimento local. O servidor recusa subir em produção com segredo padrão ou pagamento mock.

## O que foi verificado
- Servidor: `tsc` limpo e **34 testes de integração** passando (HTTP + WebSocket reais): cadastro 18+, login, rotação e reuso de refresh, exclusão de conta, bloqueios, chat em tempo real, compra idempotente, presentes, check-in, chamada completa com cobrança e divisão de ganhos, passe grátis, cancelamento, lives, e o fluxo do webhook do Stripe.
- App: TypeScript estrito, testes unitários e geração do bundle nativo no CI.

## Limitações conhecidas
- É um projeto beta de portfólio: **não é um serviço em produção**.
- Compras in-app Apple/Google (as lojas exigem IAP para moedas digitais; hoje há só Stripe e provedor mock).
- Push e CallKit/ConnectionService para chamada com o app fechado.
- Upload de fotos (hoje aceita URL https), moderação automática de mídia, painel de revisão de denúncias, verificação de identidade de criadores e repasses reais.
- Termos, privacidade e políticas de loja, LGPD e internacionalização além do português.
- Redis (ou similar) para o `Hub` caso rode mais de uma instância do servidor.

## Licença
[MIT](LICENSE) © 2026 Felipe Roberto Dias
