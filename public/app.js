let ofertasDB = [];
        let categoriasDB = [];
        let filtroAtual = 'todos';
        let buscaOferta = '';
        let distanciaMaximaKm = 75;

        let usuarioLogado = null;
        let calculoDNA = {};
        let dadosExtrato = { transfers: [], summary: { count: 0, totalCents: 0, pendingCount: 0 } };
        let filtroExtratoAtual = 'todos';
        let navigationSequence = 0;
        let rotaDepoisDoLogin = null;

        let menuOpen = false;
        let ultimoFocoModal = null;
        function toggleMenu() {
            if(!usuarioLogado) return; // Não abre na tela de login
            
            const sidebar = document.getElementById('sidebar');
            const overlay = document.getElementById('sidebar-overlay');
            menuOpen = !menuOpen;
            
            if (menuOpen) {
                // Atualiza dados no menu
                document.getElementById('sidebar-user-name').innerText = usuarioLogado.name;
                document.getElementById('sidebar-user-type').innerText = `Plano ${usuarioLogado.planName || (usuarioLogado.type === 'pj' ? 'Master' : 'Free')}${usuarioLogado.subscriptionStatus === 'pending_payment' ? ' · pagamento pendente' : ''}`;
                sidebar.removeAttribute('inert');
                sidebar.setAttribute('aria-hidden', 'false');
                overlay.classList.remove('hidden');
                // Timeout necessário para a transição de opacidade funcionar após remover hidden
                setTimeout(() => {
                    overlay.classList.remove('opacity-0');
                    sidebar.classList.remove('-translate-x-full');
                    sidebar.querySelector('button')?.focus();
                }, 10);
            } else {
                sidebar.classList.add('-translate-x-full');
                sidebar.setAttribute('inert', '');
                sidebar.setAttribute('aria-hidden', 'true');
                overlay.classList.add('opacity-0');
                setTimeout(() => {
                    overlay.classList.add('hidden');
                    document.getElementById('header-menu')?.focus();
                }, 300);
            }
        }

        function navegarHome() {
            if (!usuarioLogado) rotaDepoisDoLogin = null;
            if (!usuarioLogado) { navegar('home-pf'); return; }
            navegar(usuarioLogado.type === 'pf' ? 'home-pf' : 'menu-pj');
        }

        function navegar(rotaId) {
            if (!usuarioLogado && ['menu-pj','renda','extrato','dna','perfil','configuracoes','cupons','anuncios','assinatura','editar-dados','identificacao','economias'].includes(rotaId)) {
                rotaDepoisDoLogin = rotaId;
                rotaId = 'login';
            }
            if (usuarioLogado?.type === 'pj' && ['home-pf', 'dna', 'renda', 'extrato', 'cupons', 'economias'].includes(rotaId)) rotaId = 'menu-pj';
            if (usuarioLogado?.type === 'pf' && rotaId === 'menu-pj') rotaId = 'home-pf';
            if (rotaId === 'home') {
                if(usuarioLogado) rotaId = usuarioLogado.type === 'pf' ? 'home-pf' : 'menu-pj';
                else rotaId = 'home-pf';
            }

            const sequence = ++navigationSequence;
            document.querySelectorAll('.screen').forEach(el => el.classList.remove('active'));
            
            const telaAlvo = document.getElementById(`screen-${rotaId}`);
            if(telaAlvo) {
                setTimeout(() => {
                    if (sequence === navigationSequence) telaAlvo.classList.add('active');
                }, 10);
            }

            const header = document.getElementById('global-header');
            const titleText = document.getElementById('header-title-text');
            const nav = document.getElementById('bottom-nav');
            
            const publicHome = !usuarioLogado && ['home-pf','como-usar','fale-conosco','a-empresa'].includes(rotaId);
            const businessAccount = usuarioLogado?.type === 'pj';
            if (rotaId === 'login' || rotaId === 'cadastro') {
                header.classList.add('hidden');
                header.classList.remove('flex');
                nav.classList.add('hidden');
            } else {
                header.classList.remove('hidden');
                header.classList.add('flex');
                nav.classList.toggle('hidden', publicHome || businessAccount);
                document.getElementById('header-login').classList.toggle('hidden', !publicHome);
                document.getElementById('header-register').classList.toggle('hidden', !publicHome);
                document.getElementById('header-placeholder').classList.toggle('hidden', publicHome);
                document.getElementById('header-menu').classList.toggle('invisible', publicHome);
                document.getElementById('public-welcome').classList.toggle('hidden', rotaId !== 'home-pf' || !!usuarioLogado);
                
                const titulos = {
                    'home-pf': 'Ofertas disponíveis',
                    'menu-pj': 'Painel do Anunciante',
                    'renda': 'Sua Carteira Digital',
                    'extrato': 'Extrato de Saques',
                    'dna': 'Sua Família DNA',
                    'como-usar': 'Como usar',
                    'cupons': 'Meus cupons',
                    'anuncios': 'Meus anúncios',
                    'assinatura': 'Minha assinatura', 'editar-dados': 'Editar dados', 'identificacao': 'Identificação', 'economias': 'Economias', 'fale-conosco': 'Fale conosco', 'a-empresa': 'A empresa'
                    ,'perfil': 'Meu Perfil'
                    ,'configuracoes': 'Configurações'
                };
                titleText.innerText = titulos[rotaId] || 'EuQueroVantagens';
            }

            atualizarNavAtivo(rotaId);

            popularTela(rotaId);
            if (rotaId === 'cupons') carregarCupons();
            if (rotaId === 'anuncios') carregarAnuncios();
            if (rotaId === 'assinatura') carregarAssinatura();
            if (rotaId === 'editar-dados') preencherEditarDados();
            if (rotaId === 'identificacao') carregarIdentificacao();
            if (rotaId === 'economias') carregarEconomias();
            
            // Rola para o topo sempre que trocar de tela
            const contentArea = document.querySelector('.content-area');
            if(contentArea) contentArea.scrollTo(0, 0);
        }

        function atualizarNavAtivo(rotaId) {
            const botoes = document.querySelectorAll('.nav-btn');
            const indicador = document.getElementById('nav-indicator');
            const targetId = ({
                home: 'home',
                'home-pf': 'home',
                dna: 'dna',
                renda: 'renda',
                extrato: 'renda',
                'como-usar': 'guia'
            })[rotaId] || null;
            let activeIndex = -1;
            
            botoes.forEach((btn, index) => {
                const icon = btn.querySelector('i');
                const text = btn.querySelector('span');
                const active = Boolean(targetId && btn.dataset.target === targetId);

                if (active) {
                    activeIndex = index;
                    icon.classList.replace('text-white/60', 'text-eqYellow');
                    icon.classList.add('text-[30px]', '-translate-y-1.5', 'drop-shadow-md');
                    icon.classList.remove('text-[26px]');
                    text.classList.replace('text-white/60', 'text-white');
                    text.classList.add('opacity-100');
                    btn.setAttribute('aria-current', 'page');
                } else {
                    icon.classList.replace('text-eqYellow', 'text-white/60');
                    icon.classList.remove('text-[30px]', '-translate-y-1.5', 'drop-shadow-md');
                    icon.classList.add('text-[26px]');
                    text.classList.replace('text-white', 'text-white/60');
                    text.classList.remove('opacity-100');
                    btn.removeAttribute('aria-current');
                }
            });

            indicador.classList.toggle('opacity-0', activeIndex < 0);
            if (activeIndex >= 0) indicador.style.transform = `translateX(${activeIndex * 100}%)`;
        }

        let tipoLoginAtual = 'pf';
        function formatarDocumento(digitos, tipo) {
            if (tipo === 'pf') {
                if (digitos.length > 9) return `${digitos.slice(0, 3)}.${digitos.slice(3, 6)}.${digitos.slice(6, 9)}-${digitos.slice(9)}`;
                if (digitos.length > 6) return `${digitos.slice(0, 3)}.${digitos.slice(3, 6)}.${digitos.slice(6)}`;
                if (digitos.length > 3) return `${digitos.slice(0, 3)}.${digitos.slice(3)}`;
                return digitos;
            }
            if (digitos.length > 12) return `${digitos.slice(0, 2)}.${digitos.slice(2, 5)}.${digitos.slice(5, 8)}/${digitos.slice(8, 12)}-${digitos.slice(12)}`;
            if (digitos.length > 8) return `${digitos.slice(0, 2)}.${digitos.slice(2, 5)}.${digitos.slice(5, 8)}/${digitos.slice(8)}`;
            if (digitos.length > 5) return `${digitos.slice(0, 2)}.${digitos.slice(2, 5)}.${digitos.slice(5)}`;
            if (digitos.length > 2) return `${digitos.slice(0, 2)}.${digitos.slice(2)}`;
            return digitos;
        }

        function atualizarTipoLogin() {
            const docLabel = document.getElementById('lbl-doc');
            const lblPf = document.getElementById('label-pf');
            const lblPj = document.getElementById('label-pj');
            if (tipoLoginAtual === 'pj') {
                docLabel.innerText = "CNPJ";
                lblPf.classList.replace('text-white', 'text-white/50');
                lblPj.classList.replace('text-white/50', 'text-white');
            } else {
                docLabel.innerText = "CPF";
                lblPf.classList.replace('text-white/50', 'text-white');
                lblPj.classList.replace('text-white', 'text-white/50');
            }
        }

        function alternarTipoLogin() {
            const docInput = document.getElementById('login-doc');
            const digitos = docInput.value.replace(/\D/g, '');
            tipoLoginAtual = document.getElementById('login-type-toggle').checked ? 'pj' : 'pf';
            const limite = tipoLoginAtual === 'pf' ? 11 : 14;
            docInput.value = formatarDocumento(digitos.slice(0, limite), tipoLoginAtual);
            atualizarTipoLogin();
            document.getElementById('login-error-msg').classList.add('hidden');
        }

        function detectarTipoLoginPeloDocumento() {
            const docInput = document.getElementById('login-doc');
            const digitos = docInput.value.replace(/\D/g, '');
            if (digitos.length === 11) tipoLoginAtual = 'pf';
            else if (digitos.length === 14) tipoLoginAtual = 'pj';
            document.getElementById('login-type-toggle').checked = tipoLoginAtual === 'pj';
            atualizarTipoLogin();
            docInput.value = formatarDocumento(digitos, tipoLoginAtual);
        }

        function formatarDoc(input) {
            let digitos = input.value.replace(/\D/g, '');
            if (tipoLoginAtual === 'pf' && digitos.length > 11) {
                tipoLoginAtual = 'pj';
                document.getElementById('login-type-toggle').checked = true;
                atualizarTipoLogin();
            }
            digitos = digitos.slice(0, tipoLoginAtual === 'pf' ? 11 : 14);
            input.value = formatarDocumento(digitos, tipoLoginAtual);
            document.getElementById('login-error-msg').classList.add('hidden');
        }

        function atualizarTipoCadastro() {
            const plan = document.getElementById('register-plan')?.value || 'free';
            const subtype = document.getElementById('register-business-subtype')?.value || 'autonomous';
            const isMaster = plan === 'master';
            const isCompany = isMaster && subtype === 'company';
            document.getElementById('register-customer-fields')?.classList.toggle('hidden', isMaster);
            document.getElementById('register-master-fields')?.classList.toggle('hidden', !isMaster);
            document.getElementById('register-business-doc-wrap')?.classList.toggle('hidden', !isCompany);
            document.getElementById('register-legal-name-wrap')?.classList.toggle('hidden', !isCompany);
            const titles = {
                free: ['Cadastro Free', 'Preencha seus dados para aproveitar as vantagens.'],
                vip: ['Cadastro VIP', 'Assinatura de R$ 29,99 por mês. O pagamento entra na próxima fase; o cadastro fica pendente até a confirmação.'],
                master: ['Cadastro Master anunciante', 'Assinatura de R$ 149,99 por mês. O pagamento entra na próxima fase; o cadastro fica pendente até a confirmação.']
            };
            document.getElementById('register-title').textContent = titles[plan][0];
            document.getElementById('register-subtitle').textContent = titles[plan][1];
            const note = document.getElementById('register-payment-note');
            note.textContent = plan === 'free' ? '' : 'Ao concluir, sua conta será criada com assinatura pendente de pagamento. Nenhuma cobrança será feita nesta etapa.';
            note.classList.toggle('hidden', plan === 'free');
            document.getElementById('register-error-msg')?.classList.add('hidden');
        }

        function prepararCadastro(plan = 'free') {
            navegar('cadastro');
            setTimeout(() => {
                const select = document.getElementById('register-plan');
                if (select) select.value = plan;
                atualizarTipoCadastro();
            }, 30);
        }

        function prepararCadastroAnunciante() {
            prepararCadastro('master');
        }

        function irParaLoginComCadastro() {
            const plan = document.getElementById('register-plan').value;
            const subtype = document.getElementById('register-business-subtype').value;
            const digits = (plan === 'master'
                ? (subtype === 'company' ? document.getElementById('register-business-doc').value : document.getElementById('register-responsible-doc').value)
                : document.getElementById('register-doc').value).replace(/\D/g, '');
            const type = digits.length > 11 ? 'pj' : 'pf';
            tipoLoginAtual = type;
            document.getElementById('login-type-toggle').checked = type === 'pj';
            atualizarTipoLogin();
            document.getElementById('login-doc').value = formatarDocumento(digits, type);
            document.getElementById('login-pass').focus();
            navegar('login');
        }

        function formatarDocCadastro(input) {
            document.getElementById('register-error-msg').classList.add('hidden');
            const digits = input.value.replace(/\D/g, '').slice(0, 11);
            input.value = formatarDocumento(digits, 'pf');
        }

        function navegarAposAutenticacao() {
            const destino = rotaDepoisDoLogin;
            rotaDepoisDoLogin = null;
            if (destino) navegar(destino);
            else navegarHome();
        }



        const formatDinheiro = (v) => v.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

        function formatarDataExtrato(value) {
            const raw = String(value || '');
            const normalized = raw.includes('T') ? raw : `${raw.replace(' ', 'T')}Z`;
            const date = new Date(normalized);
            if (Number.isNaN(date.getTime())) return escaparHTML(raw || 'Data não informada');
            return new Intl.DateTimeFormat('pt-BR', { dateStyle: 'long', timeStyle: 'short' }).format(date);
        }

        function filtrarExtrato(filter) {
            filtroExtratoAtual = ['todos', 'concluido', 'andamento'].includes(filter) ? filter : 'todos';
            document.querySelectorAll('[data-extrato-filter]').forEach(button => {
                const active = button.dataset.extratoFilter === filtroExtratoAtual;
                button.classList.toggle('active', active);
                button.setAttribute('aria-pressed', String(active));
            });
            renderizarExtrato(dadosExtrato);
        }

        function renderizarExtrato(data) {
            if (data) dadosExtrato = data;
            const summary = dadosExtrato.summary || { count: 0, totalCents: 0, pendingCount: 0 };
            const allTransfers = dadosExtrato.transfers || [];
            const transfers = allTransfers.filter(transfer => {
                if (filtroExtratoAtual === 'concluido') return transfer.status === 'concluido';
                if (filtroExtratoAtual === 'andamento') return ['agendado', 'processando'].includes(transfer.status);
                return true;
            });
            const total = document.getElementById('extrato-total');
            const count = document.getElementById('extrato-count');
            const pending = document.getElementById('extrato-pending');
            const resultCount = document.getElementById('extrato-result-count');
            const list = document.getElementById('extrato-lista');
            if (!list) return;

            total.textContent = `R$ ${formatDinheiro((summary.totalCents || 0) / 100)}`;
            count.textContent = summary.count || 0;
            pending.textContent = summary.pendingCount || 0;
            resultCount.textContent = `${transfers.length} ${transfers.length === 1 ? 'registro' : 'registros'}`;

            if (!transfers.length) {
                const hasHistory = allTransfers.length > 0;
                list.innerHTML = `
                    <div class="extrato-empty">
                        <span><i class="ph ${hasHistory ? 'ph-funnel' : 'ph-receipt'}"></i></span>
                        <strong>${hasHistory ? 'Nenhum saque neste filtro' : 'Seu extrato ainda está vazio'}</strong>
                        <p>${hasHistory ? 'Escolha outro filtro para ver seus registros.' : 'Quando você solicitar um saque, ele aparecerá aqui com data e situação.'}</p>
                        ${hasHistory ? '' : '<button type="button" onclick="navegar(\'renda\')">Ir para a carteira <i class="ph ph-arrow-right"></i></button>'}
                    </div>`;
                return;
            }

            const statusInfo = {
                concluido: { label: 'Concluído', className: 'is-complete', icon: 'ph-check-circle' },
                agendado: { label: 'Agendado', className: 'is-scheduled', icon: 'ph-calendar-check' },
                processando: { label: 'Processando', className: 'is-processing', icon: 'ph-clock' }
            };
            list.innerHTML = transfers.map(transfer => {
                const status = statusInfo[transfer.status] || statusInfo.agendado;
                const id = Number(transfer.id) || 0;
                const amount = formatDinheiro((Number(transfer.amountCents) || 0) / 100);
                return `
                    <article class="extrato-item">
                        <span class="extrato-item-icon ${status.className}"><i class="ph ${status.icon}"></i></span>
                        <div class="extrato-item-main">
                            <strong>Saque solicitado</strong>
                            <time>${formatarDataExtrato(transfer.createdAt)}</time>
                            <span class="extrato-protocol">Protocolo #${String(id).padStart(6, '0')}</span>
                        </div>
                        <div class="extrato-item-value">
                            <strong>− R$ ${amount}</strong>
                            <span class="extrato-status ${status.className}">${status.label}</span>
                        </div>
                    </article>`;
            }).join('');
        }

        function popularTela(rotaId) {
            if (!usuarioLogado) return;

            if (rotaId === 'perfil') popularPerfil();
            if (rotaId === 'configuracoes') carregarConfiguracoes();
            if (rotaId === 'extrato' && usuarioLogado.type === 'pf') carregarExtrato();

            if(rotaId === 'renda' && usuarioLogado.type === 'pf') {
                document.getElementById('renda-nome-banco').textContent = usuarioLogado.bankName || 'Banco não informado';
                document.getElementById('renda-total').innerText = 'R$ ' + formatDinheiro(usuarioLogado.saldoGerado);
                const liberadoEl = document.getElementById('renda-liberado');
                liberadoEl.innerText = 'R$ ' + formatDinheiro(calculoDNA.liberado);
                const limiteSaque = Math.max(0, Math.floor((Number(calculoDNA.liberado) || 0) * 100) / 100);
                document.getElementById('valor-transferencia').max = limiteSaque.toFixed(2);
                document.getElementById('renda-limite').textContent = 'Disponível para saque: R$ ' + formatDinheiro(limiteSaque);
                
                const alerta = document.getElementById('renda-alerta');
                if(calculoDNA.percentual < 100 && calculoDNA.totalPessoas > 0) {
                    alerta.classList.remove('hidden');
                    setTimeout(() => alerta.classList.add('scale-105', 'bg-red-900/30'), 500);
                    setTimeout(() => alerta.classList.remove('scale-105', 'bg-red-900/30'), 800);
                } else {
                    alerta.classList.add('hidden');
                }
            }
            
            if(rotaId === 'dna' && usuarioLogado.type === 'pf') {
                document.getElementById('dna-total-filhos-badge').innerText = `Total: ${calculoDNA.totalPessoas}`;
                document.getElementById('dna-resumo-meta').innerText = `Sua Rede: ${calculoDNA.totalPessoas} pessoas • Meta: ${calculoDNA.meta} Empresas Master`;
                
                const percentText = document.getElementById('dna-percent-meta');
                const pBar = document.getElementById('dna-progress-bar');
                const msgBox = document.getElementById('dna-msg-box');
                const msgIcon = document.getElementById('dna-msg-icon');
                const msgText = document.getElementById('dna-msg-meta');
                
                percentText.innerText = calculoDNA.percentual + '%';
                setTimeout(() => { pBar.style.width = calculoDNA.percentual + '%'; }, 150);

                if (calculoDNA.totalPessoas === 0) {
                    percentText.classList.replace('text-green-500', 'text-eqRed');
                    pBar.classList.replace('from-green-400', 'from-eqOrange');
                    pBar.classList.replace('to-green-500', 'to-eqLightOrange');
                    msgBox.className = "p-3 rounded-xl border flex items-start space-x-2 bg-blue-50 border-blue-200 mt-4 shadow-sm";
                    msgIcon.className = "ph ph-info text-blue-600 text-lg mt-0.5";
                    msgText.textContent = 'Sua rede ainda não tem participantes. Convites reais ainda não estão disponíveis nesta versão.';
                } else if(calculoDNA.percentual >= 100) {
                    percentText.classList.replace('text-eqRed', 'text-green-500');
                    pBar.classList.replace('from-eqOrange', 'from-green-400');
                    pBar.classList.replace('to-eqLightOrange', 'to-green-500');
                    msgBox.className = "p-3 rounded-xl border flex items-start space-x-2 bg-green-50 border-green-200 mt-4 shadow-sm";
                    msgIcon.className = "ph ph-check-circle text-green-600 text-lg mt-0.5";
                    msgText.innerHTML = '<strong class="text-green-700">Parabéns! Meta batida.</strong> Você garantiu 100% de saque dos bônus vitalícios da sua rede.';
                } else {
                    percentText.classList.replace('text-green-500', 'text-eqRed');
                    pBar.classList.replace('from-green-400', 'from-eqOrange');
                    pBar.classList.replace('to-green-500', 'to-eqLightOrange');
                    msgBox.className = "p-3 rounded-xl border flex items-start space-x-2 bg-yellow-50 border-yellow-200 mt-4 shadow-sm";
                    msgIcon.className = "ph ph-warning-circle text-eqOrange text-lg mt-0.5";
                    const faltam = calculoDNA.meta - calculoDNA.masters;
                    msgText.innerHTML = `Cadastre mais <strong class="text-eqRed">${faltam} Empresa(s) Master</strong> (Anunciantes) para destravar seu bônus de rede integral.`;
                }

                const listaContainer = document.getElementById('dna-lista-filhos');
                if (usuarioLogado.rede.length === 0) {
                    listaContainer.innerHTML = `
                        <div class="rounded-2xl border border-dashed border-gray-200 bg-gray-50 p-5 text-center">
                            <i class="ph ph-users-three text-3xl text-gray-300"></i>
                            <p class="text-sm font-semibold text-gray-700 mt-2">Sua família começa aqui</p>
                            <p class="text-xs text-gray-500 mt-1">A lista será preenchida quando o fluxo de indicações estiver disponível.</p>
                        </div>`;
                    return;
                }

                listaContainer.innerHTML = usuarioLogado.rede.map((f, i) => {
                    let style;
                    if(f.cat === 'Master') style = { cor: 'text-eqOrange', bg: 'bg-orange-50 border-orange-100', icon: 'ph-storefront' };
                    else if(f.cat === 'Vip') style = { cor: 'text-eqRed', bg: 'bg-red-50 border-red-50', icon: 'ph-crown' };
                    else style = { cor: 'text-gray-600', bg: 'bg-gray-50 border-gray-100', icon: 'ph-user' };
                    
                    return `
                        <div class="flex items-center justify-between p-3.5 border rounded-2xl ${style.bg} shadow-sm opacity-0 animate-[fadeInUp_0.4s_ease-out_forwards]" style="animation-delay: ${i * 0.05}s">
                            <div class="flex items-center space-x-3 overflow-hidden">
                                <div class="w-11 h-11 rounded-full bg-white shadow-sm flex items-center justify-center shrink-0 border border-gray-100">
                                    <i class="ph ${style.icon} text-2xl ${style.cor}"></i>
                                </div>
                                <div class="truncate">
                            <p class="font-bold text-[13px] text-gray-800 truncate">${escaparHTML(f.nome || f.name || 'Indicado')}</p>
                            <p class="text-[10px] text-gray-500 font-medium mt-0.5"><i class="ph ph-calendar-blank mr-1"></i>Adesão: ${escaparHTML(f.data || f.joined_at || 'Data não informada')}</p>
                                </div>
                            </div>
                            <span class="text-[9px] font-bold uppercase tracking-wider bg-white ${style.cor} px-2.5 py-1.5 rounded-lg shadow-sm border border-gray-100 shrink-0">${escaparHTML(f.cat)}</span>
                        </div>
                    `;
                }).join('');
            }
        }

        const styleInject = document.createElement('style');
        styleInject.innerHTML = `@keyframes fadeInUp { from { opacity: 0; transform: translateY(15px); } to { opacity: 1; transform: translateY(0); } }`;
        document.head.appendChild(styleInject);

        function normalizarTextoBusca(valor) {
            return String(valor || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
        }

        function distanciaOfertaKm(oferta) {
            const numero = Number(String(oferta.distance || '').replace(',', '.').match(/[0-9]+(?:\.[0-9]+)?/)?.[0]);
            return Number.isFinite(numero) ? numero : Number.POSITIVE_INFINITY;
        }

        function atualizarBuscaOfertas(valor) {
            buscaOferta = normalizarTextoBusca(valor);
            renderizarOfertas();
        }

        function atualizarDistanciaOfertas(valor) {
            distanciaMaximaKm = Number(valor) || 75;
            const rotulo = document.getElementById('offer-distance-value');
            if (rotulo) rotulo.textContent = `até ${distanciaMaximaKm} km`;
            renderizarOfertas();
        }

        function renderizarFiltros() {
            const container = document.getElementById('filtros-container');
            if(!container) return;
            
            container.innerHTML = categoriasDB.map(cat => {
                const isActive = filtroAtual === cat.id;
                
                // Calcula quantidade real de locais por categoria
                let qtd = (ofertaCounts && ofertaCounts[cat.id]) ?? (cat.id === 'todos' ? ofertasDB.length : ofertasDB.filter(o => o.cat === cat.id).length);
                
                if (isActive) {
                    return `
                        <button type="button" aria-pressed="true" onclick="filtrarOfertas('${cat.id}')" class="flex flex-col items-center justify-center p-3 bg-gradient-to-br from-eqRed to-eqDarkRed text-white rounded-2xl shadow-md min-w-[85px] transform hover:scale-105 transition-transform flex-shrink-0 border border-transparent border-b-4 border-b-eqOrange">
                            <i class="ph ${cat.icon} text-2xl mb-1 drop-shadow-sm"></i>
                            <span class="text-[11px] font-bold tracking-wide">${cat.label}</span>
                            <span class="text-[9px] text-white/70 mt-0.5">${qtd} locais</span>
                        </button>
                    `;
                } else {
                    return `
                        <button type="button" aria-pressed="false" onclick="filtrarOfertas('${cat.id}')" class="flex flex-col items-center justify-center p-3 bg-gray-50 text-gray-600 rounded-2xl border border-gray-200 min-w-[85px] hover:bg-gray-100 hover:text-eqRed transition-colors flex-shrink-0 group">
                            <i class="ph ${cat.icon} text-2xl mb-1 group-hover:scale-110 transition-transform"></i>
                            <span class="text-[11px] font-bold tracking-wide group-hover:text-gray-800">${cat.label}</span>
                            <span class="text-[9px] text-gray-400 mt-0.5">${qtd} locais</span>
                        </button>
                    `;
                }
            }).join('');
        }

        function formatarDataCurta(value) {
            if (!value) return 'Consulte';
            const [year, month, day] = String(value).slice(0, 10).split('-');
            return day && month && year ? `${day}/${month}/${year}` : value;
        }

        function diasPromocao(oferta) {
            const labels = ['D', 'S', 'T', 'Q', 'Q', 'S', 'S'];
            const active = new Set(String(oferta.weekdays || '').split(',').map(Number));
            return labels.map((label, index) => `<span class="offer-day ${active.has(index) ? 'is-active' : ''}" aria-label="${active.has(index) ? 'válido' : 'não válido'} no dia ${index}">${label}</span>`).join('') +
                `<span class="offer-day ${oferta.holiday ? 'is-active' : ''}" title="Feriados">F</span>`;
        }

        function renderizarOfertas() {
            const container = document.getElementById('ofertas-container');
            const lista = ofertasDB.filter(off => {
                const categoriaOk = filtroAtual === 'todos' || off.cat === filtroAtual;
                const texto = normalizarTextoBusca(`${off.name || ''} ${off.desc || ''} ${off.bairro || ''}`);
                const buscaOk = !buscaOferta || texto.includes(buscaOferta);
                return categoriaOk && buscaOk && distanciaOfertaKm(off) <= distanciaMaximaKm;
            });
            
            if(lista.length === 0) {
                container.innerHTML = `
                    <div class="text-center p-8 bg-gray-50 rounded-3xl border border-gray-100 col-span-full">
                        <i class="ph ph-magnifying-glass text-4xl text-gray-300 mb-2"></i>
                        <p class="text-sm font-medium text-gray-500">Nenhuma oferta encontrada com esses filtros.</p>
                    </div>`;
                return;
            }

            container.innerHTML = lista.map(off => `
                <article class="offer-card text-left bg-white rounded-[1.5rem] shadow-card overflow-hidden border border-gray-100 flex flex-col transition-transform hover:shadow-lg relative group">
                    <button type="button" onclick="abrirDetalheOferta(${Number(off.id)})" class="offer-card-main" aria-label="Ver detalhes de ${escaparHTML(off.name || 'oferta')}">
                    <!-- Imagem Grande e Tag Premium -->
                    <div class="h-40 w-full bg-gray-200 relative overflow-hidden">
                        <img src="${escaparHTML(off.img)}" alt="${escaparHTML(off.name || 'Oferta')}" class="w-full h-full object-cover group-hover:scale-105 transition-transform duration-500" onerror="this.onerror=null; this.style.display='none'">
                        <div class="absolute inset-0 bg-gradient-to-t from-black/80 via-black/20 to-transparent"></div>
                        <div class="absolute bottom-3 left-4 right-4">
                            <h3 class="font-display font-extrabold text-white text-lg truncate uppercase tracking-tight drop-shadow-md">${escaparHTML(off.name || 'Estabelecimento')}</h3>
                            <p class="text-[11px] text-white/90 font-medium truncate drop-shadow-sm flex items-center mt-0.5">
                                <i class="ph ph-map-pin mr-1 text-eqYellow"></i> ${escaparHTML(off.bairro || 'Região não informada')} (${escaparHTML(off.distance || 'Consulte')})
                            </p>
                        </div>
                    </div>
                    
                    <div class="p-4 flex-1">
                        <p class="text-xs text-gray-600 font-medium line-clamp-2">${escaparHTML(off.desc || 'Consulte as condições desta oferta.')}</p>
                        ${off.note ? `<p class="text-[9px] text-eqRed italic mt-2 leading-tight bg-red-50 p-2 rounded-lg"><i class="ph ph-info mr-1"></i>${escaparHTML(off.note)}</p>` : ''}
                        <p class="offer-validity">Validade da promoção <strong>${formatarDataCurta(off.validUntil)}</strong></p>
                        <div class="offer-days" aria-label="Dias da promoção">${diasPromocao(off)}</div>
                    </div>
                    </button>
                    
                    <div class="grid grid-cols-3 divide-x divide-gray-100 border-t border-gray-100 bg-gray-50">
                        <div class="py-3 px-2 text-center flex flex-col justify-center">
                            <span class="block text-[9px] uppercase font-bold text-gray-400 tracking-wider mb-1">Visitante</span>
                            <span class="block text-sm font-bold text-gray-700">${escaparHTML(off.priceVis || 'Consulte')}</span>
                        </div>
                        <div class="py-3 px-2 text-center bg-orange-50/30 relative overflow-hidden flex flex-col justify-center">
                            <span class="block text-[9px] uppercase font-bold text-eqOrange tracking-wider mb-1">Free</span>
                            <span class="block text-sm font-bold text-eqOrange">${escaparHTML(off.priceFree || 'Consulte')}</span>
                        </div>
                        <div class="py-3 px-2 text-center bg-red-50 relative overflow-hidden flex flex-col justify-center border-t-2 border-t-eqRed">
                            <div class="absolute -top-1 -right-1 w-4 h-4 bg-eqRed transform rotate-45"></div>
                            <span class="block text-[9px] uppercase font-bold text-eqRed tracking-wider mb-1 flex items-center justify-center"><i class="ph ph-crown mr-1"></i> VIP</span>
                            <span class="block text-base font-extrabold text-eqRed">${escaparHTML(off.priceVip || 'Consulte')}</span>
                        </div>
                    </div>
                    <button type="button" class="offer-redeem-button" onclick="resgatarOferta(${Number(off.id)}, this)">Resgatar</button>
                </article>
            `).join('');
        }

        // --- SISTEMA DE MODAIS ---
        function fecharModalSaque() {
            const modal = document.getElementById('modal-saque');
            const content = document.getElementById('modal-saque-content');
            content.classList.add('scale-95');
            modal.classList.add('opacity-0');
            setTimeout(() => {
                modal.classList.add('hidden');
                modal.classList.remove('flex');
                navegar('renda'); // Força re-render para atualizar textos
                setTimeout(() => document.querySelector('#form-saque button[type="submit"]')?.focus(), 20);
            }, 300);
        }

        function mostrarMsgCustomizada(titulo, mensagem, icone = 'ph-info') {
            const modal = document.getElementById('modal-generico');
            const content = modal.querySelector('div');
            ultimoFocoModal = document.activeElement;
            
            document.getElementById('modal-gen-titulo').innerText = titulo;
            document.getElementById('modal-gen-msg').innerText = mensagem;
            document.getElementById('modal-gen-icon').className = `ph ${icone} text-3xl text-eqRed`;
            
            modal.classList.remove('hidden');
            modal.classList.add('flex');
            setTimeout(() => {
                modal.classList.remove('opacity-0');
                content.classList.remove('scale-95');
            }, 10);
            modal.querySelector('button')?.focus();
        }

        function fecharMsgCustomizada() {
            const modal = document.getElementById('modal-generico');
            const content = modal.querySelector('div');
            content.classList.add('scale-95');
            modal.classList.add('opacity-0');
            setTimeout(() => {
                modal.classList.add('hidden');
                modal.classList.remove('flex');
                ultimoFocoModal?.focus?.();
            }, 300);
        }

        document.addEventListener('keydown', event => {
            const openModal = ['modal-generico', 'modal-cupom', 'modal-oferta', 'modal-saque']
                .map(id => document.getElementById(id))
                .find(modal => !modal.classList.contains('hidden'));
            const focusContainer = openModal || (menuOpen ? document.getElementById('sidebar') : null);

            if (event.key === 'Tab' && focusContainer) {
                const focusable = [...focusContainer.querySelectorAll('a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])')]
                    .filter(element => element.getClientRects().length > 0);
                if (focusable.length === 0) {
                    event.preventDefault();
                    focusContainer.focus();
                    return;
                }
                const first = focusable[0];
                const last = focusable[focusable.length - 1];
                if (!focusContainer.contains(document.activeElement)) {
                    event.preventDefault();
                    (event.shiftKey ? last : first).focus();
                } else if (event.shiftKey && document.activeElement === first) {
                    event.preventDefault();
                    last.focus();
                } else if (!event.shiftKey && document.activeElement === last) {
                    event.preventDefault();
                    first.focus();
                }
            }

            if (event.key !== 'Escape') return;
            const genericModal = document.getElementById('modal-generico');
            const offerModal = document.getElementById('modal-oferta');
            const couponModal = document.getElementById('modal-cupom');
            const cashoutModal = document.getElementById('modal-saque');
            if (!couponModal.classList.contains('hidden')) fecharModalCupom();
            else if (!genericModal.classList.contains('hidden')) fecharMsgCustomizada();
            else if (!offerModal.classList.contains('hidden')) fecharDetalheOferta();
            else if (!cashoutModal.classList.contains('hidden') && !document.getElementById('saque-estado-sucesso').classList.contains('hidden')) fecharModalSaque();
            else if (menuOpen) toggleMenu();
        });

        function escaparHTML(value) {
            return String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
        }

        function abrirDetalheOferta(id) {
            const oferta = ofertasDB.find(item => Number(item.id) === Number(id));
            if (!oferta) return;
            ultimoFocoModal = document.activeElement;
            const modal = document.getElementById('modal-oferta');
            const img = document.getElementById('detalhe-img');
            img.src = oferta.img || '';
            img.alt = oferta.name || 'Oferta';
            img.onerror = () => { img.onerror = null; img.style.display = 'none'; };
            img.style.display = '';
            document.getElementById('detalhe-nome').textContent = oferta.name || 'Estabelecimento';
            document.getElementById('detalhe-local').textContent = `📍 ${oferta.bairro || 'Região não informada'} · ${oferta.distance || 'Consulte a distância'}`;
            document.getElementById('detalhe-descricao').textContent = oferta.desc || 'Consulte as condições desta oferta com o estabelecimento.';
            const nota = document.getElementById('detalhe-nota');
            nota.textContent = oferta.note || '';
            nota.classList.toggle('hidden', !oferta.note);
            const precos = [['Visitante',oferta.priceVis,'text-gray-700'],['Free',oferta.priceFree,'text-eqOrange'],['VIP',oferta.priceVip,'text-eqRed']];
            document.getElementById('detalhe-validade').innerHTML = `Validade da promoção <strong>${formatarDataCurta(oferta.validUntil)}</strong><span class="offer-days">${diasPromocao(oferta)}</span>`;
            const redeemButton = document.getElementById('detalhe-resgatar');
            redeemButton.onclick = () => resgatarOferta(oferta.id, redeemButton);
            document.getElementById('detalhe-precos').innerHTML = precos.map(([label,price,color]) => `<div class="rounded-xl bg-gray-50 p-3"><span class="block text-[9px] uppercase font-bold text-gray-400">${label}</span><strong class="block ${color} mt-1">${escaparHTML(price || 'Consulte')}</strong></div>`).join('');
            modal.classList.remove('hidden'); modal.classList.add('flex');
            modal.querySelector('button')?.focus();
        }

        function fecharDetalheOferta() {
            const modal = document.getElementById('modal-oferta');
            modal.classList.add('hidden');
            modal.classList.remove('flex');
            ultimoFocoModal?.focus?.();
        }

        function popularPerfil() {
            if (!usuarioLogado) return;
            const user=usuarioLogado;
            document.getElementById('perfil-nome').textContent=user.name || 'Usuário';
            document.getElementById('perfil-tipo').textContent=`Plano ${user.planName || (user.type==='pj'?'Master':'Free')}`;
            document.getElementById('perfil-conta').textContent=user.type==='pj'?'Anunciante':'Cliente';
            document.getElementById('perfil-plano').textContent=user.planName || 'Free';
            document.getElementById('perfil-assinatura').textContent=user.subscriptionStatus==='pending_payment'?'Pendente de pagamento':'Ativa';
            const doc=String(user.document || '').replace(/\D/g,'');
            const documentoFormatado = doc.length===14
                ? doc.replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/,'$1.$2.$3/$4-$5')
                : doc.length===11 ? doc.replace(/^(\d{3})(\d{3})(\d{3})(\d{2})$/,'$1.$2.$3-$4') : '';
            document.getElementById('perfil-documento').textContent=documentoFormatado
                ? documentoFormatado.replace(/\d/g,(digit,offset,text)=>{
                    const before=(text.slice(0,offset).match(/\d/g)||[]).length;
                    return before<2 || before>=doc.length-2 ? digit : '•';
                })
                : 'Não informado';
            document.getElementById('perfil-banco').textContent=user.bankName?.trim() || 'Não informado';
            document.getElementById('settings-nome').textContent=user.name || 'Não informado';
            document.getElementById('settings-documento').textContent=document.getElementById('perfil-documento').textContent;
            document.getElementById('settings-tipo').textContent=user.type==='pj'?'Empresa':'Cliente';
            document.getElementById('settings-banco').textContent=user.bankName?.trim() || 'Não informado';
        }

        function carregarConfiguracoes() {
            popularPerfil();
            let saved;
            try { saved=JSON.parse(localStorage.getItem('eq-preferencias') || '{}'); }
            catch (_) { saved={}; }
            if (!saved || typeof saved !== 'object' || Array.isArray(saved)) saved = {};
            document.getElementById('setting-notificacoes').checked=saved.notificacoes !== false;
            document.getElementById('setting-localizacao').checked=saved.localizacao !== false;
        }
        function salvarConfiguracoes() {
            const msg = document.getElementById('settings-saved');
            try {
                localStorage.setItem('eq-preferencias', JSON.stringify({
                    notificacoes: document.getElementById('setting-notificacoes').checked,
                    localizacao: document.getElementById('setting-localizacao').checked
                }));
                msg.textContent = 'Preferências salvas neste dispositivo.';
                msg.classList.replace('text-red-600', 'text-green-600');
            } catch (_) {
                msg.textContent = 'Não foi possível salvar as preferências neste dispositivo.';
                msg.classList.replace('text-green-600', 'text-red-600');
            }
            msg.classList.remove('hidden');
            clearTimeout(window.settingsSavedTimer);
            window.settingsSavedTimer = setTimeout(() => msg.classList.add('hidden'), 2400);
        }
