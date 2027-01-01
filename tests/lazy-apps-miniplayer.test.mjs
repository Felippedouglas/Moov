import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

const read = p => readFileSync(new URL("../" + p, import.meta.url), "utf8");
const index = read("app/index.html");
const shellSrc = read("app/shared/shell.js");
const iconsSrc = read("app/shared/icons.js");
const app = read("app/app.js");
const gcss = read("app/shared/global.css");
const sw = read("app/sw.js");

test("index nao carrega Music nem TV direto, so a casca", () => {
  assert.doesNotMatch(index, /<script[^>]+src="app\.js"/);
  assert.doesNotMatch(index, /<script[^>]+src="tv\.js"/);
  assert.doesNotMatch(index, /tv-modules\.js/);
  assert.match(index, /<script src="shared\/icons\.js"><\/script>/);
  assert.ok(index.indexOf("shared/icons.js") < index.indexOf("shared/shell.js"),
    "icones antes da casca (MoovIcons)");
  assert.match(index, /<script src="shared\/shell\.js"><\/script>/);
  assert.match(sw, /"shared\/shell\.js"/);
});

/* DOM minimo para executar a casca de verdade: registra imports
   dinamicos e scripts classicos pedidos, sem baixar nada. */
function makeEl(tag = "div") {
  const el = {
    tagName: tag.toUpperCase(), dataset: {},
    style: { setProperty(k, v) { this[k] = v; }, removeProperty(k) { delete this[k]; },
      getPropertyValue(k) { return this[k] || ""; } },
    children: [],
    hidden: false, innerHTML: "", textContent: "", value: "",
    offsetWidth: 176, offsetHeight: 240, className: "", id: "", title: "",
    listeners: {}, _qs: {},
    classList: {
      _set: new Set(),
      add(c) { this._set.add(c); }, remove(c) { this._set.delete(c); },
      toggle(c, on) { on ? this._set.add(c) : this._set.delete(c); },
      contains(c) { return this._set.has(c); },
    },
    setAttribute(k, v) { this["attr_" + k] = v; },
    getAttribute(k) { return this["attr_" + k] ?? null; },
    removeAttribute(k) { delete this["attr_" + k]; },
    remove() { this.hidden = true; },
    addEventListener(type, fn) { (this.listeners[type] ||= []).push(fn); },
    appendChild(child) {
      this.children.push(child);
      if (child.tagName === "SCRIPT") queueMicrotask(() => child.onload?.());
      return child;
    },
    insertBefore(child) { this.children.push(child); return child; },
    querySelector(sel) {
      if (!this._qs[sel]) this._qs[sel] = makeEl();
      return this._qs[sel];
    },
    querySelectorAll(sel) {
      if (sel === "[data-mini]") {
        if (!this._mini) this._mini = ["prev", "play", "next"].map(m => {
          const b = makeEl("button"); b.dataset.mini = m; return b;
        });
        return this._mini;
      }
      if (sel === "[data-shell-opt]") return [];
      return [];
    },
    closest() { return null; },
    focus() {}, blur() {}, click() { this.fire("click", { currentTarget: this, target: this, stopPropagation() {} }); },
    fire(type, ev = {}) { (this.listeners[type] || []).forEach(fn => fn(ev)); },
    getBoundingClientRect() {
      return { left: parseFloat(this.style.left) || 0, top: parseFloat(this.style.top) || 0,
        right: (parseFloat(this.style.left) || 0) + 176, bottom: (parseFloat(this.style.top) || 0) + 240,
        width: 176, height: 240 };
    },
    setPointerCapture() {},
  };
  el.parentElement = { children: [], insertBefore(child) { this.children.push(child); } };
  return el;
}

