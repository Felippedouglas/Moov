/* UI global do Moov (Music e TV): toast unico. */
(function () {
  let timer;
  function toast(message) {
    let el = document.getElementById("toast");
    if (!el) {
      el = document.createElement("div");
      el.id = "toast"; el.setAttribute("role", "status"); el.setAttribute("aria-live", "polite");
      document.body.appendChild(el);
    }
    el.textContent = String(message ?? "");
    el.classList.add("is-show");
    clearTimeout(timer);
    timer = setTimeout(() => el.classList.remove("is-show"), 2600);
  }
  window.MoovUI = Object.freeze({ toast });
})();
/* Navegacao global do Moov: UMA pagina global por vez (Painel do
   administrador, Mensagens, Perfil). Abrir uma fecha a outra antes (que
   restaura titulo/foco da tela do app), entao voltar da pagina
   atual retorna a tela anterior do app, nunca a outra pagina.
   Menu da conta, login e toasts sao camadas acima (global.css). */
(function () {
  let current = null; /* { name, close } */
  function open(name, close) {
    if (current && current.name !== name) {
      const prev = current;
      current = null;
      prev.close();
    }
    current = { name, close };
  }
  function closed(name) {
    if (current && current.name === name) current = null;
  }
  /* Fecha a pagina global aberta (navegacao principal do app:
     home, secoes, biblioteca...). Devolve o nome fechado. */
  function close() {
    if (!current) return null;
    const prev = current;
    current = null;
    prev.close();
    return prev.name;
  }
  window.MoovGlobalPage = Object.freeze({
    open, closed, close, current: () => current?.name || null,
  });
})();
/* Camadas sobre página global (modal interno de Mensagens,
   menu da conta, modal do painel, o próprio painel): NÃO
   empilham entrada no histórico. Empilhar e fechar pela
   interface deixava uma entrada fantasma duplicada da página
   (o fechar só apagava a marca com replaceState): depois de
   algumas ações, fechar o modal grande consumia um fantasma
   por clique — 2, 3 cliques sem nada acontecer na tela.
   Agora a camada só marca a entrada atual; o voltar cai na
   tela anterior, o shell pergunta aqui antes de aplicar a
   rota, a camada do topo fecha e o histórico avança de volta
   para a mesma entrada (sem fantasma e sem perder o avançar).
   Fechar pela interface só apaga a marca. */
(function () {
  const backHooks = [];
  const returnHooks = [];
  window.MoovHistoryLayers = Object.freeze({
    /* Prioridade maior fecha primeiro (modal interno antes
       da página que o contém). */
    onBack(fn, priority = 0) {
      backHooks.push({ fn, priority });
      backHooks.sort((a, b) => b.priority - a.priority);
    },
    onReturn(fn) { returnHooks.push(fn); },
    /* Voltar: alguma camada aberta consumiu? (fecha só ela) */
    consumeBack() { return backHooks.some(h => { try { return h.fn(); } catch { return false; } }); },
    /* Avanço de retorno à entrada marcada: não é navegação. */
    consumeReturn() { return returnHooks.some(fn => { try { return fn(); } catch { return false; } }); },
    mark(patch) {
      try { history.replaceState({ ...(history.state || {}), ...patch }, "", location.href); } catch {}
    },
    unmark(key) {
      if (!history.state || !(key in history.state)) return;
      const state = { ...history.state }; delete state[key];
      try { history.replaceState(state, "", location.href); } catch {}
    },
  });
})();
/* Modal grande unico do Moov: contêiner reutilizável de
   Mensagens e do Painel do administrador, por cima de todo o
   app. Quem abre entrega o elemento de conteúdo e o pedido de
   fechar (X, clique fora e Esc chamam o mesmo onClose, que
   decide — ex.: Mensagens consome a entrada do histórico e
   não fecha com modal interno aberto). Fechar de verdade é
   unmount, chamado pelo fechamento de cada um. */
(function () {
  function mount(page, { label, onClose }) {
    const backdrop = document.createElement("div");
    backdrop.className = "moov-bigmodal-backdrop";
    const win = document.createElement("div");
    win.className = "moov-bigmodal-window";
    win.setAttribute("role", "dialog");
    win.setAttribute("aria-modal", "true");
    win.setAttribute("aria-label", label);
    const x = document.createElement("button");
    x.type = "button";
    x.className = "moov-bigmodal-x";
    x.setAttribute("aria-label", "Fechar");
    x.title = "Fechar";
    x.innerHTML = window.MoovIcons.icon("x", 20);
    x.addEventListener("click", () => onClose());
    win.append(page, x);
    backdrop.appendChild(win);
    backdrop.addEventListener("click", e => {
      if (e.target === backdrop) onClose();
    });
    backdrop.addEventListener("keydown", e => {
      if (e.key === "Escape" && !e.defaultPrevented) {
        e.preventDefault();
        onClose();
      }
    });
    document.body.appendChild(backdrop);
    return backdrop;
  }
  function unmount(page) {
    const backdrop = page?.closest?.(".moov-bigmodal-backdrop");
    if (backdrop) backdrop.remove();
    else page?.remove();
  }
  window.MoovBigModal = Object.freeze({ mount, unmount });
})();
/* Painel do administrador: dentro do modal grande, igual
   Mensagens: fora de TV e Music, por cima de todo o app, com
   X/clique fora/Esc/voltar retornando a tela anterior.
   Quem autoriza e o servidor; aqui so exibicao e chamadas.
   Estrutura em secoes: cada area e uma entrada em SECTIONS
   (id, rotulo e render); area nova entra como mais uma aba. */
