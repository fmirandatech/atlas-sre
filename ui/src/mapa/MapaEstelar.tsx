/**
 * Mapa estelar da Ponte (Three.js), um mapa navegável da infraestrutura em três níveis:
 *  - universo: galáxias em ordem, por ambiente (DEV → HMG → PRD) ou numa grade
 *    tecnologia × ambiente (Kubernetes, Swarm, Mensageria e dados, Outros);
 *  - galáxia: clique numa galáxia e a câmera viaja para dentro dela; os clusters
 *    aparecem em fileiras por tecnologia;
 *  - cluster: clique num cluster e os hosts aparecem em órbita, por papel.
 * Cor = saúde (ciano ok, âmbar atenção, vermelho crítico pulsando, cinza em arame sem dado).
 * Satélites violeta = missões ativas, perto do que investigam. Esc ou a trilha voltam um nível.
 * A organização (ordem e posições) vem de organizar.ts. Respeita prefers-reduced-motion e o
 * interruptor "movimento" (movimento.ts). No movimento "rico" (tema suave), a câmera entra numa
 * aproximação curta, assenta numa mola e segue o ponteiro amortecida.
 */
import { useEffect, useRef, useState } from "react";
import * as THREE from "three";
import { CSS2DRenderer, CSS2DObject } from "three/addons/renderers/CSS2DRenderer.js";
import { consumirEsc } from "../layout-logica.ts";
import {
  galaxias, sistemaDaGalaxia, orbitasDoCluster, alvoDaMissao, nomeCurto, nomeAmbiente, nomeTecnologia, tecnologiaDe,
  type ClusterMapa, type Galaxia, type Modo, type Sev,
} from "./organizar.ts";
import { descreverNome } from "../nome-host.ts";
import { foiClique, decidirToque, chaveDoAstro, convite, legendaDoMapa, type Ponto } from "./gesto.ts";
import { cor, misturar, comAlfa, aoMudarTema, useTema, type Tema } from "../tema.ts";
import { movimentoAtual, aoMudarMovimento, useMovimento } from "../movimento.ts";
import { mola, amortecer } from "../movimento-logica.ts";

export interface MissaoAtiva { id: string | number; titulo: string; estado: string; contexto_ref?: string | null }
import type { Nivel } from "./contexto.ts";
import { t } from "../vocabulario.ts";
export type { Nivel };

/** As cores do mapa, lidas do tema aplicado (na criação da cena e a cada troca de tema). */
function coresDoMapa() {
  const c = (k: keyof Tema["cores"]) => cor(k)!;
  return {
    sev: { ok: c("saude"), warn: c("aguardo"), crit: c("alerta"), "no-data": misturar(c("texto-fraco"), c("linha"), 0.45) } as Record<string, string>,
    fundo: c("fundo"), brilho: c("brilho"), acento: c("acento"), missao: c("missao"), aguardo: c("aguardo"),
    estrelas: misturar(c("texto-fraco"), c("texto"), 0.55),
    rotas: [c("acento"), c("saude"), c("comunicacao")],
  };
}
const ROTULO_SEV: Record<Sev, string> = { ok: "ok", warn: "atenção", crit: "crítico", "no-data": "sem telemetria" };
const profundidade = (n: Nivel) => (n.tipo === "universo" ? 0 : n.tipo === "galaxia" ? 1 : 2);
const chaveNivel = (n: Nivel) => (n.tipo === "universo" ? "u" : n.tipo === "galaxia" ? `g|${n.galaxia}` : `c|${n.galaxia}|${n.cluster}`);

function lerModo(): Modo {
  try { return localStorage.getItem("atlas.mapa.modo") === "tecnologia" ? "tecnologia" : "ambiente"; } catch { return "ambiente"; }
}

function rotulo(linhas: string[], classe: string): CSS2DObject {
  const el = document.createElement("div");
  el.className = `rotulo-astro ${classe}`;
  linhas.forEach((t, i) => { const d = document.createElement("div"); d.textContent = t; if (i) d.className = "sub"; el.appendChild(d); });
  return new CSS2DObject(el);
}

const facilEntrada = (x: number) => x * x * x;
const facilSaida = (x: number) => 1 - Math.pow(1 - x, 3);

interface Dados { clusters: ClusterMapa[]; missoes: MissaoAtiva[]; modo: Modo; nivel: Nivel }
interface Cena { mostrar: (d: Dados) => void }
type Quadro = { pos: THREE.Vector3; olhar: THREE.Vector3; fov: number };

/** O aparelho é de toque (o ponteiro principal é o dedo)? Muda a legenda do mapa. */
function useToque(): boolean {
  const consulta = "(pointer: coarse)";
  const [toque, setToque] = useState(() => { try { return matchMedia(consulta).matches; } catch { return false; } });
  useEffect(() => {
    let m: MediaQueryList;
    try { m = matchMedia(consulta); } catch { return; }
    const mudou = () => setToque(m.matches);
    m.addEventListener("change", mudou);
    return () => m.removeEventListener("change", mudou);
  }, []);
  return toque;
}

/**
 * Marca-d'água do Atlas: o globo de arame girando no canto inferior direito do mapa.
 * Canvas 2D próprio (não entra na cena 3D nem atrapalha o clique). Segue a decisão de movimento
 * (parado com "reduzir movimento" ou com o interruptor desligado, e com a aba escondida) e
 * redesenha na cor do tema novo quando ele muda, sem voltar o giro ao começo.
 */
