# EuQuero Vantagens — POC

Aplicação separada em frontend estático (HTML, CSS e JavaScript sem framework) e API Node.js com SQLite. As Fases 1 a 6 do plano de ajustes aplicam a identidade roxa e laranja dos layouts, home com busca e distância, categorias, planos, rodapé institucional cadastros completos por plano, resgate de ofertas, cupons por status, anúncios Master, checkout simulado, menu completo, identificação e economias. O CSS de utilitários compilado fica em `public/styles.css` e os ajustes do produto em `public/site.css`.

## Executar localmente

Requer Node.js 22 ou superior. O projeto usa `node:sqlite`, incluído no Node, sem dependências de runtime.

```sh
cd validacoes-nr
npm start
```

Abra `http://localhost:8080`. O banco é criado em `data/app.sqlite` na primeira execução. O caminho pode ser alterado com `DB_PATH`.

Para validar os fluxos públicos, de cliente e de empresa em telas móveis e desktop, siga o [roteiro de teste manual](ROTEIRO-DE-TESTE.md).

### Contas de demonstração

A senha das quatro contas é `123456`.

| Tipo | Documento |
|---|---|
| Cliente com saque liberado | `111.111.111-11` |
| Cliente com saldo parcialmente retido | `222.222.222-22` |
| Cliente sem rede Master | `333.333.333-33` |
| Empresa | `11.111.111/0001-11` |

Os dados são semeados uma vez e permanecem no SQLite. Use um banco limpo para recomeçar os cenários: pare o servidor e remova `data/app.sqlite` e seus arquivos `-shm`/`-wal`.

## API disponível

- `GET /api/plans`
- `POST /api/register`, `POST /api/login`, `POST /api/logout`, `GET /api/me`
- `GET /api/offers?category=todos|gastronomia|saude|educacao|imoveis|fitness|casa|auto|pet|turismo|mercado|servicos|beleza`
- `GET /api/dashboard`
- `POST /api/offers/:id/redeem`, `GET /api/coupons?status=all|valid|redeemed|expired`
- `POST /api/business/coupons/validate`
- `GET/POST /api/business/offers`, `PUT/DELETE /api/business/offers/:id`
- `GET /api/payments`, `POST /api/checkout`, `POST /api/payments/:id/simulate`
- `POST /api/payments/simulated-webhook`, `POST /api/subscriptions/cancel`
- `PUT /api/profile`, `GET /api/identification`, `GET /api/economies`, `POST /api/support`
- `GET /api/transfers` (extrato privado dos saques e resumo de valores/status)
- `POST /api/dna/simulate`
- `POST /api/transfers` (valida senha e saldo liberado e registra uma solicitação simulada em transação SQLite; não movimenta dinheiro)
- `GET /api/business/summary`, `POST /api/business/action`

A sessão é mantida por cookie `HttpOnly`, `SameSite=Strict`, com token aleatório armazenado em hash no banco. Senhas usam scrypt e salt aleatório por conta; contas criadas por versões anteriores têm o hash atualizado no próximo login. O cadastro separa Visitante, Free, VIP e Master; valida CPF/CNPJ, dados de contato e endereço, senha repetida e aceite do Manual de Normas e do contrato. Free nasce ativo. VIP e Master nascem com assinatura `pending_payment`. A Fase 5 traz checkout simulado, sem cartão e sem cobrança real, com aprovação/recusa, histórico, cancelamento e webhook simulado idempotente.

O resgate gera voucher único por cliente e oferta enquanto ele estiver válido. O Master valida o código uma única vez; cupons vencidos ou já resgatados são recusados. Master ativo cria, atualiza e arquiva os próprios anúncios; arquivar preserva o histórico de cupons. O saque continua sendo uma demonstração local e a carteira não se conecta a bancos. A conta de demonstração com saque liberado já inclui quatro registros fictícios no extrato; os valores foram descontados do saldo inicial apenas uma vez.

O catálogo é preenchido com 16 ofertas de demonstração em 12 categorias. As ilustrações das empresas ficam em `public/images/empresas` e são SVGs fictícios locais, sem dependência de serviços externos de imagem.

## Cloud Run

O `Dockerfile` usa Node 22 e inicia a API na porta informada pelo Cloud Run. Na pasta que contém este README, autentique-se e publique a POC:

```sh
gcloud auth login
export PROJECT_ID="id-do-seu-projeto-gcp"
./deploy-gcp.sh
```

O projeto precisa ter faturamento ativo e sua conta precisa ter as permissões de implantação do Cloud Run e Cloud Build. O script ativa as APIs do Cloud Run, Cloud Build e Artifact Registry, publica o código a partir do `Dockerfile`, limita o serviço a uma instância e mostra a URL ao final. Por padrão usa a região `southamerica-east1` e o serviço `euquerovantagens-poc`. Para alterar esses valores, defina `REGION` ou `SERVICE` antes de executar o script. Os requisitos atuais de IAM estão na [documentação de deploy a partir do código-fonte](https://cloud.google.com/run/docs/deploying-source-code#permissions).

O endereço fica público porque o deploy usa `--allow-unauthenticated`. As contas e operações da POC são demonstrativas; não use dados pessoais reais. SQLite funciona para a demonstração em uma instância, mas o disco do container é efêmero: reinícios ou troca de instância podem apagar cadastros, sessões e alterações. Para manter dados entre reinícios ou atender uso real, migre o banco para um serviço gerenciado antes de publicar esses dados.

## Estrutura

- `public/index.html`, `public/styles.css`, `public/app.js`, `public/api.js`: interface e cliente da API.
- `src/server.js`: servidor HTTP, rotas, regras e inicialização idempotente do SQLite.
- `docs/plano-de-ajustes.md`: plano aprovado para alinhar a POC aos layouts do EuQuero Vantagens.
- `Dockerfile`: imagem de deploy Cloud Run.
