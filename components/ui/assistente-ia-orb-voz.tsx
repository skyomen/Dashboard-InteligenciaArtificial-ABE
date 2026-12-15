'use client';

import { useEffect, useRef, type MutableRefObject } from 'react';
import { Mesh, Program, Renderer, Triangle, Vec3, type OGLRenderingContext } from 'ogl';
import { cn } from '@/lib/utils';

/**
 * Preset visual de cada estado do turno de voz (V0-V10, `TurnoVozIA`,
 * DEC-0100). `vel` é a velocidade base de rotação, `reage` modula o quanto
 * a amplitude (microfone ou Polly) acelera a rotação e aciona hover/brilho
 * reativo, `brilho` multiplica a cor final e `ouro` (0..1) mistura a
 * família dourada por cima do azul institucional — só o preset `gravando`
 * usa `ouro: 1` (operador falando).
 */
export type PresetOrbVoz =
  | 'ocioso'
  | 'preparo'
  | 'gravando'
  | 'transcrevendo'
  | 'pensando'
  | 'sintetizando'
  | 'falando'
  | 'parado'
  | 'erro';

type ConfigPresetOrbVoz = {
  vel: number;
  reage: number;
  brilho: number;
  ouro: number;
};

/** Valores exatos do protótipo aprovado — não inventar outros aqui. */
const PRESETS_ORB_VOZ: Record<PresetOrbVoz, ConfigPresetOrbVoz> = {
  ocioso: { vel: 0.07, reage: 0.04, brilho: 0.8, ouro: 0 },
  preparo: { vel: 0.12, reage: 0.05, brilho: 0.72, ouro: 0 },
  gravando: { vel: 0.26, reage: 0.6, brilho: 1.0, ouro: 1 },
  transcrevendo: { vel: 0.18, reage: 0.16, brilho: 0.92, ouro: 0.55 },
  pensando: { vel: 0.62, reage: 0.0, brilho: 0.95, ouro: 0 },
  sintetizando: { vel: 0.34, reage: 0.0, brilho: 0.88, ouro: 0 },
  falando: { vel: 0.3, reage: 0.78, brilho: 1.06, ouro: 0 },
  parado: { vel: 0.05, reage: 0.0, brilho: 0.62, ouro: 0 },
  erro: { vel: 0.04, reage: 0.0, brilho: 0.48, ouro: 0 },
};

/**
 * Orb reativo a áudio do painel de voz — WebGL (shader GLSL com ruído
 * simplex), adaptado de um componente de referência do 21st.dev
 * (`voice-powered-orb`, lib `ogl`). Correção de rumo pedida pelo usuário
 * (viu o vídeo de um "núcleo esférico com partículas" e, depois de ver um
 * componente pronto, preferiu a versão WebGL de verdade em vez da constelação
 * CSS 2D que veio antes dela nesta mesma tarefa) — ver DEC-0093/relatório da
 * tarefa pelo histórico completo das correções de rumo.
 *
 * Adaptações obrigatórias em relação à referência (não é cópia crua):
 * 1. Sem shadcn/Radix — `cn()` próprio em `lib/utils.ts`, sem instalar
 *    `class-variance-authority`/`@radix-ui/react-slot`.
 * 2. Cores só da família do azul institucional (`#153981`, DEC-0094) — nunca
 *    o roxo/ciano do componente original.
 * 3. A amplitude lida de `amplitudeRef.current` (0..1) não vem mais só do
 *    áudio de saída da IA: o modo voz foi reescrito turno-a-turno (V0-V10,
 *    pipeline Transcribe→Bedrock→Polly em `lib/ia-voz.ts#TurnoVozIA`,
 *    DEC-0100 — a sessão WebRTC/voz-remota anterior não existe mais). Nos
 *    estados de gravação/transcrição (V2/V3) a amplitude vem do MICROFONE DO
 *    OPERADOR; no estado de fala (V6) vem do áudio do Polly tocando de
 *    volta. Em qualquer caso este componente só LÊ a ref — nunca abre
 *    microfone nem stream de áudio por conta própria. Sem amplitude
 *    (preset parado, ou turno ainda sem áudio), rotação idle lenta e
 *    constante conforme o preset corrente.
 * 4. Tamanho compacto (a mesma área que a constelação/overlay ocuparia no
 *    painel), não o orb de demo em 384px.
 * 5. `prefers-reduced-motion`: renderiza UM frame estático e para — não
 *    atualiza `iTime`/`rot` por frame. Ao trocar de preset nesse modo, um
 *    `useEffect` dedicado redesenha um novo frame estático (senão o orb
 *    fica congelado com a cor do estado anterior).
 * 6. Só monta (abre o contexto WebGL) enquanto o chamador decidir — aqui
 *    controlado por renderização condicional em `assistente-flutuante.tsx`
 *    (`{faseOrb === 'falando' && <AssistenteIaOrbVoz .../>}`), nunca em
 *    background nem global na página. O cleanup do `useEffect` libera o
 *    contexto WebGL (`WEBGL_lose_context`) e remove o canvas sempre que
 *    desmonta.
 * 7. Variante dourada: o preset `gravando` (operador falando, DEC-0100)
 *    mistura a família de cor `ouroColor1/2/3` por cima do azul
 *    institucional via uniform `ouro`. Trocar de preset NUNCA recria o
 *    contexto WebGL — o preset corrente fica numa ref, lida a cada frame
 *    do loop de render, igual a `amplitudeRef`.
 */
