let resumoAPI = null;
let ofertaCounts = {};
let versaoSessao = 0;
let versaoOfertas = 0;
let saqueEmAndamento = false;
let cupomEmAndamento = false;

function limparSessaoExpirada() {
    const tinhaSessao = Boolean(usuarioLogado);

    if (menuOpen) {
        menuOpen = false;
        const sidebar = document.getElementById('sidebar');
        sidebar.classList.add('-translate-x-full');
        sidebar.setAttribute('inert', '');
        sidebar.setAttribute('aria-hidden', 'true');
        const overlay = document.getElementById('sidebar-overlay');
        overlay.classList.add('opacity-0');
        setTimeout(() => overlay.classList.add('hidden'), 300);
    }

    usuarioLogado = null;
    resumoAPI = null;
    calculoDNA = {};

    if (tinhaSessao) navegarHome();
}

async function api(path, options = {}) {
    const versaoDaRequisicao = versaoSessao;
    const { headers: customHeaders = {}, ...fetchOptions } = options;
    let response;
    try {
        response = await fetch(path, {
            credentials: 'same-origin',
            ...fetchOptions,
            headers: {
                ...(options.method === 'POST' ? { 'Content-Type': 'application/json' } : {}),
                ...customHeaders
            }
        });
    } catch (_) {
        throw Error('Não foi possível conectar ao serviço. Verifique sua conexão e tente novamente.');
    }
    const data = await response.json().catch(() => ({}));
    const endpoint = path.split('?')[0];
    const sessionExpired = response.status === 401 &&
        ['Não autenticado', 'Faça login para continuar.'].includes(data.error);

    if (sessionExpired && versaoDaRequisicao === versaoSessao &&
        !['/api/login', '/api/register', '/api/logout'].includes(endpoint)) {
        const tinhaSessao = Boolean(usuarioLogado);
        limparSessaoExpirada();
        if (tinhaSessao) {
            throw Error('Sua sessão expirou. Você pode continuar como visitante ou entrar novamente.');
        }
    }

    if (!response.ok) throw Error(data.error || 'Não foi possível concluir.');
    return data;
}

function aplicarResumo(data) {
    resumoAPI = data;
    usuarioLogado = {
        ...data.user,
        saldoGerado: (data.generatedCents || 0) / 100,
        rede: (data.network || []).map(person => ({
            ...person,
            nome: person.name || person.nome || 'Indicado',
            data: person.data || person.joined_at || 'Data não informada',
            cat: person.cat || person.category || 'Free'
        })),
        totalRealRede: data.totalPeople ?? 0,
        mastersReais: data.masters ?? 0
    };
    calculoDNA = {
        totalPessoas: data.totalPeople,
        masters: data.masters,
        meta: data.meta,
        percentual: data.percent,
        liberado: data.releasedCents / 100,
        retido: data.retainedCents / 100
    };
}

async function carregarOfertas(category = 'todos') {
    const requestVersion = ++versaoOfertas;
    try {
        const data = await api('/api/offers?category=todos');
        if (requestVersion !== versaoOfertas) return false;
        categoriasDB = data.categories;
        ofertasDB = data.offers;
        ofertaCounts = data.counts || {};
        filtroAtual = category;
        renderizarFiltros();
        renderizarOfertas();
        return true;
    } catch (error) {
        if (requestVersion !== versaoOfertas) return false;
        throw error;
    }
}

async function carregarExtrato() {
    const container = document.getElementById('extrato-lista');
    if (!container) return;
    container.innerHTML = '<div class="extrato-loading"><i class="ph ph-spinner-gap"></i><span>Carregando seu extrato…</span></div>';
    try {
        const data = await api('/api/transfers');
        renderizarExtrato(data);
    } catch (error) {
        container.innerHTML = `
            <div class="extrato-empty extrato-error">
                <span><i class="ph ph-warning-circle"></i></span>
                <strong>Não foi possível carregar o extrato</strong>
                <p>${escaparHTML(error.message)}</p>
                <button type="button" onclick="carregarExtrato()">Tentar novamente <i class="ph ph-arrow-clockwise"></i></button>
            </div>`;
    }
}

