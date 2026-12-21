// Conectar um terminal em dois passos: o código mostra de onde veio o pedido; só depois a pessoa confirma.
const $ = (s) => document.querySelector(s);
const msg = (t) => { $("#msg").textContent = t || ""; };
let codigo = "";
async function pedir(rota, dados) {
  const r = await fetch(rota, dados ? { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(dados) } : undefined);
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.erro || `erro ${r.status}`);
  return j;
}
$("#codigo").addEventListener("submit", async (e) => {
  e.preventDefault(); msg("");
  codigo = String(new FormData(e.target).get("codigo") || "");
  try {
    const v = await pedir(`/entrada/conectar/ver?codigo=${encodeURIComponent(codigo)}`);
    $("#nome").textContent = v.nome;
    $("#ip").textContent = v.ip || "endereço desconhecido";
    $("#quando").textContent = new Date(v.criada_em).toLocaleString("pt-BR");
    $("#conta").textContent = `a sua conta, ${v.conta}`;
    $("#ip-diferente").hidden = !v.ip || v.ip === v.ip_deste_navegador;
    $("#codigo").hidden = true; $("#confirmar").hidden = false;
  } catch (err) { msg(err.message); }
});
$("#cancelar").addEventListener("click", () => { codigo = ""; $("#confirmar").hidden = true; $("#codigo").hidden = false; msg("Cancelado: nada foi conectado."); });
$("#confirmar").addEventListener("submit", async (e) => {
  e.preventDefault(); msg("");
  try {
    const j = await pedir("/entrada/conectar", { codigo });
    $("#confirmar").hidden = true; $("#pronto").hidden = false;
    $("#pronto").textContent = `Pronto: o terminal "${j.nome}" está conectado à sua conta. Pode voltar a ele. Para desconectar, use Configuração › Terminais.`;
  } catch (err) { msg(err.message); }
});
