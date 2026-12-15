'use client';

import {
  memo,
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type FormEvent,
  type MouseEvent as ReactMouseEvent,
  type SyntheticEvent,
} from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  HelpCircle,
  Info,
  LayoutDashboard,
  Lock,
  Mic,
  PanelRight,
  Pause,
  Search,
  Send,
  SquareStack,
  Table2,
  WifiOff,
  X,
} from 'lucide-react';
import { IaIndisponivelError, criarWidgetIA, perguntarIA } from '@/lib/ia-cliente';
import type { CarteiraContextoIA, PropostaWidgetIA, TipoRespostaIA, TipoWidgetIA, WidgetIA } from '@/lib/ia-tipos';
import { derivarGrafico, derivarKpi, derivarTabela } from '@/lib/ia-widget-dados';
import { LIMITE_TURNO_SEGUNDOS, TurnoVozIA, type EstadoTurnoVoz, type EstadoVoz, type EtapaTurno } from '@/lib/ia-voz';
import type { PresetOrbVoz } from '@/components/ui/assistente-ia-orb-voz';
import dynamic from 'next/dynamic';

/** Import dinâmico (PROJECT-DESIGN.md §orçamento de desempenho: "o motor de
 * voz entra por import dinâmico; não carrega na rota crítica") — o orb WebGL
 * (`ogl` + shader) só existe enquanto o painel de voz está aberto; sem isto, a
 * lib inteira entraria no bundle inicial da Central de Comando pra todo mundo,
 * mesmo quem nunca usa voz. `ssr: false`: WebGL não existe no servidor. */
const AssistenteIaOrbVoz = dynamic(() => import('@/components/ui/assistente-ia-orb-voz').then((m) => m.AssistenteIaOrbVoz), {
  ssr: false,
});

interface MensagemIA {
  id: string;
  autor: 'usuario' | 'assistente';
  texto: string;
  tipo?: TipoRespostaIA;
  propostaWidget?: PropostaWidgetIA;
  /** Só em mensagens de assistente com `propostaWidget`: ciclo de vida da oferta
   * de widget desta mensagem (DEC-0093 item 3 — sempre com mini-preview antes
   * de confirmar). */
  estadoProposta?: 'oferecida' | 'confirmada' | 'descartada';
  /** Id do `WidgetIA` criado, só depois de `estadoProposta === 'confirmada'` —
   * é o que o botão "Desfazer" manda pro `DELETE /api/ia/widgets/:id`. */
  widgetId?: string;
  /** Turno de voz já fechado: ganha o selo "falado" com o tempo total. */
  faladoEm?: number;
}

interface EstadoPrevia {
  mensagemId: string;
  proposta: PropostaWidgetIA;
  forma: TipoWidgetIA;
}

let proximoId = 0;
function novoId(prefixo: string): string {
  proximoId += 1;
  return `${prefixo}-${proximoId}`;
}

const SUGESTOES = [
  'Qual o total em aberto por faixa de atraso?',
  'Quantos títulos venceram nos últimos 30 dias?',
  'Qual devedor concentra mais valor?',
  'Como está a distribuição por posição?',
];

const FORMAS_WIDGET: { tipo: TipoWidgetIA; rotulo: string; Icone: typeof SquareStack }[] = [
  { tipo: 'grafico', rotulo: 'Gráfico', Icone: SquareStack },
  { tipo: 'kpi', rotulo: 'Card', Icone: LayoutDashboard },
  { tipo: 'tabela', rotulo: 'Tabela', Icone: Table2 },
];

// ---------------------------------------------------------------------------
// Catálogo dos 11 estados do modo voz (DEC-0100) — a especificação é o protótipo
// aprovado; rótulo, preset do orb e ações vêm dali. Os textos de ajuda e dica foram
// reescritos para o cliente final (o protótipo citava Transcribe, Bedrock, Polly e
// termos internos como "barge-in", que não dizem nada a quem usa o dashboard).
// ---------------------------------------------------------------------------

type AcaoVoz = 'falar' | 'terminar' | 'parar' | 'ouvir' | 'reenviar' | 'lerSemOuvir' | 'cancelarTurno' | 'sairDaVoz';

interface BotaoVoz {
  rotulo: string;
  acao: AcaoVoz | null;
  tom?: 'primario' | 'ouro';
  comMicrofone?: boolean;
  desabilitado?: boolean;
}

interface DefinicaoEstadoVoz {
  /** Rótulo do selo de estado no topo do painel. */
  status: string;
  cor: 'azul' | 'ouro' | 'erro';
  titulo: string;
  ajuda: string;
  orb: PresetOrbVoz;
  acoes: BotaoVoz[];
  dica?: string;
}

const ESTADOS_VOZ: Record<EstadoVoz, DefinicaoEstadoVoz> = {
  V0: {
    status: 'Voz pronta',
    cor: 'azul',
    titulo: 'Toque em Falar',
    ajuda: 'Eu gravo, transcrevo, penso e respondo em voz. Um turno de cada vez.',
    orb: 'ocioso',
    acoes: [
      { rotulo: 'Falar', acao: 'falar', tom: 'primario', comMicrofone: true },
      { rotulo: 'Sair da voz', acao: 'sairDaVoz' },
    ],
  },
  V1: {
    status: 'Preparando o microfone',
    cor: 'azul',
    titulo: 'Abrindo o microfone',
    ajuda: 'O navegador pode pedir permissão para usar o microfone.',
    orb: 'preparo',
    acoes: [
      { rotulo: 'Preparando…', acao: null, tom: 'primario', desabilitado: true },
      { rotulo: 'Cancelar', acao: 'cancelarTurno' },
    ],
  },
  V2: {
    status: 'Gravando você',
    cor: 'ouro',
    titulo: 'Pode falar',
    ajuda: 'Estou gravando. Paro sozinho depois de 1,2 s de silêncio.',
    orb: 'gravando',
    acoes: [
      { rotulo: 'Parar e enviar', acao: 'terminar', tom: 'ouro' },
      { rotulo: 'Cancelar', acao: 'cancelarTurno' },
    ],
    dica: 'O círculo se mexe com a sua voz. Se ele ficar parado, confira o microfone.',
  },
  V3: {
    status: 'Transcrevendo',
    cor: 'ouro',
    titulo: 'Fechando a transcrição',
    ajuda: 'Estou terminando de entender o que você disse.',
    orb: 'transcrevendo',
    acoes: [{ rotulo: 'Cancelar turno', acao: 'cancelarTurno' }],
    dica: 'O texto em cinza ainda pode mudar.',
  },
  V4: {
    status: 'Pensando',
    cor: 'azul',
    titulo: 'Consultando a carteira',
    ajuda: 'Estou analisando os dados carregados no dashboard.',
    orb: 'pensando',
    acoes: [{ rotulo: 'Cancelar turno', acao: 'cancelarTurno' }],
  },
  V5: {
    status: 'Preparando a voz',
    cor: 'azul',
    titulo: 'Resposta pronta',
    ajuda: 'Você já pode ler a resposta; o áudio começa em seguida.',
    orb: 'sintetizando',
    acoes: [
      { rotulo: 'Ler sem ouvir', acao: 'lerSemOuvir' },
      { rotulo: 'Cancelar turno', acao: 'cancelarTurno' },
    ],
  },
  V6: {
    status: 'Falando',
    cor: 'azul',
    titulo: 'Respondendo em voz',
    ajuda: 'A barra mostra quanto falta da resposta.',
    orb: 'falando',
    acoes: [
      { rotulo: 'Parar', acao: 'parar', tom: 'primario' },
      { rotulo: 'Falar por cima', acao: 'falar', comMicrofone: true },
    ],
    dica: '"Falar por cima" para o áudio e já começa a ouvir você.',
  },
  V7: {
    status: 'Reprodução parada',
    cor: 'azul',
    titulo: 'Áudio parado',
    ajuda: 'O texto continua aqui, inteiro.',
    orb: 'parado',
    acoes: [
      { rotulo: 'Ouvir de novo', acao: 'ouvir', tom: 'primario' },
      { rotulo: 'Falar', acao: 'falar', comMicrofone: true },
    ],
    dica: 'Parar o áudio não apaga o texto nem refaz o turno.',
  },
  V8: {
    status: 'Turno falhou',
    cor: 'erro',
    titulo: 'O turno não fechou',
    ajuda: 'Só a etapa que deu erro é refeita.',
    orb: 'erro',
    acoes: [
      { rotulo: 'Reenviar a gravação', acao: 'reenviar', tom: 'primario' },
      { rotulo: 'Gravar de novo', acao: 'falar', comMicrofone: true },
      { rotulo: 'Escrever', acao: 'sairDaVoz' },
    ],
    dica: 'Se o erro se repetir, continue por texto.',
  },
  V9: {
    status: 'Sem conexão',
    cor: 'erro',
    titulo: 'Sem conexão',
    ajuda: 'Sua pergunta não chegou ao servidor.',
    orb: 'erro',
    acoes: [
      { rotulo: 'Tentar de novo', acao: 'reenviar', tom: 'primario' },
      { rotulo: 'Escrever', acao: 'sairDaVoz' },
    ],
  },
  V10: {
    status: 'Limite atingido',
    cor: 'erro',
    titulo: 'Limite de voz do dia',
    ajuda: 'Os minutos de voz do dia foram usados.',
    orb: 'parado',
    acoes: [{ rotulo: 'Continuar por texto', acao: 'sairDaVoz', tom: 'primario' }],
    dica: 'O limite é medido segundo a segundo e zera à meia-noite.',
  },
};

/** Nome curto e nome longo de cada etapa da régua — o curto aparece em tela
 * estreita, o longo a partir de 640px (mesma regra do protótipo). */
