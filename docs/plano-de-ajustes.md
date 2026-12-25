# Plano de ajustes — EuQuero Vantagens

Data: 25/12/2026  
Repositório: `Nicodemos305/validacoes-nr`  
Branch de trabalho: `evolucao-euquero-vantagem`  
Referências: seis layouts encaminhados por Roberto Oliveira em 24 e 26/11/2026, a partir do material do Eurípedes.

## Objetivo

Alinhar a evolução atual aos layouts aprovados sem perder o que já funciona na POC: vitrine pública, autenticação, área do cliente, DNA, carteira, extrato e área inicial da empresa.

O trabalho deve ser feito em etapas pequenas, sempre na branch `evolucao-euquero-vantagem`, com teste ao fim de cada etapa. A `main` continua intacta até Felipe aprovar o pull request.

## Diagnóstico resumido

A branch atual é uma POC funcional mobile, com identidade vermelha, laranja e amarela. Os layouts definem uma identidade roxa e laranja, planos comerciais claros e fluxos mais completos de cadastro, cupons, anúncios e pagamento.

Portanto, o ajuste não é só visual. É preciso separar corretamente:

- Visitante
- Associado Free
- Associado VIP: R$ 29,99 por mês
- Associado Master/anunciante: R$ 149,99 por mês

Hoje, contas de pessoa física aparecem como “Cliente VIP” mesmo sem assinatura VIP. Isso precisa ser corrigido na modelagem de planos.

## Princípios de execução

1. Não apagar o MVP preservado em `mvp/`.
2. Não commitar direto na `main`.
3. Cada fase deve terminar utilizável e testável.
4. Não inventar regra comercial quando o layout for ambíguo; registrar a decisão pendente.
5. Separar demonstração de produção: pagamento, cupom e saque só devem parecer reais quando estiverem integrados de verdade.
6. Manter responsividade: layout desktop dos desenhos e uso mobile da POC atual.
7. Preservar acessibilidade básica: foco visível, textos alternativos, contraste e botões com nome claro.

## Fase 0 — Decisões e base

### Entregas

- Confirmar os arquivos oficiais da logo, ícone e imagem principal.
- Confirmar categorias oficiais e seus ícones.
- Definir se os percentuais de desconto são fixos por plano ou variáveis por anúncio.
- Definir a regra do Visitante: preço cheio, desconto menor ou apenas visualização.
- Confirmar textos do Manual de Normas, contrato, políticas de privacidade e página “A empresa”.
- Definir gateway de pagamento futuro e se a primeira entrega será apenas checkout simulado.
- Definir como a distância será calculada: CEP, endereço, geolocalização do navegador ou distância cadastrada manualmente.
- Definir validade e regras de uso do cupom/voucher.

### Decisões que bloqueiam fases posteriores

- Percentuais variáveis afetam cadastro de anúncio e card da oferta.
- Gateway afeta assinatura VIP/Master e liberação de acesso.
- Geolocalização afeta busca, filtro de distância e cadastro de empresas.
- Regras de cupom afetam resgate, validação e relatórios.

## Fase 1 — Identidade, home e planos

Status em 25/12/2026: concluída no commit `a0c7b936da7180db492ceb93d11b35ef45351337`.

### Ajustes

- Aplicar a paleta oficial:
  - `#370665`
  - `#521E88`
  - `#FF7701`
  - `#B20403`
  - `#F2F2F2`
- Usar logo e ícone oficiais no cabeçalho, login, cadastro, menu e rodapé.
- Reorganizar a home conforme o layout:
  - menu
  - logo
  - busca “Encontre a promoção certa para você”
  - filtro de distância
  - botões Cadastrar e Entrar
  - chamada principal “Encontre as melhores promoções, anuncie seus produtos e faça renda extra!”
  - CTA “Torne-se um cliente”
  - CTA “Torne-se um anunciante”
  - faixa de categorias
  - grade de ofertas
- Criar a página/seção “Como usar” com os quatro planos:
  - Visitante
  - Free
  - VIP por R$ 29,99/mês
  - Master por R$ 149,99/mês
- Explicar descontos 1x, 2x e 4x e bônus recorrente por indicações, sem prometer regra ainda não definida.
- Criar rodapé institucional com Sobre, Fale conosco, A empresa, Políticas de privacidade, Como usar e espaço para links das lojas de aplicativo.
- Ajustar menu logado para refletir os itens do layout, sem remover funções úteis já existentes.