function MarcaAtlas({ semAlvo }: { semAlvo: number }) {
  const tela = useRef<HTMLCanvasElement>(null);
  const { animar } = useMovimento();
  const tema = useTema();
  const angulo = useRef(0.6);
  useEffect(() => {
    const cv = tela.current!;
    const ctx = cv.getContext("2d")!;
    const T = 96, dpr = Math.min(2, devicePixelRatio || 1);
    cv.width = T * dpr; cv.height = T * dpr;
    const pos = new THREE.WireframeGeometry(new THREE.IcosahedronGeometry(1, 1)).attributes.position;
    const pontos = Array.from({ length: pos.count }, (_, i) => new THREE.Vector3().fromBufferAttribute(pos, i));
    const parado = !animar;
    const acento = cor("acento")!;
    const rot = new THREE.Euler(0.42, 0, 0.12);
    const q = new THREE.Quaternion(), v = new THREE.Vector3();
    let raf = 0, antes = performance.now();
    const desenhar = (agora: number) => {
      if (!parado && !document.hidden) angulo.current += ((agora - antes) / 1000) * 0.45;
      antes = agora;
      rot.y = angulo.current; q.setFromEuler(rot);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, T, T);
      ctx.lineWidth = 1;
      for (let i = 0; i < pontos.length; i += 2) {
        const a = v.copy(pontos[i]).applyQuaternion(q); const ax = a.x, ay = a.y, az = a.z;
        const b = v.copy(pontos[i + 1]).applyQuaternion(q);
        // Arestas da frente mais fortes que as de trás: dá profundidade sem 3D.
        const frente = (az + b.z) / 2;
        ctx.strokeStyle = comAlfa(acento, 0.32 + frente * 0.22);
        ctx.beginPath();
        ctx.moveTo(T / 2 + ax * T * 0.4, T / 2 - ay * T * 0.4);
        ctx.lineTo(T / 2 + b.x * T * 0.4, T / 2 - b.y * T * 0.4);
        ctx.stroke();
      }
      if (!parado) raf = requestAnimationFrame(desenhar);
    };
    raf = requestAnimationFrame(desenhar);
    return () => cancelAnimationFrame(raf);
  }, [animar, tema]);
  return (
    <div className="mapa-marca" aria-hidden="true">
      <canvas ref={tela} style={{ width: 96, height: 96 }} />
      <span className="nome">ATLAS</span>
      {semAlvo > 0 && <span className="sem-alvo">{semAlvo} missão{semAlvo > 1 ? "ões" : ""} sem alvo no mapa</span>}
    </div>
  );
}

/**
 * `aoMudar` avisa a Ponte do nível e do modo (os painéis filtram pelo contexto);
 * `universo` muda quando a Ponte pede para voltar ao universo ("ver tudo").
 */
/**
 * A troca de tema não refaz a cena: só repinta materiais, névoa e luzes (recolorir, dentro da
 * cena), e a câmera, o nível e o modo ficam onde a pessoa estava.
 */