export function AssistenteIaOrbVoz({
  className,
  amplitudeRef,
  reduzMovimento,
  preset = 'ocioso',
}: {
  className?: string;
  /** Lido a cada frame do loop de render — nunca dirigido por re-render do
   * React (mesmo motivo do `--amp` em CSS: até 30fps, sem laço de layout). */
  amplitudeRef: MutableRefObject<number>;
  reduzMovimento: boolean;
  /** Preset visual do turno de voz corrente (V0-V10). Trocar o preset NUNCA
   * recria o contexto WebGL — fica numa ref lida pelo loop de render. */
  preset?: PresetOrbVoz;
}) {
  const ctnDom = useRef<HTMLDivElement>(null);
  const presetRef = useRef<PresetOrbVoz>(preset);
  const desenharRef = useRef<((t: number) => void) | null>(null);

  const vert = /* glsl */ `
    precision highp float;
    attribute vec2 position;
    attribute vec2 uv;
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = vec4(position, 0.0, 1.0);
    }
  `;

  const frag = /* glsl */ `
    precision highp float;

    uniform float iTime;
    uniform vec3 iResolution;
    uniform float hover;
    uniform float rot;
    uniform float hoverIntensity;
    uniform float ouro;
    uniform float brilho;
    uniform float reage;
    varying vec2 vUv;

    vec3 hash33(vec3 p3) {
      p3 = fract(p3 * vec3(0.1031, 0.11369, 0.13787));
      p3 += dot(p3, p3.yxz + 19.19);
      return -1.0 + 2.0 * fract(vec3(
        p3.x + p3.y,
        p3.x + p3.z,
        p3.y + p3.z
      ) * p3.zyx);
    }

    float snoise3(vec3 p) {
      const float K1 = 0.333333333;
      const float K2 = 0.166666667;
      vec3 i = floor(p + (p.x + p.y + p.z) * K1);
      vec3 d0 = p - (i - (i.x + i.y + i.z) * K2);
      vec3 e = step(vec3(0.0), d0 - d0.yzx);
      vec3 i1 = e * (1.0 - e.zxy);
      vec3 i2 = 1.0 - e.zxy * (1.0 - e);
      vec3 d1 = d0 - (i1 - K2);
      vec3 d2 = d0 - (i2 - K1);
      vec3 d3 = d0 - 0.5;
      vec4 h = max(0.6 - vec4(
        dot(d0, d0),
        dot(d1, d1),
        dot(d2, d2),
        dot(d3, d3)
      ), 0.0);
      vec4 n = h * h * h * h * vec4(
        dot(d0, hash33(i)),
        dot(d1, hash33(i + i1)),
        dot(d2, hash33(i + i2)),
        dot(d3, hash33(i + 1.0))
      );
      return dot(vec4(31.316), n);
    }

    vec4 extractAlpha(vec3 colorIn) {
      float a = max(max(colorIn.r, colorIn.g), colorIn.b);
      return vec4(colorIn.rgb / (a + 1e-5), a);
    }

    /* Família do azul institucional (#153981, DEC-0094) -- nunca o roxo/ciano
       do componente de referencia. color1 = acento claro (hsl(217 62% 60%)),
       color2 = azul palido desaturado, color3 = navy profundo (base/sombra). */
    const vec3 baseColor1 = vec3(0.321569, 0.501961, 0.800000);
    const vec3 baseColor2 = vec3(0.560784, 0.682353, 0.870588);
    const vec3 baseColor3 = vec3(0.043137, 0.117647, 0.258824);

    /* Família dourada (DEC-0100) -- só entra misturada via uniform ouro,
       no preset "gravando" (operador falando). Valores do protótipo
       aprovado, --orb-ouro-*. */
    const vec3 ouroColor1 = vec3(0.556863, 0.439216, 0.184314); // #8E702F
    const vec3 ouroColor2 = vec3(0.878431, 0.737255, 0.415686); // #E0BC6A
    const vec3 ouroColor3 = vec3(0.164706, 0.125490, 0.031373); // #2A2008

    const float innerRadius = 0.6;
    const float noiseScale = 0.65;

    float light1(float intensity, float attenuation, float dist) {
      return intensity / (1.0 + dist * attenuation);
    }

    float light2(float intensity, float attenuation, float dist) {
      return intensity / (1.0 + dist * dist * attenuation);
    }

    vec4 draw(vec2 uv) {
      float ang = atan(uv.y, uv.x);
      float len = length(uv);
      float invLen = len > 0.0 ? 1.0 / len : 0.0;

      vec3 c1 = mix(baseColor1, ouroColor1, ouro);
      vec3 c2 = mix(baseColor2, ouroColor2, ouro);
      vec3 c3 = mix(baseColor3, ouroColor3, ouro);

      float n0 = snoise3(vec3(uv * noiseScale, iTime * 0.5)) * 0.5 + 0.5;
      float r0 = mix(mix(innerRadius, 1.0, 0.4), mix(innerRadius, 1.0, 0.6), n0);
      float d0 = distance(uv, (r0 * invLen) * uv);
      float v0 = light1(1.0, 10.0, d0);
      v0 *= smoothstep(r0 * 1.05, r0, len);
      float cl = cos(ang + iTime * 2.0) * 0.5 + 0.5;

      float a = iTime * -1.0;
      vec2 pos = vec2(cos(a), sin(a)) * r0;
      float d = distance(uv, pos);
      float v1 = light2(1.5, 5.0, d);
      v1 *= light1(1.0, 50.0, d0);

      float v2 = smoothstep(1.0, mix(innerRadius, 1.0, n0 * 0.5), len);
      float v3 = smoothstep(innerRadius, mix(innerRadius, 1.0, 0.5), len);

      vec3 col = mix(c1, c2, cl);
      col = mix(c3, col, v0);
      col = (col + v1) * v2 * v3;
      col *= brilho;
      col = clamp(col, 0.0, 1.0);

      return extractAlpha(col);
    }

    vec4 mainImage(vec2 fragCoord) {
      vec2 center = iResolution.xy * 0.5;
      float size = min(iResolution.x, iResolution.y);
      vec2 uv = (fragCoord - center) / size * 2.0;

      float angle = rot;
      float s = sin(angle);
      float c = cos(angle);
      uv = vec2(c * uv.x - s * uv.y, s * uv.x + c * uv.y);

      uv.x += hover * hoverIntensity * 0.1 * sin(uv.y * 10.0 + iTime);
      uv.y += hover * hoverIntensity * 0.1 * sin(uv.x * 10.0 + iTime);

      return draw(uv);
    }

    void main() {
      vec2 fragCoord = vUv * iResolution.xy;
      vec4 col = mainImage(fragCoord);
      gl_FragColor = vec4(col.rgb * col.a, col.a);
    }
  `;

  useEffect(() => {
    const container = ctnDom.current;
    if (!container) return;

    let renderer: Renderer | null = null;
    let gl: OGLRenderingContext | null = null;
    let rafId: number | null = null;
    let program: Program | null = null;
    let resize: (() => void) | null = null;

    try {
      renderer = new Renderer({ alpha: true, premultipliedAlpha: false, antialias: true, dpr: Math.min(window.devicePixelRatio || 1, 2) });
      gl = renderer.gl;
      gl.clearColor(0, 0, 0, 0);
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);

      while (container.firstChild) container.removeChild(container.firstChild);
      container.appendChild(gl.canvas);

      const geometry = new Triangle(gl);
      program = new Program(gl, {
        vertex: vert,
        fragment: frag,
        uniforms: {
          iTime: { value: 0 },
          iResolution: { value: new Vec3(gl.canvas.width, gl.canvas.height, gl.canvas.width / gl.canvas.height) },
          hover: { value: 0 },
          rot: { value: 0 },
          hoverIntensity: { value: 0 },
          ouro: { value: 0 },
          brilho: { value: 1 },
          reage: { value: 0 },
        },
      });

      const mesh = new Mesh(gl, { geometry, program });

      resize = () => {
        if (!container || !renderer || !gl || !program) return;
        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        const width = container.clientWidth;
        const height = container.clientHeight;
        if (width === 0 || height === 0) return;
        renderer.setSize(width * dpr, height * dpr);
        gl.canvas.style.width = `${width}px`;
        gl.canvas.style.height = `${height}px`;
        program.uniforms.iResolution.value.set(gl.canvas.width, gl.canvas.height, gl.canvas.width / gl.canvas.height);
      };
      window.addEventListener('resize', resize);
      resize();

      let ultimoTempo = 0;
      let rotacaoAtual = 0;

      const desenhar = (t: number) => {
        if (!program || !renderer || !gl) return;
        const preset = PRESETS_ORB_VOZ[presetRef.current];
        const dt = (t - ultimoTempo) * 0.001;
        ultimoTempo = t;
        program.uniforms.iTime.value = t * 0.001;
        program.uniforms.ouro.value = preset.ouro;
        program.uniforms.brilho.value = preset.brilho;
        program.uniforms.reage.value = preset.reage;

        const amplitude = reduzMovimento ? 0 : Math.max(0, Math.min(1, amplitudeRef.current));
        const velocidade = preset.vel + amplitude * preset.reage * 1.2;
        if (!reduzMovimento && amplitude > 0.05) rotacaoAtual += dt * velocidade;
        program.uniforms.rot.value = rotacaoAtual;
        program.uniforms.hover.value = Math.min(amplitude * preset.reage * 2.0, 1.0);
        program.uniforms.hoverIntensity.value = Math.min(amplitude * preset.reage * 0.8, 0.8);

        gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
        renderer.render({ scene: mesh });
      };
      desenharRef.current = desenhar;

      if (reduzMovimento) {
        // Regra dura de prefers-reduced-motion: UM frame estático, nunca um
        // loop de rAF — a legibilidade de "falando" fica só por conta do
        // anel/badge ao redor, que já tratam reduced-motion à parte.
        desenhar(0);
      } else {
        const loop = (t: number) => {
          desenhar(t);
          rafId = requestAnimationFrame(loop);
        };
        rafId = requestAnimationFrame(loop);
      }
    } catch (erro) {
      console.error('Não foi possível inicializar o orb de voz (WebGL).', erro);
    }

    return () => {
      if (rafId !== null) cancelAnimationFrame(rafId);
      if (resize) window.removeEventListener('resize', resize);
      if (container && gl?.canvas && container.contains(gl.canvas)) {
        try {
          container.removeChild(gl.canvas);
        } catch {
          // Container já desmontado pelo React — nada a limpar.
        }
      }
      gl?.getExtension('WEBGL_lose_context')?.loseContext();
      desenharRef.current = null;
    };
    // CRÍTICO: `preset` NÃO entra nestas deps — trocar de preset não pode
    // destruir/recriar o contexto WebGL (seriam 9 recriações por turno de
    // voz). O preset corrente fica em `presetRef`, atualizado pelo
    // `useEffect` abaixo e lido a cada frame dentro de `desenhar`.
  }, [amplitudeRef, reduzMovimento]);

  // Mantém a ref do preset em dia (sem disparar o effect acima) e, no modo
  // reduced-motion — onde não há loop de rAF —, redesenha um frame estático
  // a cada troca de preset, senão o orb fica congelado com a cor antiga.
  useEffect(() => {
    presetRef.current = preset;
    if (reduzMovimento) {
      desenharRef.current?.(0);
    }
  }, [preset, reduzMovimento]);

  return <div ref={ctnDom} className={cn('ia-orb-voz-canvas', className)} aria-hidden="true" />;
}
