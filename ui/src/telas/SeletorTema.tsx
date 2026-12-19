/**
 * Configuração › Atlas › Aparência: o seletor de tema. Cada tema é um cartão pintado com as
 * próprias cores (nome, descrição, autor e uma amostra); escolher aplica a prévia na hora, sem
 * recarregar; salvar grava na conta (atrás da entrada) ou neste navegador. Os temas do usuário
 * recusados aparecem embaixo, com o motivo. A tela não executa nada: só aplica cores e pede ao
 * servidor da entrada que guarde a preferência.
 */
import { useEffect, useState, type CSSProperties, type ReactNode } from "react";
import { Painel, COR } from "../pecas.tsx";
import { useTema, temasConhecidos, type Tema } from "../tema.ts";
import { TEMAS_EMBUTIDOS } from "../temas/embutidos.ts";
import { t } from "../vocabulario.ts";
import { CORES_DA_AMOSTRA, motivoClaro } from "../temas-escolha.ts";
import { useEstadoTemas, previa, desfazerPrevia, salvarEscolha, temaQueVale, escolherTemaAoAbrir } from "../temas-carregar.ts";

/** As cores do próprio tema, como variáveis locais do cartão (o CSS de temas.css as usa). */
function coresDoCartao(tema: Tema): CSSProperties {
  const c = tema.cores;
  return { ["--t-fundo" as any]: c.fundo, ["--t-painel" as any]: c.painel, ["--t-linha" as any]: c.linha, ["--t-texto" as any]: c.texto,
    ["--t-fraco" as any]: c["texto-fraco"], ["--t-acento" as any]: c.acento, ["--t-raio" as any]: `${Math.min(tema.formas.raio, 14)}px` };
}

function Cartao({ tema, selos, marcado, aoEscolher }: { tema: Tema; selos: string[]; marcado: boolean; aoEscolher: () => void }) {
  return (
    <button type="button" role="radio" aria-checked={marcado} className={`tema-cartao${marcado ? " marcado" : ""}`} style={coresDoCartao(tema)} onClick={aoEscolher}>
      <span className="tema-cartao-topo">
        <span className="tema-cartao-nome">{tema.nome}</span>
        {selos.length > 0 && <span className="tema-cartao-selos">{selos.map((s) => <span key={s} className="tema-selo">{s}</span>)}</span>}
      </span>
      {tema.descricao && <span className="tema-cartao-descricao">{tema.descricao}</span>}
      {tema.autor && <span className="tema-cartao-autor">{t("configuracao.temas.autor", { autor: tema.autor })}</span>}
      <span className="tema-amostra" role="img" aria-label={t("configuracao.temas.amostra", { nome: tema.nome })}>
        {CORES_DA_AMOSTRA.map((k) => <span key={k} style={{ background: tema.cores[k] }} />)}
      </span>
    </button>
  );
}

/**
 * O seletor. `extra` é o lugar, na mesma seção, para outros ajustes de aparência (o interruptor
 * "movimento", de outra frente).
 */