const NOMES_ETAPA: Record<EtapaTurno, { curto: string; longo: string }> = {
  captar: { curto: 'Captar', longo: 'Captar o áudio' },
  transcrever: { curto: 'Texto', longo: 'Entender a fala' },
  pensar: { curto: 'Pensar', longo: 'Analisar os dados' },
  sintetizar: { curto: 'Áudio', longo: 'Gerar o áudio' },
  tocar: { curto: 'Tocar', longo: 'Tocar a resposta' },
};

/** Estados em que a régua do turno aparece — em V0 e V10 não há turno em curso. */
const ESTADOS_COM_REGUA: EstadoVoz[] = ['V1', 'V2', 'V3', 'V4', 'V5', 'V6', 'V7', 'V8', 'V9'];

function segundosEmRelogio(segundos: number): string {
  const total = Math.max(0, Math.floor(segundos));
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`;
}

function msEmSegundos(ms: number | null): string {
  if (ms === null) return '—';
  return `${(ms / 1000).toFixed(1).replace('.', ',')} s`;
}

/**
 * Painel da IA (texto e voz) da Central de Comando — DEC-0093, DEC-0100,
 * PROJECT-DESIGN.md. Aberto/fechado pelo estado do `gd-ask` em
 * `glassy-dashboard.tsx` via o pai (`painel-relatorios.tsx`). "Fixar na lateral"
 * é um toggle interno (DEC-0093 item 1), por isso `fixado` não é prop.
 *
 * Usa o padrão `<dialog>` nativo já usado pelo projeto: `showModal()` no modo
 * overlay central, `show()` no modo fixado.
 *
 * O MODO VOZ é uma máquina de 11 estados (V0..V10) dirigida por `TurnoVozIA`
 * (`lib/ia-voz.ts`) — não há mais sessão contínua nem barge-in nativo. Este
 * componente não decide transição nenhuma: ele desenha o estado que o motor
 * reporta. O que muda a 30fps (amplitude do microfone, varredura de leitura) NÃO
 * passa por `useState` — vai direto em custom property de CSS e em ref, como manda
 * o contrato de movimento do PROJECT-DESIGN.
 */
export const AssistenteFlutuante = memo(function AssistenteFlutuante({
  contextoCarteira,
  aberto,
  aoFechar,
  aoWidgetConfirmado,
  aoWidgetDesfeito,
}: {
  contextoCarteira: CarteiraContextoIA | null;
  aberto: boolean;
  aoFechar: () => void;
  aoWidgetConfirmado: (widget: WidgetIA) => void;
  /** Remove de verdade (chama `DELETE /api/ia/widgets/:id`) — dono único da
   * chamada de rede é `painel-relatorios.tsx` (o mesmo caminho do botão de
   * remover widget direto no card da grade), pra nunca disparar a mesma
   * remoção duas vezes. */
  aoWidgetDesfeito: (id: string) => Promise<void>;
}) {
  const [mensagens, setMensagens] = useState<MensagemIA[]>([]);
  const [pergunta, setPergunta] = useState('');
  const [enviando, setEnviando] = useState(false);
  const [fixado, setFixado] = useState(false);
  const [previa, setPrevia] = useState<EstadoPrevia | null>(null);
  const [confirmandoWidget, setConfirmandoWidget] = useState(false);
  const [erroPrevia, setErroPrevia] = useState<string | null>(null);
  const [desfazendoId, setDesfazendoId] = useState<string | null>(null);
  const [erroDesfazer, setErroDesfazer] = useState<string | null>(null);

  /** O painel está no modo voz? Separado do estado do turno: V0 é "voz pronta",
   * não "voz fechada" — fechar a voz é sair para o modo texto. */
  const [vozAtiva, setVozAtiva] = useState(false);
  const [voz, setVoz] = useState<EstadoTurnoVoz | null>(null);

  const tituloId = useId();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const fimDoFluxoRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const caretRef = useRef<HTMLSpanElement>(null);
  const fraseDitaRef = useRef<HTMLSpanElement>(null);
  const barraFalaRef = useRef<HTMLSpanElement>(null);
  const tempoFalaRef = useRef<HTMLSpanElement>(null);
  const anelOrbRef = useRef<SVGCircleElement>(null);
  /** Amplitude 0..1 lida a cada frame pelo loop WebGL do orb. Ref (não state) de
   * propósito: até 30fps de atualização não pode virar 30 re-renders/s do painel
   * — mesmo motivo do `--amp` em CSS usado pelo caret-medidor. A FONTE mudou em
   * DEC-0100: é o microfone do OPERADOR em V2/V3 (corrigindo o defeito antigo de
   * medir o áudio remoto justo enquanto quem falava era ele) e o áudio do Polly
   * em V6. */
  const amplitudeFalaRef = useRef(0);
  const modoAnteriorRef = useRef<'modal' | 'nao-modal' | null>(null);
  const trocandoModoRef = useRef(false);
  const turnoRef = useRef<TurnoVozIA | null>(null);
  const conversaIdRef = useRef<string>(
    typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : novoId('conversa'),
  );

  const estadoVoz: EstadoVoz = voz?.estado ?? 'V0';
  const definicaoVoz = ESTADOS_VOZ[estadoVoz];

  // Fase do orbe no modo TEXTO (ocioso/pensando); no modo voz quem manda é o
  // preset do catálogo acima.
  const faseOrb: 'ocioso' | 'pensando' = enviando ? 'pensando' : 'ocioso';

  // prefers-reduced-motion: o shader do orb de voz não sabe ler a media query
  // sozinho (não é CSS) — lido aqui e repassado como prop pra ele renderizar
  // um frame estático só, em vez de rodar o loop de rAF.
  const [reduzMovimento, setReduzMovimento] = useState(false);
  useEffect(() => {
    const consulta = window.matchMedia('(prefers-reduced-motion: reduce)');
    setReduzMovimento(consulta.matches);
    const aoMudar = (evento: MediaQueryListEvent) => setReduzMovimento(evento.matches);
    consulta.addEventListener('change', aoMudar);
    return () => consulta.removeEventListener('change', aoMudar);
  }, []);

  useEffect(() => {
    fimDoFluxoRef.current?.scrollIntoView({ block: 'nearest' });
  }, [mensagens, previa, estadoVoz]);

  // --- ciclo de vida do <dialog> nativo: modal (overlay) <-> não-modal (fixado) ----
  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    if (!aberto) {
      if (dialog.open) dialog.close();
      modoAnteriorRef.current = null;
      return;
    }

    const modoAlvo: 'modal' | 'nao-modal' = fixado ? 'nao-modal' : 'modal';
    if (dialog.open && modoAnteriorRef.current !== modoAlvo) {
      // Troca overlay<->lateral: fecha e reabre no outro modo, mas isto NÃO é
      // um fechamento de verdade do painel — não deve disparar `aoFechar`.
      trocandoModoRef.current = true;
      dialog.close();
    }
    if (!dialog.open) {
      if (modoAlvo === 'modal') dialog.showModal();
      else dialog.show();
      modoAnteriorRef.current = modoAlvo;
      window.requestAnimationFrame(() => inputRef.current?.focus());
    }
  }, [aberto, fixado]);

  // -------------------------------------------------------------------------
  // Motor de voz
  // -------------------------------------------------------------------------

  const obterTurno = useCallback((): TurnoVozIA => {
    if (turnoRef.current) return turnoRef.current;

    const turno = new TurnoVozIA({
      aoAtualizar: (estado) => setVoz(estado),
      aoAmplitude: (amplitude) => {
        amplitudeFalaRef.current = amplitude;
        caretRef.current?.style.setProperty('--amp', amplitude.toFixed(2));
      },
      aoProgressoFala: ({ segundos, duracao, fracao }) => {
        // Varredura de leitura (`clip-path`) e barra de progresso andam no
        // relógio do áudio, por speech mark — nunca por `useState`, que faria
        // o painel inteiro renderizar a cada quadro.
        const porcentagem = ((1 - fracao) * 100).toFixed(2);
        fraseDitaRef.current?.style.setProperty('clip-path', `inset(0 ${porcentagem}% 0 0)`);
        if (barraFalaRef.current) barraFalaRef.current.style.scale = `${fracao.toFixed(4)} 1`;
        if (tempoFalaRef.current) tempoFalaRef.current.textContent = segundosEmRelogio(segundos);
        // O anel do orbe fecha no MESMO relógio da varredura (PROJECT-DESIGN
        // §Movimento: "o anel do orbe e os 6 círculos usam o mesmo relógio").
        if (anelOrbRef.current) anelOrbRef.current.style.strokeDashoffset = (81.68 * (1 - fracao)).toFixed(2);
        void duracao;
      },
    });
    turnoRef.current = turno;
    return turno;
  }, []);

  // Carteira e id da conversa podem mudar enquanto o painel está aberto —
  // o motor lê o valor corrente a cada turno, nunca uma cópia velha.
  useEffect(() => {
    turnoRef.current?.definirContexto(contextoCarteira, conversaIdRef.current);
  }, [contextoCarteira, voz]);

  const encerrarVoz = useCallback(() => {
    turnoRef.current?.encerrar();
    turnoRef.current = null;
    amplitudeFalaRef.current = 0;
    caretRef.current?.style.setProperty('--amp', '0.5');
    setVoz(null);
    setVozAtiva(false);
  }, []);

  function abrirVoz() {
    const turno = obterTurno();
    turno.definirContexto(contextoCarteira, conversaIdRef.current);
    setVoz(turno.instantaneo());
    setVozAtiva(true);
  }

  /** Fecha o turno corrente no histórico da conversa, do mesmo jeito que o modo
   * texto fecha o dele — "a conversa usa turnos" (convenção obrigatória). */
  /** `turnoId` do último turno já arquivado — impede que o mesmo turno entre duas
   * vezes no histórico (o efeito de fim de fala e um clique em "Falar" podem
   * alcançar o mesmo turno, e o StrictMode do React invoca efeitos duas vezes em
   * desenvolvimento). É o CONTADOR, não o conteúdo: a mesma pergunta feita duas
   * vezes dá a mesma resposta, e comparar texto faria o segundo turno sumir. */
  const turnoArquivadoRef = useRef<number>(-1);

  const arquivarTurno = useCallback((estado: EstadoTurnoVoz) => {
    if (!estado.transcricaoFinal && !estado.resposta) return;
    if (turnoArquivadoRef.current === estado.turnoId) return;
    turnoArquivadoRef.current = estado.turnoId;

    setMensagens((atual) => {
      const novas: MensagemIA[] = [];
      if (estado.transcricaoFinal) novas.push({ id: novoId('msg'), autor: 'usuario', texto: estado.transcricaoFinal });
      if (estado.resposta) {
        novas.push({
          id: novoId('msg'),
          autor: 'assistente',
          texto: estado.resposta,
          tipo: estado.tipoResposta ?? 'resposta',
          propostaWidget: estado.propostaWidget,
          estadoProposta: estado.propostaWidget ? 'oferecida' : undefined,
          faladoEm: estado.totalMs,
        });
      }
      return [...atual, ...novas];
    });
  }, []);

  /** Turno que chegou ao fim sozinho (o áudio acabou -> V0) tem que virar
   * histórico: em V0 o palco não desenha resposta nenhuma, então sem isto a
   * resposta recém-falada sumiria da tela no instante em que acabasse de ser
   * dita. O protótipo mostra o turno anterior no fluxo justamente nesse estado. */
  useEffect(() => {
    if (!voz || voz.estado !== 'V0' || !voz.resposta) return;
    arquivarTurno(voz);
    turnoRef.current?.cancelar();
  }, [voz, arquivarTurno]);

  function acionarVoz(acao: AcaoVoz) {
    const turno = obterTurno();
    const atual = turno.instantaneo();

    switch (acao) {
      case 'falar':
        // De V6 isto para o áudio E abre gravação na mesma ação — o substituto
        // do barge-in decidido em DEC-0100 item 2. O turno que acabou vai pro
        // histórico antes de o novo começar.
        if (atual.resposta) arquivarTurno(atual);
        void turno.falar();
        break;
      case 'terminar':
        void turno.pararEEnviar();
        break;
      case 'parar':
        turno.pararAudio();
        break;
      case 'ouvir':
        turno.ouvirDeNovo();
        break;
      case 'reenviar':
        void turno.reenviar();
        break;
      case 'lerSemOuvir':
        turno.lerSemOuvir();
        break;
      case 'cancelarTurno':
        if (atual.resposta) arquivarTurno(atual);
        turno.cancelar();
        break;
      case 'sairDaVoz':
        if (atual.resposta) arquivarTurno(atual);
        encerrarVoz();
        window.requestAnimationFrame(() => inputRef.current?.focus());
        break;
    }
  }

  function aoDialogoFechar() {
    if (trocandoModoRef.current) {
      trocandoModoRef.current = false;
      return;
    }
    // Encerra a voz se o painel fechar com um turno aberto (Esc em overlay,
    // clique fora, ou o botão Fechar) — nunca deixa o microfone ligado "por
    // trás" do painel fechado.
    encerrarVoz();
    aoFechar();
  }

  function aoClicarNoVeu(evento: ReactMouseEvent<HTMLDialogElement>) {
    if (evento.target === evento.currentTarget) evento.currentTarget.close();
  }

  // Esc com a voz aberta: sai da voz e volta pro texto, sem fechar o painel.
  // O cancelamento da <dialog> permite `preventDefault`.
  function aoCancelarDialogo(evento: SyntheticEvent<HTMLDialogElement>) {
    if (vozAtiva) {
      evento.preventDefault();
      acionarVoz('sairDaVoz');
    }
  }

  // --- envio de pergunta (texto) ---------------------------------------------
  const enviarPergunta = useCallback(
    async (texto: string) => {
      const mensagemLimpa = texto.trim();
      if (!mensagemLimpa || enviando) return;

      const idUsuario = novoId('msg');
      setMensagens((atual) => [...atual, { id: idUsuario, autor: 'usuario', texto: mensagemLimpa }]);
      setPergunta('');
      setEnviando(true);

      try {
        const resposta = await perguntarIA(mensagemLimpa, 'texto', conversaIdRef.current, contextoCarteira);
        setMensagens((atual) => [
          ...atual,
          {
            id: novoId('msg'),
            autor: 'assistente',
            texto: resposta.resposta,
            tipo: resposta.tipo,
            propostaWidget: resposta.propostaWidget,
            estadoProposta: resposta.propostaWidget ? 'oferecida' : undefined,
          },
        ]);
      } catch (erro) {
        const texto = erro instanceof IaIndisponivelError ? erro.message : 'Não foi possível falar com o assistente agora.';
        setMensagens((atual) => [...atual, { id: novoId('msg'), autor: 'assistente', texto, tipo: 'indisponivel' }]);
      } finally {
        setEnviando(false);
      }
    },
    [contextoCarteira, enviando],
  );

  function aoSubmeterTexto(evento: FormEvent) {
    evento.preventDefault();
    void enviarPergunta(pergunta);
  }

  // --- fluxo de criar widget (passo 3 do briefing) ----------------------------
  function abrirPrevia(mensagem: MensagemIA) {
    if (!mensagem.propostaWidget) return;
    setErroPrevia(null);
    setPrevia({ mensagemId: mensagem.id, proposta: mensagem.propostaWidget, forma: mensagem.propostaWidget.tipo });
  }

  function fecharPrevia(marcarDescartada: boolean) {
    if (previa && marcarDescartada) {
      setMensagens((atual) => atual.map((m) => (m.id === previa.mensagemId ? { ...m, estadoProposta: 'descartada' } : m)));
    }
    setPrevia(null);
    setErroPrevia(null);
  }

  async function confirmarWidget() {
    if (!previa) return;
    setConfirmandoWidget(true);
    setErroPrevia(null);
    try {
      const widget = await criarWidgetIA({
        tipo: previa.forma,
        titulo: previa.proposta.titulo,
        dados: previa.proposta.dados,
      });
      setMensagens((atual) =>
        atual.map((m) => (m.id === previa.mensagemId ? { ...m, estadoProposta: 'confirmada' as const, widgetId: widget.id } : m)),
      );
      aoWidgetConfirmado(widget);
      setPrevia(null);
    } catch (erro) {
      setErroPrevia(erro instanceof IaIndisponivelError ? erro.message : 'Não foi possível adicionar o widget agora.');
    } finally {
      setConfirmandoWidget(false);
    }
  }

  async function desfazerWidget(idMensagem: string, idWidget: string) {
    setDesfazendoId(idWidget);
    setErroDesfazer(null);
    try {
      await aoWidgetDesfeito(idWidget);
      setMensagens((atual) => atual.map((m) => (m.id === idMensagem ? { ...m, estadoProposta: 'oferecida', widgetId: undefined } : m)));
    } catch (erro) {
      // Falha ao desfazer: o widget continua na Central — não some do fluxo
      // silenciosamente, a mensagem de confirmação permanece visível.
      setErroDesfazer(erro instanceof IaIndisponivelError ? erro.message : 'Não foi possível desfazer agora.');
    } finally {
      setDesfazendoId(null);
    }
  }

  /** Botão "Carregar dados do cliente" do estado `sem_dado_carregado`: o
   * carregamento de verdade é 100% manual (ADR-0005) e vive em
   * `CarteiraRealPanel`, na barra superior — fora do escopo deste painel. */
  function irParaCarregarCarteira() {
    dialogRef.current?.close();
    window.requestAnimationFrame(() => {
      document.querySelector<HTMLButtonElement>('[data-testid="botao-carregar-carteira"]')?.focus();
    });
  }

  useEffect(
    () => () => {
      turnoRef.current?.encerrar();
      turnoRef.current = null;
    },
    [],
  ); // garante que o microfone é liberado se o componente desmontar.

  const semMensagens = mensagens.length === 0;

  return (
    <dialog
      ref={dialogRef}
      className="ia-dialogo"
      data-fixado={fixado ? '' : undefined}
      data-voz={vozAtiva ? '' : undefined}
      data-estado-voz={vozAtiva ? estadoVoz : undefined}
      aria-labelledby={tituloId}
      onClose={aoDialogoFechar}
      onCancel={aoCancelarDialogo}
      onClick={aoClicarNoVeu}
    >
      <style>{estilosAssistenteIA}</style>
      <div className="ia-painel-interno">
        <header className="ia-topo">
          {!vozAtiva && (
            <span className="ia-orb" data-fase={faseOrb} aria-hidden="true">
              <i className="ia-orb-disco" />
              <svg className="ia-orb-anel" viewBox="0 0 30 30" aria-hidden="true">
                <circle className="ia-orb-trilho" cx="15" cy="15" r="13" />
                <circle className="ia-orb-arco" cx="15" cy="15" r="13" />
              </svg>
            </span>
          )}
          <div className="ia-topo-nome">
            <h2 id={tituloId}>Assistente da carteira</h2>
            {vozAtiva && (
              <p className="ia-selo" data-cor={definicaoVoz.cor} role="status" aria-live="polite">
                <i aria-hidden="true" />
                <span>{definicaoVoz.status}</span>
              </p>
            )}
          </div>
          <div className="ia-topo-acoes">
            {vozAtiva ? (
              <button
                type="button"
                className="ia-botao-icone"
                aria-label="Voltar para o modo texto"
                onClick={() => acionarVoz('sairDaVoz')}
              >
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" aria-hidden="true">
                  <path d="M4 7h16M4 12h10M4 17h13" />
                </svg>
              </button>
            ) : (
              <button
                type="button"
                className="ia-botao-icone"
                aria-label={fixado ? 'Soltar no centro' : 'Fixar na lateral'}
                aria-pressed={fixado}
                onClick={() => setFixado((v) => !v)}
              >
                <PanelRight aria-hidden="true" />
              </button>
            )}
            <button type="button" className="ia-botao-icone" aria-label="Fechar o assistente" onClick={() => dialogRef.current?.close()}>
              <X aria-hidden="true" />
            </button>
          </div>
        </header>

        <div className="ia-fluxo" aria-live="polite" aria-atomic="false">
          {semMensagens && !enviando && !vozAtiva && (
            <div className="ia-vazio">
              <p>
                Pergunte em texto ou pela voz. Respondo com o número da carteira que está carregada agora, e digo de onde
                ele veio.
              </p>
              <div className="ia-sugestoes">
                {SUGESTOES.map((texto) => (
                  <button key={texto} type="button" className="ia-sugestao" onClick={() => void enviarPergunta(texto)}>
                    <Search aria-hidden="true" />
                    {texto}
                  </button>
                ))}
              </div>
            </div>
          )}

          {mensagens.map((mensagem) => (
            <TurnoMensagem
              key={mensagem.id}
              mensagem={mensagem}
              onVerPrevia={() => abrirPrevia(mensagem)}
              onDesfazer={
                mensagem.estadoProposta === 'confirmada' && mensagem.widgetId
                  ? () => void desfazerWidget(mensagem.id, mensagem.widgetId!)
                  : undefined
              }
              desfazendo={desfazendoId !== null}
              onCarregarCarteira={irParaCarregarCarteira}
            />
          ))}

          {enviando && !vozAtiva && (
            <div className="ia-esqueleto">
              <p className="ia-status-linha" role="status">
                <span className="ia-orb ia-orb-mini" data-fase="pensando" aria-hidden="true">
                  <i className="ia-orb-disco" />
                  <svg className="ia-orb-anel" viewBox="0 0 30 30" aria-hidden="true">
                    <circle className="ia-orb-trilho" cx="15" cy="15" r="13" />
                    <circle className="ia-orb-arco" cx="15" cy="15" r="13" />
                  </svg>
                </span>
                Consultando a carteira carregada…
              </p>
              <div className="ia-ossos" aria-hidden="true">
                <span className="ia-osso" data-osso="numero" />
                <span className="ia-osso" data-osso="linha" />
                <span className="ia-osso" data-osso="linha-curta" />
              </div>
            </div>
          )}

          {vozAtiva && voz && (
            <PalcoVoz
              voz={voz}
              definicao={definicaoVoz}
              reduzMovimento={reduzMovimento}
              amplitudeRef={amplitudeFalaRef}
              caretRef={caretRef}
              fraseDitaRef={fraseDitaRef}
              barraFalaRef={barraFalaRef}
              tempoFalaRef={tempoFalaRef}
              anelOrbRef={anelOrbRef}
              onPerguntarPorEscrito={(texto) => {
                acionarVoz('sairDaVoz');
                void enviarPergunta(texto);
              }}
            />
          )}

          {previa && (
            <PreviaWidget
              previa={previa}
              confirmando={confirmandoWidget}
              erro={erroPrevia}
              onEscolherForma={(forma) => setPrevia((atual) => (atual ? { ...atual, forma } : atual))}
              onConfirmar={() => void confirmarWidget()}
              onDescartar={() => fecharPrevia(true)}
            />
          )}

          {erroDesfazer && (
            <div className="ia-aviso" data-tom="erro">
              <div className="ia-aviso-linha">
                <AlertTriangle aria-hidden="true" />
                <p>{erroDesfazer}</p>
              </div>
            </div>
          )}

          <div ref={fimDoFluxoRef} />
        </div>

        <div className="ia-rodape">
          {vozAtiva && voz ? (
            <>
              {ESTADOS_COM_REGUA.includes(estadoVoz) && <ReguaTurno voz={voz} />}
              <div className="ia-acoes-voz">
                {definicaoVoz.acoes
                  .filter((botao) => botao.acao !== 'reenviar' || voz.podeReenviar)
                  .map((botao) => (
                    <button
                      key={botao.rotulo}
                      type="button"
                      className={`ia-botao${botao.tom === 'primario' ? ' ia-botao--primario' : botao.tom === 'ouro' ? ' ia-botao--ouro' : ''}`}
                      disabled={botao.desabilitado}
                      onClick={() => botao.acao && acionarVoz(botao.acao)}
                    >
                      {botao.comMicrofone && <Mic aria-hidden="true" />}
                      {botao.rotulo}
                    </button>
                  ))}
              </div>
              {definicaoVoz.dica && <p className="ia-dica">{definicaoVoz.dica}</p>}
            </>
          ) : (
            <div className="ia-campo">
              <label className="ia-sr-only" htmlFor={`${tituloId}-input`}>
                Pergunte sobre a carteira carregada
              </label>
              <form className="ia-campo-form" onSubmit={aoSubmeterTexto}>
                <input
                  id={`${tituloId}-input`}
                  ref={inputRef}
                  className="ia-entrada"
                  type="text"
                  autoComplete="off"
                  placeholder="Pergunte sobre a carteira carregada"
                  value={pergunta}
                  disabled={enviando}
                  onChange={(evento) => setPergunta(evento.target.value)}
                />
                <button
                  type="submit"
                  className="ia-botao-icone ia-botao-enviar"
                  aria-label="Enviar pergunta"
                  disabled={enviando || pergunta.trim() === ''}
                >
                  <Send aria-hidden="true" />
                </button>
              </form>
              <button type="button" className="ia-botao-icone ia-botao-mic" aria-label="Falar com o assistente" onClick={abrirVoz}>
                <Mic aria-hidden="true" />
              </button>
            </div>
          )}
        </div>
      </div>
    </dialog>
  );
});

// ---------------------------------------------------------------------------
// O palco do turno corrente (estrutura e ordem do protótipo aprovado)
// ---------------------------------------------------------------------------

function PalcoVoz({
  voz,
  definicao,
  reduzMovimento,
  amplitudeRef,
  caretRef,
  fraseDitaRef,
  barraFalaRef,
  tempoFalaRef,
  anelOrbRef,
  onPerguntarPorEscrito,
}: {
  voz: EstadoTurnoVoz;
  definicao: DefinicaoEstadoVoz;
  reduzMovimento: boolean;
  amplitudeRef: React.MutableRefObject<number>;
  caretRef: React.RefObject<HTMLSpanElement | null>;
  fraseDitaRef: React.RefObject<HTMLSpanElement | null>;
  barraFalaRef: React.RefObject<HTMLSpanElement | null>;
  tempoFalaRef: React.RefObject<HTMLSpanElement | null>;
  anelOrbRef: React.RefObject<SVGCircleElement | null>;
  onPerguntarPorEscrito: (texto: string) => void;
}) {
  const estado = voz.estado;
  const mostraTranscrito = estado === 'V2' || estado === 'V3';
  const mostraResposta = (estado === 'V5' || estado === 'V6' || estado === 'V7') && voz.resposta !== '';
  const mostraProgresso = estado === 'V6' || estado === 'V7';

  return (
    <div className="ia-palco">
      <span className="ia-orbe" aria-hidden="true">
        <AssistenteIaOrbVoz className="ia-orbe-canvas" amplitudeRef={amplitudeRef} reduzMovimento={reduzMovimento} preset={definicao.orb} />
        <svg className="ia-orbe-anel" viewBox="0 0 30 30" aria-hidden="true">
          <circle className="ia-orbe-trilho" cx="15" cy="15" r="13" />
          <circle ref={anelOrbRef} className="ia-orbe-arco" cx="15" cy="15" r="13" />
        </svg>
      </span>

      <div className="ia-rotulo">
        <b>{definicao.titulo}</b>
        <span>{definicao.ajuda}</span>
      </div>

      {/* V0: exemplos do que dizer. São botões de verdade e levam a pergunta pelo
          caminho de TEXTO — um exemplo que não faz nada seria afordância falsa. */}
      {estado === 'V0' && (
        <div className="ia-sugestoes">
          {SUGESTOES.slice(0, 2).map((texto) => (
            <button key={texto} type="button" className="ia-sugestao" onClick={() => onPerguntarPorEscrito(texto)}>
              <Search aria-hidden="true" />
              {`“${texto}”`}
            </button>
          ))}
        </div>
      )}

      {/* V2/V3: transcrito ao vivo. O caret é o medidor de nível do microfone —
          regra do PROJECT-DESIGN, agora alimentada pelo operador e não pelo
          áudio remoto. */}
      {mostraTranscrito && (
        <p className="ia-transcrito">
          <span>{voz.transcricaoFinal}</span>
          {voz.transcricaoParcial && <span className="ia-parcial">{voz.transcricaoParcial}</span>}
          {!voz.transcricaoFinal && !voz.transcricaoParcial && <span className="ia-parcial">Estou ouvindo…</span>}
          <i className="ia-caret" ref={caretRef} aria-hidden="true" />
        </p>
      )}

      {estado === 'V2' && (
        <p className="ia-relogio">
          Limite do turno: <b>{segundosEmRelogio(voz.segundosRestantes)}</b> restantes de {segundosEmRelogio(LIMITE_TURNO_SEGUNDOS)}
        </p>
      )}

      {/* V4: esqueleto enquanto o Bedrock pensa. */}
      {estado === 'V4' && (
        <div className="ia-ossos" aria-hidden="true">
          <span className="ia-osso" data-osso="numero" />
          <span className="ia-osso" data-osso="linha" />
          <span className="ia-osso" data-osso="linha-curta" />
        </div>
      )}

      {/* V5/V6/V7: a resposta. O texto aparece em V5, ANTES do áudio (DEC-0100). */}
      {mostraResposta && (
        <div className="ia-resposta">
          <p className="ia-frase">
            <span className="ia-frase-base">{voz.resposta}</span>
            {/* Varredura de leitura: a cópia "dita" é revelada por clip-path no
                relógio das speech marks. Se o script falhar, ela fica invisível
                e o texto base continua legível — nunca esconde conteúdo. */}
            <span className="ia-frase-dita" ref={fraseDitaRef} aria-hidden="true">
              {voz.resposta}
            </span>
          </p>

          {mostraProgresso && (
            <div className="ia-progresso">
              <span
                className="ia-progresso-trilha"
                role="progressbar"
                aria-label="Progresso da fala"
                aria-valuemin={0}
                aria-valuemax={Math.round(voz.duracaoFalaSegundos)}
                aria-valuenow={0}
              >
                <span className="ia-progresso-marca" ref={barraFalaRef} />
              </span>
              <span className="ia-progresso-tempo">
                <span ref={tempoFalaRef}>0:00</span> / {segundosEmRelogio(voz.duracaoFalaSegundos)}
              </span>
            </div>
          )}

          <p className="ia-fonte">
            <Info aria-hidden="true" />
            Carteira já carregada em tela · nenhuma consulta nova ao legado
            {voz.voz ? ` · voz ${voz.voz.id} (${voz.voz.engine})` : ''}
          </p>
        </div>
      )}

      {/* V1 / V7 / V8 / V9 / V10: os avisos de cada estado. */}
      {estado === 'V1' && (
        <div className="ia-aviso" data-tom="neutro">
          <div className="ia-aviso-linha">
            <Mic aria-hidden="true" />
            <p>Permita o acesso ao microfone para este site.</p>
          </div>
          <p className="ia-nota">Nada é gravado antes de você tocar em Falar.</p>
        </div>
      )}

      {estado === 'V7' && (
        <div className="ia-aviso" data-tom="neutro">
          <div className="ia-aviso-linha">
            <Pause aria-hidden="true" />
            <p>Reprodução parada.</p>
          </div>
          <p className="ia-nota">A resposta ficou inteira acima — parar o áudio não apaga o texto nem refaz o turno.</p>
        </div>
      )}

      {estado === 'V8' && voz.erro && (
        <div className="ia-aviso" data-tom="erro">
          <div className="ia-aviso-linha">
            <AlertTriangle aria-hidden="true" />
            <p>{voz.erro.mensagem}</p>
          </div>
          <p className="ia-nota">
            Etapa que falhou: {NOMES_ETAPA[voz.erro.etapa].longo}.
            {voz.podeReenviar ? ' A gravação está guardada e pode ser reenviada sem você falar de novo.' : ''}
          </p>
        </div>
      )}

      {estado === 'V9' && (
        <div className="ia-aviso" data-tom="erro">
          <div className="ia-aviso-linha">
            <WifiOff aria-hidden="true" />
            <p>Sem conexão. O turno não saiu deste navegador.</p>
          </div>
          <p className="ia-nota">A gravação fica guardada aqui até você reenviar.</p>
        </div>
      )}

      {estado === 'V10' && voz.erro && (
        <div className="ia-aviso" data-tom="neutro">
          <div className="ia-aviso-linha">
            <Lock aria-hidden="true" />
            <p>{voz.erro.mensagem}</p>
          </div>
          <p className="ia-nota">
            O limite vive em <code>limiteVozMinutosPorDia</code>, é ajustável em /configuracoes-ia e zera à meia-noite.
          </p>
        </div>
      )}
    </div>
  );
}

/** A régua de 5 etapas com tempo decorrido — o material novo da latência
 * (DEC-0100 item 1). Numeral tabular, nome curto em tela estreita. */
function ReguaTurno({ voz }: { voz: EstadoTurnoVoz }) {
  const total = voz.totalMs > 0 ? `${(voz.totalMs / 1000).toFixed(1).replace('.', ',')} s até aqui` : 'contando…';

  return (
    <div className="ia-regua">
      <div className="ia-regua-topo">
        <h3>Turno</h3>
        <span className="ia-regua-total">{total}</span>
      </div>
      <div className="ia-etapas">
        {voz.etapas.map((linha) => (
          <div key={linha.etapa} className="ia-etapa" data-f={linha.situacao}>
            <span className="ia-etapa-trilha">
              <span />
            </span>
            <span className="ia-etapa-nome">
              <span className="ia-curto">{NOMES_ETAPA[linha.etapa].curto}</span>
              <span className="ia-longo">{NOMES_ETAPA[linha.etapa].longo}</span>
            </span>
            <span className="ia-etapa-ms">
              {linha.situacao === 'ativo' ? 'agora' : linha.situacao === 'falhou' ? 'erro' : msEmSegundos(linha.ms)}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}

function TurnoMensagem({
  mensagem,
  onVerPrevia,
  onDesfazer,
  desfazendo,
  onCarregarCarteira,
}: {
  mensagem: MensagemIA;
  onVerPrevia: () => void;
  onDesfazer?: () => void;
  desfazendo: boolean;
  onCarregarCarteira: () => void;
}) {
  if (mensagem.autor === 'usuario') {
    return <p className="ia-turno-voce">{mensagem.texto}</p>;
  }

  if (mensagem.tipo === 'sem_dado_carregado') {
    return (
      <div className="ia-aviso" data-tom="erro">
        <div className="ia-aviso-linha">
          <AlertTriangle aria-hidden="true" />
          <p>{mensagem.texto}</p>
        </div>
        <p>
          <button type="button" className="ia-botao ia-botao--primario" onClick={onCarregarCarteira}>
            Carregar dados do cliente
          </button>
        </p>
      </div>
    );
  }

  if (mensagem.tipo === 'fora_de_escopo') {
    return (
      <div className="ia-aviso" data-tom="neutro">
        <div className="ia-aviso-linha">
          <HelpCircle aria-hidden="true" />
          <p>{mensagem.texto}</p>
        </div>
        <p className="ia-nota">Registrei a pergunta para revisão.</p>
      </div>
    );
  }

  if (mensagem.tipo === 'indisponivel') {
    return (
      <div className="ia-aviso" data-tom="erro">
        <div className="ia-aviso-linha">
          <AlertTriangle aria-hidden="true" />
          <p>{mensagem.texto}</p>
        </div>
      </div>
    );
  }

  // 'resposta' (inclusive a linha de confirmação "Widget adicionado…").
  return (
    <div className="ia-turno-ia">
      {mensagem.faladoEm !== undefined && (
        <p className="ia-eco">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" aria-hidden="true">
            <path d="M3 12h3l3-7 4 14 3-7h5" />
          </svg>
          Turno anterior · {(mensagem.faladoEm / 1000).toFixed(1).replace('.', ',')} s · falado
        </p>
      )}
      <p className="ia-frase">{mensagem.texto}</p>
      {mensagem.propostaWidget && mensagem.estadoProposta === 'oferecida' && (
        <div className="ia-aviso" data-tom="neutro">
          <p>Posso transformar isso num widget da Central.</p>
          <p>
            <button type="button" className="ia-botao" onClick={onVerPrevia}>
              Ver pré-visualização
            </button>
          </p>
        </div>
      )}
      {mensagem.estadoProposta === 'confirmada' && onDesfazer && (
        <div className="ia-aviso" data-tom="ok">
          <div className="ia-aviso-linha">
            <CheckCircle2 aria-hidden="true" />
            <p>Widget adicionado à Central.</p>
          </div>
          <p>
            <button type="button" className="ia-botao" onClick={onDesfazer} disabled={desfazendo}>
              Desfazer
            </button>
          </p>
        </div>
      )}
    </div>
  );
}

function PreviaWidget({
  previa,
  confirmando,
  erro,
  onEscolherForma,
  onConfirmar,
  onDescartar,
}: {
  previa: EstadoPrevia;
  confirmando: boolean;
  erro: string | null;
  onEscolherForma: (forma: TipoWidgetIA) => void;
  onConfirmar: () => void;
  onDescartar: () => void;
}) {
  const kpi = useMemo(() => derivarKpi(previa.proposta.dados, previa.proposta.titulo), [previa.proposta]);
  const grafico = useMemo(() => derivarGrafico(previa.proposta.dados), [previa.proposta]);
  const tabela = useMemo(() => derivarTabela(previa.proposta.dados), [previa.proposta]);
  const disponivel: Record<TipoWidgetIA, boolean> = { kpi: !!kpi, grafico: !!grafico, tabela: !!tabela };
  const maiorValorGrafico = grafico ? Math.max(...grafico.map((p) => Math.abs(p.valor)), 1) : 1;

  return (
    <div className="ia-placa">
      <div className="ia-placa-topo">
        <h3>Pré-visualização do widget</h3>
      </div>
      <div className="ia-formas" role="radiogroup" aria-label="Forma do widget">
        {FORMAS_WIDGET.map(({ tipo, rotulo, Icone }) => (
          <button
            key={tipo}
            type="button"
            className="ia-forma"
            role="radio"
            aria-checked={previa.forma === tipo}
            aria-disabled={!disponivel[tipo]}
            disabled={!disponivel[tipo]}
            onClick={() => onEscolherForma(tipo)}
          >
            <Icone aria-hidden="true" />
            {rotulo}
          </button>
        ))}
      </div>

      <div className="ia-previa">
        {previa.forma === 'kpi' && kpi && (
          <dl className="ia-previa-card">
            <dt>{previa.proposta.titulo}</dt>
            <dd>{kpi.valor}</dd>
          </dl>
        )}
        {previa.forma === 'grafico' && grafico && (
          <figure className="ia-previa-grafico">
            <figcaption className="ia-nota">{previa.proposta.titulo}</figcaption>
            <ul className="ia-barras">
              {grafico.map((ponto) => (
                <li key={ponto.rotulo}>
                  <span className="ia-barras-rotulo">{ponto.rotulo}</span>
                  <span className="ia-barras-trilho">
                    <span className="ia-barras-marca" style={{ width: `${(Math.abs(ponto.valor) / maiorValorGrafico) * 100}%` }} />
                  </span>
                  <span className="ia-barras-valor">{ponto.valor.toLocaleString('pt-BR')}</span>
                </li>
              ))}
            </ul>
          </figure>
        )}
        {previa.forma === 'tabela' && tabela && (
          <div className="ia-previa-tabela">
            <table>
              <thead>
                <tr>
                  {tabela.colunas.map((coluna) => (
                    <th key={coluna} scope="col">
                      {coluna}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {tabela.linhas.slice(0, 6).map((linha, indice) => (
                  // Sem id estável por linha no contrato — índice como key é seguro
                  // aqui porque a lista é estática por render (vem de `useMemo`).
                  <tr key={indice}>
                    {tabela.colunas.map((coluna) => (
                      <td key={coluna}>{linha[coluna]}</td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {!disponivel[previa.forma] && <p className="ia-nota">Sem dado suficiente pra mostrar nesta forma.</p>}
      </div>

      <p className="ia-nota">A posição final na Central é calculada pelo servidor.</p>
      {erro && (
        <p className="ia-nota" data-erro="">
          {erro}
        </p>
      )}
      <div className="ia-acoes">
        <button type="button" className="ia-botao ia-botao--primario" onClick={onConfirmar} disabled={confirmando || !disponivel[previa.forma]}>
          {confirmando ? 'Adicionando…' : 'Adicionar à Central'}
        </button>
        <button type="button" className="ia-botao" onClick={onDescartar} disabled={confirmando}>
          Descartar
        </button>
      </div>
    </div>
  );
}

/**
 * Auto-contido (mesmo padrão de `dashboardStyles` em `glassy-dashboard.tsx`):
 * este painel vive FORA de `.gd-app` (é renderizado por `painel-relatorios.tsx`)
 * — usa os tokens institucionais REAIS já em `app/globals.css`
 * (`--primary`/`--foreground`/`--border`/`--accent`/`--success`/`--danger`), os
 * mesmos que o resto da página já usa hoje.
 *
 * O protótipo aprovado é escrito em tokens `--gd-*` (os da Central). A tradução
 * para os tokens deste painel é um-pra-um e está declarada aqui, para a próxima
 * pessoa não precisar adivinhar: `--gd-azul` -> `--primary`, `--gd-ouro` ->
 * `--accent`, `--gd-erro` -> `--danger`, `--gd-ok` -> `--success`, `--gd-ink` ->
 * `--foreground`, `--gd-muted` -> `--muted-foreground`, `--gd-line` ->
 * `--border`, `--gd-inner`/`--gd-raised` -> `--muted`.
 */
const estilosAssistenteIA = `
.ia-dialogo {
  --ia-s1: #2B5FB8; --ia-s2: #9A7A24; --ia-s3: #00806A; --ia-s4: #B2432A;
  position: fixed;
  margin: 12vh auto auto;
  inset-inline: 0;
  inset-block-end: auto;
  padding: 0;
  border: 0;
  border-radius: 23px 23px 0 0;
  width: min(560px, 100vw - 24px);
  max-height: 80vh;
  background: hsl(var(--card));
  color: hsl(var(--card-foreground));
  box-shadow: 0 20px 80px hsl(222 44% 8% / 38%);
  overflow: hidden;
}
@media (min-width: 640px) {
  .ia-dialogo { border-radius: 23px; max-height: 76vh; }
}
.dark .ia-dialogo { box-shadow: 0 20px 80px hsl(222 44% 2% / 64%); }
.ia-dialogo::backdrop { background: hsl(222 44% 8% / 46%); backdrop-filter: blur(5px); }
.ia-dialogo[open] { display: flex; }
.ia-dialogo[data-fixado] {
  position: fixed;
  inset: auto 12px 12px auto;
  margin: 0;
  inset-block-start: calc(12px + env(safe-area-inset-top));
  width: min(400px, 100vw - 24px);
  max-height: calc(100dvh - 24px - env(safe-area-inset-top));
  border-radius: 20px;
  box-shadow: 0 8px 32px hsl(222 44% 8% / 22%);
}
.ia-dialogo[data-fixado]::backdrop { background: transparent; }
.ia-painel-interno { position: relative; display: flex; flex-direction: column; min-height: 0; min-width: 0; max-height: inherit; width: 100%; }

/* Borda dourada de 2px durante a escuta — documentada no PROJECT-DESIGN
   ("o sinal visível do outro lado da sala") e nunca implementada até DEC-0100.
   Em ::after para não alterar o box model do painel nem empurrar o conteúdo. */
.ia-painel-interno::after {
  content: ""; position: absolute; inset: 0; z-index: 4;
  border: 2px solid transparent; border-radius: inherit;
  pointer-events: none; transition: border-color 200ms ease-out;
}
.ia-dialogo[data-estado-voz="V2"] .ia-painel-interno::after,
.ia-dialogo[data-estado-voz="V3"] .ia-painel-interno::after { border-color: hsl(var(--accent)); }

.ia-sr-only { position: absolute; width: 1px; height: 1px; margin: -1px; overflow: hidden; clip-path: inset(50%); white-space: nowrap; }

.ia-topo {
  display: flex; align-items: center; gap: 12px; flex: none;
  min-height: 64px;
  padding: 12px 12px 12px 16px;
  border-bottom: 1px solid hsl(var(--border));
}
.ia-topo-nome { display: grid; gap: 4px; justify-items: start; min-width: 0; margin-inline-end: auto; }
.ia-topo h2 { margin: 0; font-size: 17px; font-weight: 800; letter-spacing: -.03em; }
.ia-topo-acoes { display: flex; gap: 8px; flex: none; }

/* O selo de estado carrega a cor do estado (dourado em escuta, vermelho em erro)
   SOBRE um fundo tingido com a mesma cor. Esse tingimento derruba o contraste do
   texto, e a cor pura do estado não passa em AA em 3 das 4 combinações — medido em
   navegador, não estimado:
       claro/dourado 3,51:1   claro/erro 4,05:1
       escuro/dourado 5,38:1  escuro/erro 3,87:1   (mínimo 4,5:1)
   Por isso a tinta do texto é puxada 28% na direção da tinta do TEMA: no claro
   escurece, no escuro clareia, e nos dois casos anda para longe do fundo. Depois
   disso: 5,07 / 5,82 / 6,34 / 5,06. A identidade de cor do estado sobrevive no
   fundo tingido e no ponto; só o texto é corrigido. */
.ia-selo {
  --c: hsl(var(--muted-foreground));
  display: inline-flex; align-items: center; gap: 5px; margin: 0;
  padding: 3px 9px; border-radius: 999px;
  font-size: 10.5px; font-weight: 800;
  background: color-mix(in srgb, var(--c) 10%, hsl(var(--muted)));
  color: color-mix(in srgb, var(--c) 72%, hsl(var(--foreground)));
  white-space: nowrap;
}
/* O ponto continua na cor pura do estado — é forma, não texto, e o mínimo de 3:1
   para elemento gráfico é folgado aqui. */
.ia-selo i { background: var(--c); }
.ia-selo i { width: 5px; height: 5px; border-radius: 50%; background: currentColor; flex: none; }
.ia-selo[data-cor="azul"] { --c: hsl(var(--primary)); }
.ia-selo[data-cor="ouro"] { --c: hsl(var(--accent)); }
.ia-selo[data-cor="erro"] { --c: hsl(var(--danger)); }

.ia-botao-icone {
  display: grid; place-items: center; min-width: 44px; min-height: 44px;
  border: 1px solid hsl(var(--border)); border-radius: 999px;
  background: transparent; color: hsl(var(--foreground)); cursor: pointer;
}
.ia-botao-icone:hover { background: hsl(var(--muted)); }
.ia-botao-icone svg { width: 17px; height: 17px; }
.ia-botao-icone[aria-pressed="true"] { background: hsl(var(--primary)); border-color: transparent; color: hsl(var(--primary-foreground)); }

/* ---------- orbe pequeno do modo texto: disco + anel SVG -------------------- */
.ia-orb { position: relative; flex: none; display: grid; place-items: center; width: 32px; height: 32px; }
.ia-orb-mini { width: 22px; height: 22px; }
.ia-orb-disco { grid-area: 1 / 1; z-index: 1; width: 20px; height: 20px; border-radius: 50%; background: hsl(var(--primary)); box-shadow: inset 0 0 0 1px hsl(0 0% 100% / 45%); }
.ia-orb-mini .ia-orb-disco { width: 14px; height: 14px; }
.ia-orb-anel { grid-area: 1 / 1; z-index: 1; width: 100%; height: 100%; overflow: visible; }
.ia-orb-trilho, .ia-orb-arco { fill: none; stroke-width: 2.3; stroke-linecap: round; stroke: transparent; }
.ia-orb[data-fase="pensando"] .ia-orb-arco {
  stroke: hsl(var(--primary)); stroke-dasharray: 20.4 61.3; transform-origin: 50% 50%;
  animation: ia-orb-girar 1.1s linear infinite;
}
@keyframes ia-orb-girar { to { rotate: 360deg; } }

/* ---------- palco do turno de voz ------------------------------------------ */
.ia-palco { display: grid; justify-items: center; gap: 12px; padding-block: 4px 0; }
.ia-orbe { position: relative; display: grid; place-items: center; width: 128px; height: 128px; flex: none; }
.ia-orbe-canvas { grid-area: 1 / 1; width: 112px; height: 112px; pointer-events: none; }
.ia-orbe-canvas canvas { display: block; width: 100%; height: 100%; }
.ia-orbe-anel { grid-area: 1 / 1; width: 100%; height: 100%; overflow: visible; rotate: -90deg; }
.ia-orbe-trilho, .ia-orbe-arco { fill: none; stroke-width: 1.6; stroke-linecap: round; stroke: transparent; }
.ia-dialogo[data-estado-voz="V2"] .ia-orbe-trilho,
.ia-dialogo[data-estado-voz="V3"] .ia-orbe-trilho { stroke: hsl(var(--accent)); }
.ia-dialogo[data-estado-voz="V6"] .ia-orbe-trilho,
.ia-dialogo[data-estado-voz="V7"] .ia-orbe-trilho { stroke: hsl(var(--border)); }
.ia-dialogo[data-estado-voz="V4"] .ia-orbe-arco,
.ia-dialogo[data-estado-voz="V5"] .ia-orbe-arco {
  stroke: hsl(var(--primary)); stroke-dasharray: 20.4 61.3; transform-origin: 50% 50%;
  animation: ia-orb-girar 1.1s linear infinite;
}
.ia-dialogo[data-estado-voz="V5"] .ia-orbe-arco { animation-duration: 2.2s; }
.ia-dialogo[data-estado-voz="V6"] .ia-orbe-arco,
.ia-dialogo[data-estado-voz="V7"] .ia-orbe-arco {
  stroke: hsl(var(--primary)); stroke-dasharray: 81.68; stroke-dashoffset: 81.68;
}

.ia-rotulo { display: grid; justify-items: center; gap: 3px; text-align: center; }
.ia-rotulo b { font-size: 15px; font-weight: 830; letter-spacing: -.03em; }
.ia-rotulo span { font-size: 11.5px; color: hsl(var(--muted-foreground)); max-width: 42ch; }

.ia-transcrito {
  display: flex; align-items: center; gap: 8px;
  width: 100%; min-height: 52px; margin: 0;
  padding: 8px 14px;
  border: 1px solid hsl(var(--accent)); border-radius: 18px;
  background: hsl(var(--muted));
  font-size: 15px; font-weight: 620; line-height: 1.35;
}
.ia-transcrito > span { min-width: 0; }
.ia-parcial { color: hsl(var(--muted-foreground)); }
/* o caret do campo É o medidor de nível (regra do PROJECT-DESIGN), agora
   alimentado pelo microfone do operador e não pelo áudio remoto */
.ia-caret {
  display: inline-block; flex: none;
  width: 3px; height: 18px; margin-inline-start: 3px;
  border-radius: 2px; background: hsl(var(--accent)); translate: 0 3px;
  transform-origin: left center;
  scale: calc(0.6 + var(--amp, .35) * 2.4) 1;
  transition: scale 40ms linear;
}
.ia-relogio { margin: 0; font-size: 11px; color: hsl(var(--muted-foreground)); font-variant-numeric: tabular-nums; }
.ia-relogio b { font-weight: 800; color: hsl(var(--foreground)); }

/* ---------- a resposta e a varredura de leitura ---------------------------- */
.ia-resposta { display: grid; gap: 12px; width: 100%; }
.ia-frase { position: relative; margin: 0; font-size: 13.5px; font-weight: 600; line-height: 1.55; }
.ia-frase-base { color: hsl(var(--muted-foreground)); }
/* A cópia "dita" cobre a base e é revelada por clip-path no relógio das speech
   marks do Polly. O texto base nunca some: script quebrado degrada o contraste,
   nunca a legibilidade. */
.ia-frase-dita { position: absolute; inset: 0; color: hsl(var(--foreground)); clip-path: inset(0 100% 0 0); pointer-events: none; }
.ia-dialogo[data-estado-voz="V5"] .ia-frase-base,
.ia-dialogo[data-estado-voz="V7"] .ia-frase-base { color: hsl(var(--foreground)); }

.ia-progresso { display: flex; align-items: center; gap: 8px; }
.ia-progresso-trilha { flex: 1 1 auto; height: 4px; border-radius: 999px; background: hsl(var(--border)); overflow: hidden; }
.ia-progresso-marca { display: block; height: 100%; width: 100%; border-radius: 999px; background: hsl(var(--primary)); transform-origin: left center; scale: 0 1; }
.ia-progresso-tempo { font-size: 11px; font-weight: 790; color: hsl(var(--muted-foreground)); font-variant-numeric: tabular-nums; }
.ia-fonte { display: flex; align-items: center; gap: 6px; margin: 0; padding-block-start: 8px; border-top: 1px solid hsl(var(--border)); font-size: 10.5px; color: hsl(var(--muted-foreground)); }
.ia-fonte svg { width: 13px; height: 13px; flex: none; }

/* ---------- régua do turno (o material novo da latência) ------------------- */
.ia-regua { display: grid; gap: 6px; min-width: 0; }
.ia-regua-topo { display: flex; align-items: baseline; gap: 8px; }
.ia-regua-topo h3 { margin: 0; font-size: 10px; font-weight: 800; letter-spacing: .12em; text-transform: uppercase; color: hsl(var(--muted-foreground)); }
.ia-regua-total { margin-inline-start: auto; font-size: 11px; font-weight: 790; color: hsl(var(--muted-foreground)); font-variant-numeric: tabular-nums; }
.ia-etapas { display: grid; grid-template-columns: repeat(5, minmax(0, 1fr)); gap: 5px; }
.ia-etapa { display: grid; gap: 4px; min-width: 0; }
.ia-etapa-trilha { height: 3px; border-radius: 999px; background: hsl(var(--border)); overflow: hidden; }
.ia-etapa-trilha > span { display: block; height: 100%; width: 100%; border-radius: 999px; background: hsl(var(--primary)); transform-origin: left center; scale: 0 1; }
.ia-etapa-nome { font-size: 11px; font-weight: 790; color: hsl(var(--muted-foreground)); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.ia-etapa-nome .ia-longo { display: none; }
.ia-etapa-ms { font-size: 11px; font-weight: 800; color: hsl(var(--muted-foreground)); font-variant-numeric: tabular-nums; }
.ia-etapa[data-f="feito"] .ia-etapa-trilha > span { scale: 1 1; }
.ia-etapa[data-f="feito"] .ia-etapa-nome, .ia-etapa[data-f="feito"] .ia-etapa-ms { color: hsl(var(--foreground)); }
.ia-etapa[data-f="ativo"] .ia-etapa-nome { color: hsl(var(--foreground)); font-weight: 800; }
.ia-etapa[data-f="ativo"] .ia-etapa-ms { color: hsl(var(--primary)); }
.ia-etapa[data-f="ativo"] .ia-etapa-trilha > span { animation: ia-etapa-anda 1.5s cubic-bezier(.4, 0, .2, 1) infinite; }
@keyframes ia-etapa-anda { 0% { scale: 0 1; } 60%, 100% { scale: 1 1; } }
.ia-etapa[data-f="falhou"] .ia-etapa-trilha > span { scale: 1 1; background: hsl(var(--danger)); }
.ia-etapa[data-f="falhou"] .ia-etapa-nome, .ia-etapa[data-f="falhou"] .ia-etapa-ms { color: hsl(var(--danger)); }
.ia-etapa[data-f="pulado"] .ia-etapa-trilha { background: repeating-linear-gradient(90deg, hsl(var(--border)) 0 4px, transparent 4px 8px); }

@media (min-width: 640px) {
  .ia-etapa-nome .ia-curto { display: none; }
  .ia-etapa-nome .ia-longo { display: inline; }
  .ia-orbe { width: 152px; height: 152px; }
  .ia-orbe-canvas { width: 132px; height: 132px; }
}

/* ---------- fluxo da conversa ---------------------------------------------- */
.ia-fluxo { flex: 1 1 auto; min-height: 0; min-width: 0; overflow-y: auto; overflow-x: hidden; overscroll-behavior: contain; padding: 16px; display: flex; flex-direction: column; gap: 16px; }
.ia-fluxo > * { animation: ia-chegada 180ms ease-out both; }
@keyframes ia-chegada { from { opacity: 0; transform: translateY(6px); } }

.ia-turno-voce {
  align-self: flex-end; max-width: 86%; padding: 10px 13px;
  border: 1px solid hsl(var(--border)); border-radius: 14px 14px 4px 14px;
  background: hsl(var(--muted)); font-size: 13px; font-weight: 600; line-height: 1.5;
}
.ia-turno-ia { display: grid; gap: 10px; }
.ia-eco { display: flex; align-items: center; gap: 6px; margin: 0; font-size: 10px; font-weight: 790; color: hsl(var(--muted-foreground)); font-variant-numeric: tabular-nums; }
.ia-eco svg { width: 12px; height: 12px; flex: none; }

.ia-vazio { display: grid; gap: 12px; }
.ia-vazio > p { font-size: 13px; color: hsl(var(--muted-foreground)); max-width: 46ch; }
.ia-sugestoes { display: grid; gap: 8px; width: 100%; }
.ia-sugestao {
  display: flex; align-items: center; gap: 10px; min-height: 46px; padding: 10px 13px;
  border: 1px solid hsl(var(--border)); border-radius: 10px; background: transparent;
  color: hsl(var(--foreground)); font-size: 12.5px; font-weight: 700; text-align: start; cursor: pointer;
}
.ia-sugestao:hover { background: hsl(var(--muted)); }
.ia-sugestao svg { width: 15px; height: 15px; color: hsl(var(--muted-foreground)); flex: none; }

.ia-status-linha { display: flex; align-items: center; gap: 10px; font-size: 12px; font-weight: 700; color: hsl(var(--muted-foreground)); }
.ia-esqueleto { display: grid; gap: 12px; }
.ia-ossos { display: grid; gap: 8px; width: 100%; }
.ia-osso { background: hsl(var(--muted)); border-radius: 6px; animation: ia-pulso 1.4s ease-in-out infinite; }
.ia-osso[data-osso="numero"] { height: 28px; width: 46%; }
.ia-osso[data-osso="linha"] { height: 11px; }
.ia-osso[data-osso="linha-curta"] { height: 11px; width: 62%; }
@keyframes ia-pulso { 0%, 100% { opacity: .55; } 50% { opacity: 1; } }

.ia-aviso { display: grid; gap: 10px; padding: 12px; border: 1px solid hsl(var(--border)); border-radius: 14px; width: 100%; }
.ia-aviso[data-tom="erro"] { border-color: color-mix(in srgb, hsl(var(--danger)) 45%, hsl(var(--border))); }
.ia-aviso-linha { display: flex; gap: 10px; align-items: flex-start; }
.ia-aviso-linha svg { width: 18px; height: 18px; flex: none; margin-block-start: 1px; }
.ia-aviso-linha p, .ia-aviso > p { margin: 0; font-size: 13px; font-weight: 700; }
.ia-aviso[data-tom="ok"] .ia-aviso-linha svg { color: hsl(var(--success)); }
.ia-aviso[data-tom="erro"] .ia-aviso-linha svg { color: hsl(var(--danger)); }
.ia-aviso[data-tom="neutro"] .ia-aviso-linha svg { color: hsl(var(--muted-foreground)); }
.ia-nota { font-size: 11px; font-weight: 650; color: hsl(var(--muted-foreground)); margin: 0; }
.ia-nota[data-erro] { color: hsl(var(--danger)); font-weight: 700; }
.ia-nota code { font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; font-size: .92em; }

.ia-botao {
  display: inline-flex; align-items: center; justify-content: center; gap: 7px;
  min-height: 44px; padding: 0 16px; border: 1px solid hsl(var(--border)); border-radius: 999px;
  background: transparent; color: hsl(var(--foreground)); font-size: 12px; font-weight: 790; cursor: pointer;
}
.ia-botao:hover { background: hsl(var(--muted)); }
.ia-botao:disabled { opacity: .6; cursor: default; }
.ia-botao svg { width: 15px; height: 15px; flex: none; }
.ia-botao--primario { min-height: 48px; border-color: transparent; background: hsl(var(--primary)); color: hsl(var(--primary-foreground)); }
.ia-botao--primario:hover:not(:disabled) { background: hsl(var(--primary-deep)); }
/* "Parar e enviar" é o único botão dourado da superfície (estado de gravação).
   A TINTA DO RÓTULO muda com o tema por necessidade de contraste, não por estilo:
   no claro o dourado institucional é escuro (hsl(41 50% 37%)) e só texto BRANCO
   passa em AA sobre ele (4,66:1 — a tinta navy de --accent-foreground dá 3,39:1);
   no escuro o dourado é claro (hsl(41 52% 58%)) e a relação se inverte, aí quem
   passa é a tinta escura (8,09:1). Todos medidos em navegador, não estimados. */
.ia-botao--ouro { min-height: 48px; border-color: transparent; background: hsl(var(--accent)); color: #ffffff; }
.ia-botao--ouro:hover:not(:disabled) { background: hsl(var(--accent) / 85%); }
.dark .ia-botao--ouro { color: hsl(var(--accent-foreground)); }

.ia-placa { display: grid; gap: 12px; padding: 14px; border: 1px solid hsl(var(--border)); border-radius: 14px; }
.ia-placa-topo h3 { margin: 0; font-size: 13px; font-weight: 810; letter-spacing: -.02em; }
.ia-formas { display: flex; gap: 8px; flex-wrap: wrap; }
.ia-forma {
  display: inline-flex; align-items: center; gap: 6px; min-height: 44px; padding: 0 12px;
  border: 1px solid hsl(var(--border)); border-radius: 999px; background: transparent;
  color: hsl(var(--muted-foreground)); font-size: 11px; font-weight: 790; cursor: pointer;
}
.ia-forma:hover:not(:disabled) { background: hsl(var(--muted)); color: hsl(var(--foreground)); }
.ia-forma[aria-checked="true"] { background: hsl(var(--primary)); border-color: transparent; color: hsl(var(--primary-foreground)); }
.ia-forma:disabled { opacity: .45; cursor: not-allowed; }
.ia-forma svg { width: 15px; height: 15px; }

.ia-previa { display: grid; gap: 10px; }
.ia-previa-card { display: grid; gap: 2px; padding: 8px 0; margin: 0; }
.ia-previa-card dt { font-size: 11px; font-weight: 700; color: hsl(var(--muted-foreground)); }
.ia-previa-card dd { margin: 0; font-size: 34px; font-weight: 820; letter-spacing: -.05em; font-variant-numeric: tabular-nums; }
.ia-previa-grafico { margin: 0; display: grid; gap: 8px; }
.ia-barras { display: grid; gap: 7px; margin: 0; padding: 0; list-style: none; }
.ia-barras li { display: grid; grid-template-columns: minmax(0, 34%) 1fr auto; align-items: center; gap: 10px; }
.ia-barras-rotulo { font-size: 11px; font-weight: 700; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.ia-barras-trilho { display: block; height: 8px; border-radius: 0 4px 4px 0; background: hsl(var(--muted)); overflow: hidden; }
.ia-barras-marca { display: block; height: 100%; background: var(--ia-s1); border-radius: inherit; }
.ia-barras-valor { font-size: 11px; font-weight: 790; font-variant-numeric: tabular-nums; white-space: nowrap; }
.ia-previa-tabela { overflow-x: auto; }
.ia-previa-tabela table { width: 100%; border-collapse: collapse; font-variant-numeric: tabular-nums; }
.ia-previa-tabela th, .ia-previa-tabela td { text-align: start; padding: 6px 10px 6px 0; border-bottom: 1px solid hsl(var(--border)); font-size: 11px; white-space: nowrap; }
.ia-previa-tabela thead th { font-size: 10px; font-weight: 800; letter-spacing: .08em; text-transform: uppercase; color: hsl(var(--muted-foreground)); }
.ia-acoes { display: grid; gap: 8px; }
.ia-acoes .ia-botao { width: 100%; }

/* ---------- rodapé ---------------------------------------------------------- */
/* grid-template-columns explicito (minmax(0,1fr)): sem isto, a coluna
   implicita de um grid sem grid-template-columns dimensiona pelo
   max-content dos filhos (o .ia-campo inteiro, input+botoes sem quebrar) em
   vez do espaco disponivel -- era como o rodape vazava largura pra fora do
   dialogo em 320px antes desta correcao (achado ao vivo via Playwright). */
.ia-rodape { flex: none; min-width: 0; display: grid; grid-template-columns: minmax(0, 1fr); gap: 10px; padding: 12px; border-top: 1px solid hsl(var(--border)); background: hsl(var(--card)); }
.ia-campo { display: flex; align-items: center; gap: 8px; min-width: 0; }
.ia-campo-form { display: flex; align-items: center; gap: 8px; flex: 1 1 auto; min-width: 0; }
.ia-entrada {
  flex: 1 1 auto; min-width: 0; min-height: 48px; padding: 0 14px;
  border: 1px solid hsl(var(--border)); border-radius: 999px; background: hsl(var(--background));
  color: hsl(var(--foreground)); font-size: 16px; font-weight: 600;
}
.ia-entrada::placeholder { color: hsl(var(--muted-foreground)); opacity: 1; }
.ia-entrada:focus-visible { outline: 2px solid hsl(var(--primary)); outline-offset: 2px; }
.ia-botao-enviar { flex: none; background: hsl(var(--primary)); border-color: transparent; color: hsl(var(--primary-foreground)); }
.ia-botao-enviar:hover:not(:disabled) { background: hsl(var(--primary-deep)); }
.ia-botao-enviar:disabled { opacity: .5; }
.ia-botao-mic { flex: none; }

/* No estreito a ação primária ocupa a largura inteira, alcançável com um polegar
   — a partir de 640px as ações voltam a caber lado a lado. */
.ia-acoes-voz { display: grid; gap: 8px; min-width: 0; }
.ia-acoes-voz .ia-botao { width: 100%; }
.ia-dica { margin: 0; font-size: 11px; color: hsl(var(--muted-foreground)); text-align: center; }
@media (min-width: 640px) {
  .ia-acoes-voz { display: flex; flex-wrap: wrap; justify-content: center; }
  .ia-acoes-voz .ia-botao { width: auto; flex: 0 1 auto; min-width: 150px; }
}

/* Botões/campos nativos do dialog têm foco visível próprio — alinhado ao resto do app. */
.ia-dialogo :is(button, input):focus-visible { outline: 2px solid hsl(var(--ring)); outline-offset: 2px; }

@media (prefers-reduced-motion: reduce) {
  .ia-orb[data-fase="pensando"] .ia-orb-arco { animation: none; }
  .ia-dialogo[data-estado-voz="V4"] .ia-orbe-arco,
  .ia-dialogo[data-estado-voz="V5"] .ia-orbe-arco { animation: none; }
  /* o orb WebGL (AssistenteIaOrbVoz) le a prop reduzMovimento sozinho -- ele
     mesmo renderiza um frame estatico so, sem loop de rAF. */
  .ia-caret { animation: none; transition: none; scale: 1.4 1; opacity: 1; }
  /* Varredura de leitura sem deslocamento: a frase inteira recebe um realce
     estático e a barra de progresso (role=progressbar) carrega a informação de
     onde a voz está. A informacao sobrevive, o movimento sai. */
  .ia-frase-dita { display: none; }
  .ia-dialogo[data-estado-voz="V6"] .ia-frase-base {
    color: hsl(var(--foreground));
    background: color-mix(in srgb, hsl(var(--primary)) 12%, transparent);
    box-decoration-break: clone; -webkit-box-decoration-break: clone;
    padding: 1px 3px; margin: -1px -3px; border-radius: 3px;
  }
  .ia-etapa[data-f="ativo"] .ia-etapa-trilha > span { animation: none; scale: .5 1; }
  .ia-fluxo > * { animation: ia-aparecer 180ms linear both; }
  @keyframes ia-aparecer { from { opacity: 0; } }
  .ia-osso { animation: none; opacity: .75; }
}
`;
