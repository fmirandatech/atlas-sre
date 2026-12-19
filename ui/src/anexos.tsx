/**
 * Anexos de missão no painel: colar um print (Ctrl+V), arrastar e soltar, ou escolher arquivo.
 * O upload começa na hora (POST /anexos no core, corpo binário); o pedido leva só os ids.
 */
import { useRef, useState, type ClipboardEvent, type DragEvent, type ReactNode } from "react";
import { CORE, daWeb } from "./api.ts";

export interface AnexoLocal {
  chave: string; nome: string; bytes: number; categoria: string; previa: string | null;
  estado: "enviando" | "ok" | "erro"; id?: string; resumo?: string; erro?: string;
}

// Extensões e tipos MIME: no seletor do iOS e do Android, só a extensão deixa .log, .yml e .md apagados.
export const ACEITOS = ".png,.jpg,.jpeg,.webp,.gif,.pdf,.xlsx,.xls,.ods,.csv,.tsv,.txt,.log,.json,.yaml,.yml,.md,"
  + "image/png,image/jpeg,image/webp,image/gif,application/pdf,text/plain,text/csv,text/tab-separated-values,text/markdown,"
  + "application/json,application/yaml,text/yaml,application/x-yaml,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,"
  + "application/vnd.ms-excel,application/vnd.oasis.opendocument.spreadsheet";
const MAX = 10;
const tamanho = (b: number) => (b >= 1048576 ? `${(b / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(b / 1024))} KB`);
const categoriaLocal = (f: File) =>
  f.type.startsWith("image/") ? "imagem" : f.type === "application/pdf" ? "pdf" : /\.(xlsx|xls|ods|csv|tsv)$/i.test(f.name) ? "planilha" : "texto";
const ICONE: Record<string, string> = { pdf: "PDF", planilha: "PLAN", texto: "TXT", imagem: "IMG" };

async function subir(f: File, nome: string): Promise<any> {
  const r = await fetch(`${CORE}/anexos`, { method: "POST", headers: { "x-nome": encodeURIComponent(nome), "content-type": f.type || "application/octet-stream" }, body: f });
  const t = await r.text();
  let c: any = null; try { c = JSON.parse(t); } catch { c = { erro: t }; }
  if (!r.ok) throw new Error(c?.erro ?? `HTTP ${r.status}`);
  return c;
}

/** Estado dos anexos de uma mensagem. */
export function useAnexos() {
  const [lista, setLista] = useState<AnexoLocal[]>([]);
  const n = useRef(0);
  const adicionar = (arquivos: File[]) => {
    const livres = MAX - lista.filter((a) => a.estado !== "erro").length;
    for (const [i, f] of arquivos.entries()) {
      const chave = `a${++n.current}`;
      // Print colado vem como "image.png": dá um nome com data e hora.
      const nome = /^image\.(png|jpe?g)$/i.test(f.name) ? `print-${new Date().toLocaleString("sv-SE").replace(/[: ]/g, "-")}${i ? `-${i}` : ""}.png` : f.name;
      const novo: AnexoLocal = { chave, nome, bytes: f.size, categoria: categoriaLocal(f), previa: f.type.startsWith("image/") ? URL.createObjectURL(f) : null, estado: "enviando" };
      if (i >= livres) { setLista((l) => [...l, { ...novo, estado: "erro", erro: `no máximo ${MAX} anexos` }]); continue; }
      setLista((l) => [...l, novo]);
      subir(f, nome)
        .then((r) => setLista((l) => l.map((a) => a.chave === chave ? { ...a, estado: "ok", id: r.id, resumo: r.resumo, categoria: r.categoria, bytes: r.bytes } : a)))
        .catch((e) => setLista((l) => l.map((a) => a.chave === chave ? { ...a, estado: "erro", erro: e.message } : a)));
    }
  };
  const remover = (chave: string) => setLista((l) => { const a = l.find((x) => x.chave === chave); if (a?.previa) URL.revokeObjectURL(a.previa); return l.filter((x) => x.chave !== chave); });
  const limpar = () => { for (const a of lista) if (a.previa) URL.revokeObjectURL(a.previa); setLista([]); };
  return {
    lista, adicionar, remover, limpar,
    ids: lista.filter((a) => a.estado === "ok").map((a) => a.id!),
    enviando: lista.some((a) => a.estado === "enviando"),
    /** Ctrl+V na caixa de texto: só intercepta quando há arquivo (texto colado segue normal). */
    aoColar: (e: ClipboardEvent) => {
      const fs = [...(e.clipboardData?.files ?? [])];
      if (fs.length) { e.preventDefault(); adicionar(fs); }
    },
  };
}

