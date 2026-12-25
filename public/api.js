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
        if (pending) navegar('assinatura');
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

function formatarMoeda(cents) {
    return (Number(cents || 0) / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
}

function rotuloStatusPagamento(status) {
    return { pending: 'Pendente', approved: 'Aprovado', refused: 'Recusado', cancelled: 'Cancelado', expired: 'Vencido', refunded: 'Reembolsado' }[status] || status;
}

async function carregarAssinatura() {
    const current = document.getElementById('subscription-current');
    const actions = document.getElementById('subscription-actions');
    const list = document.getElementById('payments-list');
    if (!current || !actions || !list || !usuarioLogado) return;
    current.innerHTML = 'Carregando assinatura...';
    try {
        const data = await api('/api/payments');
        const sub = data.subscription;
        const statusLabels = { active: 'Ativa', pending_payment: 'Pendente de pagamento', cancelled: 'Cancelada, acesso até o fim do período', refunded: 'Reembolsada' };
        current.innerHTML = `
            <span class="coupon-status">${escaparHTML(statusLabels[sub?.status] || sub?.status || 'Sem assinatura')}</span>
            <h3>Plano ${escaparHTML(sub?.planName || usuarioLogado.planName || 'Free')}</h3>
            <p>${sub?.priceCents ? formatarMoeda(sub.priceCents) + ' por mês' : 'Sem mensalidade'}${sub?.currentPeriodEnd ? ` · período até ${formatarDataCurta(sub.currentPeriodEnd)}` : ''}</p>`;
        const pendingPayment = data.payments.find(payment => payment.status === 'pending');
        const paidPlan = usuarioLogado.type === 'pj' ? 'master' : 'vip';
        const canCheckout = sub?.planId !== paidPlan || sub?.status !== 'active';
        actions.innerHTML = `
            ${pendingPayment ? `
                <article class="subscription-checkout">
                    <h3>Pagamento simulado pendente</h3>
                    <p>${formatarMoeda(pendingPayment.amountCents)} · referência ${escaparHTML(pendingPayment.externalReference)}</p>
                    <div>
                        <button type="button" class="is-approve" onclick="simularPagamento(${Number(pendingPayment.id)}, 'approved')">Simular aprovação</button>
                        <button type="button" class="is-refuse" onclick="simularPagamento(${Number(pendingPayment.id)}, 'refused')">Simular recusa</button>
                    </div>
                </article>` : canCheckout ? `<button type="button" class="ads-new-button" onclick="iniciarCheckoutSimulado()">Assinar ${paidPlan.toUpperCase()} no checkout simulado</button>` : ''}
            ${sub?.status === 'active' && ['vip','master'].includes(sub.planId) ? '<button type="button" class="subscription-cancel" onclick="cancelarAssinatura()">Cancelar assinatura</button>' : ''}`;
        list.innerHTML = data.payments.length ? data.payments.map(payment => `
            <article class="payment-card">
                <div><strong>${formatarMoeda(payment.amountCents)}</strong><span>Plano ${escaparHTML(payment.plan.toUpperCase())} · ${formatarDataCurta(payment.createdAt)}</span></div>
                <span class="coupon-status">${rotuloStatusPagamento(payment.status)}</span>
                <small>${escaparHTML(payment.externalReference)} · provedor simulado</small>
            </article>`).join('') : '<div class="coupons-empty">Nenhuma cobrança registrada.</div>';
    } catch (error) {
        current.innerHTML = escaparHTML(error.message);
    }
}

async function iniciarCheckoutSimulado() {
    try {
        const plan = usuarioLogado.type === 'pj' ? 'master' : 'vip';
        await api('/api/checkout', { method: 'POST', body: JSON.stringify({ plan }) });
        await carregarAssinatura();
    } catch (error) {
        mostrarMsgCustomizada('Checkout simulado', error.message, 'ph-warning-circle');
    }
}

async function simularPagamento(paymentId, outcome) {
    try {
        const data = await api(`/api/payments/${Number(paymentId)}/simulate`, {
            method: 'POST', body: JSON.stringify({ outcome })
        });
        aplicarResumo(data.dashboard);
        await carregarAssinatura();
        mostrarMsgCustomizada(
            outcome === 'approved' ? 'Pagamento simulado aprovado' : 'Pagamento simulado recusado',
            outcome === 'approved' ? 'Seu plano foi liberado por 30 dias nesta simulação.' : 'Seu plano não foi liberado. Você pode gerar um novo checkout simulado.',
            outcome === 'approved' ? 'ph-check-circle' : 'ph-warning-circle'
        );
    } catch (error) {
        mostrarMsgCustomizada('Erro na simulação', error.message, 'ph-warning-circle');
    }
}

async function cancelarAssinatura() {
    if (!window.confirm('Cancelar a assinatura? O acesso continua até o fim do período já pago.')) return;
    try {
        const data = await api('/api/subscriptions/cancel', { method: 'POST', body: '{}' });
        aplicarResumo(data.dashboard);
        await carregarAssinatura();
        mostrarMsgCustomizada('Assinatura cancelada', data.message, 'ph-check-circle');
    } catch (error) {
        mostrarMsgCustomizada('Erro', error.message, 'ph-warning-circle');
    }
}

function preencherEditarDados() {
    if (!usuarioLogado) return;
    const profile = usuarioLogado.profile || {};
    const business = usuarioLogado.businessProfile || {};
    const set = (id, value) => { document.getElementById(id).value = value ?? ''; };
    set('edit-name', usuarioLogado.name);
    set('edit-birth-date', profile.birth_date || business.birth_date);
    set('edit-email', profile.email || business.email);
    set('edit-postal-code', profile.postal_code || business.postal_code);
    set('edit-address', profile.address || business.address);
    set('edit-neighborhood', profile.neighborhood || business.neighborhood);
    set('edit-city', profile.city || business.city);
    set('edit-state', profile.state || business.state);
    set('edit-whatsapp', profile.whatsapp || business.phone);
    set('edit-instagram', profile.instagram || business.instagram);
    set('edit-facebook', profile.facebook || business.facebook);
    set('edit-website', business.website);
    set('edit-ecommerce', business.ecommerce);
    set('edit-opening-hours', business.opening_hours);
    set('edit-logo-url', business.logo_url);
}

async function salvarDados(event) {
    event.preventDefault();
    const value = id => document.getElementById(id).value;
    const error = document.getElementById('edit-profile-error');
    try {
        const data = await api('/api/profile', {
            method: 'PUT',
            body: JSON.stringify({
                name: value('edit-name'),
                profile: {
                    birthDate: value('edit-birth-date'), email: value('edit-email'),
                    postalCode: value('edit-postal-code'), address: value('edit-address'),
                    neighborhood: value('edit-neighborhood'), city: value('edit-city'),
                    state: value('edit-state'), whatsapp: value('edit-whatsapp'),
                    instagram: value('edit-instagram'), facebook: value('edit-facebook')
                },
                business: {
                    phone: value('edit-whatsapp'), email: value('edit-email'),
                    instagram: value('edit-instagram'), facebook: value('edit-facebook'),
                    website: value('edit-website'), ecommerce: value('edit-ecommerce'),
                    openingHours: value('edit-opening-hours'), logoUrl: value('edit-logo-url')
                }
            })
        });
        aplicarResumo(data.dashboard);
        error.classList.add('hidden');
        mostrarMsgCustomizada('Dados atualizados', 'Suas informações foram salvas.', 'ph-check-circle');
    } catch (err) {
        error.textContent = err.message;
        error.classList.remove('hidden');
    }
}

async function carregarIdentificacao() {
    const card = document.getElementById('identification-card');
    if (!card) return;
    try {
        const { identification } = await api('/api/identification');
        const status = { active: 'Ativa', pending_payment: 'Pendente de pagamento', cancelled: 'Cancelada', refunded: 'Reembolsada' }[identification.status] || identification.status;
        card.innerHTML = `
            <div class="identification-logo">Eu<span>Q</span>uero <small>Vantagens</small></div>
            <span class="coupon-status">${escaparHTML(status)}</span>
            <h3>${escaparHTML(identification.name)}</h3>
            <p>Plano ${escaparHTML(identification.plan)} · código ${escaparHTML(identification.memberCode)}</p>
            <p>Documento ${escaparHTML(formatarDocumento(identification.document, identification.document.length > 11 ? 'pj' : 'pf'))}</p>
            <strong>${identification.validUntil ? 'Validade ' + formatarDataCurta(identification.validUntil) : 'Sem data de vencimento'}</strong>`;
    } catch (error) {
        card.textContent = error.message;
    }
}

async function carregarEconomias() {
    const summary = document.getElementById('economies-summary');
    const list = document.getElementById('economies-list');
    if (!summary || !list) return;
    try {
        const data = await api('/api/economies');
        summary.innerHTML = [
            ['Cupons resgatados', data.redeemedCount],
            ['Com preço comparável', data.pricedCount],
            ['Economia estimada', formatarMoeda(data.totalSavingsCents)]
        ].map(([label, value]) => `<article><strong>${value}</strong><span>${label}</span></article>`).join('');
        list.innerHTML = data.items.length ? data.items.map(item => `
            <article class="coupon-card is-redeemed">
                <div><span class="coupon-status">Resgatado</span><h3>${escaparHTML(item.offerName)}</h3>
                <p>Visitante ${escaparHTML(item.visitorPrice)} · seu plano ${escaparHTML(item.priceLabel)}</p>
                <small>${formatarDataCurta(item.redeemedAt)} · código ${escaparHTML(item.code)}</small></div>
                <strong class="coupon-code">${item.savingsCents === null ? 'Consulte' : formatarMoeda(item.savingsCents)}</strong>
            </article>`).join('') : '<div class="coupons-empty">Nenhum cupom resgatado ainda. Suas economias aparecem aqui depois da validação pelo anunciante.</div>';
    } catch (error) {
        list.innerHTML = `<div class="coupons-empty">${escaparHTML(error.message)}</div>`;
    }
}

async function enviarContato(event) {
    event.preventDefault();
    const value = id => document.getElementById(id).value;
    const error = document.getElementById('contact-error');
    try {
        const data = await api('/api/support', {
            method: 'POST',
            body: JSON.stringify({ name: value('contact-name'), email: value('contact-email'), subject: value('contact-subject'), message: value('contact-message') })
        });
        event.target.reset();
        error.classList.add('hidden');
        mostrarMsgCustomizada('Mensagem enviada', `Recebemos sua mensagem. Protocolo ${data.protocol}.`, 'ph-check-circle');
    } catch (err) {
        error.textContent = err.message;
        error.classList.remove('hidden');
    }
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
    if (action === 'subscription') {
        navegar('assinatura');
        return;
    }
    if (action === 'ads') {
        navegar('anuncios');
        return;
    }
    if (action === 'new-ad') {
        navegar('anuncios');
        setTimeout(novoAnuncio, 30);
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

let filtroAnunciosAtual = 'current';
let anunciosMaster = [];

function preencherCategoriasAnuncio() {
    const select = document.getElementById('ad-category');
    if (!select || select.options.length) return;
    const fallback = [
        ['gastronomia','Comida'],['saude','Saúde'],['educacao','Educação'],['imoveis','Imóveis'],
        ['fitness','Esportes'],['casa','Casa'],['auto','Veículos'],['pet','Pets'],
        ['turismo','Turismo'],['mercado','Mercados'],['servicos','Serviços'],['beleza','Beleza']
    ];
    const source = categoriasDB?.length ? categoriasDB.filter(item => item.id !== 'todos').map(item => [item.id, item.label]) : fallback;
    select.innerHTML = source.map(([id, label]) => `<option value="${escaparHTML(id)}">${escaparHTML(label)}</option>`).join('');
}

async function carregarAnuncios(status = filtroAnunciosAtual) {
    filtroAnunciosAtual = status;
    preencherCategoriasAnuncio();
    const list = document.getElementById('ads-list');
    const summary = document.getElementById('ads-summary');
    if (!list || !summary) return;
    document.querySelectorAll('[data-ad-filter]').forEach(button => {
        button.classList.toggle('is-active', button.dataset.adFilter === status);
        button.setAttribute('aria-pressed', String(button.dataset.adFilter === status));
    });
    list.innerHTML = '<div class="coupons-empty">Carregando anúncios...</div>';
    try {
        const data = await api('/api/business/offers?status=' + encodeURIComponent(status));
        anunciosMaster = data.offers;
        summary.innerHTML = [
            ['Em vigência', data.counts.current],
            ['Encerradas', data.counts.ended],
            ['Cupons resgatados', data.offers.reduce((total, offer) => total + (offer.couponsRedeemed || 0), 0)]
        ].map(([label, count]) => `<article><strong>${count}</strong><span>${label}</span></article>`).join('');
        list.innerHTML = data.offers.length ? data.offers.map(offer => `
            <article class="ad-card">
                <img src="${escaparHTML(offer.image)}" alt="" onerror="this.style.display='none'">
                <div>
                    <span class="coupon-status">${offer.current ? 'Em vigência' : 'Encerrada'}</span>
                    <h3>${escaparHTML(offer.title)}</h3>
                    <p>${escaparHTML(offer.name)} · ${escaparHTML(offer.neighborhood)} · validade ${formatarDataCurta(offer.validUntil)}</p>
                    <small>Cupons válidos ${offer.couponsValid || 0} · resgatados ${offer.couponsRedeemed || 0} · vencidos ${offer.couponsExpired || 0}</small>
                </div>
                <div class="ad-card-actions">
                    <button type="button" onclick="editarAnuncio(${Number(offer.id)})">Atualizar</button>
                    <button type="button" class="is-danger" onclick="arquivarAnuncio(${Number(offer.id)})">Arquivar</button>
                </div>
            </article>`).join('') : '<div class="coupons-empty">Nenhum anúncio neste filtro. Crie um novo anúncio para aparecer na vitrine.</div>';
    } catch (error) {
        list.innerHTML = `<div class="coupons-empty">${escaparHTML(error.message)}</div>`;
    }
}

function filtrarAnuncios(status) { carregarAnuncios(status); }

function limparFormularioAnuncio() {
    const form = document.getElementById('ad-form');
    form.reset();
    document.getElementById('ad-id').value = '';
    document.getElementById('ad-name').value = usuarioLogado?.name || '';
    document.getElementById('ad-country').value = 'Brasil';
    document.querySelectorAll('[name="ad-weekday"]').forEach(input => { input.checked = true; });
    document.getElementById('ad-holiday').checked = true;
    document.getElementById('ad-form-error').classList.add('hidden');
}

function novoAnuncio() {
    preencherCategoriasAnuncio();
    limparFormularioAnuncio();
    document.getElementById('ad-form-title').textContent = 'Novo anúncio';
    document.getElementById('ad-form').classList.remove('hidden');
    document.getElementById('ad-form').scrollIntoView({ behavior: 'smooth', block: 'start' });
    document.getElementById('ad-title').focus();
}

function editarAnuncio(id) {
    const offer = anunciosMaster.find(item => item.id === id);
    if (!offer) return;
    preencherCategoriasAnuncio();
    limparFormularioAnuncio();
    const set = (field, value) => { document.getElementById(field).value = value ?? ''; };
    set('ad-id', offer.id); set('ad-name', offer.name); set('ad-title', offer.title);
    set('ad-description', offer.description); set('ad-category', offer.category); set('ad-image', offer.image);
    set('ad-price-visitor', offer.priceVisitor); set('ad-price-free', offer.priceFree); set('ad-price-vip', offer.priceVip);
    set('ad-discount-percent', offer.discountPercent); set('ad-valid-from', offer.validFrom); set('ad-valid-until', offer.validUntil);
    set('ad-quantity', offer.quantityTotal); set('ad-distance', offer.distance); set('ad-opening-hours', offer.openingHours);
    set('ad-neighborhood', offer.neighborhood); set('ad-complement', offer.complement); set('ad-city', offer.city);
    set('ad-state', offer.state); set('ad-country', offer.country || 'Brasil'); set('ad-regulation', offer.regulation);
    set('ad-contact-channels', offer.contactChannels); set('ad-note', offer.note);
    document.querySelectorAll('[name="ad-weekday"]').forEach(input => { input.checked = offer.weekdays.includes(Number(input.value)); });
    document.getElementById('ad-holiday').checked = offer.holiday;
    document.getElementById('ad-ethical-restriction').checked = offer.ethicalRestriction;
    document.getElementById('ad-online-service').checked = offer.onlineService;
    document.getElementById('ad-delivery').checked = offer.delivery;
    document.getElementById('ad-form-title').textContent = 'Atualizar anúncio';
    document.getElementById('ad-form').classList.remove('hidden');
    document.getElementById('ad-form').scrollIntoView({ behavior: 'smooth', block: 'start' });
}

function cancelarAnuncio() {
    document.getElementById('ad-form').classList.add('hidden');
}

async function salvarAnuncio(event) {
    event.preventDefault();
    const value = id => document.getElementById(id).value;
    const id = value('ad-id');
    const payload = {
        name: value('ad-name'), title: value('ad-title'), description: value('ad-description'),
        category: value('ad-category'), image: value('ad-image'), priceVisitor: value('ad-price-visitor'),
        priceFree: value('ad-price-free'), priceVip: value('ad-price-vip'),
        discountPercent: value('ad-discount-percent'), validFrom: value('ad-valid-from'),
        validUntil: value('ad-valid-until'), quantityTotal: value('ad-quantity'), distance: value('ad-distance'),
        openingHours: value('ad-opening-hours'), neighborhood: value('ad-neighborhood'),
        complement: value('ad-complement'), city: value('ad-city'), state: value('ad-state'),
        country: value('ad-country'), regulation: value('ad-regulation'),
        contactChannels: value('ad-contact-channels'), note: value('ad-note'),
        weekdays: [...document.querySelectorAll('[name="ad-weekday"]:checked')].map(input => Number(input.value)),
        holiday: document.getElementById('ad-holiday').checked,
        ethicalRestriction: document.getElementById('ad-ethical-restriction').checked,
        onlineService: document.getElementById('ad-online-service').checked,
        delivery: document.getElementById('ad-delivery').checked
    };
    const error = document.getElementById('ad-form-error');
    try {
        await api(id ? `/api/business/offers/${Number(id)}` : '/api/business/offers', {
            method: id ? 'PUT' : 'POST', body: JSON.stringify(payload)
        });
        cancelarAnuncio();
        await carregarAnuncios('all');
        mostrarMsgCustomizada('Anúncio salvo', 'O anúncio foi salvo e já respeita validade, dias e quantidade no resgate.', 'ph-check-circle');
    } catch (err) {
        error.textContent = err.message;
        error.classList.remove('hidden');
        error.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
}

async function arquivarAnuncio(id) {
    if (!window.confirm('Arquivar este anúncio? Ele sai da vitrine e o histórico de cupons continua guardado.')) return;
    try {
        const data = await api(`/api/business/offers/${Number(id)}`, { method: 'DELETE', body: '{}' });
        await carregarAnuncios(filtroAnunciosAtual);
        mostrarMsgCustomizada('Anúncio arquivado', data.message, 'ph-archive');
    } catch (error) {
        mostrarMsgCustomizada('Erro', error.message, 'ph-warning-circle');
    }
}

function renderizarMenuPJ() {
    if (!usuarioLogado || usuarioLogado.type !== 'pj') return;
    document.getElementById('pj-nome-empresa').innerText = usuarioLogado.name;
    const items = [
        ['ph-ticket', 'Validar Cupom', 'text-blue-500', 'bg-blue-50', 'coupon'],
        ['ph-ticket', 'Cupons da Loja', 'text-eqOrange', 'bg-orange-50', 'validated'],
        ['ph-megaphone', 'Meus Anúncios', 'text-purple-600', 'bg-purple-50', 'ads'],
        ['ph-plus-circle', 'Novo Anúncio', 'text-green-600', 'bg-green-50', 'new-ad'],
        ['ph-pencil-simple', 'Perfil', 'text-gray-700', 'bg-white border border-gray-200', 'profile'],
        ['ph-chart-line-up', 'Relatórios', 'text-green-600', 'bg-green-50', 'report'],
        ['ph-credit-card', 'Assinatura', 'text-gray-700', 'bg-white border border-gray-200', 'subscription']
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