function mostrarFalhaOfertas() {
    const container = document.getElementById('ofertas-container');
    if (!container) return;

    container.innerHTML = `
        <div class="text-center p-8 bg-gray-50 rounded-3xl border border-gray-100">
            <i class="ph ph-wifi-slash text-4xl text-gray-300 mb-2"></i>
            <p class="text-sm font-bold text-gray-700">Não foi possível carregar as ofertas.</p>
            <p class="text-xs text-gray-500 mt-1">Você ainda pode explorar o guia, entrar ou criar uma conta.</p>
            <button type="button" onclick="tentarCarregarOfertas()" class="mt-4 rounded-xl bg-eqRed px-4 py-2.5 text-xs font-bold text-white">Tentar novamente</button>
        </div>`;
}

async function tentarCarregarOfertas() {
    const container = document.getElementById('ofertas-container');
    if (container) {
        container.innerHTML = `
            <div class="text-center p-8 bg-gray-50 rounded-3xl border border-gray-100">
                <i class="ph ph-spinner-gap text-3xl text-eqOrange animate-spin mb-2"></i>
                <p class="text-sm font-medium text-gray-500">Carregando ofertas...</p>
            </div>`;
    }

    try {
        await carregarOfertas();
    } catch (_) {
        mostrarFalhaOfertas();
    }
}

async function realizarLogin(event) {
    event.preventDefault();
    detectarTipoLoginPeloDocumento();
    const error = document.getElementById('login-error-msg');
    const button = document.querySelector('#login-form button[type="submit"]');
    if (button.disabled) return;
    button.disabled = true;
    button.setAttribute('aria-busy', 'true');
    const buttonLabel = button.querySelector('span');
    if (buttonLabel) buttonLabel.textContent = 'ENTRANDO...';

    try {
        const data = await api('/api/login', {
            method: 'POST',
            body: JSON.stringify({
                document: document.getElementById('login-doc').value,
                password: document.getElementById('login-pass').value,
                type: tipoLoginAtual
            })
        });
        versaoSessao += 1;
        aplicarResumo(data.dashboard);
        error.classList.add('hidden');

        if (usuarioLogado.type === 'pf') await tentarCarregarOfertas();
        else renderizarMenuPJ();
        navegarAposAutenticacao();
    } catch (err) {
        document.getElementById('login-error-text').textContent = err.message;
        error.classList.remove('hidden');
        document.getElementById('login-doc').classList.add('error-shake');
        document.getElementById('login-pass').classList.add('error-shake');
        setTimeout(() => {
            document.getElementById('login-doc').classList.remove('error-shake');
            document.getElementById('login-pass').classList.remove('error-shake');
        }, 400);
    } finally {
        button.disabled = false;
        button.removeAttribute('aria-busy');
        if (buttonLabel) buttonLabel.textContent = 'ENTRAR';
    }
}