export default function MapaEstelar({ clusters, missoes, aoMudar, universo = 0 }: {
  clusters: ClusterMapa[]; missoes: MissaoAtiva[]; aoMudar?: (nivel: Nivel, modo: Modo) => void; universo?: number;
}) {
  const caixa = useRef<HTMLDivElement>(null);
  const cena = useRef<Cena | null>(null);
  const [modo, setModo] = useState<Modo>(lerModo);
  const [nivel, setNivel] = useState<Nivel>({ tipo: "universo" });
  const toque = useToque();
  // Tela cheia: a do navegador quando existe (PC, Android, iPad); no iPhone, o mapa cobre a página.
  const raiz = useRef<HTMLDivElement>(null);
  const [cheia, setCheia] = useState(false);
  const alternarCheia = async () => {
    const el = raiz.current;
    if (!el) return;
    if (cheia) { if (document.fullscreenElement) await document.exitFullscreen().catch(() => {}); setCheia(false); return; }
    setCheia(true);
    if (el.requestFullscreen) await el.requestFullscreen().catch(() => { /* sem tela cheia do navegador: fica a da página */ });
  };
  useEffect(() => {
    const f = () => { if (!document.fullscreenElement && cheia && raiz.current?.matches(":fullscreen") === false) setCheia(false); };
    document.addEventListener("fullscreenchange", f);
    return () => document.removeEventListener("fullscreenchange", f);
  }, [cheia]);
  useEffect(() => {
    if (!cheia) return;
    // Esc sai da tela cheia da página (em captura: não sobe de nível no mapa nem chega à página).
    const tecla = (e: KeyboardEvent) => { if (consumirEsc(e)) { if (document.fullscreenElement) void document.exitFullscreen().catch(() => {}); setCheia(false); } };
    document.addEventListener("keydown", tecla, true);
    return () => document.removeEventListener("keydown", tecla, true);
  }, [cheia]);
  const navegar = useRef<(n: Nivel) => void>(() => {});
  navegar.current = setNivel;

  // Nível que deixou de existir (dados novos, troca de modo) volta para o mais próximo que existe.
  const gs = galaxias(clusters, modo);

  // Voltando da ficha do host (ou "ver no mapa"): reabre o cluster pedido assim que os dados chegam.
  const irPara = useRef<string | null>((() => { try { const v = sessionStorage.getItem("atlas.mapa.ir"); sessionStorage.removeItem("atlas.mapa.ir"); return v || null; } catch { return null; } })());
  useEffect(() => {
    if (!irPara.current) return;
    const alvo = gs.find((x) => x.clusters.some((c) => c.cluster === irPara.current));
    if (alvo) { setNivel({ tipo: "cluster", galaxia: alvo.chave, cluster: irPara.current }); irPara.current = null; }
  }, [gs.length]);
  const g = nivel.tipo !== "universo" ? gs.find((x) => x.chave === nivel.galaxia) : undefined;
  const c = nivel.tipo === "cluster" ? g?.clusters.find((x) => x.cluster === nivel.cluster) : undefined;
  const nivelValido: Nivel = nivel.tipo === "universo" || !g ? { tipo: "universo" }
    : nivel.tipo === "cluster" && !c ? { tipo: "galaxia", galaxia: g.chave } : nivel;

  const subir = () => setNivel((n) => (n.tipo === "cluster" ? { tipo: "galaxia", galaxia: n.galaxia } : { tipo: "universo" }));
  const trocarModo = (m: Modo) => {
    setModo(m); setNivel({ tipo: "universo" });
    try { localStorage.setItem("atlas.mapa.modo", m); } catch { /* sem armazenamento: só não lembra */ }
  };

  useEffect(() => {
    const tecla = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented || /input|textarea|select/i.test((e.target as HTMLElement)?.tagName ?? "")) return;
      setNivel((n) => (n.tipo === "cluster" ? { tipo: "galaxia", galaxia: n.galaxia } : { tipo: "universo" }));
    };
    addEventListener("keydown", tecla);
    return () => removeEventListener("keydown", tecla);
  }, []);

  // Cena: criada uma vez.
  useEffect(() => {
    const host = caixa.current!;
    // Movimento "rico" (tema suave): entrada, mola no assentar e paralaxe amortecida. O console fica como era.
    // Acompanha a decisão ao vivo: trocar de tema ou desligar o movimento vale sem refazer a cena.
    let quieto = true, rico = false, assentar = facilSaida;
    const lerMovimento = () => {
      quieto = matchMedia("(prefers-reduced-motion: reduce)").matches || !movimentoAtual().animar;
      rico = !quieto && movimentoAtual().rico;
      assentar = rico ? (x: number) => mola(x, 6) : facilSaida;
    };
    lerMovimento();
    const pararMovimento = aoMudarMovimento(lerMovimento);
    const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
    host.appendChild(renderer.domElement);
    const rotulos = new CSS2DRenderer();
    rotulos.domElement.className = "camada-rotulos";
    host.appendChild(rotulos.domElement);
    const clarao = document.createElement("div");
    clarao.className = "mapa-clarao";
    host.appendChild(clarao);
    const dica = document.createElement("div");
    dica.className = "dica-astro";
    host.appendChild(dica);

    let CORES = coresDoMapa();
    const mundo = new THREE.Scene();
    const nevoa = new THREE.FogExp2(CORES.fundo, 0.016);
    mundo.fog = nevoa;
    const camera = new THREE.PerspectiveCamera(42, 1, 0.1, 300);
    const ambiente = new THREE.AmbientLight(CORES.brilho, 0.4);
    mundo.add(ambiente);
    const luz = new THREE.PointLight(CORES.acento, 50, 80);
    luz.position.set(0, 6, 4);
    mundo.add(luz);

    // Campo de estrelas de fundo (fica entre os níveis; estica na viagem).
    const nEstrelas = 1800;
    const pos = new Float32Array(nEstrelas * 3);
    for (let i = 0; i < nEstrelas; i++) {
      const r = 45 + Math.random() * 70, t = Math.random() * Math.PI * 2, f = Math.acos(2 * Math.random() - 1);
      pos.set([r * Math.sin(f) * Math.cos(t), r * Math.cos(f), r * Math.sin(f) * Math.sin(t)], i * 3);
    }
    const gEstrelas = new THREE.BufferGeometry();
    gEstrelas.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    const matEstrelas = new THREE.PointsMaterial({ color: CORES.estrelas, size: 0.18, transparent: true, opacity: 0.7 });
    const estrelas = new THREE.Points(gEstrelas, matEstrelas);
    mundo.add(estrelas);

    const conteudo = new THREE.Group();
    mundo.add(conteudo);

    /**
     * Troca de tema. Cada material colorido do nível guarda a sua "tinta": a regra que diz a cor
     * dele a partir das cores do tema (inclusive cor derivada, misturada ou multiplicada). A troca
     * repinta pela tinta, sem refazer a cena. Material colorido sem tinta (um caso novo esquecido)
     * não tem como ser repintado com certeza: aí remonta só o nível atual, e a câmera fica onde está.
     */
    type Cores = ReturnType<typeof coresDoMapa>;
    type Tinta = (c: Cores) => { color?: THREE.ColorRepresentation; emissive?: THREE.ColorRepresentation };
    const tingir = <M extends THREE.Material>(m: M, tinta: Tinta): M => { m.userData.tinta = tinta; aplicarTinta(m, CORES); return m; };
    const aplicarTinta = (m: any, c: Cores) => {
      const t = (m.userData.tinta as Tinta)(c);
      if (t.color !== undefined) m.color.set(t.color);
      if (t.emissive !== undefined) m.emissive.set(t.emissive);
    };
    const recolorir = () => {
      CORES = coresDoMapa();
      nevoa.color.set(CORES.fundo);
      ambiente.color.set(CORES.brilho);
      luz.color.set(CORES.acento);
      matEstrelas.color.set(CORES.estrelas);
      let semTinta = false;
      conteudo.traverse((o: any) => {
        for (const m of [o.material].flat().filter(Boolean)) {
          if (m.userData?.tinta) aplicarTinta(m, CORES);
          else if (m.visible !== false && m.color) semTinta = true;
        }
      });
      if (semTinta && atual) montar(atual);
    };

    // O que o laço anima no nível atual.
    let clicaveis: THREE.Object3D[] = [];
    let girar: Array<{ o: THREE.Object3D; vel: number }> = [];
    let pulsar: Array<{ malha: THREE.Object3D; halo: THREE.Object3D }> = [];
    let orbitantes: Array<{ o: THREE.Object3D; r: CSS2DObject; raio: number; ang: number; vel: number }> = [];
    let satelites: Array<{ o: THREE.Object3D; centro: THREE.Vector3; raio: number; fase: number; vel: number }> = [];
    let enquadre: { extensao: number; foco: THREE.Vector3; elev: number; vert?: number; altura?: number } = { extensao: 14, foco: new THREE.Vector3(), elev: 0.5 };
    // Tela em pé (mais alta que larga): o universo por ambiente vira uma coluna, vista de cima.
    let retrato = false;

    const limpar = () => {
      conteudo.traverse((o: any) => { o.geometry?.dispose?.(); o.material?.dispose?.(); if (o.element) o.element.remove(); });
      conteudo.clear();
      clicaveis = []; girar = []; pulsar = []; orbitantes = []; satelites = [];
    };

    const esfera = (raio: number, sev: Sev, semDado: boolean) => {
      const malha = new THREE.Mesh(new THREE.SphereGeometry(raio, 24, 24), semDado
        ? tingir(new THREE.MeshBasicMaterial({ wireframe: true }), (c) => ({ color: c.sev["no-data"] }))
        : tingir(new THREE.MeshStandardMaterial({ emissiveIntensity: 0.9, roughness: 0.4 }), (c) => ({ color: c.sev[sev] ?? c.sev.ok, emissive: c.sev[sev] ?? c.sev.ok })));
      const halo = new THREE.Mesh(new THREE.SphereGeometry(raio * 1.9, 20, 20), tingir(new THREE.MeshBasicMaterial({
        transparent: true, opacity: semDado ? 0.04 : sev === "crit" ? 0.3 : 0.12, blending: THREE.AdditiveBlending, depthWrite: false,
      }), (c) => ({ color: c.sev[sev] ?? c.sev.ok })));
      if (sev === "crit") pulsar.push({ malha, halo });
      return { malha, halo };
    };

    const satelite = (centro: THREE.Vector3, i: number, m: MissaoAtiva, raio = 0.9) => {
      const o = new THREE.Mesh(new THREE.OctahedronGeometry(0.16), tingir(new THREE.MeshBasicMaterial(), (c) => ({ color: m.estado === "aguardando" ? c.aguardo : c.missao })));
      o.userData = { tipo: "missao", missao: m };
      conteudo.add(o);
      clicaveis.push(o);
      satelites.push({ o, centro, raio: raio + (i % 3) * 0.25, fase: i * 1.7, vel: 0.9 + (i % 3) * 0.25 });
    };

    // ---- construção de cada nível ----
    const montarUniverso = (gs: Galaxia[], d: Dados) => {
      gs.forEach((g, gi) => {
        const grupo = new THREE.Group();
        grupo.position.set(g.x, 0, g.z);
        conteudo.add(grupo);
        // Disco espiral de partículas, na cor do pior estado da galáxia.
        const n = 900, p = new Float32Array(n * 3), corDe = (c: Cores) => ({ color: c.sev[g.pior] ?? c.sev.ok });
        for (let i = 0; i < n; i++) {
          const braco = i % 2, t = Math.random();
          const ang = t * Math.PI * 3.2 + braco * Math.PI + (Math.random() - 0.5) * 0.5;
          const r = t * g.raio + Math.random() * 0.25;
          p.set([Math.cos(ang) * r, (Math.random() - 0.5) * 0.18 * (1 - t), Math.sin(ang) * r], i * 3);
        }
        const gp = new THREE.BufferGeometry();
        gp.setAttribute("position", new THREE.BufferAttribute(p, 3));
        const disco = new THREE.Points(gp, tingir(new THREE.PointsMaterial({ size: 0.12, transparent: true, opacity: g.pior === "no-data" ? 0.35 : 0.85, blending: THREE.AdditiveBlending, depthWrite: false }), corDe));
        grupo.add(disco);
        girar.push({ o: disco, vel: 0.06 + (gi % 3) * 0.015 });
        const nucleo = new THREE.Mesh(new THREE.SphereGeometry(g.raio * 0.13, 20, 20), tingir(new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.95 }), corDe));
        const halo = new THREE.Mesh(new THREE.SphereGeometry(g.raio * 0.38, 20, 20), tingir(new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.16, blending: THREE.AdditiveBlending, depthWrite: false }), corDe));
        grupo.add(nucleo, halo);
        if (g.pior === "crit") pulsar.push({ malha: nucleo, halo });
        // Área de clique: a galáxia inteira.
        const alvo = new THREE.Mesh(new THREE.SphereGeometry(g.raio * 0.9, 12, 12), new THREE.MeshBasicMaterial({ visible: false }));
        alvo.userData = { tipo: "galaxia", g };
        grupo.add(alvo);
        clicaveis.push(alvo);
        const alertas = [g.contagem.crit ? `${g.contagem.crit} crítico` : "", g.contagem.warn ? `${g.contagem.warn} com atenção` : ""].filter(Boolean).join(" · ");
        // Na grade, a tecnologia já está na lateral da linha: o rótulo fica só com o ambiente.
        const titulo = d.modo === "tecnologia" ? nomeAmbiente(g.ambiente) : g.titulo;
        const hosts = g.clusters.reduce((a, c) => a + c.total, 0);
        const sub = d.modo === "tecnologia"
          ? `${hosts} hosts${g.contagem.crit ? ` · ${g.contagem.crit} crítico` : g.contagem.warn ? ` · ${g.contagem.warn} atenção` : ""}`
          : `${g.subtitulo}${alertas ? ` · ${alertas}` : ""}`;
        const r = rotulo([titulo, sub], `galaxia sev-${g.pior}${d.modo === "tecnologia" ? " compacta" : ""}`);
        r.position.set(0, -0.3, g.raio * 1.18);
        grupo.add(r);
      });
      if (d.modo === "tecnologia") {
        const linhas = [...new Map(gs.map((g) => [g.tecnologia, g.z])).entries()];
        const esquerda = Math.min(...gs.map((g) => g.x - g.raio)) - 3.6;
        for (const [t, z] of linhas) {
          const r = rotulo([nomeTecnologia(t ?? "")], "fileira");
          r.position.set(esquerda, 0, z);
          conteudo.add(r);
        }
      }
      // Missões com alvo orbitam a galáxia do alvo. As sem alvo aparecem na marca-d'água do Atlas.
      d.missoes.forEach((m, i) => {
        const a = alvoDaMissao(m.contexto_ref, d.clusters);
        const gal = a ? gs.find((x) => x.clusters.some((y) => y.cluster === a.cluster)) : undefined;
        if (gal) satelite(new THREE.Vector3(gal.x, 0.6, gal.z), i, m, gal.raio * 0.6);
      });
      const larg = Math.max(...gs.map((g) => Math.abs(g.x) + g.raio), 4);
      const fundo = Math.max(...gs.map((g) => Math.abs(g.z) + g.raio), 3);
      enquadre = d.modo === "tecnologia"
        ? { extensao: Math.max(larg + 4.2, fundo * 1.85), foco: new THREE.Vector3(-1.8, 0, 1.5), elev: 5 }
        : retrato
          ? { extensao: larg + 0.8, altura: fundo + 2.6, foco: new THREE.Vector3(0, 0, 1.6), elev: 2.8 }
          : { extensao: Math.max(larg + 0.4, fundo * 0.9), foco: new THREE.Vector3(0, -0.6, 1.2), elev: 0.95 };
    };

    const montarGalaxia = (g: Galaxia, d: Dados) => {
      const s = sistemaDaGalaxia(g);
      const posicoes = new Map<string, THREE.Vector3>();
      for (const e of s.estrelas) {
        const p = new THREE.Vector3(e.x, 0, e.z);
        posicoes.set(e.c.cluster, p);
        const semDado = e.c.com_telemetria === 0;
        const sev: Sev = semDado ? "no-data" : e.c.pior;
        const { malha, halo } = esfera(e.tamanho, sev, semDado);
        malha.position.copy(p); halo.position.copy(p);
        malha.userData = { tipo: "cluster", c: e.c, g };
        conteudo.add(malha, halo);
        clicaveis.push(malha);
        const r = rotulo([nomeCurto(e.c.cluster), `${e.c.total} hosts${sev === "crit" || sev === "warn" ? ` · ${ROTULO_SEV[sev]}` : ""}`], `sev-${sev}`);
        r.position.set(p.x, 0, p.z + e.tamanho + 0.75);
        conteudo.add(r);
        // Anel fino sob a estrela: dá chão às fileiras.
        const anel = new THREE.Mesh(new THREE.RingGeometry(e.tamanho * 2.2, e.tamanho * 2.35, 48), tingir(new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.25, side: THREE.DoubleSide }), (c) => ({ color: c.sev[sev] })));
        anel.rotation.x = -Math.PI / 2; anel.position.copy(p);
        conteudo.add(anel);
      }
      for (const f of s.fileiras) {
        const r = rotulo([f.titulo], "fileira");
        r.position.set(f.x, 0, f.z + 0.2);
        conteudo.add(r);
      }
      d.missoes.forEach((m, i) => {
        const a = alvoDaMissao(m.contexto_ref, d.clusters);
        if (a && posicoes.has(a.cluster)) satelite(posicoes.get(a.cluster)!, i, m);
      });
      enquadre = { extensao: s.meiaLargura, altura: s.meiaProfundidade * 1.12, foco: new THREE.Vector3(-0.8, 0, 0.6), elev: 4.5 };
    };

    const montarCluster = (c: ClusterMapa, d: Dados) => {
      const o = orbitasDoCluster(c);
      const semDado = c.com_telemetria === 0;
      const sev: Sev = semDado ? "no-data" : c.pior;
      const { malha, halo } = esfera(0.75, sev, semDado);
      conteudo.add(malha, halo);
      const rc = rotulo([c.cluster, `${nomeAmbiente(c.ambiente)} · ${c.total} hosts${c.motivo ? ` · ${c.motivo}` : ""}`], `nucleo-cluster sev-${sev}`);
      rc.position.set(0, 0.9, -1.25);
      conteudo.add(rc);
      o.aneis.forEach((a, i) => {
        const pts = Array.from({ length: 129 }, (_, k) => new THREE.Vector3(Math.cos((k / 128) * Math.PI * 2) * a.raio, 0, Math.sin((k / 128) * Math.PI * 2) * a.raio));
        conteudo.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), tingir(new THREE.LineBasicMaterial({ transparent: true, opacity: 0.25 }), (c) => ({ color: c.rotas[i % 3] }))));
        const r = rotulo([a.nome], "anel");
        r.position.set(a.raio * 0.74, 0.05, a.raio * 0.68);
        conteudo.add(r);
      });
      const porHost = new Map<string, THREE.Object3D>();
      for (const p of o.planetas) {
        const ps = p.h.pior;
        const { malha: pl, halo: ph } = esfera(p.h.protegido ? 0.26 : 0.22, ps, ps === "no-data");
        pl.add(ph);
        pl.userData = { tipo: "host", h: p.h, c };
        conteudo.add(pl);
        clicaveis.push(pl);
        const r = rotulo([p.h.hostname], `host sev-${ps}${p.h.protegido ? " protegido" : ""}`);
        conteudo.add(r);
        orbitantes.push({ o: pl, r, raio: p.raio, ang: p.angulo, vel: 0.05 / (1 + p.anel * 0.6) });
        porHost.set(p.h.hostname, pl);
      }
      d.missoes.forEach((m, i) => {
        const a = alvoDaMissao(m.contexto_ref, d.clusters);
        if (a?.cluster !== c.cluster) return;
        const alvo = a.host ? porHost.get(a.host) : null;
        satelite(alvo ? alvo.position : new THREE.Vector3(), i, m, alvo ? 0.6 : 1.3);
      });
      enquadre = { extensao: o.extensao * 1.05, foco: new THREE.Vector3(0, 0, 0.3), elev: 1.5, vert: 1.02 };
    };

    let atual: Dados | null = null;
    const montar = (d: Dados) => {
      limpar();
      const gs = galaxias(d.clusters, d.modo, retrato);
      const n = d.nivel;
      const g = n.tipo !== "universo" ? gs.find((x) => x.chave === n.galaxia) : undefined;
      if (n.tipo === "cluster" && g) { const c = g.clusters.find((x) => x.cluster === n.cluster); if (c) return montarCluster(c, d); }
      if (n.tipo !== "universo" && g) return montarGalaxia(g, d);
      montarUniverso(gs, d);
    };

    // ---- câmera e viagem ----
    const olhar = new THREE.Vector3();
    const final = (): Quadro => {
      const vfov = (42 * Math.PI) / 180;
      const hfov = 2 * Math.atan(Math.tan(vfov / 2) * camera.aspect);
      const R = enquadre.extensao;
      const V = enquadre.altura ?? R * (enquadre.vert ?? 0.7);
      const dist = Math.max(R / Math.tan(hfov / 2), V / Math.tan(vfov / 2));
      const dir = new THREE.Vector3(0, enquadre.elev, 1).normalize();
      return { pos: enquadre.foco.clone().add(dir.multiplyScalar(dist)), olhar: enquadre.foco.clone(), fov: 42 };
    };
    let anim: { de: Quadro; para: Quadro; t0: number; dur: number; ease: (x: number) => number; fim?: () => void; warp: boolean } | null = null;
    const aplicar = (q: Quadro) => { camera.position.copy(q.pos); olhar.copy(q.olhar); camera.fov = q.fov; camera.updateProjectionMatrix(); camera.lookAt(olhar); };
    const agora = (): Quadro => ({ pos: camera.position.clone(), olhar: olhar.clone(), fov: camera.fov });
    const voar = (para: Quadro, dur: number, ease: (x: number) => number, warp: boolean, fim?: () => void) => {
      anim = { de: agora(), para, t0: performance.now(), dur, ease, fim, warp };
    };

    /** Posição, no nível de cima, do que foi clicado: a câmera mergulha nela. */
    const alvoNoMundo = (d: Dados): THREE.Vector3 | null => {
      const n = d.nivel;
      const g = n.tipo !== "universo" ? galaxias(d.clusters, d.modo, retrato).find((x) => x.chave === n.galaxia) : undefined;
      if (!g) return null;
      if (n.tipo === "galaxia") return new THREE.Vector3(g.x, 0, g.z);
      const e = sistemaDaGalaxia(g).estrelas.find((x) => n.tipo === "cluster" && x.c.cluster === n.cluster);
      return e ? new THREE.Vector3(e.x, 0, e.z) : null;
    };

    const mostrar = (d: Dados) => {
      const anterior = atual;
      atual = d;
      const mudouNivel = !anterior || chaveNivel(anterior.nivel) !== chaveNivel(d.nivel) || anterior.modo !== d.modo;
      if (!mudouNivel) {
        // Só dados novos: refaz o nível; se o tamanho mudou (ex.: chegaram os primeiros dados), reenquadra devagar.
        montar(d);
        const f = final();
        if (!anim && f.pos.distanceTo(camera.position) > 0.5) voar(f, quieto ? 1 : 600, assentar, false);
        return;
      }
      if (!anterior && rico) {
        // Entrada: a câmera chega de um pouco mais longe e assenta, sem mudar o que o mapa mostra.
        anim = null; montar(d);
        const f = final();
        aplicar({ pos: f.olhar.clone().add(f.pos.clone().sub(f.olhar).multiplyScalar(1.35)), olhar: f.olhar.clone(), fov: 50 });
        voar(f, 900, assentar, false);
        return;
      }
      if (!anterior || quieto) { anim = null; montar(d); aplicar(final()); return; }
      const descendo = profundidade(d.nivel) > profundidade(anterior.nivel) && anterior.modo === d.modo;
      if (descendo) {
        // Mergulho: a câmera acelera até o alvo, as estrelas esticam, clarão, e chega ao sistema novo.
        const alvo = alvoNoMundo(d) ?? new THREE.Vector3();
        const perto = alvo.clone().add(camera.position.clone().sub(alvo).normalize().multiplyScalar(0.8));
        voar({ pos: perto, olhar: alvo, fov: 78 }, 850, facilEntrada, true, () => {
          clarao.classList.add("ativo");
          setTimeout(() => clarao.classList.remove("ativo"), 280);
          montar(d);
          const f = final();
          aplicar({ pos: f.olhar.clone().add(f.pos.clone().sub(f.olhar).multiplyScalar(2.3)), olhar: f.olhar, fov: 70 });
          voar(f, 950, assentar, true);
        });
      } else {
        // Subida (ou troca de modo): recua, troca e assenta.
        voar({ pos: olhar.clone().add(camera.position.clone().sub(olhar).multiplyScalar(1.6)), olhar: olhar.clone(), fov: 58 }, 420, facilEntrada, false, () => {
          montar(d);
          const f = final();
          aplicar({ pos: f.olhar.clone().add(f.pos.clone().sub(f.olhar).multiplyScalar(0.55)), olhar: f.olhar, fov: 52 });
          voar(f, 650, assentar, false);
        });
      }
    };
    cena.current = { mostrar };
    const pararTema = aoMudarTema(recolorir);

    // ---- ponteiro ----
    const ray = new THREE.Raycaster(), ponteiro = new THREE.Vector2();
    const acertar = (ev: MouseEvent) => {
      const r = renderer.domElement.getBoundingClientRect();
      ponteiro.set(((ev.clientX - r.left) / r.width) * 2 - 1, -((ev.clientY - r.top) / r.height) * 2 + 1);
      ray.setFromCamera(ponteiro, camera);
      return ray.intersectObjects(clicaveis, false)[0]?.object ?? null;
    };
    // Navega no clique (não no apertar), e só se o ponteiro quase não andou: no celular, o toque que
    // começa a rolar a página não abre nada. No toque, o primeiro mostra a dica e o segundo abre.
    let apertou: Ponto | null = null, tipoPonteiro = "mouse", mostrado: string | null = null;
    // Trocar de nível (entrar, voltar, Esc) esquece a dica do toque: senão o primeiro toque no
    // nível novo abriria direto, e a dica velha ficaria na tela.
    let nivelVisto = "";
    cena.current = { mostrar: (d: Dados) => {
      const n = JSON.stringify([d.nivel, d.modo]);
      if (n !== nivelVisto) { nivelVisto = n; mostrado = null; dica.style.opacity = "0"; }
      mostrar(d);
    } };
    const aoApertar = (ev: PointerEvent) => { apertou = { x: ev.clientX, y: ev.clientY }; tipoPonteiro = ev.pointerType || "mouse"; };
    const aoClicar = (ev: MouseEvent) => {
      const comecou = apertou;
      apertou = null;
      if (anim || !foiClique(comecou, { x: ev.clientX, y: ev.clientY })) return;
      const o = acertar(ev);
      const u = o?.userData;
      const decisao = decidirToque(mostrado, chaveDoAstro(u), tipoPonteiro);
      mostrado = decisao.mostrado;
      if (decisao.acao === "esconder") { dica.style.opacity = "0"; return; }
      if (decisao.acao === "mostrar") { mostrarDica(o, ev, true); return; }
      if (decisao.acao !== "abrir") return;
      dica.style.opacity = "0";
      if (u.tipo === "galaxia") navegar.current({ tipo: "galaxia", galaxia: u.g.chave });
      else if (u.tipo === "cluster") navegar.current({ tipo: "cluster", galaxia: u.g.chave, cluster: u.c.cluster });
      else if (u.tipo === "missao") location.hash = `missao-${u.missao.id}`;
      else if (u.tipo === "host") {
        // A ficha do host volta para este mesmo cluster.
        try { sessionStorage.setItem("atlas.mapa.ir", u.c?.cluster ?? ""); } catch { /* sem armazenamento: volta ao universo */ }
        location.hash = `host-${u.h.hostname}`;
      }
    };
    const medida = (m: any) => {
      const nome = m.metrica.startsWith("disk_eta:") ? `${m.metrica.slice(9)} enche` : m.metrica.startsWith("disk:") ? `disco ${m.metrica.slice(5)}` : m.metrica === "mem" ? "memória" : m.metrica === "load" ? "carga por CPU" : m.metrica;
      const valor = m.metrica.startsWith("disk_eta:") ? `em ${Math.round(m.valor)} h` : m.metrica === "load" ? Number(m.valor).toFixed(2) : `${Math.round(m.valor)}%`;
      return `${nome} ${valor}`;
    };
    const dados = (u: any): string => {
      if (u.tipo === "galaxia") {
        const g: Galaxia = u.g;
        return `${g.titulo} · ${g.subtitulo}${g.contagem.semDado ? ` · ${g.contagem.semDado} sem telemetria` : ""}`;
      }
      if (u.tipo === "cluster") {
        const c: ClusterMapa = u.c;
        return `${c.cluster} · ${c.com_telemetria}/${c.total} com telemetria${c.workloads_fora ? ` · ${c.workloads_fora} workload fora` : ""}`;
      }
      if (u.tipo === "host") {
        const h = u.h;
        const fora = (h.medidas ?? []).filter((m: any) => m.sev !== "ok").map(medida);
        return `${h.hostname}${descreverNome(h.hostname) ? ` (${descreverNome(h.hostname)})` : ""} · ${h.papel ?? "sem papel"} · ${ROTULO_SEV[h.pior as Sev]}${fora.length ? ` · ${fora.join(", ")}` : ""}${h.protegido ? " · protegido" : ""}`;
      }
      if (u.tipo === "missao") return `missão ${u.missao.id} · ${u.missao.titulo}`;
      return "";
    };
    /** Texto da dica: os dados do astro e, no fim, como abri-lo (clique no mouse, segundo toque no toque). */
    const descrever = (u: any, toque: boolean): string => {
      const fim = convite(u.tipo, toque);
      return fim ? `${dados(u)} · ${fim}` : dados(u);
    };
    /** Mostra a dica perto do ponteiro, sem sair da caixa do mapa. */
    const mostrarDica = (o: any, ev: MouseEvent, toque: boolean) => {
      const r = host.getBoundingClientRect();
      dica.textContent = descrever(o.userData, toque);
      dica.classList.toggle("toque", toque);
      const x = ev.clientX - r.left + 12, y = ev.clientY - r.top + 12;
      dica.style.left = `${Math.max(4, Math.min(x, r.width - dica.offsetWidth - 4))}px`;
      dica.style.top = `${Math.max(4, Math.min(y, r.height - dica.offsetHeight - 4))}px`;
      dica.style.opacity = "1";
    };
    let paralaxe = 0;
    const aoMover = (ev: PointerEvent) => {
      const r = host.getBoundingClientRect();
      // No toque, mover o dedo é rolar: a dica fica como o toque deixou.
      if (ev.pointerType === "touch") return;
      paralaxe = ((ev.clientX - r.left) / r.width - 0.5) * 0.25;
      const o = anim ? null : acertar(ev);
      if (o) {
        mostrarDica(o, ev, false);
        renderer.domElement.style.cursor = "pointer";
      } else { dica.style.opacity = "0"; renderer.domElement.style.cursor = "default"; }
    };
    const aoSair = (ev: PointerEvent) => { if (ev.pointerType !== "touch") dica.style.opacity = "0"; };
    renderer.domElement.addEventListener("pointerdown", aoApertar);
    renderer.domElement.addEventListener("click", aoClicar);
    host.addEventListener("pointermove", aoMover);
    host.addEventListener("pointerleave", aoSair);

    const ajustar = () => {
      const w = host.clientWidth, h = host.clientHeight;
      renderer.setSize(w, h, false);
      rotulos.setSize(w, h);
      camera.aspect = w / Math.max(1, h);
      camera.updateProjectionMatrix();
      // Virou de em pé para deitado (ou o contrário): remonta o nível com a outra disposição.
      const emPe = camera.aspect < 0.85;
      if (emPe !== retrato) { retrato = emPe; if (atual) { anim = null; montar(atual); } }
      if (!anim) aplicar(final());
    };
    const obs = new ResizeObserver(ajustar);
    obs.observe(host);
    ajustar();

    const inicio = performance.now();
    let quadro = 0, ultimoQuadro = inicio, paralaxeSuave = 0;
    const loop = () => {
      quadro = requestAnimationFrame(loop);
      if (document.hidden) return;
      const ms = performance.now(), t = (ms - inicio) / 1000;
      const dt = Math.min(0.1, (ms - ultimoQuadro) / 1000);
      ultimoQuadro = ms;
      // Paralaxe amortecida (rico): some durante a viagem e volta sem tranco quando ela acaba.
      paralaxeSuave = rico ? amortecer(paralaxeSuave, anim ? 0 : paralaxe, dt, 4) : paralaxe;
      if (anim) {
        const x = Math.min(1, (ms - anim.t0) / anim.dur), k = anim.ease(x);
        camera.position.lerpVectors(anim.de.pos, anim.para.pos, k);
        olhar.lerpVectors(anim.de.olhar, anim.para.olhar, k);
        camera.fov = anim.de.fov + (anim.para.fov - anim.de.fov) * k;
        camera.updateProjectionMatrix();
        camera.lookAt(rico ? olhar.clone().setX(olhar.x + paralaxeSuave) : olhar);
        matEstrelas.size = anim.warp ? 0.18 + Math.sin(Math.PI * x) * 0.9 : 0.18;
        if (x >= 1) { const fim = anim.fim; anim = null; matEstrelas.size = 0.18; fim?.(); }
      } else {
        camera.lookAt(olhar.x + paralaxeSuave, olhar.y, olhar.z);
      }
      if (!quieto) {
        estrelas.rotation.y = t * 0.004;
        for (const gi of girar) gi.o.rotation.y = t * gi.vel;
        for (const p of pulsar) { const s = 1 + Math.sin(t * 4) * 0.18; p.malha.scale.setScalar(s); p.halo.scale.setScalar(s * 1.1); }
      }
      for (const o of orbitantes) {
        const a = o.ang + (quieto ? 0 : t * o.vel);
        o.o.position.set(Math.cos(a) * o.raio, 0, Math.sin(a) * o.raio);
        o.r.position.set(o.o.position.x, 0.5, o.o.position.z);
      }
      for (const s of satelites) {
        const a = quieto ? s.fase : t * s.vel + s.fase;
        s.o.position.set(s.centro.x + Math.cos(a) * s.raio, s.centro.y + Math.sin(a * 0.7) * 0.25, s.centro.z + Math.sin(a) * s.raio);
        s.o.rotation.y = t * 2;
      }
      renderer.render(mundo, camera);
      rotulos.render(mundo, camera);
    };
    loop();

    return () => {
      cancelAnimationFrame(quadro);
      pararTema();
      pararMovimento();
      obs.disconnect();
      renderer.domElement.removeEventListener("pointerdown", aoApertar);
      renderer.domElement.removeEventListener("click", aoClicar);
      host.removeEventListener("pointermove", aoMover);
      host.removeEventListener("pointerleave", aoSair);
      limpar();
      mundo.traverse((o: any) => { o.geometry?.dispose?.(); o.material?.dispose?.(); });
      renderer.dispose();
      // Devolve o contexto WebGL na hora: o fundo vivo e o mapa não disputam o limite do navegador.
      renderer.forceContextLoss();
      host.innerHTML = "";
      cena.current = null;
    };
  }, []);

  const chave = chaveNivel(nivelValido);
  useEffect(() => { cena.current?.mostrar({ clusters, missoes, modo, nivel: nivelValido }); }, [clusters, missoes, modo, chave]);
  useEffect(() => { aoMudar?.(nivelValido, modo); }, [chave, modo]);
  useEffect(() => { if (universo) setNivel({ tipo: "universo" }); }, [universo]);

  const trilha: Array<{ texto: string; ir?: Nivel }> = [{ texto: "Universo", ir: nivelValido.tipo === "universo" ? undefined : { tipo: "universo" } }];
  if (g && nivelValido.tipo !== "universo") trilha.push({ texto: g.titulo, ir: nivelValido.tipo === "cluster" ? { tipo: "galaxia", galaxia: g.chave } : undefined });
  if (c && nivelValido.tipo === "cluster") trilha.push({ texto: c.cluster });
  const descricao = nivelValido.tipo === "universo"
    ? `Mapa da infraestrutura: ${gs.length} galáxias ${modo === "ambiente" ? "por ambiente" : "por tecnologia e ambiente"}.`
    : nivelValido.tipo === "galaxia" ? `${g?.titulo}: ${g?.clusters.length} clusters.` : `${c?.cluster}: ${c?.total} hosts.`;
  const legenda = (nivelValido.tipo === "universo"
    ? `${modo === "ambiente" ? "DEV → HMG → PRD" : "linhas por tecnologia · colunas DEV → HMG → PRD"}`
    : nivelValido.tipo === "galaxia" ? "fileiras por tecnologia"
    : `${c ? nomeTecnologia(tecnologiaDe(c.cluster)) : ""} · órbitas por papel`) + ` · ${legendaDoMapa(nivelValido.tipo, toque)}`;

  return (
    <div ref={raiz} className={`mapa-estelar${cheia ? " tela-cheia" : ""}`}>
      <div ref={caixa} className="mapa-cena" role="img" aria-label={`${descricao} ${missoes.length} missões ativas.`} />
      <div className="mapa-controles">
        <nav className="mapa-trilha" aria-label="Nível do mapa">
          {trilha.map((p, i) => (
            <span key={i}>
              {i > 0 && <span className="sep" aria-hidden="true">›</span>}
              {p.ir ? <button onClick={() => setNivel(p.ir!)}>{p.texto}</button> : <span className="aqui">{p.texto}</span>}
            </span>
          ))}
          {nivelValido.tipo !== "universo" && <button className="voltar" onClick={subir} title="Voltar um nível (Esc)">voltar</button>}
        </nav>
        <div className="mapa-modo" role="group" aria-label="Organizar galáxias">
          <button className={modo === "ambiente" ? "ativo" : ""} aria-pressed={modo === "ambiente"} onClick={() => trocarModo("ambiente")}>por ambiente</button>
          <button className={modo === "tecnologia" ? "ativo" : ""} aria-pressed={modo === "tecnologia"} onClick={() => trocarModo("tecnologia")}>tecnologia e ambiente</button>
        </div>
        <button className="mapa-cheia" aria-pressed={cheia} onClick={() => void alternarCheia()} title={cheia ? "Sair da tela cheia (Esc)" : t("mapa.tela-cheia.abrir")}>
          {cheia ? "sair da tela cheia" : "tela cheia"}
        </button>
      </div>
      <MarcaAtlas semAlvo={missoes.filter((m) => !alvoDaMissao(m.contexto_ref, clusters)).length} />
      <div className="mapa-legenda">{legenda}{nivelValido.tipo === "cluster" && c && <> · <a href={`#configuracao?cluster=${encodeURIComponent(c.cluster)}`}>configurar as conexões deste cluster</a></>}</div>
    </div>
  );
}
