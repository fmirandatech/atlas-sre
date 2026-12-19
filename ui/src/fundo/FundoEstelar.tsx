/**
 * Fundo vivo em three.js (carregado sob demanda por Fundo.tsx): um campo de estrelas com
 * profundidade que deriva devagar na direção de quem olha, com paralaxe leve pelo ponteiro.
 * A cada troca de área (hashchange) a nave dá um salto curto: a velocidade sobe e assenta numa
 * mola, sem passar do ponto. No desenho "nebulosa", nuvens suaves de cor ficam atrás das estrelas.
 *
 * Cuidados: cores lidas do tema (cor()); pausa com a aba oculta; quadros limitados quando nada
 * acontece; versão leve no celular (menos estrelas, densidade de pixels 1); sem WebGL, avisa e
 * sai (o fundo parado fica); ao desmontar, libera geometrias, texturas e o contexto WebGL.
 */
import { useEffect, useRef } from "react";
import * as THREE from "three";
import { cor, misturar } from "../tema.ts";
import { parametrosDoFundo, amortecer, type DecisaoDoMovimento } from "../movimento-logica.ts";

/** Profundidade do túnel de estrelas e o raio em volta do eixo de quem olha. */
const FUNDO = 120, RAIO = 60;
const VEL_DERIVA = 1.2; // unidades por segundo, quase parado