async function realizarCadastro(event) {
    event.preventDefault();
    const error = document.getElementById('register-error-msg');
    const button = event.submitter || document.querySelector('#register-form button[type="submit"]');
    if (button.disabled) return;
    button.disabled = true;
    button.textContent = 'CRIANDO CONTA...';
    const value = id => document.getElementById(id)?.value || '';
    const plan = value('register-plan');

    try {
        const data = await api('/api/register', {
            method: 'POST',
            body: JSON.stringify({
                plan,
                name: value('register-name'),
                document: value('register-doc'),
                password: value('register-pass'),
                passwordConfirmation: value('register-pass-confirmation'),
                acceptedManual: document.getElementById('register-accepted-manual').checked,
                acceptedContract: document.getElementById('register-accepted-contract').checked,
                profile: {
                    birthDate: value('register-birth-date'),
                    email: value('register-email'),
                    postalCode: value('register-postal-code'),
                    address: value('register-address'),
                    neighborhood: value('register-neighborhood'),
                    city: value('register-city'),
                    state: value('register-state'),
                    whatsapp: value('register-whatsapp'),
                    instagram: value('register-instagram'),
                    facebook: value('register-facebook')
                },
                business: {
                    subtype: value('register-business-subtype'),
                    responsibleName: value('register-responsible-name'),
                    responsibleDocument: value('register-responsible-doc'),
                    birthDate: value('register-responsible-birth-date'),
                    professionalCouncil: value('register-professional-council'),
                    professionalNumber: value('register-professional-number'),
                    businessDocument: value('register-business-doc'),
                    legalName: value('register-legal-name'),
                    tradeName: value('register-trade-name'),
                    permitNumber: value('register-permit-number'),
                    postalCode: value('register-business-postal-code'),
                    address: value('register-business-address'),
                    complement: value('register-business-complement'),
                    neighborhood: value('register-business-neighborhood'),
                    city: value('register-business-city'),
                    state: value('register-business-state'),
                    country: value('register-business-country'),
                    phone: value('register-business-phone'),
                    email: value('register-business-email'),
                    instagram: value('register-business-instagram'),
                    facebook: value('register-business-facebook'),
                    website: value('register-business-website'),
                    ecommerce: value('register-business-ecommerce'),
                    openingHours: value('register-opening-hours'),
                    logoUrl: value('register-logo-url')
                }
            })
        });
        versaoSessao += 1;
        aplicarResumo(data.dashboard);
        error.classList.add('hidden');
        if (usuarioLogado.type === 'pf') await tentarCarregarOfertas();
        else renderizarMenuPJ();
        navegarAposAutenticacao();
        const pending = usuarioLogado.subscriptionStatus === 'pending_payment';
        mostrarMsgCustomizada(
            pending ? 'Cadastro criado' : 'Conta criada',
            pending
                ? `Seu plano ${usuarioLogado.planName} ficou pendente de pagamento. Nenhuma cobrança foi feita nesta etapa.`
                : 'Seu cadastro Free foi concluído. Boas-vindas ao EuQuero Vantagens!',
            'ph-check-circle'
        );
    } catch (err) {
        error.replaceChildren(document.createTextNode(err.message));
        if (/já possui cadastro/i.test(err.message)) {
            const enterButton = document.createElement('button');
            enterButton.type = 'button';
            enterButton.className = 'ml-2 font-bold underline underline-offset-2 text-eqYellow';
            enterButton.textContent = 'Entrar com estes dados';
            enterButton.addEventListener('click', irParaLoginComCadastro);
            error.append(' ', enterButton);
        }
        error.classList.remove('hidden');
        error.scrollIntoView({ behavior: 'smooth', block: 'center' });
    } finally {
        button.disabled = false;
        button.textContent = 'Concluir cadastro';
    }
}

async function fazerLogout() {
    versaoSessao += 1;
    try {
        await api('/api/logout', { method: 'POST', body: '{}' });
    } catch (_) {
        // A navegação para visitante também deve funcionar se a sessão já expirou.
    }

    limparSessaoExpirada();
    document.getElementById('login-form').reset();
    document.getElementById('login-error-msg').classList.add('hidden');
    navegarHome();
    document.getElementById('header-login')?.focus();
}

async function filtrarOfertas(id) {
    try {
        await carregarOfertas(id);
    } catch (error) {
        mostrarMsgCustomizada('Erro', error.message);
    }
}

async function adicionarFilhosSimulacao() {
    try {
        const data = await api('/api/dna/simulate', { method: 'POST', body: '{}' });
        aplicarResumo(data.dashboard);
        popularTela('dna');
        mostrarMsgCustomizada('Simulação Ativa', 'Foram adicionados 1 Master e 1 VIP. O saldo e a rede foram recalculados e persistidos.', 'ph-users-three');
    } catch (error) {
        mostrarMsgCustomizada('Erro na simulação', error.message, 'ph-warning-circle');
    }
}

