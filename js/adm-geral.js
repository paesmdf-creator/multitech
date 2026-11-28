// js/adm-geral.js
// Módulo exclusivo do ADM Geral para gerenciar clientes (empresas) cadastrados no Multitech

import {
  collection,
  doc,
  getDocs,
  updateDoc,
  deleteDoc,
  serverTimestamp
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";

// Coloque aqui o(s) e-mail(s) exato(s) do seu acesso exclusivo de ADM Geral
export const EMAILS_ADM_GERAL = [
  "SEU_EMAIL_DE_ADM_GERAL@EXEMPLO.COM"
];

export function ehAdmGeral(user) {
  const email = String(user?.email || "").trim().toLowerCase();
  if (!email) return false;
  return EMAILS_ADM_GERAL.map((e) => e.trim().toLowerCase()).includes(email);
}

export class GerenciadorAdmGeral {
  constructor(db, usuarioLogado) {
    this.db = db;
    this.usuario = usuarioLogado;
    this.clientes = [];
    this.filtroBusca = "";
    this._eventosProntos = false;
  }

  async iniciar() {
    const painel = document.getElementById("mt-adm-geral-panel");
    if (!painel) return;

    if (!ehAdmGeral(this.usuario)) {
      painel.classList.add("hidden");
      return;
    }

    painel.classList.remove("hidden");
    this._configurarEventos();
    await this.carregarClientes();
  }

  async carregarClientes() {
    const msgEl = document.getElementById("mt-adm-status-msg");
    if (msgEl) {
      msgEl.style.color = "#475569";
      msgEl.textContent = "Carregando clientes cadastrados...";
    }

    try {
      const snap = await getDocs(collection(this.db, "empresas"));
      this.clientes = snap.docs.map((d) => ({
        id: d.id,
        ...d.data()
      }));

      this._atualizarKpis();
      this.renderizarTabela();

      if (msgEl) {
        msgEl.textContent = "";
      }
    } catch (err) {
      if (msgEl) {
        msgEl.style.color = "#dc2626";
        msgEl.textContent =
          "Não foi possível listar todos os clientes. Verifique as regras do Firestore para o e-mail do ADM Geral.";
      }
      console.error("Erro ao carregar clientes no ADM Geral:", err);
    }
  }

  _atualizarKpis() {
    const total = this.clientes.length;
    const suspensos = this.clientes.filter((c) => c.ativo === false || c.status === "suspenso").length;
    const ativos = total - suspensos;

    const elTotal = document.getElementById("mt-adm-kpi-total");
    const elAtivos = document.getElementById("mt-adm-kpi-ativos");
    const elSuspensos = document.getElementById("mt-adm-kpi-suspensos");

    if (elTotal) elTotal.textContent = String(total);
    if (elAtivos) elAtivos.textContent = String(ativos);
    if (elSuspensos) elSuspensos.textContent = String(suspensos);
  }

  async alterarPlanoCliente(empresaId, novoPlano) {
    const msgEl = document.getElementById("mt-adm-status-msg");
    await updateDoc(doc(this.db, "empresas", empresaId), {
      plano: novoPlano,
      atualizadoPorAdmGeralEm: serverTimestamp()
    });
    await this.carregarClientes();
    if (msgEl) {
      msgEl.style.color = "#15803d";
      msgEl.textContent = `Plano atualizado para "${novoPlano}".`;
    }
  }

  async alternarStatusCliente(empresaId, ativar) {
    const msgEl = document.getElementById("mt-adm-status-msg");
    await updateDoc(doc(this.db, "empresas", empresaId), {
      ativo: ativar,
      status: ativar ? "ativo" : "suspenso",
      atualizadoPorAdmGeralEm: serverTimestamp()
    });
    await this.carregarClientes();
    if (msgEl) {
      msgEl.style.color = "#15803d";
      msgEl.textContent = ativar ? "Acesso do cliente liberado." : "Acesso do cliente suspenso.";
    }
  }

  async excluirCliente(empresaId, nomeEmpresa) {
    const confirmado = confirm(
      `Tem certeza que deseja excluir o cadastro da empresa "${nomeEmpresa}" (${empresaId})?`
    );
    if (!confirmado) return;

    const msgEl = document.getElementById("mt-adm-status-msg");
    await deleteDoc(doc(this.db, "empresas", empresaId));
    await this.carregarClientes();
    if (msgEl) {
      msgEl.style.color = "#15803d";
      msgEl.textContent = `Cadastro da empresa "${nomeEmpresa}" removido.`;
    }
  }

  renderizarTabela() {
    const container = document.getElementById("mt-adm-lista-clientes");
    if (!container) return;

    const termo = this.filtroBusca.trim().toLowerCase();
    const filtrados = this.clientes.filter((cli) => {
      if (!termo) return true;
      const nome = String(cli.nome || "").toLowerCase();
      const email = String(cli.email || "").toLowerCase();
      const id = String(cli.id || "").toLowerCase();
      return nome.includes(termo) || email.includes(termo) || id.includes(termo);
    });

    if (filtrados.length === 0) {
      container.innerHTML = `<p class="muted-text">Nenhum cliente encontrado.</p>`;
      return;
    }

    container.innerHTML = `
      <table>
        <thead>
          <tr>
            <th>Empresa / Cliente</th>
            <th>E-mail</th>
            <th>Plano</th>
            <th>Status</th>
            <th>Ações do ADM Geral</th>
          </tr>
        </thead>
        <tbody>
          ${filtrados
            .map((cli) => {
              const suspenso = cli.ativo === false || cli.status === "suspenso";
              const planoAtual = String(cli.plano || "starter").toLowerCase();
              const nomeSeguro = String(cli.nome || "Sem nome").replace(/"/g, "&quot;");

              return `
                <tr>
                  <td>
                    <strong>${nomeSeguro}</strong><br />
                    <small class="muted-text">UID: ${cli.id}</small>
                  </td>
                  <td>${cli.email || "-"}</td>
                  <td>
                    <select data-adm-plano="${cli.id}">
                      <option value="starter" ${planoAtual === "starter" ? "selected" : ""}>Starter (R$ 39,90)</option>
                      <option value="profissional" ${planoAtual === "profissional" ? "selected" : ""}>Profissional (R$ 59,90)</option>
                      <option value="empresarial" ${planoAtual === "empresarial" ? "selected" : ""}>Empresarial (R$ 89,90)</option>
                      <option value="premium" ${planoAtual === "premium" ? "selected" : ""}>Premium (R$ 129,90)</option>
                    </select>
                  </td>
                  <td>
                    <span style="padding:3px 8px; border-radius:999px; font-size:12px; font-weight:600; background:${
                      suspenso ? "#fee2e2; color:#991b1b" : "#dcfce7; color:#166534"
                    };">
                      ${suspenso ? "Suspenso" : "Ativo"}
                    </span>
                  </td>
                  <td style="display:flex; gap:6px; flex-wrap:wrap;">
                    <button
                      type="button"
                      class="btn btn-outline btn-sm"
                      data-adm-status="${cli.id}"
                      data-ativar="${suspenso ? "true" : "false"}"
                    >
                      ${suspenso ? "Liberar" : "Suspender"}
                    </button>
                    <button
                      type="button"
                      class="btn btn-outline btn-sm"
                      style="border-color:#fca5a5; color:#dc2626;"
                      data-adm-excluir="${cli.id}"
                      data-nome="${nomeSeguro}"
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

  _configurarEventos() {
    if (this._eventosProntos) return;
    this._eventosProntos = true;

    const inputBusca = document.getElementById("mt-adm-busca-cliente");
    if (inputBusca) {
      inputBusca.addEventListener("input", (e) => {
        this.filtroBusca = e.target.value || "";
        this.renderizarTabela();
      });
    }

    const btnAtualizar = document.getElementById("mt-adm-btn-atualizar");
    if (btnAtualizar) {
      btnAtualizar.addEventListener("click", () => this.carregarClientes());
    }

    const listaContainer = document.getElementById("mt-adm-lista-clientes");
    if (listaContainer) {
      listaContainer.addEventListener("change", async (e) => {
        const select = e.target.closest("[data-adm-plano]");
        if (!select) return;
        const empresaId = select.getAttribute("data-adm-plano");
        await this.alterarPlanoCliente(empresaId, select.value);
      });

      listaContainer.addEventListener("click", async (e) => {
        const btnStatus = e.target.closest("[data-adm-status]");
        if (btnStatus) {
          const empresaId = btnStatus.getAttribute("data-adm-status");
          const ativar = btnStatus.getAttribute("data-ativar") === "true";
          await this.alternarStatusCliente(empresaId, ativar);
          return;
        }

        const btnExcluir = e.target.closest("[data-adm-excluir]");
        if (btnExcluir) {
          const empresaId = btnExcluir.getAttribute("data-adm-excluir");
          const nomeEmpresa = btnExcluir.getAttribute("data-nome") || empresaId;
          await this.excluirCliente(empresaId, nomeEmpresa);
        }
      });
    }
  }
}
