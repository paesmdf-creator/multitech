import {
  onAuthStateChanged,
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  signOut
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";

import {
  doc,
  getDoc,
  setDoc,
  collection,
  getDocs,
  addDoc,
  updateDoc,
  deleteDoc,
  query,
  where
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";

import { auth, db } from "./firebase-config.js";

// E-mail(s) da conta exclusiva de ADM Geral
const EMAILS_ADM_GERAL = [
  "paesmdf@gmail.com"
];

const ROOT_COLLECTION = "multitech_empresas";
const DEMO_EMPRESA_ID = "admin_geral_multitech";
const STORAGE_EMPRESA_KEY = "multitech_nome_empresa_custom";
const STORAGE_PRECOS_PLANOS_KEY = "multitech_precos_planos_v2";
const STORAGE_DIVULGACAO_KEY = "multitech_divulgacao_v2";
const STORAGE_LOCAL_DB_KEY = "multitech_dados_locais_v2";
const DURACAO_CICLO_MS = 30 * 24 * 60 * 60 * 1000;

const PLANOS_CATALOGO = [
  {
    id: "basic",
    nome: "Basic",
    precoPadrao: "R$ 39,90",
    limiteOperadores: 2,
    descricao: "Operação essencial para cadastro de clientes, agenda e atendimentos."
  },
  {
    id: "standard",
    nome: "Standard",
    precoPadrao: "R$ 59,90",
    limiteOperadores: 5,
    descricao: "Gestão completa com serviços, financeiro visual, equipes e indicações."
  },
  {
    id: "advanced",
    nome: "Advanced",
    precoPadrao: "R$ 89,90",
    limiteOperadores: 12,
    descricao: "Controle ampliado com mais profissionais, equipes e visão financeira."
  },
  {
    id: "premium",
    nome: "Premium",
    precoPadrao: "R$ 129,90",
    limiteOperadores: 99,
    descricao: "Capacidade máxima de profissionais, equipes e recursos sem travas."
  }
];

const HORARIOS_PADRAO = [
  "08:00", "09:00", "10:00", "11:00",
  "14:00", "15:00", "16:00", "17:00", "18:00"
];

const authScreenEl = document.getElementById("mt-auth-screen");
const appShellEl = document.getElementById("mt-app-shell");
const tabLoginEl = document.getElementById("mt-tab-login");
const tabRegisterEl = document.getElementById("mt-tab-register");
const formLoginEl = document.getElementById("mt-form-login");
const formRegisterEl = document.getElementById("mt-form-register");
const authErroEl = document.getElementById("mt-auth-erro");

const empresaNomeEl = document.getElementById("mt-empresa-nome");
const empresaEmailEl = document.getElementById("mt-empresa-email");
const planoBadgeEl = document.getElementById("mt-plano-atual-badge");
const operadorBadgeEl = document.getElementById("mt-operador-atual-badge");
const btnSairEl = document.getElementById("mt-btn-sair");
const btnMenuEl = document.getElementById("mt-btn-menu");
const sidebarEl = document.getElementById("mt-sidebar");
const btnInstalarEl = document.getElementById("mt-btn-instalar");
const btnAtualizarEl = document.getElementById("mt-btn-atualizar-dados");

const kpiClientesEl = document.getElementById("kpi-clientes");
const kpiServicosEl = document.getElementById("kpi-servicos");
const kpiReceitasEl = document.getElementById("kpi-receitas");
const kpiSaldoEl = document.getElementById("kpi-saldo");

const dashGraficoEl = document.getElementById("mt-dash-grafico");
const finGraficoEl = document.getElementById("mt-fin-grafico");

const formClienteEl = document.getElementById("mt-form-cliente");
const listaClientesEl = document.getElementById("mt-lista-clientes");

const formServicoEl = document.getElementById("mt-form-servico");
const listaServicosEl = document.getElementById("mt-lista-servicos");

const formLancamentoEl = document.getElementById("mt-form-lancamento");
const listaFinanceiroEl = document.getElementById("mt-lista-financeiro");

const formMontarEquipeEl = document.getElementById("mt-form-montar-equipe");
const listaEquipesEl = document.getElementById("mt-lista-equipes");
const gridPlanosEl = document.getElementById("mt-grid-planos");

let currentUser = null;
let activeEmpresaId = DEMO_EMPRESA_ID;
let planoAtualId = "standard";
let precosPlanosCustom = {};
let deferredInstallPrompt = null;
let modulosExtrasProntos = false;
let eventosPrincipaisProntos = false;
let cacheClientes = [];
let cacheServicos = [];
let cacheFinanceiro = [];
let cacheEquipes = [];
let cacheAgendamentos = [];
let cacheEmpresasAdm = [];
let filtroBuscaAdm = "";

function ehAdmGeral(user) {
  const email = String(user?.email || "").trim().toLowerCase();
  if (!email) return false;
  return EMAILS_ADM_GERAL.map((e) => e.trim().toLowerCase()).includes(email);
}

function esc(valor) {
  return String(valor ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

function formatarMoeda(valor) {
  const num = Number(valor) || 0;
  return num.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
}

function normalizarValorPlano(entrada, fallback) {
  const texto = String(entrada ?? "").trim();
  if (!texto) return fallback;
  const limpo = texto.replace(/[^\d.,]/g, "").replace(",", ".");
  const num = Number(limpo);
  if (!Number.isNaN(num) && num > 0) {
    return formatarMoeda(num);
  }
  return texto;
}

function carregarPrecosPlanosLocais() {
  try {
    const raw = localStorage.getItem(STORAGE_PRECOS_PLANOS_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch (_) {
    return {};
  }
}

function salvarPrecosPlanosLocais(mapa) {
  try {
    localStorage.setItem(STORAGE_PRECOS_PLANOS_KEY, JSON.stringify(mapa));
  } catch (_) {}
}

function obterPrecoPlano(planoId) {
  const base = PLANOS_CATALOGO.find((p) => p.id === planoId) || PLANOS_CATALOGO[1];
  const custom = precosPlanosCustom?.[planoId];
  return custom ? normalizarValorPlano(custom, base.precoPadrao) : base.precoPadrao;
}

function gerarCodigoCliente(seed = "") {
  const base = String(seed || "").replace(/\W/g, "").toUpperCase().slice(-4);
  const rand = Math.floor(100 + Math.random() * 900);
  return `CLI-${base || "MT"}-${rand}`;
}

function gerarSlugLoja(nomeLoja = "") {
  const slug = String(nomeLoja || "loja")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 28);
  const sufixo = Math.floor(100 + Math.random() * 900);
  return `${slug || "loja"}-${sufixo}`;
}

function gerarUrlDivulgacaoLoja(lojaId, nomeLoja = "") {
  const url = new URL(window.location.href);
  url.search = "";
  url.searchParams.set("modo", "agendamento");
  url.searchParams.set("empresaId", String(lojaId || activeEmpresaId));
  if (nomeLoja) {
    url.searchParams.set("empresaNome", String(nomeLoja).trim());
  }
  return url.toString();
}

function obterNomeEmpresaSalvo() {
  try {
    return (localStorage.getItem(STORAGE_EMPRESA_KEY) || "").trim();
  } catch (_) {
    return "";
  }
}

function getNomeEmpresaAtual() {
  return obterNomeEmpresaSalvo() || empresaNomeEl?.textContent?.trim() || "Multitech";
}

function aplicarNomeEmpresaNaTela(nomePadrao) {
  if (!empresaNomeEl) return;
  const salvo = obterNomeEmpresaSalvo();
  empresaNomeEl.textContent = salvo || nomePadrao || "Multitech";
}

function garantirBotaoEditarEmpresa() {
  if (!empresaNomeEl || document.getElementById("mt-btn-editar-empresa")) return;

  const btnEditar = document.createElement("button");
  btnEditar.id = "mt-btn-editar-empresa";
  btnEditar.type = "button";
  btnEditar.textContent = "Editar nome";
  btnEditar.className = "btn btn-outline btn-sm";

  btnEditar.addEventListener("click", async () => {
    const atual = empresaNomeEl.textContent?.trim() || "Multitech";
    const novoNome = window.prompt("Digite o nome da empresa:", atual);
    if (!novoNome) return;

    const limpo = novoNome.trim();
    if (!limpo) return;

    empresaNomeEl.textContent = limpo;
    try {
      localStorage.setItem(STORAGE_EMPRESA_KEY, limpo);
    } catch (_) {}

    await setDoc(
      doc(db, ROOT_COLLECTION, activeEmpresaId),
      { nomeEmpresa: limpo, atualizadoEm: new Date().toISOString() },
      { merge: true }
    ).catch(() => {});

    renderSecoesDivulgacao();
  });

  empresaNomeEl.insertAdjacentElement("afterend", btnEditar);
}

function carregarEstadoDivulgacao() {
  const hoje = new Date().toISOString().slice(0, 10);
  const padrao = {
    whatsappNumero: "",
    metaIndicacoes: 5,
    premioVoucher: "1 voucher de benefício no próximo atendimento",
    diasAbertos: [hoje],
    horariosAbertos: [...HORARIOS_PADRAO],
    portfolioDescricao: "Atendimento organizado, agendamento rápido e acompanhamento direto com o cliente.",
    portfolioItens: [
      { id: "p1", titulo: "Atendimento & Avaliação", resumo: "Agendamento prático com confirmação pela empresa." },
      { id: "p2", titulo: "Serviços & Execução", resumo: "Acompanhamento de etapas, prazos e qualidade." }
    ],
    galeriaItens: [
      {
        id: "g1",
        titulo: "Divulgação & Agendamento",
        legenda: "Escolha seu dia e horário disponível e aguarde a confirmação da empresa.",
        imagemUrl: ""
      }
    ]
  };

  try {
    const raw = localStorage.getItem(STORAGE_DIVULGACAO_KEY);
    if (!raw) return padrao;
    const parsed = JSON.parse(raw);
    return {
      whatsappNumero: String(parsed.whatsappNumero || ""),
      metaIndicacoes: Math.max(1, Number(parsed.metaIndicacoes) || 5),
      premioVoucher: String(parsed.premioVoucher || padrao.premioVoucher),
      diasAbertos: Array.isArray(parsed.diasAbertos) && parsed.diasAbertos.length ? parsed.diasAbertos : [hoje],
      horariosAbertos: Array.isArray(parsed.horariosAbertos) && parsed.horariosAbertos.length ? parsed.horariosAbertos : [...HORARIOS_PADRAO],
      portfolioDescricao: String(parsed.portfolioDescricao || padrao.portfolioDescricao),
      portfolioItens: Array.isArray(parsed.portfolioItens) && parsed.portfolioItens.length ? parsed.portfolioItens : padrao.portfolioItens,
      galeriaItens: Array.isArray(parsed.galeriaItens) && parsed.galeriaItens.length ? parsed.galeriaItens : padrao.galeriaItens
    };
  } catch (_) {
    return padrao;
  }
}

function salvarEstadoDivulgacao(estado) {
  try {
    localStorage.setItem(STORAGE_DIVULGACAO_KEY, JSON.stringify(estado));
  } catch (_) {}
}

function carregarBancoLocal(empresaId) {
  try {
    const raw = localStorage.getItem(`${STORAGE_LOCAL_DB_KEY}_${empresaId}`);
    if (!raw) return { clientes: [], servicos: [], financeiro: [], equipes: [], agendamentos: [] };
    const p = JSON.parse(raw);
    return {
      clientes: Array.isArray(p.clientes) ? p.clientes : [],
      servicos: Array.isArray(p.servicos) ? p.servicos : [],
      financeiro: Array.isArray(p.financeiro) ? p.financeiro : [],
      equipes: Array.isArray(p.equipes) ? p.equipes : [],
      agendamentos: Array.isArray(p.agendamentos) ? p.agendamentos : []
    };
  } catch (_) {
    return { clientes: [], servicos: [], financeiro: [], equipes: [], agendamentos: [] };
  }
}

function salvarBancoLocal(empresaId, dados) {
  try {
    localStorage.setItem(`${STORAGE_LOCAL_DB_KEY}_${empresaId}`, JSON.stringify(dados));
  } catch (_) {}
}

function limparTelefoneWhatsApp(num) {
  const digits = String(num || "").replace(/\D/g, "");
  if (!digits) return "";
  return digits.startsWith("55") ? digits : `55${digits}`;
}

function montarLinkAgendamentoCliente(cliente, refCodigo = "") {
  const url = new URL(window.location.href);
  url.search = "";
  url.searchParams.set("modo", "agendamento");
  url.searchParams.set("empresaId", activeEmpresaId);
  url.searchParams.set("empresaNome", getNomeEmpresaAtual());
  if (cliente?.codigoIndicacao) {
    url.searchParams.set("ref", cliente.codigoIndicacao);
  }
  if (cliente?.nome) {
    url.searchParams.set("cliente", cliente.nome);
  }
  if (cliente?.telefone) {
    url.searchParams.set("fone", cliente.telefone);
  }
  if (refCodigo) {
    url.searchParams.set("indicadoPor", refCodigo);
  }
  return url.toString();
}

function urlQrCode(textoLink) {
  return `https://api.qrserver.com/v1/create-qr-code/?size=190x190&data=${encodeURIComponent(textoLink)}`;
}

function alternarAbaAuth(modo) {
  const isLogin = modo === "login";
  tabLoginEl?.classList.toggle("active", isLogin);
  tabRegisterEl?.classList.toggle("active", !isLogin);
  formLoginEl?.classList.toggle("hidden", !isLogin);
  formRegisterEl?.classList.toggle("hidden", isLogin);
  if (authErroEl) authErroEl.textContent = "";
}

function alternarView(viewName) {
  document.querySelectorAll(".nav-item").forEach((btn) => {
    btn.classList.toggle("active", btn.dataset.view === viewName);
  });
  document.querySelectorAll(".view-panel").forEach((panel) => {
    panel.classList.toggle("active", panel.id === `view-${viewName}`);
  });
  sidebarEl?.classList.remove("open");

  if (viewName === "adm-geral" && ehAdmGeral(currentUser)) {
    carregarClientesAdmGeral();
  }
}

function ajustarPlaceholderClienteNeutro() {
  const obsInput = document.getElementById("mt-cli-obs");
  if (obsInput) {
    obsInput.placeholder = "Observações, preferência de atendimento ou retorno";
  }
}

function atualizarBadgePlano() {
  const planoObj = PLANOS_CATALOGO.find((p) => p.id === planoAtualId) || PLANOS_CATALOGO[1];
  const precoAtual = obterPrecoPlano(planoObj.id);
  if (planoBadgeEl) {
    planoBadgeEl.textContent = `Plano: ${planoObj.nome} (${precoAtual})`;
  }
}

function renderPlanosCatalogo() {
  if (!gridPlanosEl) return;
  gridPlanosEl.innerHTML = PLANOS_CATALOGO.map((plano) => {
    const ativo = plano.id === planoAtualId;
    const precoAtual = obterPrecoPlano(plano.id);
    return `
      <article class="card">
        <h3>${esc(plano.nome)} — <span>${esc(precoAtual)}</span>/mês</h3>
        <p class="muted-text"><strong>Limite de operadores:</strong> ${plano.limiteOperadores}</p>
        <p class="muted-text" style="margin:8px 0 12px;">${esc(plano.descricao)}</p>
        <div style="display:flex;gap:8px;flex-wrap:wrap;">
          <button
            type="button"
            class="btn ${ativo ? "btn-outline" : "btn-primary"} btn-sm"
            data-selecionar-plano="${esc(plano.id)}"
          >
            ${ativo ? "Plano Ativo" : "Ativar este Plano"}
          </button>
          <button
            type="button"
            class="btn btn-outline btn-sm"
            data-editar-valor-plano="${esc(plano.id)}"
          >
            Editar valor
          </button>
        </div>
      </article>
    `;
  }).join("");
}

function renderGraficoFinanceiro(receitas, saidas) {
  const saldo = receitas - saidas;
  const maxVal = Math.max(receitas, saidas, Math.abs(saldo), 1);

  const hEntrada = Math.max(8, Math.round((receitas / maxVal) * 110));
  const hSaida = Math.max(8, Math.round((saidas / maxVal) * 110));
  const hSaldo = Math.max(8, Math.round((Math.abs(saldo) / maxVal) * 110));

  const totalMov = Math.max(receitas + saidas, 1);
  const pctReceita = Math.round((receitas / totalMov) * 100);
  const pctSaida = 100 - pctReceita;
  const raio = 42;
  const circ = 2 * Math.PI * raio;
  const dashEntrada = (pctReceita / 100) * circ;

  const html = `
    <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(230px,1fr));gap:18px;align-items:center;">
      <div style="background:var(--azul-claro);border:1px solid var(--borda);border-radius:14px;padding:14px;">
        <svg viewBox="0 0 300 175" width="100%" height="175" role="img" aria-label="Gráfico de colunas de entradas, saídas e saldo">
          <defs>
            <linearGradient id="gradEntrada" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stop-color="#22C55E" />
              <stop offset="100%" stop-color="#15803D" />
            </linearGradient>
            <linearGradient id="gradSaida" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stop-color="#EF4444" />
              <stop offset="100%" stop-color="#B91C1C" />
            </linearGradient>
            <linearGradient id="gradSaldo" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stop-color="#F5D576" />
              <stop offset="100%" stop-color="#D4A738" />
            </linearGradient>
          </defs>
          <line x1="20" y1="138" x2="285" y2="138" stroke="#9AB4CA" stroke-width="1.5" />
          <line x1="20" y1="98" x2="285" y2="98" stroke="#D2E0EC" stroke-dasharray="4 4" stroke-width="1" />
          <line x1="20" y1="58" x2="285" y2="58" stroke="#D2E0EC" stroke-dasharray="4 4" stroke-width="1" />

          <rect x="36" y="${138 - hEntrada}" width="54" height="${hEntrada}" rx="8" fill="url(#gradEntrada)" />
          <text x="63" y="${Math.max(16, 132 - hEntrada)}" text-anchor="middle" font-size="10.5" font-weight="700" fill="#1E354A">${esc(formatarMoeda(receitas))}</text>
          <text x="63" y="156" text-anchor="middle" font-size="11.5" font-weight="700" fill="#1E354A">Entradas</text>

          <rect x="123" y="${138 - hSaida}" width="54" height="${hSaida}" rx="8" fill="url(#gradSaida)" />
          <text x="150" y="${Math.max(16, 132 - hSaida)}" text-anchor="middle" font-size="10.5" font-weight="700" fill="#1E354A">${esc(formatarMoeda(saidas))}</text>
          <text x="150" y="156" text-anchor="middle" font-size="11.5" font-weight="700" fill="#1E354A">Saídas</text>

          <rect x="210" y="${138 - hSaldo}" width="54" height="${hSaldo}" rx="8" fill="url(#gradSaldo)" />
          <text x="237" y="${Math.max(16, 132 - hSaldo)}" text-anchor="middle" font-size="10.5" font-weight="700" fill="#1E354A">${esc(formatarMoeda(saldo))}</text>
          <text x="237" y="156" text-anchor="middle" font-size="11.5" font-weight="700" fill="#1E354A">Saldo</text>
        </svg>
      </div>

      <div style="background:var(--azul-claro);border:1px solid var(--borda);border-radius:14px;padding:14px;display:flex;align-items:center;gap:14px;">
        <svg viewBox="0 0 110 110" width="104" height="104" style="flex-shrink:0;" role="img" aria-label="Proporção entre entradas e saídas">
          <circle cx="55" cy="55" r="${raio}" fill="none" stroke="#EF4444" stroke-width="14" />
          <circle
            cx="55"
            cy="55"
            r="${raio}"
            fill="none"
            stroke="#16A34A"
            stroke-width="14"
            stroke-dasharray="${dashEntrada} ${circ}"
            transform="rotate(-90 55 55)"
          />
          <text x="55" y="52" text-anchor="middle" font-size="13" font-weight="800" fill="#1E354A">${pctReceita}%</text>
          <text x="55" y="67" text-anchor="middle" font-size="9.5" font-weight="700" fill="#536D84">ENTRADAS</text>
        </svg>
        <div style="display:flex;flex-direction:column;gap:8px;font-size:0.88rem;">
          <div><strong style="color:#15803D;">● Entradas:</strong> ${pctReceita}% (${esc(formatarMoeda(receitas))})</div>
          <div><strong style="color:#B91C1C;">● Saídas:</strong> ${pctSaida}% (${esc(formatarMoeda(saidas))})</div>
          <div><strong style="color:#A87D16;">● Saldo atual:</strong> ${esc(formatarMoeda(saldo))}</div>
        </div>
      </div>
    </div>
  `;

  if (dashGraficoEl) dashGraficoEl.innerHTML = html;
  if (finGraficoEl) finGraficoEl.innerHTML = html;
}

function calcularIndicacoesConcluidasPorCliente(cliente) {
  const cod = cliente.codigoIndicacao;
  if (!cod) return 0;
  return cacheClientes.filter(
    (c) => c.indicadoPorCodigo === cod && c.atendimentoConcluido === true
  ).length;
}

function renderCartaoQrCliente(cliente) {
  const boxEl = document.getElementById("mt-box-qrcode-cliente");
  if (!boxEl || !cliente) return;
  const estado = carregarEstadoDivulgacao();
  const link = montarLinkAgendamentoCliente(cliente);
  const qrImg = urlQrCode(link);
  const concluidas = calcularIndicacoesConcluidasPorCliente(cliente);
  const meta = estado.metaIndicacoes;
  const vouchersGanhos = Math.floor(concluidas / meta);

  boxEl.classList.remove("hidden");
  boxEl.innerHTML = `
    <div style="display:flex;flex-wrap:wrap;gap:18px;align-items:center;justify-content:space-between;">
      <div style="display:flex;gap:14px;align-items:center;flex-wrap:wrap;">
        <img src="${esc(qrImg)}" alt="QR Code de ${esc(cliente.nome)}" width="150" height="150" style="border:1px solid var(--creme-borda);border-radius:12px;background:#fff;padding:6px;" />
        <div style="display:flex;flex-direction:column;gap:6px;max-width:460px;">
          <h3>Link e QR Code Pessoal — ${esc(cliente.nome)}</h3>
          <p class="muted-text">Código do cliente: <strong>${esc(cliente.codigoIndicacao)}</strong></p>
          <p class="muted-text">Indicações concluídas: <strong>${concluidas}/${meta}</strong> | Vouchers liberados: <strong>${vouchersGanhos}</strong> (${esc(estado.premioVoucher)})</p>
          <p class="muted-text" style="word-break:break-all;">Link: <span>${esc(link)}</span></p>
          <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:4px;">
            <button type="button" class="btn btn-primary btn-sm" id="mt-btn-copiar-link-cli" data-link-cli="${esc(link)}">Copiar link</button>
            <a class="btn btn-outline btn-sm" href="${esc(qrImg)}" download="qrcode-${esc(cliente.codigoIndicacao)}.png">Baixar QR Code</a>
          </div>
        </div>
      </div>
    </div>
  `;
}

// --- MÓDULO EXCLUSIVO DO ADM GERAL (CADASTRO, DIAS RESTANTES E GERENCIAMENTO) ---

function calcularDiasRestantesPlano(docEmpresa) {
  const baseData =
    docEmpresa.renovadoEm ||
    docEmpresa.criadoPorAdmGeralEm ||
    docEmpresa.criadoEm;
  const inicio = baseData ? new Date(baseData).getTime() : Date.now();
  const vencimento = docEmpresa.vencimentoEm
    ? new Date(docEmpresa.vencimentoEm).getTime()
    : (Number.isNaN(inicio) ? Date.now() : inicio) + DURACAO_CICLO_MS;

  if (Number.isNaN(vencimento)) return 30;
  return Math.max(0, Math.ceil((vencimento - Date.now()) / (24 * 60 * 60 * 1000)));
}

function garantirEstruturaAdmGeral() {
  const navList = sidebarEl?.querySelector(".nav-list");
  const mainContent = document.querySelector(".main-content");
  if (!navList || !mainContent) return;

  if (!document.getElementById("mt-nav-adm-geral")) {
    const li = document.createElement("li");
    const btn = document.createElement("button");
    btn.id = "mt-nav-adm-geral";
    btn.type = "button";
    btn.className = "nav-item hidden";
    btn.dataset.view = "adm-geral";
    btn.textContent = "ADM Geral (Lojas)";
    btn.addEventListener("click", () => alternarView("adm-geral"));
    li.appendChild(btn);
    navList.prepend(li);
  }

  if (!document.getElementById("view-adm-geral")) {
    const sec = document.createElement("section");
    sec.id = "view-adm-geral";
    sec.className = "view-panel";
    sec.innerHTML = `
      <div class="section-header">
        <h2>ADM Geral — Lojas e Assinaturas</h2>
        <button type="button" id="mt-adm-btn-atualizar" class="btn btn-outline btn-sm">Atualizar Lista</button>
      </div>
      <div class="kpi-grid" style="margin-bottom:16px;">
        <article class="card"><span class="muted-text">TOTAL DE LOJAS</span><h3 id="mt-adm-kpi-total">0</h3></article>
        <article class="card"><span class="muted-text">ATIVAS</span><h3 id="mt-adm-kpi-ativos">0</h3></article>
        <article class="card"><span class="muted-text">SUSPENSAS</span><h3 id="mt-adm-kpi-suspensos">0</h3></article>
      </div>
      <div id="mt-adm-geral-view-slot"></div>
      <div class="card">
        <div class="form-grid" style="margin-bottom:12px;">
          <label class="field">
            <span>Buscar loja por nome, e-mail ou ID</span>
            <input type="text" id="mt-adm-busca-cliente" placeholder="Digite para filtrar..." />
          </label>
        </div>
        <p id="mt-adm-status-msg" class="muted-text"></p>
        <div id="mt-adm-lista-clientes" class="table-wrap"></div>
      </div>
    `;
    mainContent.appendChild(sec);
  }
}

function garantirFormularioCadastroLojaAdm() {
  const panelDash = document.getElementById("mt-adm-geral-panel");
  const slotView = document.getElementById("mt-adm-geral-view-slot");
  const host = slotView || panelDash;
  if (!host || document.getElementById("mt-adm-form-nova-loja")) return;

  const boxCadastro = document.createElement("div");
  boxCadastro.id = "mt-adm-box-nova-loja";
  boxCadastro.className = "card";
  boxCadastro.style.marginBottom = "16px";
  boxCadastro.innerHTML = `
    <h3>Cadastrar Nova Loja / Empresa Cliente</h3>
    <form id="mt-adm-form-nova-loja" class="form-grid">
      <label class="field">
        <span>Nome da Loja / Empresa</span>
        <input type="text" id="mt-adm-nova-loja-nome" required placeholder="Ex: Quiosque Praia Central" />
      </label>
      <label class="field">
        <span>E-mail do Responsável / Acesso</span>
        <input type="email" id="mt-adm-nova-loja-email" required placeholder="loja@exemplo.com" />
      </label>
      <label class="field">
        <span>Plano</span>
        <select id="mt-adm-nova-loja-plano">
          <option value="basic">Basic (${esc(obterPrecoPlano("basic"))})</option>
          <option value="standard" selected>Standard (${esc(obterPrecoPlano("standard"))})</option>
          <option value="advanced">Advanced (${esc(obterPrecoPlano("advanced"))})</option>
          <option value="premium">Premium (${esc(obterPrecoPlano("premium"))})</option>
        </select>
      </label>
      <label class="field">
        <span>ID / Slug da Loja (opcional)</span>
        <input type="text" id="mt-adm-nova-loja-id" placeholder="Gerado automaticamente se vazio" />
      </label>
      <div class="form-actions">
        <button type="submit" class="btn btn-primary">Cadastrar Loja</button>
      </div>
    </form>
    <div id="mt-adm-nova-loja-resultado" class="card hidden" style="margin-top:12px;"></div>
  `;

  host.prepend(boxCadastro);

  document.getElementById("mt-adm-form-nova-loja")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    if (!ehAdmGeral(currentUser)) return;

    const nomeLoja = document.getElementById("mt-adm-nova-loja-nome")?.value.trim() || "";
    const emailLoja = document.getElementById("mt-adm-nova-loja-email")?.value.trim().toLowerCase() || "";
    const planoId = document.getElementById("mt-adm-nova-loja-plano")?.value || "standard";
    const idInformado = document.getElementById("mt-adm-nova-loja-id")?.value.trim() || "";

    if (!nomeLoja || !emailLoja) return;

    const lojaId = idInformado || gerarSlugLoja(nomeLoja);
    const linkDivulgacao = gerarUrlDivulgacaoLoja(lojaId, nomeLoja);

    await cadastrarLojaAdmGeral({
      id: lojaId,
      nomeEmpresa: nomeLoja,
      email: emailLoja,
      planoId,
      linkDivulgacao
    });

    const resEl = document.getElementById("mt-adm-nova-loja-resultado");
    if (resEl) {
      resEl.classList.remove("hidden");
      resEl.innerHTML = `
        <h3>Loja Cadastrada: ${esc(nomeLoja)}</h3>
        <p class="muted-text">ID: <strong>${esc(lojaId)}</strong> | E-mail: <strong>${esc(emailLoja)}</strong> | Ciclo: <strong>30 dias</strong></p>
        <p class="muted-text" style="word-break:break-all;margin-top:6px;">
          Link de divulgação: <strong>${esc(linkDivulgacao)}</strong>
        </p>
        <div style="margin-top:8px;">
          <button type="button" class="btn btn-outline btn-sm" id="mt-adm-btn-copiar-link-loja" data-link-loja="${esc(linkDivulgacao)}">
            Copiar link da loja
          </button>
        </div>
      `;
    }

    e.target.reset();
  });
}

async function cadastrarLojaAdmGeral({ id, nomeEmpresa, email, planoId = "standard", linkDivulgacao = "" }) {
  const agora = Date.now();
  const payload = {
    nomeEmpresa,
    email: String(email || "").trim().toLowerCase(),
    planoId,
    linkDivulgacao: linkDivulgacao || gerarUrlDivulgacaoLoja(id, nomeEmpresa),
    ativo: true,
    contratoAtivo: true,
    status: "ativo",
    criadoPorAdmGeralEm: new Date(agora).toISOString(),
    renovadoEm: new Date(agora).toISOString(),
    vencimentoEm: new Date(agora + DURACAO_CICLO_MS).toISOString(),
    atualizadoEm: new Date(agora).toISOString()
  };

  await setDoc(doc(db, ROOT_COLLECTION, id), payload, { merge: true }).catch((err) => {
    console.error("Erro ao cadastrar loja no Firestore:", err);
  });

  await carregarClientesAdmGeral();
}

async function vincularPreCadastroPorEmail(user, nomeFallback = "Minha Loja") {
  const emailNorm = String(user?.email || "").trim().toLowerCase();
  if (!user || !emailNorm) return null;

  const docUidRef = doc(db, ROOT_COLLECTION, user.uid);
  const snapUid = await getDoc(docUidRef).catch(() => null);
  if (snapUid && snapUid.exists()) {
    return snapUid.data();
  }

  let preDados = null;
  let preDocId = null;

  try {
    const q = query(collection(db, ROOT_COLLECTION), where("email", "==", emailNorm));
    const snapQuery = await getDocs(q);
    if (!snapQuery.empty) {
      const encontrado = snapQuery.docs[0];
      preDocId = encontrado.id;
      preDados = encontrado.data();
    }
  } catch (_) {}

  const agora = Date.now();
  const nomeFinal = preDados?.nomeEmpresa || nomeFallback;
  const dadosFinal = {
    nomeEmpresa: nomeFinal,
    email: emailNorm,
    planoId: preDados?.planoId || "standard",
    precosPlanos: preDados?.precosPlanos || precosPlanosCustom,
    linkDivulgacao: preDados?.linkDivulgacao || gerarUrlDivulgacaoLoja(user.uid, nomeFinal),
    ativo: preDados?.ativo !== false,
    contratoAtivo: preDados?.contratoAtivo !== false,
    status: preDados?.status || "ativo",
    criadoEm: preDados?.criadoPorAdmGeralEm || preDados?.criadoEm || new Date(agora).toISOString(),
    renovadoEm: preDados?.renovadoEm || new Date(agora).toISOString(),
    vencimentoEm: preDados?.vencimentoEm || new Date(agora + DURACAO_CICLO_MS).toISOString(),
    atualizadoEm: new Date(agora).toISOString()
  };

  await setDoc(docUidRef, dadosFinal, { merge: true }).catch(() => {});

  if (preDocId && preDocId !== user.uid) {
    await deleteDoc(doc(db, ROOT_COLLECTION, preDocId)).catch(() => {});
  }

  return dadosFinal;
}

function sincronizarAcessoAdmGeral() {
  garantirEstruturaAdmGeral();

  const isAdm = ehAdmGeral(currentUser);
  const navAdm = document.getElementById("mt-nav-adm-geral");
  const panelDash = document.getElementById("mt-adm-geral-panel");
  const slotView = document.getElementById("mt-adm-geral-view-slot");

  if (navAdm) {
    navAdm.classList.toggle("hidden", !isAdm);
  }

  if (!isAdm) {
    if (panelDash) panelDash.classList.add("hidden");
    if (slotView) {
      slotView.innerHTML = `<p class="muted-text">Acesso restrito ao ADM Geral.</p>`;
    }
    return;
  }

  if (panelDash) {
    panelDash.classList.remove("hidden");
  }

  if (slotView && panelDash && !slotView.contains(panelDash)) {
    slotView.innerHTML = "";
    slotView.appendChild(panelDash);
  }

  garantirFormularioCadastroLojaAdm();

  if (operadorBadgeEl) {
    operadorBadgeEl.textContent = "ADM Geral";
  }

  carregarClientesAdmGeral();
}

async function carregarClientesAdmGeral() {
  if (!ehAdmGeral(currentUser)) return;

  const statusEl = document.getElementById("mt-adm-status-msg");
  if (statusEl) {
    statusEl.textContent = "Carregando lojas cadastradas...";
  }

  try {
    const snap = await getDocs(collection(db, ROOT_COLLECTION));
    cacheEmpresasAdm = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
    atualizarKpisAdmGeral();
    renderTabelaAdmGeral();
    if (statusEl) statusEl.textContent = "";
  } catch (err) {
    if (statusEl) {
      statusEl.textContent =
        "Não foi possível carregar todas as lojas. Verifique as regras do Firestore para o e-mail do ADM Geral.";
    }
    console.error("Erro ADM Geral:", err);
  }
}

function atualizarKpisAdmGeral() {
  const total = cacheEmpresasAdm.length;
  const suspensos = cacheEmpresasAdm.filter(
    (c) =>
      c.ativo === false ||
      c.status === "suspenso" ||
      c.contratoAtivo === false ||
      calcularDiasRestantesPlano(c) <= 0
  ).length;
  const ativos = total - suspensos;

  const elTotal = document.getElementById("mt-adm-kpi-total");
  const elAtivos = document.getElementById("mt-adm-kpi-ativos");
  const elSuspensos = document.getElementById("mt-adm-kpi-suspensos");

  if (elTotal) elTotal.textContent = String(total);
  if (elAtivos) elAtivos.textContent = String(ativos);
  if (elSuspensos) elSuspensos.textContent = String(suspensos);
}

function renderTabelaAdmGeral() {
  const container = document.getElementById("mt-adm-lista-clientes");
  if (!container) return;

  const termo = filtroBuscaAdm.trim().toLowerCase();
  const lista = cacheEmpresasAdm.filter((cli) => {
    if (!termo) return true;
    const nome = String(cli.nomeEmpresa || cli.nome || "").toLowerCase();
    const email = String(cli.email || "").toLowerCase();
    const id = String(cli.id || "").toLowerCase();
    return nome.includes(termo) || email.includes(termo) || id.includes(termo);
  });

  if (!lista.length) {
    container.innerHTML = `<p class="muted-text">Nenhuma loja cadastrada encontrada.</p>`;
    return;
  }

  container.innerHTML = `
    <table>
      <thead>
        <tr>
          <th>Loja / Cliente</th>
          <th>E-mail</th>
          <th>Plano</th>
          <th>Dias Restantes</th>
          <th>Status</th>
          <th>Ações</th>
        </tr>
      </thead>
      <tbody>
        ${lista
          .map((cli) => {
            const diasRestantes = calcularDiasRestantesPlano(cli);
            const suspenso =
              cli.ativo === false ||
              cli.status === "suspenso" ||
              cli.contratoAtivo === false ||
              diasRestantes <= 0;
            const nomeCli = cli.nomeEmpresa || cli.nome || "Loja sem nome";
            const planoCli = String(cli.planoId || cli.plano || "standard").toLowerCase();
            const linkLoja = cli.linkDivulgacao || gerarUrlDivulgacaoLoja(cli.id, nomeCli);

            return `
              <tr>
                <td>
                  <strong>${esc(nomeCli)}</strong><br />
                  <small class="muted-text">ID: ${esc(cli.id)}</small>
                </td>
                <td>${esc(cli.email || "-")}</td>
                <td>
                  <select data-adm-plano-id="${esc(cli.id)}">
                    <option value="basic" ${planoCli === "basic" ? "selected" : ""}>Basic (${esc(obterPrecoPlano("basic"))})</option>
                    <option value="standard" ${planoCli === "standard" ? "selected" : ""}>Standard (${esc(obterPrecoPlano("standard"))})</option>
                    <option value="advanced" ${planoCli === "advanced" ? "selected" : ""}>Advanced (${esc(obterPrecoPlano("advanced"))})</option>
                    <option value="premium" ${planoCli === "premium" ? "selected" : ""}>Premium (${esc(obterPrecoPlano("premium"))})</option>
                  </select>
                </td>
                <td><strong>${diasRestantes} dia(s)</strong></td>
                <td><strong>${suspenso ? "Suspenso" : "Ativo"}</strong></td>
                <td style="display:flex;gap:6px;flex-wrap:wrap;">
                  <button
                    type="button"
                    class="btn btn-primary btn-sm"
                    data-adm-renovar-id="${esc(cli.id)}"
                  >
                    +30 dias
                  </button>
                  <button
                    type="button"
                    class="btn btn-outline btn-sm"
                    data-adm-copiar-link="${esc(linkLoja)}"
                  >
                    Link
                  </button>
                  <button
                    type="button"
                    class="btn btn-outline btn-sm"
                    data-adm-toggle-status="${esc(cli.id)}"
                    data-ativar="${suspenso ? "true" : "false"}"
                  >
                    ${suspenso ? "Liberar" : "Suspender"}
                  </button>
                  <button
                    type="button"
                    class="btn btn-outline btn-sm"
                    data-adm-excluir-id="${esc(cli.id)}"
                    data-adm-excluir-nome="${esc(nomeCli)}"
                  >
                    Excluir
                  </button>
                </td>
              </tr>
            `;
          })
          .join("")}
      </tbody>
    </table>
  `;
}

// --- COLEÇÕES E DADOS DA EMPRESA ---

async function listarSubcolecao(empresaId, nomeSub) {
  const localDb = carregarBancoLocal(empresaId);
  try {
    const snap = await getDocs(collection(db, ROOT_COLLECTION, empresaId, nomeSub));
    const itens = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
    if (itens.length > 0) {
      localDb[nomeSub] = itens;
      salvarBancoLocal(empresaId, localDb);
      return itens;
    }
    return localDb[nomeSub] || [];
  } catch (_) {
    return localDb[nomeSub] || [];
  }
}

async function adicionarSubcolecao(empresaId, nomeSub, payload) {
  const localDb = carregarBancoLocal(empresaId);
  const novoLocal = { id: `${nomeSub}_${Date.now()}`, ...payload };
  localDb[nomeSub] = [novoLocal, ...(localDb[nomeSub] || [])];
  salvarBancoLocal(empresaId, localDb);

  try {
    const ref = await addDoc(collection(db, ROOT_COLLECTION, empresaId, nomeSub), payload);
    return ref.id;
  } catch (_) {
    return novoLocal.id;
  }
}

async function atualizarCliente(clienteId, dados) {
  const localDb = carregarBancoLocal(activeEmpresaId);
  localDb.clientes = (localDb.clientes || []).map((c) =>
    c.id === clienteId ? { ...c, ...dados } : c
  );
  salvarBancoLocal(activeEmpresaId, localDb);

  await updateDoc(
    doc(db, ROOT_COLLECTION, activeEmpresaId, "clientes", clienteId),
    dados
  ).catch(() => {});
}

async function excluirCliente(clienteId) {
  const localDb = carregarBancoLocal(activeEmpresaId);
  localDb.clientes = (localDb.clientes || []).filter((c) => c.id !== clienteId);
  salvarBancoLocal(activeEmpresaId, localDb);

  await deleteDoc(
    doc(db, ROOT_COLLECTION, activeEmpresaId, "clientes", clienteId)
  ).catch(() => {});
}

async function atualizarAgendamento(agId, dados) {
  const localDb = carregarBancoLocal(activeEmpresaId);
  localDb.agendamentos = (localDb.agendamentos || []).map((a) =>
    a.id === agId ? { ...a, ...dados } : a
  );
  salvarBancoLocal(activeEmpresaId, localDb);

  await updateDoc(
    doc(db, ROOT_COLLECTION, activeEmpresaId, "agendamentos", agId),
    dados
  ).catch(() => {});
}

async function validarContratoNoFirebase(user) {
  if (!user || ehAdmGeral(user)) {
    return { permitido: true };
  }

  try {
    const dadosVinculados = await vincularPreCadastroPorEmail(user, obterNomeEmpresaSalvo() || "Minha Loja");
    const snap = await getDoc(doc(db, ROOT_COLLECTION, user.uid));
    const dados = (snap && snap.exists() ? snap.data() : dadosVinculados) || {};
    const diasRestantes = calcularDiasRestantesPlano(dados);

    const bloqueado =
      dados.ativo === false ||
      dados.status === "suspenso" ||
      dados.contratoAtivo === false ||
      diasRestantes <= 0;

    if (bloqueado) {
      return {
        permitido: false,
        motivo: "Plano vencido ou contrato suspenso. Solicite a renovação ao ADM Geral."
      };
    }

    return { permitido: true, dados };
  } catch (_) {
    return { permitido: true };
  }
}

async function carregarDadosEmpresa(empresaId, user, dadosExistentes = null) {
  precosPlanosCustom = carregarPrecosPlanosLocais();

  const agora = Date.now();
  let dados = {
    nomeEmpresa: obterNomeEmpresaSalvo() || "Multitech",
    email: user?.email || "Administrador Geral",
    planoId: planoAtualId,
    precosPlanos: precosPlanosCustom,
    ativo: true,
    contratoAtivo: true,
    status: "ativo",
    criadoEm: new Date(agora).toISOString(),
    renovadoEm: new Date(agora).toISOString(),
    vencimentoEm: new Date(agora + DURACAO_CICLO_MS).toISOString(),
    ...(dadosExistentes || {})
  };

  try {
    const snap = await getDoc(doc(db, ROOT_COLLECTION, empresaId));
    if (snap.exists()) {
      dados = { ...dados, ...snap.data() };
    } else if (user) {
      await setDoc(doc(db, ROOT_COLLECTION, empresaId), {
        nomeEmpresa: dados.nomeEmpresa,
        email: user.email || "",
        planoId: dados.planoId,
        precosPlanos: dados.precosPlanos,
        ativo: true,
        contratoAtivo: true,
        status: "ativo",
        criadoEm: dados.criadoEm,
        renovadoEm: dados.renovadoEm,
        vencimentoEm: dados.vencimentoEm
      });
    }
  } catch (_) {}

  planoAtualId = dados.planoId || "standard";
  if (dados.precosPlanos && typeof dados.precosPlanos === "object") {
    precosPlanosCustom = { ...precosPlanosCustom, ...dados.precosPlanos };
    salvarPrecosPlanosLocais(precosPlanosCustom);
  }

  aplicarNomeEmpresaNaTela(dados.nomeEmpresa);
  if (empresaEmailEl) {
    empresaEmailEl.textContent = user?.email || dados.email || "Administrador Geral";
  }
  atualizarBadgePlano();
  renderPlanosCatalogo();
  garantirBotaoEditarEmpresa();
}

function renderTabelasPrincipais() {
  if (listaClientesEl) {
    if (!cacheClientes.length) {
      listaClientesEl.innerHTML = `<p class="muted-text">Nenhum cliente cadastrado ainda.</p>`;
    } else {
      listaClientesEl.innerHTML = `<table><thead><tr><th>Código</th><th>Cliente</th><th>Telefone</th><th>Observação</th><th>Indicações</th><th>Ações</th></tr></thead><tbody>${cacheClientes
        .map((cli) => {
          const cod = cli.codigoIndicacao || gerarCodigoCliente(cli.nome);
          const concluidas = calcularIndicacoesConcluidasPorCliente({ ...cli, codigoIndicacao: cod });
          return `<tr>
            <td><strong>${esc(cod)}</strong></td>
            <td><strong>${esc(cli.nome)}</strong>${cli.atendimentoConcluido ? " ✓" : ""}</td>
            <td>${esc(cli.telefone || "-")}</td>
            <td>${esc(cli.observacoes || "-")}</td>
            <td>${concluidas}</td>
            <td style="display:flex;gap:6px;flex-wrap:wrap;">
              <button type="button" class="btn btn-outline btn-sm" data-ver-qr-cliente="${esc(cli.id)}">QR / Link</button>
              <button type="button" class="btn btn-outline btn-sm" data-concluir-cliente="${esc(cli.id)}">Concluir</button>
              <button type="button" class="btn btn-outline btn-sm" data-excluir-cliente="${esc(cli.id)}">Excluir</button>
            </td>
          </tr>`;
        })
        .join("")}</tbody></table>`;
    }
  }

  if (listaServicosEl) {
    if (!cacheServicos.length) {
      listaServicosEl.innerHTML = `<p class="muted-text">Nenhum serviço ou pedido registrado.</p>`;
    } else {
      listaServicosEl.innerHTML = `<table><thead><tr><th>Serviço / Pedido</th><th>Cliente</th><th>Valor</th><th>Status</th></tr></thead><tbody>${cacheServicos
        .map(
          (s) => `<tr>
            <td><strong>${esc(s.titulo)}</strong></td>
            <td>${esc(s.cliente || "-")}</td>
            <td>${esc(formatarMoeda(s.valor))}</td>
            <td>${esc(s.status || "Em andamento")}</td>
          </tr>`
        )
        .join("")}</tbody></table>`;
    }
  }

  let totalEntradas = 0;
  let totalSaidas = 0;
  for (const mov of cacheFinanceiro) {
    const val = Number(mov.valor) || 0;
    if (mov.tipo === "saida") totalSaidas += val;
    else totalEntradas += val;
  }
  const saldo = totalEntradas - totalSaidas;

  if (kpiClientesEl) kpiClientesEl.textContent = String(cacheClientes.length);
  if (kpiServicosEl) kpiServicosEl.textContent = String(cacheServicos.length);
  if (kpiReceitasEl) kpiReceitasEl.textContent = formatarMoeda(totalEntradas);
  if (kpiSaldoEl) kpiSaldoEl.textContent = formatarMoeda(saldo);

  renderGraficoFinanceiro(totalEntradas, totalSaidas);

  if (listaFinanceiroEl) {
    if (!cacheFinanceiro.length) {
      listaFinanceiroEl.innerHTML = `<p class="muted-text">Nenhum lançamento financeiro registrado.</p>`;
    } else {
      listaFinanceiroEl.innerHTML = `<table><thead><tr><th>Descrição</th><th>Tipo</th><th>Valor</th></tr></thead><tbody>${cacheFinanceiro
        .map(
          (m) => `<tr>
            <td><strong>${esc(m.descricao)}</strong></td>
            <td>${m.tipo === "saida" ? "Saída" : "Entrada"}</td>
            <td>${esc(formatarMoeda(m.valor))}</td>
          </tr>`
        )
        .join("")}</tbody></table>`;
    }
  }

  if (listaEquipesEl) {
    if (!cacheEquipes.length) {
      listaEquipesEl.innerHTML = `<p class="muted-text">Nenhuma equipe montada ainda.</p>`;
    } else {
      listaEquipesEl.innerHTML = `<table><thead><tr><th>Equipe</th><th>Líder</th><th>Integrantes</th><th>Turno</th></tr></thead><tbody>${cacheEquipes
        .map(
          (eq) => `<tr>
            <td><strong>${esc(eq.nome)}</strong></td>
            <td>${esc(eq.lider)}</td>
            <td>${esc(eq.membros || "-")}</td>
            <td>${esc(eq.turno || "-")}</td>
          </tr>`
        )
        .join("")}</tbody></table>`;
    }
  }
}

async function carregarTodosDados(empresaId) {
  const [clientes, servicos, financeiro, equipes, agendamentos] = await Promise.all([
    listarSubcolecao(empresaId, "clientes"),
    listarSubcolecao(empresaId, "servicos"),
    listarSubcolecao(empresaId, "financeiro"),
    listarSubcolecao(empresaId, "equipes"),
    listarSubcolecao(empresaId, "agendamentos")
  ]);

  cacheClientes = clientes;
  cacheServicos = servicos;
  cacheFinanceiro = financeiro;
  cacheEquipes = equipes;
  cacheAgendamentos = agendamentos;

  renderTabelasPrincipais();
  renderAgendamentosPainel();
  renderSecoesDivulgacao();
}

function renderAgendamentosPainel() {
  const el = document.getElementById("mt-lista-agendamentos");
  if (!el) return;

  const estado = carregarEstadoDivulgacao();
  const diasEl = document.getElementById("mt-dias-abertos-texto");
  if (diasEl) diasEl.textContent = estado.diasAbertos.join(", ");

  const waInput = document.getElementById("mt-wa-numero");
  if (waInput && document.activeElement !== waInput) waInput.value = estado.whatsappNumero;

  const metaInput = document.getElementById("mt-meta-indicacoes");
  if (metaInput && document.activeElement !== metaInput) metaInput.value = String(estado.metaIndicacoes);

  const premioInput = document.getElementById("mt-premio-voucher");
  if (premioInput && document.activeElement !== premioInput) premioInput.value = estado.premioVoucher;

  if (!cacheAgendamentos.length) {
    el.innerHTML = `<p class="muted-text">Nenhuma solicitação de agendamento recebida ainda.</p>`;
    return;
  }

  el.innerHTML = `<table><thead><tr><th>Cliente</th><th>Telefone</th><th>Dia / Horário</th><th>Indicação</th><th>Status</th><th>Ações</th></tr></thead><tbody>${cacheAgendamentos
    .map(
      (ag) => `<tr>
        <td><strong>${esc(ag.clienteNome)}</strong></td>
        <td>${esc(ag.clienteTelefone || "-")}</td>
        <td>${esc(ag.data)} — ${esc(ag.hora)}</td>
        <td>${esc(ag.indicadoPorCodigo || "Direto")}</td>
        <td><strong>${esc(ag.status || "Pendente")}</strong></td>
        <td style="display:flex;gap:6px;flex-wrap:wrap;">
          <button type="button" class="btn btn-primary btn-sm" data-ag-acao="confirmar" data-ag-id="${esc(ag.id)}">Confirmar</button>
          <button type="button" class="btn btn-outline btn-sm" data-ag-acao="alterar" data-ag-id="${esc(ag.id)}">Alterar</button>
          <button type="button" class="btn btn-outline btn-sm" data-ag-acao="recusar" data-ag-id="${esc(ag.id)}">Recusar</button>
        </td>
      </tr>`
    )
    .join("")}</tbody></table>`;
}

function renderSecoesDivulgacao() {
  const estado = carregarEstadoDivulgacao();
  const empresa = getNomeEmpresaAtual();

  const descInput = document.getElementById("mt-port-desc");
  if (descInput && document.activeElement !== descInput) {
    descInput.value = estado.portfolioDescricao;
  }

  const linkEl = document.getElementById("mt-link-divulgacao-atual");
  const urlBase = gerarUrlDivulgacaoLoja(activeEmpresaId, empresa);
  if (linkEl) {
    linkEl.textContent = urlBase;
  }

  const listaPort = document.getElementById("mt-lista-portfolio");
  if (listaPort) {
    listaPort.innerHTML = `<table><thead><tr><th>Destaque</th><th>Resumo</th><th>Ação</th></tr></thead><tbody>${estado.portfolioItens
      .map(
        (item) => `<tr>
          <td><strong>${esc(item.titulo)}</strong></td>
          <td>${esc(item.resumo)}</td>
          <td><button type="button" class="btn btn-outline btn-sm" data-del-port="${esc(item.id)}">Remover</button></td>
        </tr>`
      )
      .join("")}</tbody></table>`;
  }

  const gridGal = document.getElementById("mt-grid-galeria");
  if (gridGal) {
    gridGal.innerHTML = estado.galeriaItens
      .map((g) => {
        const qr = urlQrCode(urlBase);
        return `
          <article class="card">
            ${g.imagemUrl ? `<img src="${esc(g.imagemUrl)}" alt="${esc(g.titulo)}" style="width:100%;max-height:150px;object-fit:cover;border-radius:10px;margin-bottom:10px;" />` : `<img src="${esc(qr)}" alt="QR Code" width="130" height="130" style="border-radius:10px;margin-bottom:10px;border:1px solid var(--borda);padding:4px;background:#fff;" />`}
            <h3>${esc(g.titulo)}</h3>
            <p class="muted-text" style="margin:6px 0 12px;">${esc(g.legenda)}</p>
            <div style="display:flex;gap:8px;flex-wrap:wrap;">
              <button type="button" class="btn btn-primary btn-sm" data-copy-legenda="${esc(g.legenda)}">Copiar legenda</button>
              <button type="button" class="btn btn-outline btn-sm" data-del-gal="${esc(g.id)}">Excluir</button>
            </div>
          </article>
        `;
      })
      .join("");
  }
}

function garantirModulosExtras() {
  const navList = sidebarEl?.querySelector(".nav-list");
  const mainContent = document.querySelector(".main-content");
  if (!navList || !mainContent) return;

  const viewClientes = document.getElementById("view-clientes");
  if (viewClientes && !document.getElementById("mt-box-qrcode-cliente")) {
    const qrBox = document.createElement("div");
    qrBox.id = "mt-box-qrcode-cliente";
    qrBox.className = "card hidden";
    viewClientes.appendChild(qrBox);
  }

  const extras = [
    {
      view: "agendamento-whatsapp",
      label: "Agenda e WhatsApp",
      titulo: "Agenda Aberta, Confirmação e Retorno WhatsApp",
      html: `
        <div class="card">
          <h3>Configuração da Agenda Aberta e Programa de Indicação</h3>
          <div class="form-grid">
            <label class="field">
              <span>WhatsApp da Empresa com DDD</span>
              <input type="tel" id="mt-wa-numero" placeholder="13999999999" />
            </label>
            <label class="field">
              <span>Data Aberta para Agendamento</span>
              <input type="date" id="mt-ag-dia-aberto" />
            </label>
            <label class="field">
              <span>Meta de Indicações Concluídas p/ Voucher</span>
              <input type="number" min="1" id="mt-meta-indicacoes" placeholder="5" />
            </label>
            <label class="field">
              <span>Benefício / Voucher da Meta</span>
              <input type="text" id="mt-premio-voucher" placeholder="Ex: Desconto ou cortesia combinada" />
            </label>
            <div class="form-actions">
              <button type="button" id="mt-btn-salvar-config-ag" class="btn btn-primary">Salvar Configurações</button>
            </div>
          </div>
          <p class="muted-text" style="margin-top:10px;">
            Dias abertos ativos: <strong id="mt-dias-abertos-texto"></strong> | Horários padrão: <strong>${esc(HORARIOS_PADRAO.join(", "))}</strong>
          </p>
        </div>

        <div class="card">
          <h3>Solicitações de Agendamento (Confirmar, Alterar ou Recusar)</h3>
          <div id="mt-lista-agendamentos" class="table-wrap"></div>
        </div>

        <div id="mt-retorno-wa" class="card hidden"></div>
      `
    },
    {
      view: "portfolio",
      label: "Portfólio Divulgação",
      titulo: "Portfólio para Divulgação",
      html: `
        <div class="card">
          <h3>Apresentação Pública da Empresa</h3>
          <div class="form-grid">
            <label class="field">
              <span>Resumo do Portfólio</span>
              <input type="text" id="mt-port-desc" placeholder="Descrição breve para divulgar" />
            </label>
            <div class="form-actions">
              <button type="button" id="mt-btn-salvar-port-desc" class="btn btn-primary">Salvar Descrição</button>
            </div>
          </div>
          <p class="muted-text" style="margin-top:10px;">
            Link base: <strong id="mt-link-divulgacao-atual"></strong>
          </p>
        </div>

        <form id="mt-form-portfolio-item" class="card form-grid">
          <label class="field">
            <span>Título do Destaque / Serviço</span>
            <input type="text" id="mt-port-item-titulo" required placeholder="Ex: Atendimento & Orçamento" />
          </label>
          <label class="field">
            <span>Detalhes para o Cliente</span>
            <input type="text" id="mt-port-item-resumo" required placeholder="Ex: Agendamento rápido e atendimento direto" />
          </label>
          <div class="form-actions">
            <button type="submit" class="btn btn-primary">Adicionar ao Portfólio</button>
          </div>
        </form>

        <div id="mt-lista-portfolio" class="card table-wrap"></div>
      `
    },
    {
      view: "galeria-redes",
      label: "Galeria Redes Sociais",
      titulo: "Galeria de Imagens para Redes Sociais",
      html: `
        <form id="mt-form-galeria" class="card form-grid">
          <label class="field">
            <span>Título da Arte / Post</span>
            <input type="text" id="mt-gal-titulo" required placeholder="Ex: Agende seu horário" />
          </label>
          <label class="field">
            <span>URL da Imagem (opcional)</span>
            <input type="url" id="mt-gal-url" placeholder="https://..." />
          </label>
          <label class="field">
            <span>Legenda Pronta para Copiar</span>
            <input type="text" id="mt-gal-legenda" required placeholder="Texto para divulgar nas redes sociais" />
          </label>
          <div class="form-actions">
            <button type="submit" class="btn btn-primary">Adicionar à Galeria</button>
          </div>
        </form>

        <div id="mt-grid-galeria" class="plans-grid"></div>
      `
    }
  ];

  for (const item of extras) {
    if (!navList.querySelector(`[data-view="${item.view}"]`)) {
      const li = document.createElement("li");
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "nav-item";
      btn.dataset.view = item.view;
      btn.textContent = item.label;
      btn.addEventListener("click", () => alternarView(item.view));
      li.appendChild(btn);
      navList.appendChild(li);
    }

    if (!document.getElementById(`view-${item.view}`)) {
      const sec = document.createElement("section");
      sec.id = `view-${item.view}`;
      sec.className = "view-panel";
      sec.innerHTML = `
        <div class="section-header">
          <h2>${esc(item.titulo)}</h2>
        </div>
        ${item.html}
      `;
      mainContent.appendChild(sec);
    }
  }

  ajustarPlaceholderClienteNeutro();

  if (modulosExtrasProntos) return;
  modulosExtrasProntos = true;

  document.getElementById("mt-btn-salvar-config-ag")?.addEventListener("click", () => {
    const estado = carregarEstadoDivulgacao();
    const waVal = document.getElementById("mt-wa-numero")?.value.trim();
    const diaVal = document.getElementById("mt-ag-dia-aberto")?.value.trim();
    const metaVal = Number(document.getElementById("mt-meta-indicacoes")?.value || 0);
    const premioVal = document.getElementById("mt-premio-voucher")?.value.trim();

    if (waVal !== undefined) estado.whatsappNumero = waVal;
    if (diaVal && !estado.diasAbertos.includes(diaVal)) {
      estado.diasAbertos.unshift(diaVal);
    }
    if (metaVal >= 1) estado.metaIndicacoes = metaVal;
    if (premioVal) estado.premioVoucher = premioVal;

    salvarEstadoDivulgacao(estado);
    renderAgendamentosPainel();
    renderSecoesDivulgacao();
  });

  document.getElementById("mt-btn-salvar-port-desc")?.addEventListener("click", () => {
    const estado = carregarEstadoDivulgacao();
    estado.portfolioDescricao =
      document.getElementById("mt-port-desc")?.value.trim() || estado.portfolioDescricao;
    salvarEstadoDivulgacao(estado);
    renderSecoesDivulgacao();
  });

  document.getElementById("mt-form-portfolio-item")?.addEventListener("submit", (e) => {
    e.preventDefault();
    const titulo = document.getElementById("mt-port-item-titulo")?.value.trim() || "";
    const resumo = document.getElementById("mt-port-item-resumo")?.value.trim() || "";
    if (!titulo || !resumo) return;
    const estado = carregarEstadoDivulgacao();
    estado.portfolioItens.push({ id: `p_${Date.now()}`, titulo, resumo });
    salvarEstadoDivulgacao(estado);
    e.target.reset();
    renderSecoesDivulgacao();
  });

  document.getElementById("mt-form-galeria")?.addEventListener("submit", (e) => {
    e.preventDefault();
    const titulo = document.getElementById("mt-gal-titulo")?.value.trim() || "";
    const imagemUrl = document.getElementById("mt-gal-url")?.value.trim() || "";
    const legenda = document.getElementById("mt-gal-legenda")?.value.trim() || "";
    if (!titulo || !legenda) return;

    const estado = carregarEstadoDivulgacao();
    estado.galeriaItens.push({ id: `g_${Date.now()}`, titulo, imagemUrl, legenda });
    salvarEstadoDivulgacao(estado);
    e.target.reset();
    renderSecoesDivulgacao();
  });

  document.addEventListener("click", async (e) => {
    const btnQr = e.target.closest("[data-ver-qr-cliente]");
    if (btnQr) {
      const cli = cacheClientes.find((c) => c.id === btnQr.dataset.verQrCliente);
      if (cli) renderCartaoQrCliente(cli);
      return;
    }

    const btnConcluirAt = e.target.closest("[data-concluir-cliente]");
    if (btnConcluirAt) {
      const id = btnConcluirAt.dataset.concluirCliente;
      await atualizarCliente(id, { atendimentoConcluido: true });
      await carregarTodosDados(activeEmpresaId);
      return;
    }

    const btnCopyLinkCli = e.target.closest("#mt-btn-copiar-link-cli");
    if (btnCopyLinkCli) {
      const link = btnCopyLinkCli.dataset.linkCli || "";
      navigator.clipboard?.writeText(link).catch(() => {});
      btnCopyLinkCli.textContent = "Link copiado";
      setTimeout(() => { btnCopyLinkCli.textContent = "Copiar link"; }, 1500);
      return;
    }

    const btnCopyLoja = e.target.closest("#mt-adm-btn-copiar-link-loja, [data-adm-copiar-link]");
    if (btnCopyLoja) {
      const link = btnCopyLoja.dataset.linkLoja || btnCopyLoja.dataset.admCopiarLink || "";
      navigator.clipboard?.writeText(link).catch(() => {});
      const textoAntigo = btnCopyLoja.textContent;
      btnCopyLoja.textContent = "Copiado";
      setTimeout(() => { btnCopyLoja.textContent = textoAntigo; }, 1500);
      return;
    }

    const btnAgAcao = e.target.closest("[data-ag-acao][data-ag-id]");
    if (btnAgAcao) {
      const acao = btnAgAcao.dataset.agAcao;
      const agId = btnAgAcao.dataset.agId;
      const ag = cacheAgendamentos.find((x) => x.id === agId);
      if (!ag) return;

      let novoStatus = ag.status;
      let novoHorario = ag.hora;
      let msgTexto = "";

      if (acao === "confirmar") {
        novoStatus = "Confirmado";
        msgTexto = `Olá ${ag.clienteNome}, seu agendamento em ${getNomeEmpresaAtual()} para ${ag.data} às ${ag.hora} foi CONFIRMADO.`;
      } else if (acao === "alterar") {
        const sugestao = window.prompt("Informe o novo dia/horário sugerido para o cliente:", `${ag.data} às ${ag.hora}`);
        if (!sugestao) return;
        novoStatus = "Alteração sugerida";
        novoHorario = sugestao.trim();
        msgTexto = `Olá ${ag.clienteNome}, sobre seu agendamento em ${getNomeEmpresaAtual()}, sugerimos ajustar para: ${novoHorario}. Podemos confirmar?`;
      } else if (acao === "recusar") {
        novoStatus = "Recusado";
        msgTexto = `Olá ${ag.clienteNome}, o horário de ${ag.data} às ${ag.hora} em ${getNomeEmpresaAtual()} não está disponível. Vamos combinar outro horário?`;
      }

      await atualizarAgendamento(agId, { status: novoStatus, hora: novoHorario });
      await carregarTodosDados(activeEmpresaId);

      const foneCli = limparTelefoneWhatsApp(ag.clienteTelefone);
      const waLink = foneCli
        ? `https://wa.me/${foneCli}?text=${encodeURIComponent(msgTexto)}`
        : `https://wa.me/?text=${encodeURIComponent(msgTexto)}`;

      const retEl = document.getElementById("mt-retorno-wa");
      if (retEl) {
        retEl.classList.remove("hidden");
        retEl.innerHTML = `
          <h3>Mensagem de Retorno Pronta (${esc(novoStatus)})</h3>
          <p class="muted-text" style="margin-bottom:10px;">${esc(msgTexto)}</p>
          <a href="${esc(waLink)}" target="_blank" rel="noopener noreferrer" class="btn btn-primary">
            Enviar Retorno no WhatsApp
          </a>
        `;
      }
      return;
    }

    const delPort = e.target.closest("[data-del-port]");
    if (delPort) {
      const estado = carregarEstadoDivulgacao();
      estado.portfolioItens = estado.portfolioItens.filter((x) => x.id !== delPort.dataset.delPort);
      salvarEstadoDivulgacao(estado);
      renderSecoesDivulgacao();
      return;
    }

    const delGal = e.target.closest("[data-del-gal]");
    if (delGal) {
      const estado = carregarEstadoDivulgacao();
      estado.galeriaItens = estado.galeriaItens.filter((x) => x.id !== delGal.dataset.delGal);
      salvarEstadoDivulgacao(estado);
      renderSecoesDivulgacao();
      return;
    }

    const copyBtn = e.target.closest("[data-copy-legenda]");
    if (copyBtn) {
      navigator.clipboard?.writeText(copyBtn.dataset.copyLegenda || "").catch(() => {});
      copyBtn.textContent = "Legenda copiada";
      setTimeout(() => { copyBtn.textContent = "Copiar legenda"; }, 1500);
    }
  });
}

function renderModoAgendamentoPublico(params) {
  authScreenEl?.classList.add("hidden");
  appShellEl?.classList.remove("hidden");
  if (sidebarEl) sidebarEl.style.display = "none";

  const empresaId = params.get("empresaId") || DEMO_EMPRESA_ID;
  const empresaNome = params.get("empresaNome") || getNomeEmpresaAtual();
  const indicadoPor = params.get("indicadoPor") || params.get("ref") || "";
  const estado = carregarEstadoDivulgacao();

  if (empresaNomeEl) empresaNomeEl.textContent = empresaNome;
  if (empresaEmailEl) empresaEmailEl.textContent = "Agendamento Online";
  if (planoBadgeEl) planoBadgeEl.classList.add("hidden");
  if (operadorBadgeEl) operadorBadgeEl.classList.add("hidden");
  if (btnSairEl) btnSairEl.classList.add("hidden");

  const mainContent = document.querySelector(".main-content");
  if (!mainContent) return;

  mainContent.innerHTML = `
    <section class="view-panel active">
      <div class="section-header">
        <h2>Agendar Atendimento — ${esc(empresaNome)}</h2>
      </div>
      <div class="card">
        <p class="muted-text">${esc(estado.portfolioDescricao)}</p>
        ${indicadoPor ? `<p class="muted-text" style="margin-top:6px;">Indicação: <strong>${esc(indicadoPor)}</strong></p>` : ""}
      </div>
      <form id="mt-form-agendamento-cliente" class="card form-grid">
        <label class="field">
          <span>Seu Nome</span>
          <input type="text" id="mt-ag-cli-nome" required placeholder="Seu nome completo" />
        </label>
        <label class="field">
          <span>Seu WhatsApp</span>
          <input type="tel" id="mt-ag-cli-fone" required placeholder="(13) 99999-9999" />
        </label>
        <label class="field">
          <span>Dia Disponível</span>
          <select id="mt-ag-cli-dia">
            ${estado.diasAbertos.map((d) => `<option value="${esc(d)}">${esc(d)}</option>`).join("")}
          </select>
        </label>
        <label class="field">
          <span>Horário Disponível</span>
          <select id="mt-ag-cli-hora">
            ${estado.horariosAbertos.map((h) => `<option value="${esc(h)}">${esc(h)}</option>`).join("")}
          </select>
        </label>
        <div class="form-actions">
          <button type="submit" class="btn btn-primary">Solicitar Agendamento</button>
        </div>
      </form>
      <div id="mt-ag-confirmacao-cliente" class="card hidden"></div>
    </section>
  `;

  document.getElementById("mt-form-agendamento-cliente")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    const clienteNome = document.getElementById("mt-ag-cli-nome")?.value.trim() || "";
    const clienteTelefone = document.getElementById("mt-ag-cli-fone")?.value.trim() || "";
    const data = document.getElementById("mt-ag-cli-dia")?.value || estado.diasAbertos[0];
    const hora = document.getElementById("mt-ag-cli-hora")?.value || estado.horariosAbertos[0];

    await adicionarSubcolecao(empresaId, "agendamentos", {
      clienteNome,
      clienteTelefone,
      data,
      hora,
      indicadoPorCodigo: indicadoPor,
      status: "Pendente",
      criadoEm: new Date().toISOString()
    });

    if (indicadoPor) {
      await adicionarSubcolecao(empresaId, "clientes", {
        nome: clienteNome,
        telefone: clienteTelefone,
        observacoes: `Agendado via indicação ${indicadoPor}`,
        codigoIndicacao: gerarCodigoCliente(clienteNome),
        indicadoPorCodigo: indicadoPor,
        atendimentoConcluido: false
      });
    }

    const msgBox = document.getElementById("mt-ag-confirmacao-cliente");
    const waEmpresa = limparTelefoneWhatsApp(estado.whatsappNumero);
    const textoWa = `Olá ${empresaNome}, solicitei agendamento em nome de ${clienteNome} (${clienteTelefone}) para ${data} às ${hora}${indicadoPor ? ` (Ref: ${indicadoPor})` : ""}.`;
    const linkWa = waEmpresa
      ? `https://wa.me/${waEmpresa}?text=${encodeURIComponent(textoWa)}`
      : `https://wa.me/?text=${encodeURIComponent(textoWa)}`;

    if (msgBox) {
      msgBox.classList.remove("hidden");
      msgBox.innerHTML = `
        <h3>Solicitação Enviada!</h3>
        <p class="muted-text" style="margin-bottom:10px;">Seu horário ficou como <strong>Pendente</strong> até a confirmação da empresa.</p>
        <a href="${esc(linkWa)}" target="_blank" rel="noopener noreferrer" class="btn btn-primary">Avisar no WhatsApp</a>
      `;
    }
    e.target.reset();
  });
}

function configurarEventosPrincipais() {
  if (eventosPrincipaisProntos) return;
  eventosPrincipaisProntos = true;

  tabLoginEl?.addEventListener("click", () => alternarAbaAuth("login"));
  tabRegisterEl?.addEventListener("click", () => alternarAbaAuth("register"));

  formLoginEl?.addEventListener("submit", async (e) => {
    e.preventDefault();
    if (authErroEl) authErroEl.textContent = "";
    const email = document.getElementById("mt-login-email")?.value.trim() || "";
    const senha = document.getElementById("mt-login-senha")?.value || "";
    try {
      await signInWithEmailAndPassword(auth, email, senha);
    } catch (err) {
      if (authErroEl) authErroEl.textContent = err.message || "Falha ao entrar.";
    }
  });

  formRegisterEl?.addEventListener("submit", async (e) => {
    e.preventDefault();
    if (authErroEl) authErroEl.textContent = "";
    const nomeEmpresa = document.getElementById("mt-reg-empresa")?.value.trim() || "Minha Empresa";
    const email = document.getElementById("mt-reg-email")?.value.trim().toLowerCase() || "";
    const senha = document.getElementById("mt-reg-senha")?.value || "";

    try {
      const cred = await createUserWithEmailAndPassword(auth, email, senha);
      const dadosVinculados = await vincularPreCadastroPorEmail(cred.user, nomeEmpresa);
      try {
        localStorage.setItem(STORAGE_EMPRESA_KEY, dadosVinculados?.nomeEmpresa || nomeEmpresa);
      } catch (_) {}
    } catch (err) {
      if (authErroEl) authErroEl.textContent = err.message || "Falha ao criar conta.";
    }
  });

  btnSairEl?.addEventListener("click", async () => {
    await signOut(auth).catch(() => {});
  });

  btnMenuEl?.addEventListener("click", () => {
    sidebarEl?.classList.toggle("open");
  });

  document.querySelectorAll(".nav-item").forEach((btn) => {
    btn.addEventListener("click", () => {
      if (btn.dataset.view) alternarView(btn.dataset.view);
    });
  });

  btnAtualizarEl?.addEventListener("click", async () => {
    await carregarTodosDados(activeEmpresaId);
    if (ehAdmGeral(currentUser)) {
      await carregarClientesAdmGeral();
    }
  });

  formClienteEl?.addEventListener("submit", async (e) => {
    e.preventDefault();
    const nome = document.getElementById("mt-cli-nome")?.value.trim() || "";
    const telefone = document.getElementById("mt-cli-telefone")?.value.trim() || "";
    const observacoes = document.getElementById("mt-cli-obs")?.value.trim() || "";
    if (!nome) return;

    const codigoIndicacao = gerarCodigoCliente(nome);
    const novoId = await adicionarSubcolecao(activeEmpresaId, "clientes", {
      nome,
      telefone,
      observacoes,
      codigoIndicacao,
      atendimentoConcluido: false
    });
    e.target.reset();
    await carregarTodosDados(activeEmpresaId);

    const clienteCriado =
      cacheClientes.find((c) => c.id === novoId) ||
      { id: novoId, nome, telefone, observacoes, codigoIndicacao, atendimentoConcluido: false };
    renderCartaoQrCliente(clienteCriado);
  });

  listaClientesEl?.addEventListener("click", async (e) => {
    const btnExcluir = e.target.closest("[data-excluir-cliente]");
    if (!btnExcluir) return;
    await excluirCliente(btnExcluir.dataset.excluirCliente);
    await carregarTodosDados(activeEmpresaId);
  });

  formServicoEl?.addEventListener("submit", async (e) => {
    e.preventDefault();
    const titulo = document.getElementById("mt-srv-titulo")?.value.trim() || "";
    const cliente = document.getElementById("mt-srv-cliente")?.value.trim() || "";
    const valor = Number(document.getElementById("mt-srv-valor")?.value || 0);
    const status = document.getElementById("mt-srv-status")?.value || "Em andamento";
    if (!titulo) return;

    await adicionarSubcolecao(activeEmpresaId, "servicos", { titulo, cliente, valor, status });
    e.target.reset();
    await carregarTodosDados(activeEmpresaId);
  });

  formLancamentoEl?.addEventListener("submit", async (e) => {
    e.preventDefault();
    const descricao = document.getElementById("mt-fin-desc")?.value.trim() || "";
    const tipo = document.getElementById("mt-fin-tipo")?.value || "entrada";
    const valor = Number(document.getElementById("mt-fin-valor")?.value || 0);
    if (!descricao || valor <= 0) return;

    await adicionarSubcolecao(activeEmpresaId, "financeiro", { descricao, tipo, valor });
    e.target.reset();
    await carregarTodosDados(activeEmpresaId);
  });

  formMontarEquipeEl?.addEventListener("submit", async (e) => {
    e.preventDefault();
    const nome = document.getElementById("mt-eq-nome")?.value.trim() || "";
    const lider = document.getElementById("mt-eq-lider")?.value.trim() || "";
    const membros = document.getElementById("mt-eq-membros")?.value.trim() || "";
    const turno = document.getElementById("mt-eq-turno")?.value.trim() || "";
    if (!nome || !lider) return;

    await adicionarSubcolecao(activeEmpresaId, "equipes", { nome, lider, membros, turno });
    e.target.reset();
    await carregarTodosDados(activeEmpresaId);
  });

  gridPlanosEl?.addEventListener("click", async (e) => {
    const btnEditarValor = e.target.closest("[data-editar-valor-plano]");
    if (btnEditarValor) {
      const planoId = btnEditarValor.dataset.editarValorPlano;
      const planoObj = PLANOS_CATALOGO.find((p) => p.id === planoId);
      if (!planoObj) return;

      const precoAtual = obterPrecoPlano(planoId);
      const novoValorBruto = window.prompt(
        `Digite o novo valor mensal do plano ${planoObj.nome} (a descrição continua igual):`,
        precoAtual
      );
      if (!novoValorBruto) return;

      const valorFormatado = normalizarValorPlano(novoValorBruto, precoAtual);
      precosPlanosCustom = {
        ...precosPlanosCustom,
        [planoId]: valorFormatado
      };
      salvarPrecosPlanosLocais(precosPlanosCustom);
      atualizarBadgePlano();
      renderPlanosCatalogo();
      if (ehAdmGeral(currentUser)) {
        renderTabelaAdmGeral();
      }

      await setDoc(
        doc(db, ROOT_COLLECTION, activeEmpresaId),
        {
          precosPlanos: precosPlanosCustom,
          atualizadoEm: new Date().toISOString()
        },
        { merge: true }
      ).catch(() => {});
      return;
    }

    const btn = e.target.closest("[data-selecionar-plano]");
    if (!btn) return;
    planoAtualId = btn.dataset.selecionarPlano;
    atualizarBadgePlano();
    renderPlanosCatalogo();

    await setDoc(
      doc(db, ROOT_COLLECTION, activeEmpresaId),
      { planoId: planoAtualId, atualizadoEm: new Date().toISOString() },
      { merge: true }
    ).catch(() => {});
  });

  // Eventos exclusivos do ADM Geral (delegados ao document para funcionar mesmo após re-render)
  document.addEventListener("input", (e) => {
    if (e.target?.id === "mt-adm-busca-cliente") {
      filtroBuscaAdm = e.target.value || "";
      renderTabelaAdmGeral();
    }
  });

  document.addEventListener("change", async (e) => {
    const selectPlano = e.target.closest("[data-adm-plano-id]");
    if (!selectPlano || !ehAdmGeral(currentUser)) return;
    const empId = selectPlano.dataset.admPlanoId;
    const novoPlano = selectPlano.value;
    await updateDoc(doc(db, ROOT_COLLECTION, empId), {
      planoId: novoPlano,
      atualizadoPorAdmGeralEm: new Date().toISOString()
    }).catch(() => {});
    await carregarClientesAdmGeral();
  });

  document.addEventListener("click", async (e) => {
    if (e.target?.closest("#mt-adm-btn-atualizar") && ehAdmGeral(currentUser)) {
      await carregarClientesAdmGeral();
      return;
    }

    if (!ehAdmGeral(currentUser)) return;

    const btnRenovar = e.target.closest("[data-adm-renovar-id]");
    if (btnRenovar) {
      const empId = btnRenovar.dataset.admRenovarId;
      const agora = Date.now();
      await updateDoc(doc(db, ROOT_COLLECTION, empId), {
        ativo: true,
        contratoAtivo: true,
        status: "ativo",
        renovadoEm: new Date(agora).toISOString(),
        vencimentoEm: new Date(agora + DURACAO_CICLO_MS).toISOString(),
        atualizadoPorAdmGeralEm: new Date(agora).toISOString()
      }).catch(() => {});
      await carregarClientesAdmGeral();
      return;
    }

    const btnStatus = e.target.closest("[data-adm-toggle-status]");
    if (btnStatus) {
      const empId = btnStatus.dataset.admToggleStatus;
      const ativar = btnStatus.dataset.ativar === "true";
      await updateDoc(doc(db, ROOT_COLLECTION, empId), {
        ativo: ativar,
        contratoAtivo: ativar,
        status: ativar ? "ativo" : "suspenso",
        atualizadoPorAdmGeralEm: new Date().toISOString()
      }).catch(() => {});
      await carregarClientesAdmGeral();
      return;
    }

    const btnExcluir = e.target.closest("[data-adm-excluir-id]");
    if (btnExcluir) {
      const empId = btnExcluir.dataset.admExcluirId;
      const nomeCli = btnExcluir.dataset.admExcluirNome || empId;
      if (!window.confirm(`Deseja excluir o cadastro da loja "${nomeCli}"?`)) return;
      await deleteDoc(doc(db, ROOT_COLLECTION, empId)).catch(() => {});
      await carregarClientesAdmGeral();
    }
  });

  window.addEventListener("beforeinstallprompt", (e) => {
    e.preventDefault();
    deferredInstallPrompt = e;
    btnInstalarEl?.classList.remove("hidden");
  });

  btnInstalarEl?.addEventListener("click", async () => {
    if (!deferredInstallPrompt) return;
    deferredInstallPrompt.prompt();
    await deferredInstallPrompt.userChoice.catch(() => {});
    deferredInstallPrompt = null;
    btnInstalarEl.classList.add("hidden");
  });
}

configurarEventosPrincipais();
garantirModulosExtras();
garantirEstruturaAdmGeral();

const urlParams = new URLSearchParams(window.location.search);
if (urlParams.get("modo") === "agendamento") {
  renderModoAgendamentoPublico(urlParams);
} else {
  onAuthStateChanged(auth, async (user) => {
    currentUser = user;
    if (!user) {
      authScreenEl?.classList.remove("hidden");
      appShellEl?.classList.add("hidden");
      sincronizarAcessoAdmGeral();
      return;
    }

    const validacao = await validarContratoNoFirebase(user);
    if (!validacao.permitido) {
      await signOut(auth).catch(() => {});
      authScreenEl?.classList.remove("hidden");
      appShellEl?.classList.add("hidden");
      if (authErroEl) {
        authErroEl.textContent = validacao.motivo || "Contrato não renovado ou acesso bloqueado.";
      }
      return;
    }

    activeEmpresaId = user.uid;
    authScreenEl?.classList.add("hidden");
    appShellEl?.classList.remove("hidden");

    await carregarDadosEmpresa(activeEmpresaId, user, validacao.dados || null);
    sincronizarAcessoAdmGeral();
    await carregarTodosDados(activeEmpresaId);
  });
}