/** Textura redonda e macia para cada estrela (branca do tema; a cor vem de cada vértice). */
function texturaRedonda(centro: string): THREE.CanvasTexture {
  const c = document.createElement("canvas");
  c.width = c.height = 64;
  const g = c.getContext("2d")!;
  const grad = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  grad.addColorStop(0, centro);
  grad.addColorStop(0.25, centro);
  grad.addColorStop(1, "transparent");
  g.fillStyle = grad;
  g.fillRect(0, 0, 64, 64);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export default function FundoEstelar({ decisao, aoFalhar }: { decisao: DecisaoDoMovimento; aoFalhar: () => void }) {
  const caixa = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const host = caixa.current!;
    const p = parametrosDoFundo(decisao, devicePixelRatio);
    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({ antialias: false, alpha: true, powerPreference: "low-power" });
    } catch {
      aoFalhar();
      return;
    }
    renderer.setPixelRatio(p.pixelRatio);
    renderer.setClearColor(cor("fundo") ?? "black", 0);
    const canvas = renderer.domElement;
    host.appendChild(canvas);
    // Contexto perdido pelo navegador (placa de vídeo reiniciada etc.): fica o fundo parado.
    const perdeu = (e: Event) => { e.preventDefault(); aoFalhar(); };
    canvas.addEventListener("webglcontextlost", perdeu);

    const fundo = cor("fundo") ?? "black";
    const brilho = cor("brilho") ?? "white";
    const tons = [brilho, brilho, brilho, misturar(brilho, cor("acento") ?? brilho, 0.55), misturar(brilho, cor("informacao") ?? brilho, 0.6), misturar(brilho, cor("missao") ?? brilho, 0.65)]
      .map((c) => new THREE.Color(c));

    const cena = new THREE.Scene();
    // A névoa da cor do fundo apaga as estrelas ao longe: elas surgem devagar, sem piscar.
    cena.fog = new THREE.Fog(fundo, FUNDO * 0.35, FUNDO);
    const camera = new THREE.PerspectiveCamera(62, 1, 0.1, FUNDO + 10);

    // Estrelas num túnel em volta do eixo z; andam para +z e voltam ao fundo quando passam da câmera.
    const n = p.estrelas;
    const pos = new Float32Array(n * 3), cores = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      const r = 4 + Math.sqrt(Math.random()) * RAIO, a = Math.random() * Math.PI * 2;
      pos.set([Math.cos(a) * r, Math.sin(a) * r * 0.7, -Math.random() * FUNDO], i * 3);
      const c = tons[i % tons.length].clone().multiplyScalar(0.55 + Math.random() * 0.45);
      cores.set([c.r, c.g, c.b], i * 3);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    geo.setAttribute("color", new THREE.BufferAttribute(cores, 3));
    const textura = texturaRedonda(brilho);
    const mat = new THREE.PointsMaterial({
      size: decisao.leve ? 0.7 : 0.55, map: textura, vertexColors: true, transparent: true, depthWrite: false,
      opacity: 0.35 + 0.5 * decisao.intensidade, blending: THREE.AdditiveBlending, sizeAttenuation: true,
    });
    const estrelas = new THREE.Points(geo, mat);
    cena.add(estrelas);

    // Nebulosa: poucas nuvens grandes e transparentes, nas cores do tema, bem ao fundo.
    const nuvens: THREE.Sprite[] = [];
    const texNuvem = p.nebulosa ? texturaRedonda(brilho) : null;
    if (texNuvem) {
      const corNuvem = [cor("acento"), cor("missao"), cor("informacao"), cor("saude")].filter(Boolean) as string[];
      for (let i = 0; i < (decisao.leve ? 3 : 5); i++) {
        const s = new THREE.Sprite(new THREE.SpriteMaterial({
          map: texNuvem, color: new THREE.Color(corNuvem[i % corNuvem.length]), transparent: true, depthWrite: false,
          opacity: 0.05 + 0.07 * decisao.intensidade, blending: THREE.AdditiveBlending, fog: false,
        }));
        const escala = 60 + Math.random() * 50;
        s.scale.set(escala, escala * 0.7, 1);
        s.position.set((Math.random() - 0.5) * 120, (Math.random() - 0.5) * 50, -FUNDO * 0.85);
        s.material.rotation = Math.random() * Math.PI;
        nuvens.push(s);
        cena.add(s);
      }
    }

    const ajustar = () => {
      const w = innerWidth, h = innerHeight;
      renderer.setSize(w, h, false);
      camera.aspect = w / Math.max(1, h);
      camera.updateProjectionMatrix();
    };
    ajustar();
    addEventListener("resize", ajustar);

    // Paralaxe: o ponteiro (só mouse/caneta) puxa a câmera de leve; ela chega amortecida.
    let alvoX = 0, alvoY = 0, camX = 0, camY = 0;
    const aoMover = (e: PointerEvent) => {
      if (e.pointerType === "touch") return;
      alvoX = (e.clientX / innerWidth - 0.5) * 2;
      alvoY = (e.clientY / innerHeight - 0.5) * 2;
      acordar();
    };
    addEventListener("pointermove", aoMover, { passive: true });

    // Salto curto na troca de área: um impulso de velocidade que assenta na mola.
    let vel = VEL_DERIVA, impulso = 0;
    const aoTrocar = () => { impulso = p.salto; acordar(); };
    addEventListener("hashchange", aoTrocar);

    let quadro = 0, ultimo = performance.now(), ultimoDesenho = 0;
    const intervaloParado = 1000 / p.quadrosParado;
    const laco = (agora: number) => {
      quadro = requestAnimationFrame(laco);
      const dt = Math.min(0.1, (agora - ultimo) / 1000);
      ultimo = agora;
      // O impulso decai rápido; a velocidade segue o impulso com um pouco de atraso (a mola).
      impulso = amortecer(impulso, 0, dt, 3.2);
      vel = amortecer(vel, VEL_DERIVA + impulso * 6, dt, 6);
      camX = amortecer(camX, alvoX * 1.4, dt, 2.5);
      camY = amortecer(camY, -alvoY * 0.9, dt, 2.5);
      const ocupado = impulso > 0.05 || Math.abs(camX - alvoX * 1.4) > 0.01 || Math.abs(camY + alvoY * 0.9) > 0.01;
      // Sem nada acontecendo, só a deriva: desenha menos vezes por segundo.
      if (!ocupado && agora - ultimoDesenho < intervaloParado) return;
      const passo = vel * (ocupado ? dt : Math.max(dt, (agora - ultimoDesenho) / 1000));
      ultimoDesenho = agora;
      const arr = geo.attributes.position.array as Float32Array;
      for (let i = 2; i < arr.length; i += 3) {
        arr[i] += passo;
        if (arr[i] > 0.5) arr[i] -= FUNDO;
      }
      geo.attributes.position.needsUpdate = true;
      for (const s of nuvens) s.material.rotation += passo * 0.0015;
      camera.position.set(camX, camY, 0);
      camera.lookAt(camX * 0.6, camY * 0.6, -FUNDO);
      // No salto o campo de visão abre um pouco: dá a sensação de avanço sem esticar nada.
      camera.fov = 62 + Math.min(10, impulso * 0.9);
      camera.updateProjectionMatrix();
      renderer.render(cena, camera);
    };
    let rodando = false;
    function acordar() { if (!rodando && !document.hidden) { rodando = true; ultimo = performance.now(); quadro = requestAnimationFrame(laco); } }
    const parar = () => { rodando = false; cancelAnimationFrame(quadro); };
    // Aba oculta: para de desenhar; ao voltar, retoma de onde estava.
    const aoVisibilidade = () => { if (document.hidden) parar(); else acordar(); };
    document.addEventListener("visibilitychange", aoVisibilidade);
    // Entrada: as estrelas acendem enquanto a nave chega (um salto pequeno).
    impulso = p.salto * 0.5;
    acordar();

    return () => {
      parar();
      removeEventListener("resize", ajustar);
      removeEventListener("pointermove", aoMover);
      removeEventListener("hashchange", aoTrocar);
      document.removeEventListener("visibilitychange", aoVisibilidade);
      canvas.removeEventListener("webglcontextlost", perdeu);
      geo.dispose();
      mat.dispose();
      textura.dispose();
      texNuvem?.dispose();
      for (const s of nuvens) s.material.dispose();
      renderer.dispose();
      // Devolve o contexto WebGL na hora (o navegador limita quantos ficam abertos).
      renderer.forceContextLoss();
      canvas.remove();
    };
    // A cena é refeita pela key do componente (Fundo.tsx), não por estas dependências.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return <div ref={caixa} className="fundo-3d" />;
}
