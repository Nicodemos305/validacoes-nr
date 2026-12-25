# Roteiro de teste manual da POC

## Preparação

1. Use Node.js 22 ou superior e execute `npm start` dentro de `validacoes-nr`.
2. Abra `http://localhost:8080` em uma janela anônima para começar sem sessão.
3. As contas de demonstração usam a senha `123456`:

   | Perfil | Documento | Cenário |
   |---|---|---|
   | Cliente | `111.111.111-11` | Carteira com saldo liberado e extrato de exemplo |
   | Cliente | `222.222.222-22` | Parte do saldo retida pela meta DNA |
   | Cliente | `333.333.333-33` | Rede sem empresa Master |
   | Empresa | `11.111.111/0001-11` | Painel de anunciante |

Para repetir testes que alteram saldo, rede, cupons ou cadastro sem tocar no banco habitual, pare a aplicação e inicie-a com um banco temporário:

```sh
DB_PATH=/tmp/euquerovantagem-teste.sqlite npm start
```

Apague esse arquivo quando quiser recomeçar os cenários. Não use dados reais de clientes.

## Fluxo deslogado

1. Na página inicial, confirme que ofertas públicas aparecem sem autenticação e que há ações para entrar, criar conta e abrir “Como funciona”.
2. Percorra os filtros de categoria. Confirme que a seleção atualiza a lista, que a categoria ativa fica marcada e que a faixa pode ser percorrida horizontalmente.
3. Abra uma oferta, confira detalhes e preços, feche pelo botão e tente fechar tocando fora do modal. O foco deve voltar ao cartão aberto.
4. Abra “Como funciona” e retorne para ofertas pela navegação da marca ou do cabeçalho.
5. Acesse “Entrar”, alterne Cliente/Empresa e confirme que o rótulo e a formatação do documento mudam entre CPF e CNPJ.
6. Envie credenciais inválidas. A tela deve explicar o erro, continuar utilizável e permitir nova tentativa.
7. Volte às ofertas sem entrar. Confirme que a página pública continua acessível.
8. Para validar a proteção de telas privadas, abra o console do navegador e execute `navegar('renda')`. Sem sessão, deve aparecer o login; após autenticar um cliente, a POC deve abrir a carteira solicitada.
9. Em “Criar conta”, tente enviar campos vazios e documentos inválidos; o formulário deve apontar o problema sem criar sessão.
10. Em um banco temporário, crie uma conta de teste com CPF válido `529.982.247-25` ou CNPJ válido `11.222.333/0001-81`, nome e senha com pelo menos seis caracteres. O cadastro deve autenticar a conta e abrir a área correspondente. Atualize a página e confirme que a sessão persiste; depois saia e confirme o retorno à área pública.

## Fluxo de cliente autenticado

1. Entre como `111.111.111-11`. A área de cliente deve abrir com a navegação inferior, carteira e menu lateral disponíveis.
2. Abra o menu lateral. Confira nome e tipo da conta, navegue para perfil e configurações, feche o menu e confirme que o foco retorna ao controle que o abriu.
3. No perfil, confirme que o documento está mascarado. Nas configurações, altere as duas preferências, saia da tela e volte; os valores devem continuar salvos neste navegador.
4. Abra “DNA”. Confira quantidade da rede, percentual da meta e lista de participantes. Use “Simular” e confirme o aviso, os dois novos participantes, a atualização da meta e o saldo recalculado. A simulação é persistida no banco.
5. Abra a carteira. Confira saldo liberado, banco, campo de valor e senha financeira.
6. Tente sacar com valor vazio/zero, acima do saldo liberado e senha incorreta. Cada tentativa deve explicar o erro sem registrar solicitação.
7. Com `111.111.111-11`, senha `123456` e valor baixo (por exemplo, `1,00`), confirme o saque simulado. Feche a confirmação e confira saldo atualizado.
8. Abra o extrato. Confira novo registro, valor, protocolo e total. Alterne “Todos”, “Concluídos” e “Em andamento”; cada filtro deve atualizar a contagem e a lista.
9. Saia pelo menu lateral. Confirme que o cabeçalho e as ofertas públicas voltam, e que áreas privadas não permanecem abertas.
10. Entre como `222.222.222-22`. Confira o aviso de saldo retido. Tente sacar acima do saldo liberado e confirme a recusa. Na aba DNA, use a simulação e confirme a atualização da meta e da carteira.
11. Entre como `333.333.333-33`. Confirme o estado de rede sem Master e a mensagem que explica a meta; a ação de saque deve recusar valor acima do saldo disponível.

## Fluxo de empresa autenticada

1. Entre como `11.111.111/0001-11`. Deve abrir o painel do anunciante, sem navegação de cliente.
2. Abra “Registrar Cupom”, envie um código de teste e confirme a mensagem de sucesso e a atualização dos contadores.
3. Tente registrar o mesmo código novamente. A duplicidade deve ser informada e o modal deve continuar aberto para correção.
4. Abra “Cupons Registrados” e confira a contagem. Teste também Relatórios, Impulsionar e Suporte; cada ação deve explicar que está sendo simulada.
5. Abra o perfil pelo painel e pelo menu lateral. Confirme que a navegação não mostra carteira, DNA ou extrato de cliente.
6. Saia da conta e confirme o retorno às ofertas públicas.

## Compatibilidade móvel e desktop

Repita os fluxos principais em larguras de **390 × 844** (celular), **768 × 1024** (tablet/limite entre layouts) e **1440 × 900** (desktop). No navegador, use o modo responsivo ou redimensione a janela.

- Não deve haver rolagem horizontal na página; filtros e filtros do extrato podem rolar horizontalmente dentro da própria faixa.
- Cabeçalho, menu, modal, mensagens, formulários e botões devem caber na tela e continuar acessíveis após abrir o teclado virtual.
- O menu lateral deve abrir/fechar por botão e por toque no fundo escurecido; no celular, não pode deixar a página presa atrás do menu.
- No desktop, ofertas e atalhos de empresa devem ocupar colunas proporcionais, sem cartões espremidos ou texto cortado.
- Role até o fim das telas de carteira, DNA, guia e extrato. A navegação inferior não deve cobrir o último conteúdo.
- Repita orientação retrato/paisagem e navegação por teclado: `Tab` percorre controles visíveis, `Enter` ativa botões e `Escape` fecha modais que já permitem cancelamento.

## Limites funcionais desta POC

Recuperação de senha, edição de perfil, notificações reais, localização, convites DNA e transações bancárias não estão conectados. Os avisos na interface identificam essas limitações; cupons, simulações e saques são registros locais de demonstração.