(function () {
  const esc = s => String(s ?? "").replace(/[&<>"']/g, c =>
    ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const fmtDate = iso => {
    const d = new Date(iso);
    return Number.isNaN(d.getTime()) ? "" : d.toLocaleDateString("pt-BR");
  };
  const fmtDateTime = iso => {
    const d = new Date(iso);
    return Number.isNaN(d.getTime()) ? ""
      : d.toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" });
  };
  /* Duração do membro guardada no código de cadastro.
     Código antigo, sem duração registrada: 6 meses. */
  const MEMBER_DURATION_LABELS = {
    "30d": "30 dias", "90d": "90 dias", "6m": "6 meses",
    "1y": "1 ano", lifetime: "vitalícia",
  };
  const memberDurationLabel = value =>
    MEMBER_DURATION_LABELS[value] || "6 meses";

  /* Menu de 3 pontos dos cartões do painel: um pop-up só, preso
     ao body (nunca cortado pelo cartão nem pela rolagem da
     página), alinhado à direita do botão e virando para cima
     quando não cabe embaixo. Fecha clicando fora, com Esc,
     escolhendo uma opção, ao rolar a página ou redimensionar.
     Setas/Home/End navegam; o foco volta ao botão ao fechar.
     Com `days`, o pop-up traz o seletor de tempo de membro no
     topo e cada opção recebe o valor escolhido. */
  let adminMenu = null; /* { el, anchor, close } */
  function closeAdminMenu(refocus = false) {
    if (!adminMenu) return;
    const { el, anchor } = adminMenu;
    adminMenu = null;
    el.remove();
    anchor.setAttribute("aria-expanded", "false");
    if (refocus && document.contains(anchor)) anchor.focus({ preventScroll: true });
  }
  function openAdminMenu(anchor, items, { days = false } = {}) {
    if (adminMenu?.anchor === anchor) { closeAdminMenu(true); return; }
    closeAdminMenu();
    const el = document.createElement("div");
    el.className = "moov-admin-menu";
    el.setAttribute("role", "menu");
    el.innerHTML = `
      ${days ? `<label class="moov-admin-menu-days">Tempo de membro
        <select data-menu-days aria-label="Tempo de membro">
          <option value="7">7 dias</option>
          <option value="30" selected>30 dias</option>
          <option value="90">90 dias</option>
          <option value="365">365 dias</option>
        </select></label>` : ""}
      ${items.map((item, i) => `<button type="button" role="menuitem"
        class="moov-admin-menu-item${item.primary ? " is-primary" : ""}${item.danger ? " is-danger" : ""}"
        data-menu-item="${i}">${esc(item.label)}</button>`).join("")}`;
    document.body.appendChild(el);
    anchor.setAttribute("aria-expanded", "true");
    /* Posição: abaixo do botão, borda direita alinhada; sem
       espaço embaixo, abre acima. Nunca fora da tela. */
    const place = () => {
      const a = anchor.getBoundingClientRect();
      const w = el.offsetWidth, h = el.offsetHeight;
      const left = Math.max(8, Math.min(a.right - w, innerWidth - w - 8));
      let top = a.bottom + 6;
      if (top + h > innerHeight - 8) top = a.top - h - 6;
      el.style.left = `${left}px`;
      el.style.top = `${Math.max(8, top)}px`;
    };
    place();
    const daysValue = () =>
      Number(el.querySelector("[data-menu-days]")?.value) || 30;
    el.querySelectorAll("[data-menu-item]").forEach(btn =>
      btn.addEventListener("click", () => {
        const item = items[Number(btn.dataset.menuItem)];
        const value = daysValue();
        closeAdminMenu();
        item.onSelect?.(value);
      }));
    const focusables = () =>
      [...el.querySelectorAll("select,[role='menuitem']")];
    el.addEventListener("keydown", e => {
      if (e.key === "Escape") { e.stopPropagation(); closeAdminMenu(true); return; }
      if (e.key === "Tab") { closeAdminMenu(); return; }
      const list = focusables();
      const at = list.indexOf(document.activeElement);
      const next = e.key === "ArrowDown" ? list[(at + 1) % list.length]
        : e.key === "ArrowUp" ? list[(at - 1 + list.length) % list.length]
        : e.key === "Home" ? list[0]
        : e.key === "End" ? list[list.length - 1] : null;
      if (next) { e.preventDefault(); next.focus(); }
    });
    const onOutside = e => {
      if (!el.contains(e.target) && !anchor.contains(e.target)) closeAdminMenu();
    };
    const onScroll = e => { if (!el.contains(e.target)) closeAdminMenu(); };
    document.addEventListener("pointerdown", onOutside, true);
    document.addEventListener("scroll", onScroll, true);
    addEventListener("resize", closeAdminMenu);
    const baseRemove = el.remove.bind(el);
    el.remove = () => {
      document.removeEventListener("pointerdown", onOutside, true);
      document.removeEventListener("scroll", onScroll, true);
      removeEventListener("resize", closeAdminMenu);
      baseRemove();
    };
    adminMenu = { el, anchor };
    (el.querySelector("[role='menuitem']") || focusables()[0])?.focus();
  }
  const dotsButton = label => `<button type="button"
    class="moov-admin-icon-btn moov-admin-dots" data-admin-menu
    aria-haspopup="menu" aria-expanded="false"
    aria-label="${esc(label)}" title="${esc(label)}">${
    window.MoovIcons.icon("ellipsis-vertical", 20)}</button>`;

  /* Loading skeleton do painel, mesmo shimmer de Mensagens:
     linhas no formato dos cartões (avatar + duas linhas).
     Aparece ao abrir o painel e ao carregar cada aba, com um
     mínimo breve para não piscar quando a resposta é rápida. */
  const skelRow = `<div class="moov-admin-skel-row" aria-hidden="true">
      <span class="moov-admin-skel-line moov-admin-skel-avatar"></span>
      <span class="moov-admin-skel-main">
        <span class="moov-admin-skel-line moov-admin-skel-name"></span>
        <span class="moov-admin-skel-line moov-admin-skel-meta"></span>
      </span>
      <span class="moov-admin-skel-line moov-admin-skel-dots"></span>
    </div>`;
  const listSkeleton = (withCreate = false) => `
    <div class="moov-admin-skel" role="status" aria-label="Carregando">
      ${withCreate ? `<div class="moov-admin-skel-create" aria-hidden="true">
        <span class="moov-admin-skel-line moov-admin-skel-btn"></span></div>` : ""}
      <div class="moov-admin-skel-grid">${skelRow.repeat(6)}</div>
    </div>`;
  const panelSkeleton = () => `
    <div class="moov-admin-skel" role="status" aria-label="Carregando">
      <div class="moov-admin-skel-tabs" aria-hidden="true">
        <span class="moov-admin-skel-line moov-admin-skel-tab"></span>
        <span class="moov-admin-skel-line moov-admin-skel-tab"></span>
        <span class="moov-admin-skel-line moov-admin-skel-tab is-wide"></span>
      </div>
      <div class="moov-admin-skel-grid">${skelRow.repeat(6)}</div>
    </div>`;
  /* Mostra o skeleton e devolve a espera mínima restante, para
     o conteúdo não trocar num piscão quando vem do cache. */
  const showSkeleton = (el, html) => {
    const since = Date.now();
    el.innerHTML = html;
    return async () => {
      const wait = 300 - (Date.now() - since);
      if (wait > 0) await new Promise(r => setTimeout(r, wait));
    };
  };
  /* Estado vazio/erro centrado, igual ao de Mensagens. */
  const emptyState = (icon, title, text = "") => `
    <div class="moov-admin-empty">
      <span class="moov-admin-empty-icon" aria-hidden="true">${
        window.MoovIcons.icon(icon, 30)}</span>
      <h2>${esc(title)}</h2>
      ${text ? `<p>${esc(text)}</p>` : ""}
    </div>`;
  /* Avatar da conta: foto quando o servidor manda, senão a
     inicial no círculo vermelho, igual Mensagens. */
  const userAvatar = u => {
    const url = /^https:\/\//.test(String(u.avatarUrl || ""))
      ? String(u.avatarUrl) : "";
    return url
      ? `<span class="moov-admin-avatar"><img src="${esc(url)}" alt=""
          referrerpolicy="no-referrer" loading="lazy" decoding="async"></span>`
      : `<span class="moov-admin-avatar" aria-hidden="true">${
          esc((u.displayName || "?").trim().charAt(0).toUpperCase() || "?")}</span>`;
  };

  /* Contagens das abas (Conta/Membros/Códigos): vêm das listas
     que o painel já carrega, sem consulta de contagem separada.
     Conta = todas as contas; Membros = membro ativo (inclui
     vitalício; administrador não conta, acesso dele é outro);
     Códigos = todos os códigos do histórico. Quem desenha as
     abas registra o ouvinte; cada lista carregada avisa. */
  let adminCountsListener = null;
  const reportCounts = counts => adminCountsListener?.(counts);
  const userCounts = users => ({
    conta: users.length,
    membros: users.filter(u => !u.isAdmin
      && u.membershipState === "active").length,
  });
  /* Códigos carregados uma vez ao abrir o painel (para a
     contagem da aba) e reaproveitados ao entrar na aba; depois
     de criar/excluir/remover, a lista é buscada de novo. */
  let invitesCache = null; /* Promise<invites> | null */

  /* Seção: códigos de cadastro (criar, listar e excluir).
     Recebe a área de conteúdo e redesenha só ela. */
  async function renderSignupCodes(admin, section, notice = "", highlightId = null) {
    const settle = showSkeleton(section, listSkeleton(true));
    let invites;
    try {
      /* Reaproveita a carga da abertura só na primeira entrada
         (sem aviso); qualquer ação limpa o cache e relê. */
      if (!notice && !highlightId && invitesCache) {
        const cached = invitesCache;
        invitesCache = null; /* próxima entrada relê */
        invites = await cached;
      } else {
        invitesCache = null;
        invites = (await admin.listInvites())?.invites || [];
      }
      reportCounts({ codigos: invites.length });
    } catch (error) {
      invitesCache = null;
      if (error?.code === "reauth_required") { window.__moovAdminReauth?.(); return; }
      await settle();
      section.innerHTML = emptyState("circle-alert",
        "Não foi possível carregar os códigos.");
      return;
    }
    await settle();
    const inviteMenus = invites.map(inv => {
      const state = inv.revokedAt ? "Excluído"
        : inv.useCount >= inv.maxUses ? "Esgotado" : "Ativo";
      const uses = Array.isArray(inv.uses) ? inv.uses : null;
      const items = [];
      if (state === "Ativo") items.push({ label: "Excluir", danger: true,
        onSelect: async () => {
          try {
            await admin.revokeInvite(inv.id);
            await renderSignupCodes(admin, section, "Código excluído.");
          } catch (error) {
            if (error?.code === "reauth_required") { window.__moovAdminReauth?.(); return; }
            window.MoovUI.toast("Não foi possível excluir o código.");
          }
        } });
      if (state === "Excluído" && !(inv.useCount > 0) && !(uses?.length))
        items.push({ label: "Remover do histórico", danger: true,
          onSelect: async () => {
            const ok = await adminDialog({
              title: "Remover do histórico",
              text: "Remover este código excluído do histórico para sempre? Ele nunca foi usado. Isso não tem volta.",
              confirmLabel: "Remover de vez",
            });
            if (!ok) return;
            try {
              await admin.deleteInvite(inv.id);
              await renderSignupCodes(admin, section, "Código removido do histórico.");
            } catch (error) {
              if (error?.code === "reauth_required") { window.__moovAdminReauth?.(); return; }
              window.MoovUI.toast(error?.message || "Não foi possível remover o código.");
            }
          } });
      return items;
    });
    const rows = invites.map((inv, index) => {
      /* Sem validade: vale ate os usos acabarem ou ser excluido. */
      const state = inv.revokedAt ? "Excluído"
        : inv.useCount >= inv.maxUses ? "Esgotado" : "Ativo";
      const remaining = Math.max(0, (Number(inv.maxUses) || 0) - (Number(inv.useCount) || 0));
      /* Digitos so quando o servidor devolve (admin autenticado).
         Codigo antigo, sem digitos recuperaveis: dito com clareza. */
      const code = /^\d{4}$/.test(String(inv.code ?? "")) ? String(inv.code) : null;
      /* Quem usou: lista vinda do servidor (só admin). Servidor
         antigo, sem a lista: não afirmar nada. Uso sem registro
         (anterior ao registro) é dito com clareza. */
      const uses = Array.isArray(inv.uses) ? inv.uses : null;
      const usesHtml = uses === null ? ""
        : uses.length
          ? uses.map(u => `<span class="moov-admin-meta">Usado por ${esc(u.displayName || "Sem nome")}${
              u.email ? ` (${esc(u.email)})` : ""} · ${fmtDateTime(u.usedAt)}</span>`).join("")
            + (uses.length < inv.useCount
              ? `<span class="moov-admin-meta">Uso(s) anterior(es) sem registro de quem usou.</span>` : "")
          : inv.useCount > 0
            ? `<span class="moov-admin-meta">Usado antes do registro de quem usou.</span>`
            : `<span class="moov-admin-meta">Ainda não usado.</span>`;
      const stateClass = state === "Ativo" ? "is-active"
        : state === "Excluído" ? "is-danger" : "is-muted";
      return `<li class="moov-admin-row${highlightId && inv.id === highlightId ? " is-new" : ""}" data-invite-id="${esc(inv.id)}">
        <div class="moov-admin-row-main">
          <div class="moov-admin-row-title">
            <strong>${esc(inv.label || "Código de convite")}</strong>
            <span class="moov-admin-pill ${stateClass}">${state}</span>
          </div>
          ${code
            ? `<span class="moov-admin-invite-code">${esc(code)}</span>`
            : `<span class="moov-admin-invite-hidden">Código não exibível (criado antes)</span>`}
          <span class="moov-admin-meta">Restam ${remaining} de ${inv.maxUses} uso(s) · Membro: ${esc(memberDurationLabel(inv.memberDuration))} · Criado em ${fmtDate(inv.createdAt)}</span>
          ${usesHtml}
          ${state === "Excluído" && (inv.useCount > 0 || uses?.length)
            ? `<span class="moov-admin-meta">Fica no histórico porque já foi usado.</span>` : ""}
        </div>
        <div class="moov-admin-row-actions">
        ${code && state === "Ativo"
          ? `<button type="button" class="moov-admin-icon-btn" data-copy-code="${esc(code)}" aria-label="Copiar código" title="Copiar código">${window.MoovIcons.icon("copy", 18)}</button>` : ""}
        ${inviteMenus[index].length ? dotsButton("Opções do código") : ""}
        </div>
      </li>`;
    }).join("");
    section.innerHTML = `
      ${notice ? `<p class="moov-admin-notice" role="status">${esc(notice)}</p>` : ""}
      <div class="moov-admin-create-row">
        <button type="button" class="moov-admin-btn moov-admin-btn-primary" data-create-code>${
          window.MoovIcons.icon("plus", 18)}Criar código</button>
      </div>
      ${rows ? `<ul class="moov-admin-list">${rows}</ul>`
        : emptyState("ticket", "Nenhum código ainda",
            "Crie um código para convidar alguém.")}`;
    section.querySelector("[data-create-code]").addEventListener("click", async () => {
      const created = await createCodeDialog(admin);
      if (created) await renderSignupCodes(admin, section,
        `Código criado: ${created.code}`, created.id || null);
    });
    section.querySelectorAll("[data-copy-code]").forEach(btn =>
      btn.addEventListener("click", async () => {
        try {
          await navigator.clipboard.writeText(btn.dataset.copyCode);
          window.MoovUI.toast("Código copiado");
        } catch { window.MoovUI.toast("Não foi possível copiar o código."); }
      }));
    section.querySelectorAll("[data-admin-menu]").forEach(btn =>
      btn.addEventListener("click", () => {
        const row = btn.closest("[data-invite-id]");
        const index = [...section.querySelectorAll("[data-invite-id]")].indexOf(row);
        if (inviteMenus[index]?.length) openAdminMenu(btn, inviteMenus[index]);
      }));
    /* Código recém-criado: destaque que desvanece em alguns
       segundos e rolagem até ele se a lista for longa. */
    if (highlightId) {
      const row = section.querySelector(`[data-invite-id="${CSS.escape(highlightId)}"]`);
      if (row) {
        row.scrollIntoView({ block: "center",
          behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
        setTimeout(() => row.classList.remove("is-new"), 4200);
      }
    }
  }

  /* Modal de criar código: os campos só aparecem aqui, no padrão
     dos diálogos do painel. Resolve o código criado ou null. */
  function createCodeDialog(admin) {
    return new Promise(resolve => {
      const backdrop = document.createElement("div");
      backdrop.className = "moov-dialog-backdrop";
      backdrop.innerHTML = `<div class="moov-dialog-card moov-admin-dialog" role="dialog" aria-modal="true" aria-label="Criar código">
        <button type="button" class="moov-dialog-x" data-dialog-cancel aria-label="Fechar" title="Fechar">${window.MoovIcons.icon("x", 20)}</button>
        <h2>Criar código</h2>
        <form class="moov-admin-form" novalidate>
          <label>Rótulo (opcional)
            <input name="label" maxlength="60" placeholder="Para quem é o código"></label>
          <label>Código personalizado (4 dígitos, opcional)
            <input name="code" inputmode="numeric" pattern="[0-9]{4}" maxlength="4" autocomplete="off" placeholder="Vazio = aleatório"></label>
          <label class="moov-admin-field-half">Usos
            <input name="maxUses" type="number" min="1" max="100" value="1"></label>
          <label class="moov-admin-field-half">Tempo de membro
            <select name="memberDuration">
              <option value="30d">30 dias</option>
              <option value="90d">90 dias</option>
              <option value="6m" selected>6 meses</option>
              <option value="1y">1 ano</option>
              <option value="lifetime">Vitalícia</option>
            </select></label>
          <p class="moov-admin-error" role="alert" hidden></p>
          <div class="moov-dialog-actions">
            <button type="button" class="moov-dialog-btn" data-dialog-cancel>Cancelar</button>
            <button type="submit" class="moov-dialog-btn moov-dialog-btn-primary">Criar código</button>
          </div>
        </form>
      </div>`;
      document.body.appendChild(backdrop);
      const form = backdrop.querySelector("form");
      const codeInput = form.querySelector('[name="code"]');
      const errorBox = form.querySelector(".moov-admin-error");
      const showError = message => {
        errorBox.textContent = String(message || "").slice(0, 240);
        errorBox.hidden = !errorBox.textContent;
      };
      const done = value => { backdrop.remove(); resolve(value); };
      backdrop.querySelectorAll("[data-dialog-cancel]").forEach(btn =>
        btn.addEventListener("click", () => done(null)));
      backdrop.addEventListener("click", e => {
        if (e.target === backdrop) done(null);
      });
      backdrop.addEventListener("keydown", e => {
        if (e.key === "Escape") { e.stopPropagation(); done(null); }
      });
      codeInput.addEventListener("input", () => {
        codeInput.value = codeInput.value.replace(/\D/g, "").slice(0, 4);
      });
      form.addEventListener("submit", async e => {
        e.preventDefault();
        const fd = new FormData(form);
        const code = String(fd.get("code") || "").replace(/\D/g, "");
        showError("");
        if (code && code.length !== 4) {
          showError("O código personalizado precisa ter exatamente 4 dígitos, ou deixe vazio para gerar um aleatório.");
          codeInput.focus();
          return;
        }
        const uses = Number(fd.get("maxUses"));
        if (!Number.isInteger(uses) || uses < 1 || uses > 100) {
          showError("Os usos precisam ser um número de 1 a 100.");
          form.querySelector('[name="maxUses"]').focus();
          return;
        }
        const submitBtn = form.querySelector('[type="submit"]');
        submitBtn.disabled = true;
        try {
          const created = await admin.createInvite({
            label: String(fd.get("label") || "").trim() || null,
            maxUses: uses,
            memberDuration: String(fd.get("memberDuration") || "6m"),
            ...(code ? { code } : {}),
          });
          done(created);
        } catch (error) {
          if (error?.code === "reauth_required") {
            done(null); window.__moovAdminReauth?.(); return;
          }
          showError(error?.message
            || "Não foi possível criar o código. Confira se ele já não existe e tente outro.");
          submitBtn.disabled = false;
        }
      });
      form.querySelector('[name="label"]').focus();
    });
  }

  /* Diálogo de confirmação do painel (ações irreversíveis e
     renomear). Resolve true/false ou o texto digitado. */
  function adminDialog({ title, text, confirmLabel, input = null }) {
    return new Promise(resolve => {
      const backdrop = document.createElement("div");
      backdrop.className = "moov-dialog-backdrop";
      backdrop.innerHTML = `<div class="moov-dialog-card moov-admin-dialog" role="dialog" aria-modal="true" aria-label="${esc(title)}">
        <h2>${esc(title)}</h2>
        <p>${esc(text)}</p>
        ${input ? `<label>${esc(input.label)}
          <input type="text" maxlength="${input.maxlength || 60}" value="${esc(input.value || "")}"></label>` : ""}
        <div class="moov-dialog-actions">
          <button type="button" class="moov-dialog-btn" data-dialog-cancel>Cancelar</button>
          <button type="button" class="moov-dialog-btn moov-dialog-btn-primary" data-dialog-confirm>${esc(confirmLabel)}</button>
        </div>
      </div>`;
      document.body.appendChild(backdrop);
      const field = backdrop.querySelector("input");
      const done = value => { backdrop.remove(); resolve(value); };
      backdrop.querySelector("[data-dialog-cancel]").addEventListener("click",
        () => done(input ? null : false));
      backdrop.querySelector("[data-dialog-confirm]").addEventListener("click",
        () => done(input ? field.value.trim() : true));
      backdrop.addEventListener("click", e => {
        if (e.target === backdrop) done(input ? null : false);
      });
      backdrop.addEventListener("keydown", e => {
        if (e.key === "Escape") { e.stopPropagation(); done(input ? null : false); }
        if (e.key === "Enter" && input) done(field.value.trim());
      });
      (field || backdrop.querySelector("[data-dialog-confirm]")).focus();
      field?.select();
    });
  }

  /* Seções Conta e Membros, da mesma consulta (o servidor junta
     conta, membro, pedido pendente e código usado; e-mail já vem
     censurado de lá). Conta: todas as contas, renomear/excluir.
     Membros: quem não é administrador (pedidos primeiro), com as
     ações de tempo/bloquear/remover/aprovar — assim dá para
     ativar quem ainda não é membro, sem duplicar ação nas abas. */
  async function renderUsers(admin, section, notice = "", mode = "conta") {
    const isMembers = mode === "membros";
    const settle = showSkeleton(section, listSkeleton());
    let users;
    try {
      users = (await admin.listUsers())?.users || [];
      reportCounts(userCounts(users));
    } catch (error) {
      if (error?.code === "reauth_required") { window.__moovAdminReauth?.(); return; }
      await settle();
      section.innerHTML = emptyState("circle-alert",
        "Não foi possível carregar as contas.");
      return;
    }
    await settle();
    const stateText = u => {
      if (u.isAdmin) return "Administrador · acesso sempre liberado";
      if (u.membershipState === "active" && u.lifetime)
        return "Membro vitalício";
      if (u.membershipState === "active")
        return `Membro ativo até ${fmtDate(u.expiresAt)}`;
      if (u.membershipState === "blocked")
        return u.lifetime ? "Membro vitalício bloqueado" : "Membro bloqueado";
      if (u.membershipState === "expired")
        return `Membro vencido${u.expiresAt ? ` em ${fmtDate(u.expiresAt)}` : ""}`;
      return "Sem membro ativo";
    };
    const run = async (fn, okText) => {
      try {
        await fn();
        await renderUsers(admin, section, okText, mode);
      } catch (error) {
        if (error?.code === "reauth_required") { window.__moovAdminReauth?.(); return; }
        window.MoovUI.toast(error?.message || "Não foi possível concluir.");
      }
    };
    const renameItem = u => ({ label: "Renomear", onSelect: async () => {
      const name = await adminDialog({
        title: "Alterar nome",
        text: "Este é o nome que as outras pessoas veem no Moov.",
        confirmLabel: "Salvar nome",
        input: { label: "Nome de exibição", value: u.displayName || "", maxlength: 60 },
      });
      if (!name) return;
      await run(() => admin.renameUser(u.userId, name), "Nome alterado.");
    } });
    /* Opções de cada conta no menu de 3 pontos. O tempo de
       membro é escolhido no topo do próprio pop-up e chega em
       cada opção como `days`. */
    const visible = isMembers
      ? users.filter(u => !u.isAdmin).sort((a, b) =>
          Number(Boolean(b.requestId)) - Number(Boolean(a.requestId)))
      : users;
    const userMenus = visible.map(u => {
      if (!isMembers) {
        const items = [renameItem(u)];
        if (!u.isAdmin) items.push({ label: "Excluir conta", danger: true,
          onSelect: async () => {
            const ok = await adminDialog({
              title: "Excluir conta",
              text: `Excluir a conta de ${u.displayName || "esta conta"} para sempre? A pessoa perde o acesso e os dados da conta são apagados. Isso não tem volta.`,
              confirmLabel: "Excluir conta",
            });
            if (!ok) return;
            await run(() => admin.deleteUser(u.userId), "Conta excluída.");
          } });
        return items;
      }
      const items = [];
      if (u.requestId) {
        items.push({ label: "Aprovar pedido", primary: true,
          onSelect: days => run(
            () => admin.decideMembership({ requestId: u.requestId, approve: true, days }),
            "Pedido aprovado e membro ativado.") });
        items.push({ label: "Recusar", onSelect: () => run(
          () => admin.decideMembership({ requestId: u.requestId, approve: false }),
          "Pedido recusado.") });
      } else {
        items.push({ label: u.membershipState === "active" ? "Estender" : "Ativar membro",
          onSelect: days => run(
            () => admin.setMembership({ userId: u.userId, days }),
            "Membro ativado.") });
      }
      if (u.membershipState === "blocked")
        items.push({ label: "Desbloquear", onSelect: days => run(
          () => admin.setMembership({ userId: u.userId, days }),
          "Membro desbloqueado e ativado.") });
      else
        items.push({ label: "Bloquear", onSelect: () => run(
          () => admin.setMembership({ userId: u.userId, blocked: true }),
          "Membro bloqueado.") });
      if (u.membershipState === "active" || u.membershipState === "blocked")
        items.push({ label: "Remover membro", onSelect: () => run(
          () => admin.setMembership({ userId: u.userId, deactivate: true }),
          "Membro removido.") });
      return items;
    });
    const stateClass = u => u.isAdmin ? "is-admin"
      : u.membershipState === "active" ? "is-active"
      : u.membershipState === "blocked" ? "is-danger" : "is-muted";
    const rows = visible.map(u => {
      const invite = u.inviteUsedAt
        ? `<span class="moov-admin-meta">Código ${u.inviteCode ? esc(u.inviteCode) : "não exibível"}${u.inviteLabel ? ` (${esc(u.inviteLabel)})` : ""} · usado em ${fmtDateTime(u.inviteUsedAt)}</span>`
        : `<span class="moov-admin-meta">Sem código de cadastro associado.</span>`;
      const request = u.requestId
        ? `<span class="moov-admin-meta moov-admin-request">Pedido de renovação aguardando · ${fmtDateTime(u.requestCreatedAt)}</span>` : "";
      return `<li class="moov-admin-row" data-user-id="${esc(u.userId)}">
        ${userAvatar(u)}
        <div class="moov-admin-row-main">
          <div class="moov-admin-row-title">
            <strong>${esc(u.displayName || "Sem nome")}</strong>
            <span class="moov-admin-pill ${stateClass(u)}">${esc(stateText(u))}</span>
          </div>
          <span class="moov-admin-meta">${esc(u.email || "")} · conta criada em ${fmtDate(u.createdAt)}</span>
          ${isMembers ? request : invite}
        </div>
        <div class="moov-admin-row-actions">${dotsButton(isMembers ? "Opções do membro" : "Opções da conta")}</div>
      </li>`;
    }).join("");
    section.innerHTML = `
      ${notice ? `<p class="moov-admin-notice" role="status">${esc(notice)}</p>` : ""}
      ${rows ? `<ul class="moov-admin-list">${rows}</ul>`
        : isMembers ? emptyState("crown", "Nenhum membro ainda")
        : emptyState("users", "Nenhuma conta ainda")}`;
    section.querySelectorAll("[data-admin-menu]").forEach(btn =>
      btn.addEventListener("click", () => {
        const row = btn.closest("[data-user-id]");
        const index = [...section.querySelectorAll("[data-user-id]")].indexOf(row);
        const user = visible[index];
        if (user) openAdminMenu(btn, userMenus[index], { days: isMembers });
      }));
  }

  const SECTIONS = [
    { id: "conta", label: "Conta", icon: "user",
      render: (admin, section) => renderUsers(admin, section, "", "conta") },
    { id: "membros", label: "Membros", icon: "crown",
      render: (admin, section) => renderUsers(admin, section, "", "membros") },
    { id: "codigos", label: "Códigos de cadastro", icon: "ticket",
      render: renderSignupCodes },
  ];

  let adminReturnFocus = null;
  let adminPrevTitle = "";
  /* Confirmação de senha do painel: vale pela sessão do app.
     Fica só nesta variável em memória (nada em disco): sair e
     voltar ao painel não pede de novo; fechar e reabrir o app
     pede. Sair da conta ou trocar de conta apaga na hora (e o
     sair da conta também limpa no servidor, no backend). O
     servidor tem teto próprio de 12 horas. */
  let adminConfirmed = null; /* { userId, untilMs } */
  const currentUserId = () =>
    window.MOOV_BACKEND?.session?.()?.userId || null;
  window.addEventListener("moov-session-changed", () => {
    if (adminConfirmed && adminConfirmed.userId !== currentUserId())
      adminConfirmed = null;
  });
  let adminReturnPending = false;
  function closeAdminPanel() {
    const page = document.getElementById("moov-admin-panel");
    if (!page) return;
    closeAdminMenu();
    /* Fecha de uma vez (X/fora/Esc): só apaga a marca da
       entrada atual, sem entrada fantasma para consumir. */
    window.MoovHistoryLayers?.unmark("adminPanel");
    /* Sair do painel NÃO encerra a confirmação: ela vale
       enquanto o app estiver aberto. */
    window.__moovAdminReauth = null;
    adminCountsListener = null;
    invitesCache = null;
    window.MoovGlobalPage.closed("admin");
    window.MoovBigModal.unmount(page);
    if (adminPrevTitle) document.title = adminPrevTitle;
    adminPrevTitle = "";
    const back = adminReturnFocus;
    adminReturnFocus = null;
    if (back && document.contains(back)) back.focus({ preventScroll: true });
  }
  window.MoovHistoryLayers?.onBack(() => {
    if (!document.getElementById("moov-admin-panel")) return false;
    closeAdminPanel();
    adminReturnPending = true;
    history.forward();
    return true;
  });
  window.MoovHistoryLayers?.onReturn(() => {
    if (!adminReturnPending) return false;
    adminReturnPending = false;
    window.MoovHistoryLayers.unmark("adminPanel");
    return true;
  });
  async function openAdminPanel() {
    if (document.getElementById("moov-admin-panel")) return;
    /* Substitui outra pagina global aberta (ex.: Mensagens). */
    window.MoovGlobalPage.open("admin", closeAdminPanel);
    const admin = window.MOOV_BACKEND?.admin;
    adminReturnFocus = document.activeElement;
    adminPrevTitle = document.title;
    const page = document.createElement("div");
    page.id = "moov-admin-panel";
    page.className = "moov-admin-page";
    page.setAttribute("role", "region");
    page.setAttribute("aria-label", "Painel do administrador");
    /* Sem botão voltar ao lado do título, igual Mensagens:
       fecha pelo X, clique fora, Esc e voltar do mouse. */
    page.innerHTML = `<div class="moov-admin-page-inner">
      <header class="moov-admin-head">
        <h1>Painel do administrador</h1>
      </header>
      <main id="moov-admin-body">${panelSkeleton()}</main>
    </div>`;
    window.MoovBigModal.mount(page, {
      label: "Painel do administrador", onClose: closeAdminPanel,
    });
    /* Sem entrada nova no histórico: só marca a atual. Voltar
       fecha só o painel e retorna à mesma entrada. */
    window.MoovHistoryLayers?.mark({ adminPanel: true });
    document.title = "Painel do administrador - Moov";
    const body = page.querySelector("#moov-admin-body");
    const message = text => {
      body.innerHTML = emptyState("circle-alert", text);
    };
    if (!admin) { message("Painel ainda não ativo nesta versão."); return; }
    try {
      const me = await admin.me();
      if (!me?.isAdmin) throw new Error("forbidden");
    } catch { message("Sem acesso a esta área."); return; }
    if (!document.contains(page)) return;

    /* O painel pede a senha uma vez por sessão do app: a
       conferência é no servidor, a confirmação fica só em
       memória e sair/voltar ao painel não pede de novo. Fechar
       e reabrir o app (ou sair da conta) pede outra vez. */
    const showTabs = () => { void buildTabs(); };
    const showReauth = () => {
      adminConfirmed = null;
      body.innerHTML = `
        <div class="moov-admin-reauth-wrap">
          <form id="moov-admin-reauth" class="moov-admin-reauth" novalidate>
            <span class="moov-admin-reauth-icon" aria-hidden="true">${
              window.MoovIcons.icon("lock", 30)}</span>
            <h2>Confirme sua senha</h2>
            <p class="moov-admin-note">Para abrir o painel do administrador.</p>
            <label>Senha da sua conta
              <input name="password" type="password" autocomplete="current-password" required></label>
            <p class="moov-admin-error" role="alert" hidden></p>
            <button type="submit" class="moov-admin-btn moov-admin-btn-primary">Confirmar</button>
          </form>
        </div>`;
      const form = body.querySelector("#moov-admin-reauth");
      const errorBox = form.querySelector(".moov-admin-error");
      form.querySelector("input").focus();
      form.addEventListener("submit", async e => {
        e.preventDefault();
        const password = String(new FormData(form).get("password") || "");
        const btn = form.querySelector('[type="submit"]');
        btn.disabled = true;
        errorBox.hidden = true;
        try {
          const r = await admin.reauth(password);
          adminConfirmed = { userId: currentUserId(),
            untilMs: Date.parse(r?.verifiedUntil) || Date.now() };
          if (document.contains(page)) showTabs();
        } catch (error) {
          btn.disabled = false;
          errorBox.textContent = error?.message || "Senha incorreta.";
          errorBox.hidden = false;
        }
      });
    };
    window.__moovAdminReauth = showReauth;
    if (adminConfirmed && adminConfirmed.userId === currentUserId()
        && adminConfirmed.untilMs > Date.now()) showTabs();
    else showReauth();
    return;

    async function buildTabs() {
    body.innerHTML = `
      <nav class="moov-admin-tabs" role="tablist" aria-label="Seções do painel">
        ${SECTIONS.map((sec, i) => `<button type="button" role="tab"
          id="moov-admin-tab-${sec.id}" data-section="${sec.id}"
          aria-selected="${i === 0}" aria-controls="moov-admin-section"
          aria-label="${esc(sec.label)}"
          tabindex="${i === 0 ? 0 : -1}"><span class="moov-admin-tab-icon"
            aria-hidden="true">${window.MoovIcons.icon(sec.icon, 17)}</span><span
            class="moov-admin-tab-label">${esc(sec.label)}</span><span
            class="moov-admin-tab-count" data-tab-count aria-hidden="true"></span></button>`).join("")}
      </nav>
      <section id="moov-admin-section" role="tabpanel"
        aria-labelledby="moov-admin-tab-${SECTIONS[0].id}"></section>`;
    const tabs = [...body.querySelectorAll("[data-section]")];
    /* Contagem à direita de cada aba, atualizada pelas listas
       já carregadas (sem leitura extra de contagem). */
    adminCountsListener = counts => {
      for (const [id, total] of Object.entries(counts)) {
        const tab = tabs.find(item => item.dataset.section === id);
        const sec = SECTIONS.find(item => item.id === id);
        if (!tab || !sec || !Number.isFinite(total)) continue;
        tab.querySelector("[data-tab-count]").textContent = String(total);
        tab.setAttribute("aria-label", `${sec.label}: ${total}`);
      }
    };
    /* Uma carga dos códigos ao abrir, só para a contagem; a aba
       reaproveita a mesma lista ao ser aberta. */
    invitesCache = admin.listInvites()
      .then(r => r?.invites || [])
      .then(invites => {
        reportCounts({ codigos: invites.length });
        return invites;
      })
      .catch(error => { invitesCache = null; throw error; });
    invitesCache.catch(() => {}); /* erro aparece ao abrir a aba */
    const sectionEl = body.querySelector("#moov-admin-section");
    const activate = async (tab, focus = false) => {
      const sec = SECTIONS.find(item => item.id === tab.dataset.section);
      if (!sec) return;
      tabs.forEach(item => {
        const active = item === tab;
        item.setAttribute("aria-selected", String(active));
        item.tabIndex = active ? 0 : -1;
      });
      closeAdminMenu();
      sectionEl.setAttribute("aria-labelledby", tab.id);
      if (focus) tab.focus();
      await sec.render(admin, sectionEl);
    };
    tabs.forEach((tab, i) => {
      tab.addEventListener("click", () => activate(tab));
      tab.addEventListener("keydown", e => {
        const next = e.key === "ArrowRight" ? tabs[(i + 1) % tabs.length]
          : e.key === "ArrowLeft" ? tabs[(i - 1 + tabs.length) % tabs.length]
          : null;
        if (next) { e.preventDefault(); activate(next, true); }
      });
    });
    await activate(tabs[0]);
    }
  }
  window.MoovUI = Object.freeze({ ...window.MoovUI, openAdminPanel, closeAdminPanel });
})();
