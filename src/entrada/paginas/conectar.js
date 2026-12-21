// Confirmar o código que o programa atlas mostrou no terminal. Sem dependências.
const $ = (s) => document.querySelector(s);
$("#conectar").addEventListener("submit", async (e) => {
  e.preventDefault(); $("#msg").textContent = "";
  try {
    const r = await fetch("/entrada/conectar", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ codigo: new FormData(e.target).get("codigo") }) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j.erro || `erro ${r.status}`);
    $("#conectar").hidden = true;
    $("#pronto").hidden = false;
    $("#pronto").textContent = `Pronto: o terminal "${j.nome}" está conectado à sua conta. Pode voltar a ele. Para desconectar, use Configuração › Terminais.`;
  } catch (err) { $("#msg").textContent = err.message; }
});
