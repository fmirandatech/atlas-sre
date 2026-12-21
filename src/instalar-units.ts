/** Funções puras do instalador (templates de unit), testadas. */

export function renderizar(t: string, v: { raiz: string; node: string; path: string; ambiente: string }): string {
  return t.replaceAll("@RAIZ@", v.raiz).replaceAll("@NODE@", v.node).replaceAll("@PATH@", v.path).replaceAll("@AMBIENTE@", v.ambiente);
}
/** Unit gerada para estação de pacote que não traz template próprio. */
export function unitsDaEstacao(e: { nome: string; servico: string; timer: string | null; script?: string; agenda?: string }): Record<string, string> {
  if (!e.script) return {};
  const out: Record<string, string> = {
    [`${e.servico}.service`]: `[Unit]
Description=Atlas - ${e.nome}

[Service]
Type=oneshot
@AMBIENTE@
EnvironmentFile=-%h/.config/atlas/secrets.env
WorkingDirectory=@RAIZ@
Environment=HOME=%h
Environment=PATH=@PATH@
StandardOutput=journal
StandardError=journal
ExecStart=@NODE@ @RAIZ@/${e.script}
`,
  };
  if (e.timer && e.agenda) out[`${e.timer}.timer`] = `[Unit]
Description=Atlas - ${e.nome} (agenda)

[Timer]
OnCalendar=${e.agenda}
Persistent=true
RandomizedDelaySec=30
Unit=${e.servico}.service

[Install]
WantedBy=timers.target
`;
  return out;
}


/** ~/.config/atlas/entrada.env inicial: a entrada na própria máquina. Para VPS, troque a origem pela https do domínio. */
export function entradaEnvPadrao(): string {
  return `# Entrada única do Atlas (lido pela entrada e pelos pacotes). Na VPS: ATLAS_ENTRADA_ORIGEM=https://<seu domínio>,
# ATLAS_ENTRADA_ENDERECO=<IP da rede> só atrás de um proxy com TLS, e ATLAS_ENTRADA_PROXY_CONFIAVEL=1 com o Caddy
# nesta máquina, ou com o endereço do proxy de outra máquina (docs/INSTALAR.md, "Acesso de outros aparelhos").
ATLAS_ENTRADA_ORIGEM=http://localhost:8780
`;
}