async function iniciarSaque(event) {
    event?.preventDefault();
    if (saqueEmAndamento) return;
    const form = document.getElementById('form-saque');
    if (form && !form.reportValidity()) return;
    const valueInput = document.getElementById('valor-transferencia');
    const passwordInput = document.getElementById('senha-financeira');
    const amount = Number(valueInput.value);

    if (!Number.isFinite(amount) || amount <= 0) {
        return mostrarMsgCustomizada('Atenção', 'Digite um valor válido para transferir.', 'ph-warning-circle');
    }
    const amountCents = Math.round(amount * 100);
    if (amountCents < 1) {
        return mostrarMsgCustomizada('Atenção', 'O valor mínimo para transferir é R$ 0,01.', 'ph-warning-circle');
    }
    if (amountCents > Math.floor(calculoDNA.liberado * 100)) {
        return mostrarMsgCustomizada('Saldo Insuficiente', 'O valor solicitado é maior que o seu Saldo Liberado.');
    }
    if (!passwordInput.value) {
        passwordInput.classList.add('error-shake');
        setTimeout(() => passwordInput.classList.remove('error-shake'), 400);
        return;
    }

    const button = document.querySelector('#form-saque button[type="submit"]');
    saqueEmAndamento = true;
    if (button) {
        button.disabled = true;
        button.setAttribute('aria-busy', 'true');
        button.querySelector('span').textContent = 'PROCESSANDO...';
    }

    try {
        const data = await api('/api/transfers', {
            method: 'POST',
            body: JSON.stringify({ amount: amountCents / 100, password: passwordInput.value })
        });
        aplicarResumo(data.dashboard);

        const modal = document.getElementById('modal-saque');
        const content = document.getElementById('modal-saque-content');
        const processing = document.getElementById('saque-estado-processando');
        const success = document.getElementById('saque-estado-sucesso');
        const bar = document.getElementById('saque-progress-bar');
        const percent = document.getElementById('saque-percent');
        processing.classList.remove('hidden');
        success.classList.add('hidden');
        bar.style.width = '0%';
        bar.setAttribute('aria-valuenow', '0');
        percent.textContent = '0%';
        ultimoFocoModal = document.activeElement;
        modal.classList.remove('hidden');
        modal.classList.add('flex');
        modal.focus();
        setTimeout(() => {
            modal.classList.remove('opacity-0');
            content.classList.remove('scale-95');
        }, 10);

        let progress = 0;
        const timer = setInterval(() => {
            progress = Math.min(100, progress + 20);
            bar.style.width = progress + '%';
            bar.setAttribute('aria-valuenow', String(progress));
            percent.textContent = progress + '%';
            if (progress === 100) {
                clearInterval(timer);
                processing.classList.add('hidden');
                success.classList.remove('hidden');
                document.getElementById('saque-msg-sucesso').textContent = data.message;
                success.querySelector('button')?.focus();
                valueInput.value = '';
                passwordInput.value = '';
            }
        }, 120);
    } catch (error) {
        mostrarMsgCustomizada('Não foi possível sacar', error.message, 'ph-warning-circle');
    } finally {
        saqueEmAndamento = false;
        if (button) {
            button.disabled = false;
            button.removeAttribute('aria-busy');
            button.querySelector('span').textContent = 'CONFIRMAR SAQUE';
        }
    }
}

let filtroCuponsAtual = 'all';

async function resgatarOferta(offerId, button) {
    if (!usuarioLogado) {
        mostrarMsgCustomizada('Faça seu cadastro', 'Crie uma conta Free ou entre para gerar seu voucher de desconto.', 'ph-ticket');
        prepararCadastro('free');
        return;
    }
    if (usuarioLogado.type !== 'pf') {
        mostrarMsgCustomizada('Área do cliente', 'Contas Master anunciantes não resgatam ofertas como cliente.', 'ph-warning-circle');
        return;
    }
    const original = button?.textContent;
    if (button) { button.disabled = true; button.textContent = 'Gerando voucher...'; }
    try {
        const data = await api(`/api/offers/${Number(offerId)}/redeem`, { method: 'POST', body: '{}' });
        fecharDetalheOferta();
        mostrarMsgCustomizada(
            data.alreadyIssued ? 'Voucher já gerado' : 'Voucher gerado',
            `${data.coupon.offerName} · código ${data.coupon.code} · válido até ${formatarDataCurta(data.coupon.expiresAt)}. Veja em Meus cupons.`,
            'ph-ticket'
        );
    } catch (error) {
        mostrarMsgCustomizada('Não foi possível resgatar', error.message, 'ph-warning-circle');
    } finally {
        if (button) { button.disabled = false; button.textContent = original || 'Resgatar'; }
    }
}