export function SeletorTema({ extra }: { extra?: ReactNode }) {
  const e = useEstadoTemas();
  const aplicado = useTema();
  const [msg, setMsg] = useState<{ erro?: boolean; texto: string } | null>(null);
  const [gravando, setGravando] = useState(false);

  // A lista é buscada na abertura (main.tsx); aqui, de novo ao entrar, para um tema novo na pasta aparecer.
  useEffect(() => { void escolherTemaAoAbrir({ aplicar: false }); }, []);
  // Sair da aba com uma prévia não salva volta ao tema que vale.
  useEffect(() => () => desfazerPrevia(), []);

  const vale = temaQueVale();
  const emPrevia = !!aplicado && aplicado.id !== vale;
  const embutidos = Object.values(TEMAS_EMBUTIDOS);
  const doUsuario = e.doUsuario;
  const nomeDe = (id: string | null) => temasConhecidos().find((x) => x.id === id)?.nome ?? id ?? "";

  const salvar = async (id: string | null) => {
    setMsg(null); setGravando(true);
    try {
      await salvarEscolha(id);
      setMsg({ texto: id === null ? t("configuracao.temas.seguindo-instalacao", { nome: nomeDe(e.instalacao) }) : t(e.entrada ? "configuracao.temas.salvo-conta" : "configuracao.temas.salvo-navegador") });
    } catch (err: any) { setMsg({ erro: true, texto: err.message }); }
    finally { setGravando(false); }
  };

  const selos = (tema: Tema, usuario: boolean) => [
    usuario ? t("configuracao.temas.selo-usuario") : t("configuracao.temas.selo-embutido"),
    ...(tema.id === vale ? [t("configuracao.temas.selo-em-uso")] : []),
    ...(emPrevia && aplicado?.id === tema.id ? [t("configuracao.temas.selo-previa")] : []),
    ...(tema.id === e.instalacao ? [t("configuracao.temas.selo-instalacao")] : []),
  ];
  const cartao = (tema: Tema, usuario: boolean) => (
    <Cartao key={tema.id} tema={tema} selos={selos(tema, usuario)} marcado={aplicado?.id === tema.id}
      aoEscolher={() => { setMsg(null); previa(tema.id); }} />
  );

  return (
    <Painel titulo={t("configuracao.temas.titulo")} cor={COR.frota} classe="c12 tema-seletor" acoes={<>
      {emPrevia && <button className="pilula" disabled={gravando} onClick={() => { setMsg(null); desfazerPrevia(); }}>{t("configuracao.temas.desfazer")}</button>}
      <button className="pilula" style={{ ["--cor" as any]: COR.saude }} disabled={!emPrevia || gravando} onClick={() => aplicado && salvar(aplicado.id)}>{t("configuracao.temas.salvar")}</button>
    </>}>
      <p className="fraco pequeno tema-intro">{t(e.entrada ? "configuracao.temas.intro-conta" : "configuracao.temas.intro-navegador")}</p>
      <div className="tema-cartoes" role="radiogroup" aria-label={t("configuracao.temas.titulo")}>
        {embutidos.map((x) => cartao(x, false))}
        {doUsuario.map((x) => cartao(x, true))}
      </div>
      {!e.carregado && <p className="fraco pequeno">{t("configuracao.temas.carregando")}</p>}
      {e.erro && <div className="aviso">{t("configuracao.temas.erro-lista", { erro: e.erro })}</div>}
      {e.instalacaoAviso && <div className="aviso">{t("configuracao.temas.aviso-instalacao", { aviso: e.instalacaoAviso })}</div>}
      {aplicado && e.avisos[aplicado.id]?.map((a, i) => <p key={i} className="fraco pequeno">{t("configuracao.temas.aviso", { motivo: motivoClaro(a) })}</p>)}
      {msg && <div className={msg.erro ? "aviso" : "fraco pequeno"} role="status">{msg.texto}</div>}
      <div className="botoes tema-rodape">
        {e.salvo !== null && <button className="pilula" disabled={gravando} onClick={() => salvar(null)}>{t("configuracao.temas.seguir-instalacao")}</button>}
      </div>
      {extra && <div className="tema-extra">{extra}</div>}
      {e.recusados.length > 0 && (
        <div className="tema-recusados">
          <h4 className="cfg-sub-titulo">{t("configuracao.temas.recusados-titulo")}</h4>
          <p className="fraco pequeno">{t("configuracao.temas.recusados-intro")}</p>
          <ul>
            {e.recusados.map((r) => (
              <li key={r.id}>
                <strong>{r.id}</strong>
                <ul>{r.erros.map((p, i) => <li key={i}>{motivoClaro(p)}</li>)}</ul>
              </li>
            ))}
          </ul>
        </div>
      )}
      {e.carregado && e.pasta && <p className="fraco pequeno">{t("configuracao.temas.como-criar", { pasta: e.pasta })}</p>}
    </Painel>
  );
}
