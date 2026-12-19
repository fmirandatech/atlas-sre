// Primeiro acesso: conectar o agente (e ir conversar com o Imediato) ou criar um pacote direto.
const $ = (s) => document.querySelector(s);
// Frases com termo de tema: vêm do bloco de vocabulário que o servidor põe na página (src/entrada/vocabulario.ts).
const VOCABULARIO = JSON.parse(document.getElementById("vocabulario")?.textContent || "{}");
const vt = (chave) => VOCABULARIO[chave] ?? chave;
// Tom da mensagem: erro (vermelho), "ok" (verde) ou neutro.
const msg = (t, erro) => { const m = $("#msg"); m.textContent = t || ""; m.className = erro === true ? "erro" : erro === "ok" ? "ok" : "info"; };
async function pedir(rota, dados) {
  const r = await fetch(rota, dados === undefined ? undefined : { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(dados) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.erro || `erro ${r.status}`);
  return j;
}

let agente = null;
async function estado() {
  const a = agente = await pedir("/entrada/agente");
  const e = $("#claude-estado");
  if (a.pronto) e.textContent = "Conectado e testado.";
  else if (a.claude.login) e.textContent = "Encontrei o login do Claude Code nesta máquina.";
  else if (a.claude.chave) e.textContent = "Encontrei uma chave da API configurada.";
  else { e.textContent = "Não encontrei login nem chave nesta máquina."; $("#sem-login").open = true; }
  if (a.boas_vindas) msg(vt("entrada.boas-vindas.msg.esperando"), "ok");
}

// O papel vem antes da Ponte: sem ele, conectar não sai da tela; o destino espera a escolha.
let funcaoEscolhida = null, destinoPendente = null;
function seguir(destino) {
  if (funcaoEscolhida) { setTimeout(() => location.assign(destino), 900); return; }
  destinoPendente = destino;
  msg(agente?.pronto ? "Conectado. Falta só escolher o seu papel, no topo da página." : "Falta só escolher o seu papel, no topo da página.", agente?.pronto ? "ok" : undefined);
  $("#msg-papel").textContent = vt("entrada.boas-vindas.msg.falta-papel");
  const s = $("#papeis").closest("section") ?? $("#papeis");
  s.classList.add("pedir-atencao"); s.scrollIntoView({ behavior: "smooth", block: "center" });
}

async function testar() {
  msg("Testando a conexão com a IA… (alguns segundos)");
  $("#testar").disabled = true;
  try {
    const t = await pedir("/entrada/agente/testar", {});
    if (!t.ok) { msg(t.mensagem, true); return; }
    agente = { ...(agente ?? {}), pronto: true, boas_vindas: t.destino };
    msg(vt("entrada.boas-vindas.msg.conectado"), "ok");
    seguir(t.destino || "/atlas/");
  } catch (e) { msg(e.message, true); } finally { $("#testar").disabled = false; }
}

$("#testar").addEventListener("click", testar);
$("#form-chave").addEventListener("submit", async (ev) => {
  ev.preventDefault();
  try { await pedir("/entrada/agente/chave", { chave: new FormData(ev.target).get("chave") }); ev.target.reset(); await testar(); }
  catch (e) { msg(e.message, true); }
});
// Sair a qualquer momento: com o agente conectado, vai para a conversa (ou a Ponte); sem ele, conta como "pular".
async function sair(ev) {
  ev.preventDefault();
  try {
    if (agente?.pronto || agente?.estado?.pulado) return seguir(agente.boas_vindas || "/atlas/");
    const r = await pedir("/entrada/agente/pular", {}); seguir(r.destino || "/atlas/");
  } catch (e) { msg(e.message, true); }
}
for (const b of document.querySelectorAll("[data-sair]")) b.addEventListener("click", sair);
$("#pular").addEventListener("click", async (ev) => { ev.preventDefault(); const r = await pedir("/entrada/agente/pular", {}); seguir(r.destino || "/atlas/"); });

async function criar(pasta) {
  const m = $("#msg-pacote");
  m.className = ""; m.textContent = "Criando o pacote…";
  try {
    const r = await pedir("/entrada/pacotes", { pasta });
    for (let i = 0; i < 90; i++) {
      await new Promise((ok) => setTimeout(ok, 2000));
      const e = (await pedir(`/entrada/pacotes/${r.pacote.id}/estado`)).estado;
      if (e?.ok === false) { m.className = "erro"; m.textContent = `A ativação parou em "${e.passo}": ${e.erro ?? ""}`; return; }
      if (e?.passo === "no ar") { m.textContent = `Pacote ${r.pacote.nome} no ar. Abrindo…`; setTimeout(() => location.assign(r.destino), 700); return; }
      m.textContent = `Ativando ${r.pacote.nome}: ${e?.passo ?? "começando"}…`;
    }
    m.textContent = "A ativação está demorando; veja em Configuração › Pacotes.";
  } catch (e) { m.className = "erro"; m.textContent = e.message; }
}

$("#form-pasta").addEventListener("submit", (ev) => { ev.preventDefault(); void criar(new FormData(ev.target).get("pasta")); });

// Botão "copiar" em cada comando (o operador cola no terminal).
for (const pre of document.querySelectorAll("pre")) {
  const caixa = document.createElement("div"); caixa.className = "comando";
  pre.replaceWith(caixa); caixa.append(pre);
  const b = document.createElement("button"); b.type = "button"; b.className = "copiar"; b.textContent = "copiar"; b.title = "copiar o comando";
  b.addEventListener("click", async () => {
    const texto = pre.textContent.trim();
    try { await navigator.clipboard.writeText(texto); }
    catch { const t = document.createElement("textarea"); t.value = texto; document.body.append(t); t.select(); document.execCommand("copy"); t.remove(); }
    b.textContent = "copiado ✓"; setTimeout(() => { b.textContent = "copiar"; }, 1500);
  });
  caixa.append(b);
}

// Papel: a Ponte inicial de cada pessoa (plano 9A).
const PAPEIS = [
  ["devops", "DevOps / SRE", "alertas, saúde dos ambientes, pipelines e incidentes"],
  ["dev", "Desenvolvedor", "PRs para revisar, os seus PRs, o CI e as tarefas da sprint"],
  ["techlead", "Tech lead", vt("papeis.techlead.descricao")],
  ["arquiteto", "Arquiteto", "decisões de arquitetura, mudanças de impacto e dependências"],
  ["gerente", "Gerente", "o resumo da semana, o que envelhece, incidentes e custo"],
  ["outro", "Outro", vt("papeis.outro.descricao")],
];
async function papeis() {
  const eu = await pedir("/entrada/eu").catch(() => ({}));
  const caixa = $("#papeis");
  const marcar = (id) => { for (const b of caixa.children) b.classList.toggle("escolhido", b.dataset.id === id); };
  for (const [id, nome, desc] of PAPEIS) {
    const b = document.createElement("button"); b.type = "button"; b.className = "papel"; b.dataset.id = id;
    const t = document.createElement("b"); t.textContent = nome; const s = document.createElement("small"); s.textContent = desc;
    b.append(t, s);
    b.addEventListener("click", async () => {
      try {
        await pedir("/entrada/preferencias", { funcao: id }); marcar(id); funcaoEscolhida = id;
        $("#msg-papel").textContent = "";
        if (destinoPendente) { $("#papeis").closest("section")?.classList.remove("pedir-atencao"); msg(`Papel escolhido: ${nome}. ${/missao/.test(destinoPendente) ? vt("entrada.boas-vindas.msg.abrindo-conversa") : vt("entrada.boas-vindas.msg.abrindo-central")}`, "ok"); seguir(destinoPendente); }
      } catch (e) { msg(e.message, true); }
    });
    caixa.append(b);
  }
  if (eu.funcao) { marcar(eu.funcao); funcaoEscolhida = eu.funcao; }
}

await papeis();
await estado();
