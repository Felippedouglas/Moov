import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

const read = (rel) => readFileSync(new URL(rel, import.meta.url), "utf8");

test("biblioteca única de ícones Lucide para Music, TV e casca", () => {
  const sandbox = { window: {}, module: { exports: {} } };
  vm.runInNewContext(read("../app/shared/icons.js"), sandbox);
  const { icon, paths, names } = sandbox.module.exports;
  assert.ok(names.length >= 90);
  for (const name of ["play", "pause", "search", "tv", "film", "mail", "star"])
    assert.ok(paths[name], `ícone ${name} na biblioteca`);
  assert.match(icon("play", 20), /width="20"/);
  // Home nos dois estados: mesma silhueta — o preenchido usa o mesmo
  // contorno externo do "home" e a porta nas mesmas medidas (recorte).
  assert.ok(paths.home.includes('d="m3 9 9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"'));
  assert.ok(paths["home-filled"].includes("m3 9 9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"));
  assert.ok(paths["home-filled"].includes("M9 22V12h6v10z"));
  assert.ok(paths.home.includes('points="9 22 9 12 15 12 15 22"'));
  // Mensagens nos dois estados: mesmo envelope — o preenchido é
  // sólido sem traço (o traço fechava o recorte da aba em V e
  // virava um quadrado branco), corpo expandido até onde o traço
  // do contorno chega, aba como recorte evenodd.
  assert.ok(paths.mail.includes('width="20" height="16" x="2" y="4" rx="2"'));
  assert.ok(paths["mail-filled"].includes('stroke="none"'));
  assert.ok(paths["mail-filled"].includes('fill-rule="evenodd"'));
  assert.ok(paths["mail-filled"].includes("M4 3h16a3 3 0 0 1 3 3v12a3 3 0 0 1-3 3H4a3 3 0 0 1-3-3V6a3 3 0 0 1 3-3z"));
  assert.ok(paths["mail-filled"].includes("M1 6.2l11 6.9 11-6.9v2.4l-11 6.9L1 8.6z"));
  assert.ok(paths["messages-square"], "ícone de grupo na biblioteca");
  // Social no topo: nome "Social" e pessoas preenchidas
  // ("users-filled", sólido sem traço), não envelope nem "users".
  assert.ok(paths["users-filled"].includes('fill="currentColor"'));
  assert.ok(paths["users-filled"].includes('stroke="none"'));
  assert.ok(paths.headphones, "Ouvir junto usa headphones");
  const shell = read("../app/shared/shell.js");
  assert.match(shell, /btn\.title = "Social";/);
  assert.match(shell, /icon\("users-filled", 20\)/);
  assert.match(shell, /aria-label", "Abrir Social com amigos e grupos"/);
  // Nenhum outro conjunto de desenhos: quem usa, importa da biblioteca.
  assert.doesNotMatch(read("../app/tv.js"), /TV_ICON_PATHS/);
  assert.doesNotMatch(read("../app/shared/shell.js"), /const ICONS =/);
  assert.doesNotMatch(read("../app/icons.js"), /<path/);
  assert.match(read("../app/index.html"), /shared\/icons\.js/);
  assert.match(read("../app/sw.js"), /shared\/icons\.js/);
});
