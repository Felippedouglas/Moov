import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const tv = readFileSync(new URL("../app/tv.js", import.meta.url), "utf8");

// Extrai do código real o caminho de leitura de Canais/Eventos
// (safeUrl + sanitizadores) para exercitar com fixture no formato
// da API pública: envelope { success, data, total }, campos de
// reprodução presentes na origem e EPG embutido no canal.
function loadSanitizer() {
  const safeUrl = tv.match(/const safeUrl = .*$/m)[0];
  const start = tv.indexOf("const rdcNorm");
  const end = tv.indexOf("const rdcClock");
  assert.ok(start > 0 && end > start);
  const factory = new Function(
    `${safeUrl}\n${tv.slice(start, end)}\nreturn { rdcSanitize, rdcCategories };`,
  );
  return factory();
}

const now = Math.floor(Date.now() / 1000);
const channelsPayload = {
  success: true,
  total: 2,
  data: [
    {
      id: "canal-exemplo",
      name: "Canal Exemplo",
      description: "Descrição de exemplo.",
      logo_url: "https://exemplo.invalid/logo.png",
      category: "Entretenimento",
      embeds: [{ provider: "Exemplo", quality: "HD", embed_url: "https://exemplo.invalid/assistir" }],
      epg: {
        current: {
          title: "Programa Atual", description: "Agora.",
          start_time: now - 600, end_time: now + 1800,
          formatted_time: "agora", image: "https://exemplo.invalid/atual.jpg",
        },
        next: {
          title: "Programa Seguinte", description: "Depois.",
          start_time: now + 1800, end_time: now + 3600,
          formatted_time: "depois", image: null,
        },
      },
    },
    {
      id: "canal-noticias",
      name: "Canal Notícias Exemplo",
      description: null,
      logo_url: null,
      category: "Notícias",
      embeds: [],
      epg: { current: null, next: null },
    },
  ],
};
const sportsPayload = {
  success: true,
  total: 1,
  data: [
    {
      id: "time-a-x-time-b",
      title: "Time A x Time B",
      description: null,
      poster: "https://exemplo.invalid/poster.jpg",
      category: "Futebol",
      competition: "Liga Exemplo",
      start_time: "2026-12-29 20:00:00",
      start_timestamp: now + 3600,
      status: "upcoming",
      popular: true,
      embeds: [{ provider: "Exemplo", quality: "HD", embed_url: "https://exemplo.invalid/jogo" }],
    },
  ],
};

test("Canais/Eventos: payload no formato real atravessa a sanitização", () => {
  const { rdcSanitize, rdcCategories } = loadSanitizer();

  const channels = rdcSanitize("/channels", channelsPayload.data);
  assert.equal(channels.length, 2);
  assert.equal(channels[0].name, "Canal Exemplo");
  assert.equal(channels[0].category, "Entretenimento");
  assert.equal(channels[0].current.title, "Programa Atual");
  assert.equal(channels[0].next.title, "Programa Seguinte");
  assert.ok(channels[0].schedule.length >= 2);
  assert.equal(channels[1].current, null);
  // Nada de reprodução atravessa: só metadados sanitizados.
  assert.doesNotMatch(JSON.stringify(channels), /embed|assistir/);

  const events = rdcSanitize("/sports", sportsPayload.data);
  assert.equal(events.length, 1);
  assert.equal(events[0].title, "Time A x Time B");
  assert.equal(events[0].status, "upcoming");
  assert.equal(events[0].competition, "Liga Exemplo");
  assert.doesNotMatch(JSON.stringify(events), /embed/);

  const categories = rdcSanitize("/channels/categories", [
    { id: 7, name: "Canais Abertos" },
    { id: 3, name: "Entretenimento" },
  ]);
  assert.deepEqual(categories, ["Canais Abertos", "Entretenimento"]);
  assert.deepEqual(rdcCategories([], channels), ["Entretenimento", "Notícias"]);
});

test("Canais/Eventos: esqueleto do go() pinta e marca a rota atual", () => {
  // Regressão: a guarda antiga bloqueava o render do esqueleto
  // (route === activeGoRoute e currentRoute ainda era a rota
  // anterior), currentRoute nunca virava channels/events e o
  // loader desistia em silêncio ao voltar da rede — a tela ficava
  // na página anterior mesmo com a API saudável.
  assert.doesNotMatch(
    tv,
    /if \(activeGoRoute && route === activeGoRoute && currentRoute !== route\) return;/,
  );
  // Pagina global aberta (Mensagens/Perfil) pinta sempre; o
  // esqueleto do go() (route === activeGoRoute) tambem pinta.
  assert.match(
    tv,
    /if \(globalRoute && route\.name !== globalRoute\) return;/,
  );
  assert.match(
    tv,
    /if \(route\.name !== globalRoute &&\s*activeGoRoute && route !== activeGoRoute && route\.name !== activeGoRoute\.name\) return;/,
  );
  // O go() continua pintando o esqueleto com a própria rota e as
  // páginas ao vivo conferem a rota ao voltar da rede.
  assert.match(tv, /activeGoRoute = route;\n  render\(route\.name === "detail" \? detailSkeleton\(\) : skeleton\(\), route, push\);/);
  assert.match(tv, /if \(seq !== rdcPageSeq \|\| currentRoute\.name !== "channels"\) return;/);
  assert.match(tv, /if \(seq !== rdcPageSeq \|\| currentRoute\.name !== "events"\) return;/);
  // Sem embeds/player/link de assistir no caminho ao vivo.
  const live = tv.slice(tv.indexOf("const RDC_API"), tv.indexOf("async function agendaPage"));
  assert.doesNotMatch(live, /<iframe|embed_url|player_url|data-rdc-play/i);
});