async function carregarCupons(status = filtroCuponsAtual) {
    filtroCuponsAtual = status;
    const list = document.getElementById('coupons-list');
    const summary = document.getElementById('coupons-summary');
    if (!list || !summary) return;
    document.querySelectorAll('[data-coupon-filter]').forEach(button => {
        button.classList.toggle('is-active', button.dataset.couponFilter === status);
        button.setAttribute('aria-pressed', String(button.dataset.couponFilter === status));
    });
    list.innerHTML = '<div class="coupons-empty">Carregando cupons...</div>';
    try {
        const data = await api('/api/coupons?status=' + encodeURIComponent(status));
        summary.innerHTML = [
            ['Válidos', data.counts.valid || 0],
            ['Resgatados', data.counts.redeemed || 0],
            ['Vencidos', data.counts.expired || 0]
        ].map(([label, count]) => `<article><strong>${count}</strong><span>${label}</span></article>`).join('');
        const statusLabels = { valid: 'Válido', redeemed: 'Resgatado', expired: 'Vencido', cancelled: 'Cancelado' };
        list.innerHTML = data.coupons.length ? data.coupons.map(coupon => `
            <article class="coupon-card is-${escaparHTML(coupon.status)}">
                <div>
                    <span class="coupon-status">${statusLabels[coupon.status] || coupon.status}</span>
                    <h3>${escaparHTML(coupon.offerName)}</h3>
                    <p>${escaparHTML(coupon.neighborhood || '')} · Plano ${escaparHTML(coupon.plan.toUpperCase())} · ${escaparHTML(coupon.priceLabel)}</p>
                    <small>Emitido em ${formatarDataCurta(coupon.issuedAt)} · validade ${formatarDataCurta(coupon.expiresAt)}${coupon.redeemedAt ? ` · resgatado em ${formatarDataCurta(coupon.redeemedAt)}` : ''}</small>
                </div>
                <strong class="coupon-code">${escaparHTML(coupon.code)}</strong>
            </article>`).join('') : '<div class="coupons-empty">Nenhum cupom neste status. Resgate uma oferta para gerar seu voucher.</div>';
    } catch (error) {
        list.innerHTML = `<div class="coupons-empty">${escaparHTML(error.message)}</div>`;
    }
}

function filtrarCupons(status) {
    carregarCupons(status);
}

async function executarAcaoEmpresa(action) {
    if (action === 'profile') {
        navegar('perfil');
        return;
    }
    if (action === 'coupon') {
        abrirModalCupom();
        return;
    }
    if (action === 'validated') {
        try {
            const data = await api('/api/business/summary');
            document.querySelectorAll('[data-action="validated"] .pj-badge').forEach(item => {
                item.textContent = data.registered;
            });
            mostrarMsgCustomizada('Cupons da loja', `Válidos: ${data.couponCounts?.valid || 0} · Resgatados: ${data.couponCounts?.redeemed || 0} · Vencidos: ${data.couponCounts?.expired || 0}.`, 'ph-ticket');
        } catch (error) {
            mostrarMsgCustomizada('Erro', error.message);
        }
        return;
    }

    try {
        const data = await api('/api/business/coupons/validate', {
            method: 'POST',
            body: JSON.stringify({ action })
        });
        mostrarMsgCustomizada(
            'Demonstração',
            data.message,
            'ph-check-circle'
        );
    } catch (error) {
        mostrarMsgCustomizada('Erro', error.message, 'ph-warning-circle');
    }
}

function abrirModalCupom() {
    const modal = document.getElementById('modal-cupom');
    document.getElementById('form-cupom').reset();
    document.getElementById('cupom-erro').classList.add('hidden');
    modal.classList.remove('hidden');
    modal.classList.add('flex');
    document.getElementById('cupom-codigo').focus();
}

function fecharModalCupom() {
    if (cupomEmAndamento) return;
    const modal = document.getElementById('modal-cupom');
    modal.classList.add('hidden');
    modal.classList.remove('flex');
    document.querySelector('[data-action="coupon"]')?.focus();
}