### Critérios de aceite

- A home lembra imediatamente os layouts em desktop e celular.
- Nenhuma tela principal continua com a identidade antiga como cor dominante.
- Os quatro planos e preços aparecem corretamente.
- Busca e categorias funcionam sobre as ofertas existentes.
- O filtro de distância só é apresentado como funcional se realmente filtrar.

## Fase 2 — Modelo de planos e cadastros

Status em 25/12/2026: implementada nesta etapa, com planos e assinaturas no SQLite, cadastros Free/VIP/Master, aceites versionados e VIP/Master pendentes de pagamento.

### Modelo de dados

Separar tipo de conta de plano contratado. Estrutura mínima sugerida:

- `users`: identidade, documento, contato, endereço e credenciais.
- `plans`: visitante, free, vip e master, com preço e benefícios.
- `subscriptions`: usuário, plano, status, início, fim, renovação e referência de pagamento.
- `business_profiles`: dados do anunciante autônomo ou empresa.
- `terms_acceptances`: documento aceito, versão, data e usuário.

### Cadastro Free e VIP

Campos do layout:

- nome completo
- CPF
- data de nascimento
- senha e repetição
- CEP
- endereço
- bairro
- cidade
- estado
- WhatsApp
- Instagram
- Facebook
- aceite do Manual de Normas
- aceite do contrato

### Cadastro Master

Primeiro escolher:

- Autônomo sem MEI ou CEI, incluindo conselhos profissionais como CRO, CRM e OAB.
- Empresa com CNPJ, CEI ou MEI.

Campos do layout:

- nome e CPF do responsável
- data de nascimento
- órgão de classe e número, quando aplicável
- CNPJ, MEI ou CEI, quando aplicável
- razão social
- nome fantasia
- número do alvará
- CEP, endereço, complemento, cidade, estado e país
- telefone
- Facebook, Instagram, site e e-commerce
- e-mail
- senha e repetição
- dias e horários de atendimento
- logo ou foto da fachada
- aceite do Manual de Normas
- aceite do contrato

### Critérios de aceite

- Free nasce ativo após cadastro.
- VIP e Master ficam pendentes até pagamento aprovado ou simulação explicitamente marcada.
- Usuário Free não é rotulado como VIP.
- Validações de CPF/CNPJ, e-mail, senha e campos obrigatórios acontecem no cliente e no servidor.
- Aceites ficam registrados com versão do documento.

## Fase 3 — Ofertas, resgate e cupons

Status em 25/12/2026: implementada nesta etapa, com validade e dias no card, voucher único, Meus cupons por status e validação Master com recusa de cupom vencido ou reutilizado.

### Card da oferta

Incluir:

- imagem
- nome do anunciante
- descrição curta
- validade da promoção
- dias da semana e feriado
- valor original
- preço/percentual do Visitante
- preço/percentual Free
- preço/percentual VIP
- botão Resgatar

### Fluxo de cupom

Estados mínimos:

- válido e não resgatado
- resgatado
- vencido e não resgatado
- cancelado, se a regra comercial permitir

Funcionalidades:

- gerar voucher ao resgatar
- mostrar código e validade em “Meus cupons”
- impedir resgate duplicado conforme regra definida
- validar cupom na área Master
- registrar data, usuário, anúncio e quem validou
- filtrar cupons por estado

### Modelo de dados

- `offers`: anunciante, categoria, título, descrição, imagem, preços/percentuais, validade, dias, horários, localização e regulamento.
- `coupons`: oferta, usuário, código, estado, emissão, validade, resgate e validação.

### Critérios de aceite

- Visitante vê a oferta, mas só resgata conforme regra aprovada.
- Free e VIP veem o preço correspondente ao plano.
- Cupom resgatado não pode ser reutilizado.
- Master consegue validar um cupom válido e recebe erro claro para cupom vencido ou já usado.

## Fase 4 — Anúncios Master

Status em 25/12/2026: implementada nesta etapa, com Meus anúncios em vigência/encerradas, criação, atualização, arquivamento sem apagar cupons e contadores por status.

### Cadastro de anúncio

Campos do layout:

