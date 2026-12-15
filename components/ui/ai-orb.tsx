'use client';

/**
 * Orb animado da assistente de IA, adaptado do componente "AI Orb" do 21st.dev
 * (@osagi/components/ai-orb), que desenha com a biblioteca `thinking-orbs`.
 *
 * Diferenças em relação ao original, para caber neste projeto:
 * - usa `framer-motion` (já instalado) em vez do pacote `motion`, e o `cn` de
 *   `lib/utils.ts` em vez de `clsx` + `tailwind-merge` (o projeto não usa shadcn);
 * - as cores vêm dos tokens do tema daqui, que guardam só o trio HSL
 *   (`--primary: 220 71% 30%`), por isso o tom é lido como `hsl(var(--primary))`;
 * - rótulos de acessibilidade em português;
 * - tamanho `xl` para o palco do modo voz: a biblioteca só tem desenhos afinados
 *   para 20, 32 e 64 px, então o `xl` desenha em 64 px e amplia com CSS.
 */

import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import { type ComponentProps, type RefObject, useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { type OrbState, ThinkingOrb } from 'thinking-orbs';
import { cn } from '@/lib/utils';

// ---------------------------------------------------------------- estados

/** O que a assistente está fazendo. As telas falam nestes estados; só a tabela abaixo conhece as animações. */
export const AI_ORB_STATES = [
  'idle',
  'listening',
  'thinking',
  'reasoning',
  'tool-call',
  'tool-result',
  'streaming',
  'speaking',
  'waiting-approval',
  'error',
  'done',
] as const;

export type AiOrbState = (typeof AI_ORB_STATES)[number];

/** Tom do orb, sempre um token do tema. */
export type AiOrbTone = 'muted' | 'primary' | 'attention' | 'critical';

type OrbVisual = {
  orb: OrbState;
  tone: AiOrbTone;
  /** Multiplicador da velocidade afinada da biblioteca. */
  speed: number;
  /** Quadro parado em vez de animação. */
  paused: boolean;
  /** Estado de repouso: mexe por `settleMs` depois que começa e depois fica parado. */
  settles: boolean;
};

const CALMO = 0.6;

const VISUALS: Record<AiOrbState, OrbVisual> = {
  done: { orb: 'breathing', paused: false, settles: true, speed: CALMO, tone: 'primary' },
  error: { orb: 'breathing', paused: true, settles: false, speed: 1, tone: 'critical' },
  idle: { orb: 'breathing', paused: false, settles: true, speed: CALMO, tone: 'primary' },
  listening: { orb: 'listening', paused: false, settles: false, speed: 1, tone: 'attention' },
  reasoning: { orb: 'solving', paused: false, settles: false, speed: 1, tone: 'primary' },
  streaming: { orb: 'composing', paused: false, settles: false, speed: 1, tone: 'primary' },
  speaking: { orb: 'weaving', paused: false, settles: false, speed: 1, tone: 'primary' },
  thinking: { orb: 'working', paused: false, settles: false, speed: 1, tone: 'primary' },
  'tool-call': { orb: 'searching', paused: false, settles: false, speed: 1, tone: 'primary' },
  'tool-result': { orb: 'connecting', paused: false, settles: false, speed: 1, tone: 'primary' },
  'waiting-approval': { orb: 'shaping', paused: false, settles: true, speed: 0.8, tone: 'attention' },
};

/** Cor CSS de cada tom, lida dos tokens do tema (`app/globals.css`). */
const CORES_DO_TOM: Record<AiOrbTone, string> = {
  attention: 'hsl(var(--accent))',
  critical: 'hsl(var(--danger))',
  muted: 'hsl(var(--muted-foreground))',
  primary: 'hsl(var(--primary))',
};

export const AI_ORB_LABELS: Record<AiOrbState, string> = {
  done: 'A assistente terminou',
  error: 'A assistente encontrou um erro',
  idle: 'A assistente está pronta',
  listening: 'A assistente está ouvindo',
  reasoning: 'A assistente está raciocinando',
  streaming: 'A assistente está escrevendo a resposta',
  speaking: 'A assistente está falando',
  thinking: 'A assistente está pensando',
  'tool-call': 'A assistente está consultando a carteira',
  'tool-result': 'A assistente está lendo o resultado da consulta',
  'waiting-approval': 'A assistente está esperando a sua resposta',
};

// ---------------------------------------------------------------- cor do tema

/**
 * O orb pinta num canvas e recebe a cor em hex; o tema define cores em HSL.
 * O navegador resolve a cor num elemento escondido e um canvas 1×1 converte
 * para hex. Relê quando o `<html>` muda de classe, estilo ou `data-theme`.
 */
function observarTema(aoMudar: () => void): () => void {
  const observador = new MutationObserver(aoMudar);
  observador.observe(document.documentElement, { attributeFilter: ['class', 'style', 'data-theme'], attributes: true });
  const esquema = window.matchMedia('(prefers-color-scheme: dark)');
  esquema.addEventListener('change', aoMudar);
  return () => {
    observador.disconnect();
    esquema.removeEventListener('change', aoMudar);
  };
}

let pintor: CanvasRenderingContext2D | null | undefined;

function resolverCor(corCss: string, anfitriao: HTMLElement): string | undefined {
  const sonda = document.createElement('span');
  sonda.style.display = 'none';
  sonda.style.color = corCss;
  // Dentro do orb, para valer também um tema aplicado num contêiner.
  anfitriao.append(sonda);
  const calculada = getComputedStyle(sonda).color;
  sonda.remove();
  if (pintor === undefined) {
    const canvas = document.createElement('canvas');
    canvas.width = 1;
    canvas.height = 1;
    pintor = canvas.getContext('2d', { willReadFrequently: true });
  }
  if (!(pintor && calculada)) return undefined;
  pintor.clearRect(0, 0, 1, 1);
  pintor.fillStyle = 'transparent';
  pintor.fillStyle = calculada;
  pintor.fillRect(0, 0, 1, 1);
  const [r, g, b, a] = pintor.getImageData(0, 0, 1, 1).data;
  if (!a) return undefined;
  return `#${[r, g, b].map((canal) => canal.toString(16).padStart(2, '0')).join('')}`;
}

/** Hex da cor do tom, lido onde o orb está; `undefined` até montar. */
function useCorDoOrb(anfitriao: RefObject<HTMLElement | null>, tom: AiOrbTone, corCss?: string): string | undefined {
  const [cor, setCor] = useState<string | undefined>(undefined);
  const ler = useCallback(() => {
    if (anfitriao.current) setCor(resolverCor(corCss ?? CORES_DO_TOM[tom], anfitriao.current));
  }, [anfitriao, corCss, tom]);
  useEffect(() => {
    ler();
    return observarTema(ler);
  }, [ler]);
  return cor;
}

const semAssinatura = () => () => undefined;

// ---------------------------------------------------------------- componente

const TAMANHOS = {
  xl: { caixa: 112, desenho: 64 as const, ponto: 0.85 },
  lg: { caixa: 64, desenho: 64 as const, ponto: 1 },
  md: { caixa: 32, desenho: 32 as const, ponto: 1.15 },
  sm: { caixa: 20, desenho: 20 as const, ponto: 1.3 },
} as const;

export type AiOrbProps = Omit<ComponentProps<'span'>, 'aria-hidden' | 'aria-label' | 'children' | 'role'> & {
  state: AiOrbState;
  /** `sm` 20 px (junto do texto), `md` 32 px, `lg` 64 px, `xl` 112 px (palco da voz). */
  size?: keyof typeof TAMANHOS;
  /** Nome acessível; por padrão, uma frase que descreve o estado. */
  label?: string;
  /** Esconde do leitor de tela quando um texto ao lado já diz o mesmo. */
  decorative?: boolean;
  /** Cor CSS que substitui a cor do estado, ex.: `hsl(var(--accent))`. */
  color?: string;
  /** Quanto tempo um estado de repouso continua se mexendo antes de parar, em ms. Padrão 5000. */
  settleMs?: number;
};

/** `true` quando um estado de repouso já durou `settleMs`; qualquer troca de estado recomeça. */
function useAssentado(estado: AiOrbState, assenta: boolean, settleMs: number) {
  const [estadoAssentado, setEstadoAssentado] = useState<AiOrbState | null>(null);
  useEffect(() => {
    setEstadoAssentado(null);
    if (!assenta) return;
    const temporizador = setTimeout(() => setEstadoAssentado(estado), settleMs);
    return () => clearTimeout(temporizador);
  }, [settleMs, assenta, estado]);
  return assenta && estadoAssentado === estado;
}

/**
 * Indicador animado do estado da assistente. Recebe o que a assistente está
 * fazendo; o orb escolhe a animação, o ritmo e a cor do tema, e faz a transição
 * entre animações. Estados de repouso param depois de alguns segundos (WCAG
 * 2.2.2), e `prefers-reduced-motion` recebe um quadro parado.
 */
export function AiOrb({ state, size = 'lg', label, decorative = false, color, settleMs = 5000, className, style, ...rest }: AiOrbProps) {
  const visual = VISUALS[state];
  const reduzido = useReducedMotion() ?? false;
  const assentado = useAssentado(state, visual.settles, settleMs);
  const anfitriao = useRef<HTMLSpanElement>(null);
  const cor = useCorDoOrb(anfitriao, visual.tone, color);
  // Canvas só no navegador: o servidor desenha a caixa, o orb vem depois da hidratação.
  const montado = useSyncExternalStore(
    semAssinatura,
    () => true,
    () => false,
  );
  const tamanho = TAMANHOS[size];
  const escala = tamanho.caixa / tamanho.desenho;
  const acessibilidade = decorative
    ? { 'aria-hidden': true as const }
    : { 'aria-label': label ?? AI_ORB_LABELS[state], role: 'img' as const };

  return (
    <span
      {...rest}
      {...acessibilidade}
      className={cn('ai-orb', className)}
      style={{ position: 'relative', display: 'inline-block', flexShrink: 0, width: tamanho.caixa, height: tamanho.caixa, ...style }}
      data-orb={visual.orb}
      data-slot="ai-orb"
      data-state={state}
      ref={anfitriao}
    >
      {montado ? (
        <AnimatePresence initial={false}>
          <motion.span
            key={`${visual.orb}-${visual.tone}`}
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={reduzido ? { duration: 0 } : { duration: 0.2 }}
            style={{ position: 'absolute', inset: 0, display: 'grid', placeItems: 'center' }}
          >
            <ThinkingOrb
              aria-hidden
              color={cor}
              dotSize={tamanho.ponto}
              paused={visual.paused || reduzido || assentado}
              size={tamanho.desenho}
              speed={visual.speed}
              state={visual.orb}
              style={escala !== 1 ? { transform: `scale(${escala})`, transformOrigin: 'center' } : undefined}
            />
          </motion.span>
        </AnimatePresence>
      ) : null}
    </span>
  );
}

export default AiOrb;