async function registrarCupom(event) {
    event.preventDefault();
    if (cupomEmAndamento) return;
    const input = document.getElementById('cupom-codigo');
    const error = document.getElementById('cupom-erro');
    const button = document.getElementById('cupom-submit');
    const cancelButton = document.getElementById('cupom-cancel');
    const code = input.value.trim();
    if (!code) {
        error.textContent = 'Informe o código do cupom.';
        error.classList.remove('hidden');
        input.focus();
        return;
    }

    cupomEmAndamento = true;
    button.disabled = true;
    cancelButton.disabled = true;
    button.setAttribute('aria-busy', 'true');
    button.textContent = 'Validando…';
    error.classList.add('hidden');
    try {
        const data = await api('/api/business/action', {
            method: 'POST',
            body: JSON.stringify({ code })
        });
        document.querySelectorAll('[data-action="coupon"] .pj-badge, [data-action="validated"] .pj-badge').forEach(item => {
            item.textContent = data.registered;
        });
        cupomEmAndamento = false;
        fecharModalCupom();
        mostrarMsgCustomizada('Cupom validado', `${data.coupon.offerName} · código ${data.coupon.code} resgatado com sucesso.`, 'ph-check-circle');
    } catch (err) {
        error.textContent = err.message;
        error.classList.remove('hidden');
    } finally {
        cupomEmAndamento = false;
        button.disabled = false;
        cancelButton.disabled = false;
        button.removeAttribute('aria-busy');
        button.textContent = 'Validar';
    }
}

function renderizarMenuPJ() {
    if (!usuarioLogado || usuarioLogado.type !== 'pj') return;
    document.getElementById('pj-nome-empresa').innerText = usuarioLogado.name;
    const items = [
        ['ph-ticket', 'Validar Cupom', 'text-blue-500', 'bg-blue-50', 'coupon'],
        ['ph-ticket', 'Cupons da Loja', 'text-eqOrange', 'bg-orange-50', 'validated'],
        ['ph-chart-line-up', 'Relatórios', 'text-green-600', 'bg-green-50', 'report'],
        ['ph-pencil-simple', 'Perfil', 'text-gray-700', 'bg-white border border-gray-200', 'profile'],
        ['ph-megaphone', 'Impulsionar', 'text-purple-600', 'bg-purple-50', 'promotion'],
        ['ph-headset', 'Suporte', 'text-gray-700', 'bg-white border border-gray-200', 'support']
    ];
    document.getElementById('pj-menu-grid').innerHTML = items.map(([icon, label, color, background, action]) => `
        <button type="button" data-action="${action}" onclick="executarAcaoEmpresa('${action}')" class="bg-white rounded-3xl shadow-card p-5 flex flex-col items-center justify-center aspect-square relative active:scale-95 transition-transform cursor-pointer border border-transparent hover:border-gray-100">
            ${['coupon', 'validated'].includes(action) ? `<span class="pj-badge absolute top-3 right-3 bg-eqRed text-white text-[10px] font-bold w-5 h-5 flex items-center justify-center rounded-full shadow-sm">0</span>` : ''}
            <div class="w-14 h-14 ${background} rounded-full flex items-center justify-center mb-3 shadow-inner"><i class="ph ${icon} text-3xl ${color}"></i></div>
            <span class="text-xs font-bold text-gray-700 uppercase tracking-widest text-center">${label}</span>
        </button>`).join('');

    api('/api/business/summary')
        .then(data => document.querySelectorAll('[data-action="coupon"] .pj-badge, [data-action="validated"] .pj-badge').forEach(item => {
            item.textContent = data.registered;
        }))
        .catch(() => {});
}

async function iniciarAplicacao() {
    // A vitrine é pública: deixe-a navegável antes de esperar a resposta da sessão.
    navegarHome();
    const versaoInicial = versaoSessao;
    const ofertasProntas = carregarOfertas().catch(() => mostrarFalhaOfertas());

    try {
        const data = await api('/api/me');
        if (versaoInicial !== versaoSessao) return;
        aplicarResumo(data.dashboard);

        if (usuarioLogado.type === 'pf') {
            await ofertasProntas;
            if (versaoInicial !== versaoSessao) return;
        } else {
            renderizarMenuPJ();
        }
        navegarAposAutenticacao();
    } catch (_) {
        if (versaoInicial !== versaoSessao) return;
        // Sem uma sessão válida, permanece na área pública e carrega as ofertas.
        usuarioLogado = null;
        resumoAPI = null;
        calculoDNA = {};
        await ofertasProntas;
    }
}

iniciarAplicacao();