- uma ou mais categorias
- dias e horários da promoção
- fotos do produto
- nome do produto
- percentual de desconto VIP e demais planos, conforme regra da Fase 0
- indicação de restrição ética para desconto promocional
- atendimento online ou entrega
- complemento, bairro, cidade, estado e país da promoção
- regulamento
- data inicial, data final e quantidade
- canais de contato/divulgação

### Meus anúncios

- listar promoções em vigência
- listar promoções encerradas
- mostrar prazo
- validar cupom
- criar novo anúncio
- atualizar anúncio
- deletar ou arquivar anúncio
- acompanhar cupons resgatados, válidos não resgatados e vencidos não resgatados

### Critérios de aceite

- Master só edita os próprios anúncios.
- Anúncio fora da validade não aparece como vigente na vitrine.
- Quantidade e datas são respeitadas no resgate.
- Exclusão não apaga histórico de cupons já emitidos; preferir arquivamento.

## Fase 5 — Pagamento e assinatura

Status em 25/12/2026: implementada com checkout simulado aprovado por Felipe, estados de pagamento, histórico, cancelamento com acesso até o fim do período e webhook simulado idempotente. Gateway real continua pendente de escolha.

### Escopo

- Checkout VIP de R$ 29,99/mês.
- Checkout Master de R$ 149,99/mês.
- Estados: pendente, aprovado, recusado, cancelado, vencido e reembolsado.
- Liberação do plano somente após confirmação do gateway.
- Webhook idempotente para confirmação de pagamento.
- Histórico de cobranças para usuário e administração.
- Regra de cancelamento e acesso até o fim do período pago.

### Cuidados

- Não armazenar número de cartão na aplicação.
- Não liberar plano apenas pelo retorno visual do navegador.
- Separar ambiente de teste e produção.
- Registrar referência externa da transação sem guardar dado sensível desnecessário.

### Critérios de aceite

- Pagamento aprovado ativa o plano correto.
- Pagamento recusado mantém Free ou cadastro pendente, conforme regra aprovada.
- Webhook repetido não duplica assinatura nem bônus.
- Cancelamento não apaga histórico financeiro.

## Fase 6 — Menu, áreas internas e acabamento

Status em 25/12/2026: implementada nesta etapa, com menu do layout ligado a telas reais, editar dados, identificação, economias por cupons resgatados, rendimentos/DNA reaproveitados, Fale conosco com protocolo e página A empresa.

### Menu do layout

- Como usar
- Editar dados
- Identificação
- Meus cupons
- Economias
- Rendimentos
- DNA
- Fale conosco
- A empresa
- Sair

### Ajustes

- Ligar cada item a uma tela real ou marcar claramente como indisponível.
- Reaproveitar DNA, renda, carteira e extrato já existentes.
- Criar identificação do associado com plano e validade.
- Criar economias a partir dos cupons efetivamente resgatados.
- Revisar textos, ortografia e consistência dos nomes dos planos.
- Testar desktop, tablet e celular.
- Revisar desempenho das imagens e estados vazios/erro/carregamento.

## Testes por fase

- Sintaxe de JavaScript e JSON.
- Cadastro e login de Free, VIP pendente e Master pendente.
- Permissões entre cliente e empresa.
- Busca, categoria e distância.
- Resgate e validação de cupom.
- Criação, edição, arquivamento e expiração de anúncio.
- Pagamento aprovado, recusado e webhook repetido, quando houver gateway.
- Regressão da vitrine pública, DNA, carteira e extrato.
- Conferência visual contra os seis layouts.

## Ordem recomendada de implementação

1. Fase 1: identidade, home e planos.
2. Fase 2: modelo de planos e cadastros.
3. Fase 3: ofertas, resgate e cupons.
4. Fase 4: anúncios Master.
5. Fase 5: pagamento e assinatura.
6. Fase 6: menu completo, economias, identificação e acabamento.

Essa ordem entrega valor visual e comercial cedo, sem fingir que pagamento e cupom já estão prontos antes da base de planos e dados existir.

## Fora do escopo até nova decisão

- Publicar em produção.
- Abrir pull request para a `main`.
- Contratar gateway.
- Criar aplicativos Android/iOS.
- Migrar dados reais de clientes.
- Alterar regras de comissão, DNA ou saque além do necessário para representar os planos.