/** Caixa que aceita soltar arquivos, com as miniaturas e o botão "anexar arquivo". */
export function AreaAnexos({ a, children }: { a: ReturnType<typeof useAnexos>; children: ReactNode }) {
  const [sobre, setSobre] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const soltar = (e: DragEvent) => { e.preventDefault(); setSobre(false); a.adicionar([...(e.dataTransfer?.files ?? [])]); };
  return (
    <div className={`area-anexos ${sobre ? "sobre" : ""}`}
      onDragOver={(e) => { if ([...e.dataTransfer.types].includes("Files")) { e.preventDefault(); setSobre(true); } }}
      onDragLeave={() => setSobre(false)} onDrop={soltar}>
      {children}
      <div className="anexos-barra">
        <button type="button" className="pilula contorno" onClick={() => input.current?.click()}>anexar arquivo</button>
        <span className="fraco pequeno"><span className="dica-teclado">ou cole um print (Ctrl+V) ou arraste para cá · </span>imagem, PDF, planilha, texto · até 20 MB</span>
        <input ref={input} type="file" multiple accept={ACEITOS} hidden onChange={(e) => { a.adicionar([...(e.target.files ?? [])]); e.target.value = ""; }} />
      </div>
      {a.lista.length > 0 && <div className="anexos-lista">
        {a.lista.map((x) => (
          <div key={x.chave} className={`anexo-miniatura ${x.estado}`} title={x.erro ?? x.resumo ?? x.nome}>
            {x.previa && x.estado !== "erro" ? <img src={x.previa} alt={x.nome} /> : <span className="icone">{x.estado === "erro" ? "!" : ICONE[x.categoria] ?? "ARQ"}</span>}
            <div className="info">
              <div className="nome">{x.nome}</div>
              <div className="pequeno fraco">{x.estado === "enviando" ? "enviando…" : x.estado === "erro" ? <span style={{ color: "var(--alerta)" }}>{x.erro}</span> : `${tamanho(x.bytes)}${x.resumo ? ` · ${x.resumo}` : ""}`}</div>
            </div>
            <button type="button" className="tirar" aria-label={`tirar ${x.nome}`} onClick={() => a.remover(x.chave)}>×</button>
          </div>
        ))}
      </div>}
    </div>
  );
}

/** Anexos já enviados numa missão (tela da missão e transmissão). */
export function AnexosEnviados({ anexos }: { anexos: Array<{ id: string; nome: string; categoria: string; resumo?: string }> }) {
  if (!anexos?.length) return null;
  return (
    <div className="anexos-lista">
      {anexos.map((x) => (
        <a key={x.id} className="anexo-miniatura ok" href={daWeb(`/api/anexos/${x.id}`)} target="_blank" rel="noreferrer" title={x.resumo ?? x.nome}>
          {x.categoria === "imagem" ? <img src={daWeb(`/api/anexos/${x.id}`)} alt={x.nome} loading="lazy" /> : <span className="icone">{ICONE[x.categoria] ?? "ARQ"}</span>}
          <div className="info"><div className="nome">{x.nome}</div>{x.resumo && <div className="pequeno fraco">{x.resumo}</div>}</div>
        </a>
      ))}
    </div>
  );
}