function runShell(pathname, hash = "") {
  const imports = [], classic = [], toasts = [];
  const byId = {};
  for (const id of ["moov-tv-screen", "top-search", "top-search-input",
    "top-search-clear", "top-explore", "mobile-search", "top-user",
    "mobile-user", "menu", "menu-backdrop", "top-download", "mobile-download"])
    byId[id] = makeEl();
  byId["moov-tv-screen"].hidden = true;
  const switchBtns = ["tv", "music"].map(v => {
    const b = makeEl("button"); b.dataset.moov = v; return b;
  });
  const body = makeEl("body");
  const winListeners = {};
  const store = new Map();
  const sandbox = {
    console, URL, URLSearchParams, JSON, Promise, setTimeout, clearTimeout,
    setInterval: () => 0, clearInterval: () => {},
    queueMicrotask,
    CustomEvent: class { constructor(type, opts) { this.type = type; this.detail = opts?.detail; } },
    location: { pathname, hash, href: "http://localhost" + pathname + hash,
      search: "", protocol: "http:", origin: "http://localhost" },
    history: { state: null, replaceState() {}, pushState() {}, back() {}, forward() {} },
    localStorage: {
      getItem: k => store.get(k) ?? null,
      setItem: (k, v) => store.set(k, String(v)),
      removeItem: k => store.delete(k),
    },
    MoovUI: { toast: msg => toasts.push(String(msg)) },
    navigator: {},
    matchMedia: () => ({ matches: false }),
    innerWidth: 1280, innerHeight: 800,
    addEventListener(type, fn) { (winListeners[type] ||= []).push(fn); },
    dispatchEvent(ev) { (winListeners[ev.type] || []).forEach(fn => fn(ev)); return true; },
    __dynImport(spec) { imports.push(spec); return Promise.resolve({}); },
  };
  sandbox.window = sandbox;
  sandbox.document = {
    readyState: "complete", visibilityState: "visible", title: "",
    contains: () => false,
    currentScript: { src: "http://localhost/shared/shell.js" },
    body,
    activeElement: null,
    querySelector: () => null,
    querySelectorAll: sel => sel === "[data-moov]" ? switchBtns : [],
    getElementById: id => byId[id] || null,
    createElement: tag => {
      const el = makeEl(tag);
      if (tag === "script") Object.defineProperty(el, "src", {
        set(v) { classic.push(v); this._src = v; }, get() { return this._src; },
      });
      return el;
    },
    addEventListener() {},
  };
  vm.createContext(sandbox);
  // Mesma ordem do index: biblioteca de icones antes da casca.
  new vm.Script(iconsSrc).runInContext(sandbox);
  // import() dinamico vira registro: prova o que a casca pede.
  new vm.Script(shellSrc.replaceAll("import(", "__dynImport(")).runInContext(sandbox);
  const tick = () => new Promise(r => setTimeout(r, 0));
  return { sandbox, imports, classic, switchBtns, body, tick, toasts };
}

test("TV bloqueado: abrir /tv redireciona p/ Music com Em breve", async () => {
  const { sandbox, imports, classic, switchBtns, tick, toasts } = runShell("/tv");
  await tick(); await tick();
  assert.equal(sandbox.MoovShell.tvEnabled(), false);
  assert.equal(sandbox.MoovShell.current(), "music", "caiu no Music");
  assert.ok(toasts.includes("Moov TV em breve"), "aviso Em breve");
  assert.ok(imports.some(s => s.endsWith("/shared/backend.js")), "backend global");
  assert.ok(imports.some(s => s.endsWith("/app.js")), "Music carregou");
  assert.ok(!imports.some(s => s.includes("tv-modules")), "catalogo do TV nao carregou");
  assert.ok(!classic.some(s => s.endsWith("/tv.js")), "sem tv.js");
  assert.deepEqual({ ...sandbox.MoovShell.loaded() }, { music: true, tv: false });

  // Alternador para o TV: so o aviso, sem carregar nem trocar.
  const before = toasts.length;
  switchBtns[0].click(); await tick(); await tick();
  assert.ok(toasts.length > before && toasts.at(-1) === "Moov TV em breve");
  assert.equal(sandbox.MoovShell.current(), "music");
  assert.ok(!classic.some(s => s.endsWith("/tv.js")), "TV segue sem carregar");
  // Voltar ao Music nao recarrega.
  switchBtns[1].click(); await tick();
  assert.equal(imports.filter(s => s.endsWith("/app.js")).length, 1, "sem recarregar");
});

