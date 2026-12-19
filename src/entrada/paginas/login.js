// Tela de login e de primeiro acesso da entrada do Atlas. Sem dependências.
const $ = (s) => document.querySelector(s);
const params = new URLSearchParams(location.search);
const msg = (t) => { $("#msg").textContent = t || ""; };
async function postar(rota, dados) {
  const r = await fetch(rota, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(dados) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.erro || `erro ${r.status}`);
  return j;
}
const estado = await fetch("/entrada/estado").then((r) => r.json()).catch(() => ({}));
if (params.get("vazio") && estado.conectado) $("#vazio").hidden = false;
else if (estado.primeiro_acesso) (estado.pela_tela ? $("#primeiro") : $("#servidor")).hidden = false;
else $("#entrar").hidden = false;
$("#entrar").addEventListener("submit", async (e) => {
  e.preventDefault(); msg("");
  const f = new FormData(e.target);
  try {
    const r = await postar("/entrada/login", { nome: f.get("nome"), senha: f.get("senha"), manter: f.get("manter") === "on", volta: params.get("volta") || "/" });
    location.assign(r.volta || "/");
  } catch (err) { msg(err.message); }
});
// Confere a senha enquanto digita: tamanho e repetição; o botão só libera com as duas certas.
const conferir = () => {
  const f = $("#primeiro"), s1 = f.senha.value, s2 = f.senha2.value, aviso = $("#confere");
  const curta = [...s1].length < 12, igual = s1 === s2;
  if (!s1 && !s2) { aviso.textContent = ""; aviso.className = ""; }
  else if (curta) { aviso.textContent = `a senha tem ${[...s1].length} de pelo menos 12 caracteres`; aviso.className = "ruim"; }
  else if (!s2) { aviso.textContent = "repita a senha"; aviso.className = ""; }
  else if (!igual) { aviso.textContent = "✗ as senhas não conferem"; aviso.className = "ruim"; }
  else { aviso.textContent = "✓ as senhas conferem"; aviso.className = "ok"; }
  $("#criar").disabled = curta || !igual || !f.nome.value;
};
for (const n of ["nome", "senha", "senha2"]) $("#primeiro")[n].addEventListener("input", conferir);
$("#primeiro").addEventListener("submit", async (e) => {
  e.preventDefault(); msg("");
  const f = new FormData(e.target);
  try {
    if (f.get("senha") !== f.get("senha2")) { msg("as senhas não conferem"); return; }
    await postar("/entrada/primeiro-admin", { nome: f.get("nome"), senha: f.get("senha") });
    $("#primeiro").hidden = true; $("#entrar").hidden = false; msg("");
    $("#entrar").querySelector("[name=nome]").value = f.get("nome");
  } catch (err) { msg(err.message); }
});