test("abrir no Music nao carrega o TV", async () => {
  const { sandbox, imports, classic, tick, toasts } = runShell("/music", "#/music");
  await tick(); await tick();
  assert.ok(imports.some(s => s.endsWith("/app.js")), "Music carregou");
  assert.ok(!imports.some(s => s.includes("tv-modules")), "sem modulos do TV");
  assert.ok(!classic.some(s => s.endsWith("/tv.js")), "sem tv.js");
  assert.deepEqual({ ...sandbox.MoovShell.loaded() }, { music: true, tv: false });
  assert.ok(!toasts.includes("Moov TV em breve"), "sem aviso abrindo no Music");
});

test("miniplayer: aparece fora do Music tocando, arrasta, fechar pausa, volta", async () => {
  const { sandbox, switchBtns, body, tick } = runShell("/music");
  await tick(); await tick();
  const calls = [];
  sandbox.MoovPlayer = {
    state: () => ({ track: { title: "Faixa", artist: "Artista", cover: "https://x/c.jpg" }, playing: true, loading: false }),
    toggle: () => calls.push("toggle"), next: () => calls.push("next"), prev: () => calls.push("prev"),
  };
  const state = playing => ({ detail: { track: { title: "Faixa", artist: "Artista", cover: "https://x/c.jpg" }, playing, loading: false } });
  sandbox.dispatchEvent(Object.assign(new sandbox.CustomEvent("moov-player-change"), state(true)));
  assert.ok(!body.children.some(el => el.id === "moov-miniplayer" && !el.hidden),
    "no Music nao mostra");

  // Catalogo bloqueado: a tela do TV acessivel e Sobre (aboutOnly,
  // pelo Perfil); e nela que o miniplayer aparece tocando.
  sandbox.MoovShell.show("tv", { aboutOnly: true }); await tick(); await tick();
  const mini = body.children.find(el => el.id === "moov-miniplayer");
  assert.ok(mini && !mini.hidden, "fora do Music com musica tocando mostra");
  assert.equal(mini.querySelector(".moov-mini-title").textContent, "Faixa");
  assert.equal(mini.querySelector(".moov-mini-cover").src, "https://x/c.jpg");

  for (const b of mini.querySelectorAll("[data-mini]")) b.click();
  assert.deepEqual(calls, ["prev", "toggle", "next"]);

  // Arrastar (mouse/toque via pointer events) move e guarda.
  mini.fire("pointerdown", { target: { closest: () => null }, clientX: 10, clientY: 10, pointerId: 1, preventDefault() {} });
  mini.fire("pointermove", { clientX: 210, clientY: 160, pointerId: 1 });
  mini.fire("pointerup", { pointerId: 1 });
  assert.equal(mini.style.left, "200px");
  assert.equal(mini.style.top, "150px");

  // Fechar pausa a musica (toggle) e some o cartao.
  mini.querySelector(".moov-mini-close").click();
  assert.equal(mini.hidden, true);
  assert.deepEqual(calls, ["prev", "toggle", "next", "toggle"], "fechar pausou");
  sandbox.dispatchEvent(Object.assign(new sandbox.CustomEvent("moov-player-change"), state(false)));
  assert.equal(mini.hidden, true, "fechado nao volta sozinho pausado");

  // Voltar ao Music some; sair de novo tocando, ele volta.
  sandbox.MoovShell.show("music"); await tick();
  assert.equal(mini.hidden, true);
  sandbox.dispatchEvent(Object.assign(new sandbox.CustomEvent("moov-player-change"), state(true)));
  sandbox.MoovShell.show("tv", { aboutOnly: true }); await tick();
  assert.equal(mini.hidden, false);

  // Pausar pelo miniplayer mantem o cartao para continuar.
  sandbox.dispatchEvent(Object.assign(new sandbox.CustomEvent("moov-player-change"), state(false)));
  assert.equal(mini.hidden, false);
  assert.equal(mini.querySelector('[data-mini="play"]').attr_aria_label ?? mini.querySelector('[data-mini="play"]')["attr_aria-label"], "Continuar");
});

test("player publica estado e comandos para a casca, sem duplicar", () => {
  assert.match(app, /window\.MoovPlayer = Object\.freeze/);
  assert.match(app, /moov-player-change/);
  assert.match(app, /publishPlayerState\(track, playing, loading\)/);
  assert.match(gcss, /#moov-miniplayer\{position:fixed;[^}]*z-index:95/);
  assert.match(gcss, /touch-action:none/);
});
