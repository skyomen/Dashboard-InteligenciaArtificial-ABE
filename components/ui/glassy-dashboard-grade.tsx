'use client';

import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react';
import { animate, motion, useMotionValue, type MotionStyle, type Transition } from 'framer-motion';
import {
  calcGridItemPosition,
  calcGridItemWHPx,
  calcWH,
  calcXY,
  cloneLayout,
  getFirstCollision,
  getLayoutItem,
  resolveCompactionCollision,
  sortLayoutItemsByRowCol,
  verticalCompactor,
  type Layout,
  type LayoutItem,
  type PositionParams,
} from 'react-grid-layout/core';
import { Maximize2, Pencil } from 'lucide-react';

// Motor de arrastar/redimensionar escrito à mão (pointer events + framer-motion),
// SEM o <ReactGridLayout>/Draggable da lib react-grid-layout — reescrita pedida
// pelo usuário depois de avaliar a experiência de arrastar da versão anterior
// (`react-grid-layout/legacy` + `WidthProvider`) como "não fluida". A matemática
// de grade (pixel↔célula, colisão, compactação) continua reaproveitada da MESMA
// lib, só que via `react-grid-layout/core` (funções puras, sem o componente
// React) — ver `resolverColisoesSemFecharLacuna`/`verticalCompactor`/`calcXY`/
// `calcWH` abaixo.

/** Chave de persistência do arranjo customizado da Central de Comando (só
 * institucional). Guarda apenas posição/tamanho (i, x, y, w, h) de cada card —
 * nunca o conteúdo em si.
 *
 * Sufixo `-v2`: a fórmula de altura mudou (rowHeight 32→4, ver
 * `ALTURA_LINHA_GRID_COMANDO`); um arranjo salvo na fórmula antiga ficaria com
 * proporções erradas se lido como se fosse da nova. Trocar o nome da chave em
 * vez de migrar/reescalar o valor salvo é a solução mais simples e segura —
 * ainda não há usuário real dependendo do layout salvo antigo nesta fase. */
const CHAVE_LAYOUT_COMANDO = 'relatorios-abe-layout-comando-v2';

/** Mesmo valor de referência numérica de `LARGURA_MINIMA_DESKTOP` em
 * `lib/grid-helpers.ts` (board antigo, tipo `Widget`) — repetido aqui como
 * constante local em vez de importar aquele arquivo, que é específico do board
 * antigo e não deve ganhar uma dependência nova vinda da Central de Comando. */
const LARGURA_MINIMA_DESKTOP = 768;

/** Grade de 12 colunas (pedido explícito), independente das `COLUNAS_GRID` (6) do
 * board antigo. ZERO re-escala horizontal nesta reescrita — só as linhas
 * (altura) ficam mais finas, ver `ALTURA_LINHA_GRID_COMANDO`. */
const COLUNAS_GRID_COMANDO = 12;

/** rowHeight novo (era 32) — granularidade de altura ~2.75x mais fina.
 * `margin` continua [12,12] (espaçamento visual entre cards não muda).
 * itemHeight = 4*h + 12*(h-1) = 16*h - 12 (era 44*h - 12). */
const ALTURA_LINHA_GRID_COMANDO = 4;
const MARGEM_GRID_COMANDO: readonly [number, number] = [12, 12];

/** Linhas extras de espaço reservado abaixo do último card, só durante a
 * edição — dá espaço pra arrastar um card pra baixo do conteúdo atual, mesmo
 * sem nenhuma grade visível marcando isso. Some ao sair do modo de edição. */
const LINHAS_EXTRA_RESERVA_EDICAO = 2;

/** Distância mínima (px) que o ponteiro precisa percorrer antes de um
 * `pointerdown` no corpo do card virar de fato um arrasto — decisão de
 * implementação (não coberta pela referência do kanban) pra um clique simples
 * sem alvo interativo (ex. espaço vazio dentro de um card) não disparar um
 * "levantar e assentar" visual à toa. */
const LIMIAR_ARRASTO_PX = 4;

/** Mola usada no `layout="position"` dos cards NÃO arrastados (deslizam sozinhos
 * pra nova posição quando outro card é movido/redimensionado — FLIP automático
 * da framer-motion) e também no assentamento final (x/y) do card solto —
 * mesma sensação de chegada em ambos os casos. */
const MOLA_REPOSICIONAR: Transition = { type: 'spring', stiffness: 420, damping: 36, mass: 0.9 };
const MOLA_ASSENTAR: Transition = MOLA_REPOSICIONAR;

/** Mola do "levantar" (scale 1.03 + rotate 1.6°) enquanto o card está sendo
 * arrastado — valores do prompt de referência do kanban. */
const MOLA_ARRASTO: Transition = { type: 'spring', stiffness: 520, damping: 34, mass: 0.7 };

export type ItemGradeComando = {
  id: string;
  node: ReactNode;
  /** Rótulo legível usado só no `aria-label` do card em modo de edição. Cai pro
   * próprio `id` quando ausente — ids como "valor-pago"/"automation-activity"
   * não são um texto apresentável. */
  titulo?: string;
  minW?: number;
  minH?: number;
};

export interface GradeComandoProps {
  items: ItemGradeComando[];
  layoutPadrao: Layout;
}

/** Seta (sem Shift) → passo de 1 célula na direção correspondente (mover). Mesma
 * tabela de `components/board/widget-card.tsx`. Mantido EXATAMENTE como na
 * versão anterior — não foi pedido mudar o esquema de acessibilidade, só o
 * alvo de foco (agora o card inteiro, não uma alça separada). */
const PASSO_MOVER_POR_TECLA: Record<string, readonly [number, number]> = {
  ArrowLeft: [-1, 0],
  ArrowRight: [1, 0],
  ArrowUp: [0, -1],
  ArrowDown: [0, 1],
};

/** Shift+seta → passo de 1 célula na dimensão correspondente (resize). Mesma
 * tabela de `components/board/quadro-widgets.tsx`. */
const PASSO_RESIZE_POR_TECLA: Record<string, readonly [number, number]> = {
  ArrowLeft: [-1, 0],
  ArrowRight: [1, 0],
  ArrowUp: [0, -1],
  ArrowDown: [0, 1],
};

/** Fecha todo e qualquer "buraco" (região sem nenhum card) que sobrar no
 * layout, incluindo o tipo que a compactação vertical simples NÃO resolve:
 * quando um item LARGO (ex. "Recent activity", que cruza várias colunas)
 * precisa começar numa altura comum a todas as colunas que ele cruza, mas
 * essas colunas têm cards de alturas diferentes acima dele, não existe
 * fisicamente outro card do tamanho certo pra "subir" pro espaço vazio —
 * reposicionar sozinho não fecha esse vão. A única forma de garantir zero
 * buraco sempre (decisão confirmada com o usuário via grill me, depois de uma
 * correção anterior deixar exatamente esse tipo de vão visível entre colunas
 * de alturas diferentes) é ESTICAR — nunca encolher, nunca cortar conteúdo —
 * o card mais curto de cada coluna envolvida até bater na borda do mais alto,
 * antes do item largo começar.
 *
 * Processa os itens em ordem de leitura (y crescente, depois x): pra cada um,
 * calcula o "andar" mais alto entre as colunas que ele cruza (o que uma
 * compactação vertical comum já faria) e, se alguma dessas colunas estiver
 * mais baixa que esse andar, estica o item que hoje termina ali até alcançá-lo.
 *
 * IMPORTANTE — isto fecha LACUNA (vão vazio), não é prevenção de colisão.
 * Pra deixar o usuário arrumar os cards do jeito que quiser durante a edição
 * (inclusive com espaços vazios de propósito), só chamar isto em dois
 * momentos: na reconciliação de `layoutPadrao` (uma vez por mudança de
 * conjunto de ids, não por frame) e no clique em "Concluir edição"
 * (`aoCliclarBotaoEdicao`) — NUNCA a cada `pointermove`/tecla de um
 * arrasto/resize/nudge ainda em andamento. Ao vivo, a única coisa que roda é
 * prevenção de colisão (`resolverColisoesSemFecharLacuna`), que empurra
 * quem colidiria de verdade mas nunca fecha vão nenhum. Achado ao vivo (não
 * só lendo o código, de uma tentativa anterior de chamar isto por commit de
 * gesto): um card cujo span de colunas cruza DUAS "zonas" ao mesmo tempo (ex.
 * arrastado pra uma posição que bate em colunas de duas pilhas diferentes)
 * pode ficar maior que as duas por causa do próprio esticamento — chamando de
 * novo a cada frame do arrasto, ele mesmo vira "o mais alto" na rodada
 * seguinte, puxa tudo pra baixo de novo, fica ainda mais alto, e por aí vai:
 * um ciclo de realimentação sem fim. Chamado só uma vez (ao concluir a
 * edição), o pior caso é um único ajuste a mais (nunca um ciclo). */
function fecharBuracos(layout: Layout, cols = COLUNAS_GRID_COMANDO): Layout {
  const base = cloneLayout(layout);
  const ordenado = [...base].sort((a, b) => (a.y - b.y) || (a.x - b.x));
  const pisoColuna = new Array<number>(cols).fill(0);
  const donoColuna = new Array<LayoutItem | null>(cols).fill(null);

  for (const item of ordenado) {
    const colIni = Math.max(0, item.x);
    const colFim = Math.min(cols, item.x + item.w);
    let andarMaximo = 0;
    for (let c = colIni; c < colFim; c++) andarMaximo = Math.max(andarMaximo, pisoColuna[c]);

    for (let c = colIni; c < colFim; c++) {
      if (pisoColuna[c] >= andarMaximo) continue;
      const dono = donoColuna[c];
      if (!dono || dono === item) {
        pisoColuna[c] = andarMaximo;
        continue;
      }
      dono.h = andarMaximo - dono.y;
      const donoColIni = Math.max(0, dono.x);
      const donoColFim = Math.min(cols, dono.x + dono.w);
      for (let dc = donoColIni; dc < donoColFim; dc++) pisoColuna[dc] = andarMaximo;
    }

    item.y = andarMaximo;
    for (let c = colIni; c < colFim; c++) {
      pisoColuna[c] = item.y + item.h;
      donoColuna[c] = item;
    }
  }

  return base;
}

/** Verificação geométrica pura: duas entradas quaisquer do layout se
 * sobrepõem de verdade (área em comum, não só encostam na borda)? */
function temSobreposicao(layout: Layout): boolean {
  for (let i = 0; i < layout.length; i++) {
    for (let j = i + 1; j < layout.length; j++) {
      const a = layout[i];
      const b = layout[j];
      const sobrepoeX = a.x < b.x + b.w && a.x + a.w > b.x;
      const sobrepoeY = a.y < b.y + b.h && a.y + a.h > b.y;
      if (sobrepoeX && sobrepoeY) return true;
    }
  }
  return false;
}

/** `fecharBuracos` com rede de segurança: achado ao vivo (não só lendo o
 * código) que o algoritmo de esticar colunas mais curtas pode produzir uma
 * sobreposição REAL (não só sobra excessiva) quando um item cruza colunas de
 * duas "zonas" (pilhas) diferentes ao mesmo tempo — reproduzível tanto
 * arrastando quanto só com teclado (3x seta-direita em "Churn rate" já é o
 * bastante pra cruzar pra zona de "Open tickets"/"Automation activity").
 * Resolver isso de verdade pediria repensar o algoritmo de uma forma mais
 * profunda; por ora, a prioridade é nunca entregar cards sobrepostos: depois
 * de fechar buracos, confere a geometria final e, se encontrar sobreposição,
 * descarta o resultado e cai pra compactação vertical simples (comprovada
 * seguira desde antes desta função existir) — na pior hipótese sobra algum
 * vão (o problema original, já conhecido), nunca uma sobreposição (um
 * problema novo e pior). */
function fecharBuracosSeguro(layout: Layout, cols = COLUNAS_GRID_COMANDO): Layout {
  const fechado = fecharBuracos(layout, cols);
  if (!temSobreposicao(fechado)) return fechado;
  return verticalCompactor.compact(cloneLayout(layout), cols);
}

/** Garante layout SEM sobreposição, ao vivo, sem fechar nenhuma lacuna —
 * mesmo algoritmo de `verticalCompactor.compact` (biblioteca), na MESMA ordem
 * de leitura (y crescente, depois x: `sortLayoutItemsByRowCol`) e usando a
 * MESMA função de empurrar em cascata (`resolveCompactionCollision`), só que
 * SEM a linha de gravidade do compactador ("while (l.y>0 && sem colisão)
 * l.y--", que é o que puxa item pra cima e fecha vão). Processa cada item
 * contra os que já foram colocados (`colocados`) e, se colidir de verdade,
 * empurra pra baixo em cascata — exatamente como o compactador resolveria,
 * menos o passo que fecha lacuna.
 *
 * Por que não dá pra usar só `moveElement` (que a prévia ao vivo de arrasto
 * usava antes): achado ao vivo (não só lendo o código) que ele só resolve a
 * colisão do item ARRASTADO contra os outros — não garante que os vizinhos
 * empurrados por ele não fiquem colidindo ENTRE SI ou com um terceiro item
 * que nem tocou o item arrastado. Reproduzido arrastando "Valor pago" pra
 * cima de "Subscribers": sobrava sobreposição real (Valor pago × Subscribers
 * E Valor pago × Automation activity, simultaneamente) depois de só
 * `moveElement`. O compactador da lib resolve isso processando TODOS os
 * itens nesta mesma ordem — só que ele também fecha lacuna (a gravidade).
 * Esta função copia a parte de resolver colisão, sem a parte de gravidade, e
 * cobre tanto arrasto/nudge de mover quanto resize (os dois só precisam
 * colocar o item candidato — x/y novos ou w/h novos — e chamar isto).
 *
 * DELIBERADAMENTE não fecha nenhuma lacuna: um espaço que fica livre (por um
 * resize pra menor, por exemplo, ou por mover um card pra outro lugar)
 * permanece vazio até o usuário mandar fechar ("Concluir edição", ver
 * `aoCliclarBotaoEdicao`) — é exatamente o comportamento que faltava antes
 * desta função existir (`verticalCompactor.compact`/`fecharBuracosSeguro`,
 * chamados a cada frame, fechavam a lacuna sozinhos, brigando com o gesto do
 * usuário: o bug reportado de "não deixa soltar menor, preenche à força"). */
function resolverColisoesSemFecharLacuna(layout: Layout): Layout {
  const base = cloneLayout(layout);
  const ordenado = sortLayoutItemsByRowCol(base); // mesmos objetos de `base`, só reordenados
  const colocados: LayoutItem[] = [];
  for (const item of ordenado) {
    let colisao = getFirstCollision(colocados, item);
    while (colisao) {
      resolveCompactionCollision(ordenado, item, colisao.y + colisao.h, 'y');
      colisao = getFirstCollision(colocados, item);
    }
    colocados.push(item);
  }
  return base;
}

/** Nudge por teclado (mover): clamp dentro dos limites da grade e resolve
 * colisão (`resolverColisoesSemFecharLacuna`) — cada tecla já é um commit
 * discreto, mas NÃO fecha lacuna aqui: o resolvedor só empurra pra baixo quem
 * realmente colide, nunca sobe item nenhum pra preencher vão, e é exatamente
 * isso que deve acontecer durante a edição — o fechamento de lacunas fica pro
 * "Concluir edição" (`aoCliclarBotaoEdicao`). Achado em verificação ao vivo
 * (não só lendo o código, de antes desta função existir): um clamp "simples"
 * sem resolver colisão nenhuma deixava a seta empurrar um card por cima de
 * outro vizinho sempre que as colunas dos dois se tocassem numa linha em
 * comum (reproduzível movendo "Churn rate" uma célula pra direita),
 * produzindo sobreposição visível e persistida no localStorage. */
function moverEntrada(layout: Layout, id: string, dx: number, dy: number, cols = COLUNAS_GRID_COMANDO): Layout {
  const base = cloneLayout(layout);
  const alvo = getLayoutItem(base, id);
  if (!alvo) return layout;
  alvo.x = Math.min(Math.max(alvo.x + dx, 0), Math.max(0, cols - alvo.w));
  alvo.y = Math.max(alvo.y + dy, 0);
  return resolverColisoesSemFecharLacuna(base);
}

/** `minimos` vem de `itensComando` (via `itemPorId`), não do `layout` em si —
 * o `layout` persistido só guarda `{i,x,y,w,h}` (ver `layoutSalvoValido`), o
 * tamanho mínimo legível é propriedade do CARD, igual ao caminho de
 * redimensionar por ponteiro (`aoPressionarAlcaResize`).
 *
 * Só empurra quem colide (`resolverColisoesSemFecharLacuna`), não fecha
 * lacuna: igual ao nudge de mover (`moverEntrada`), encolher aqui (Shift+seta)
 * não pode puxar nenhum outro card pra cima pra preencher o espaço liberado —
 * isso só acontece ao "Concluir edição" (`aoCliclarBotaoEdicao`). */
function redimensionarEntrada(
  layout: Layout,
  id: string,
  dw: number,
  dh: number,
  minimos: { minW?: number; minH?: number } | undefined,
  cols = COLUNAS_GRID_COMANDO,
): Layout {
  const base = cloneLayout(layout);
  const alvo = getLayoutItem(base, id);
  if (!alvo) return layout;
  const minimoW = minimos?.minW ?? 1;
  const minimoH = minimos?.minH ?? 1;
  alvo.w = Math.min(Math.max(alvo.w + dw, minimoW), Math.max(minimoW, cols - alvo.x));
  alvo.h = Math.max(alvo.h + dh, minimoH);
  return resolverColisoesSemFecharLacuna(base);
}

/** Valida um layout lido do localStorage: precisa ser um array com exatamente os
 * mesmos ids do layout padrão (nem a mais, nem a menos, sem repetição) e campos
 * numéricos válidos em x/y/w/h. Um layout de uma versão anterior (card
 * adicionado/removido/renomeado depois) é descartado por inteiro — não dá pra
 * misturar parcialmente sem arriscar sobreposição. */
function layoutSalvoValido(valor: unknown, idsEsperados: ReadonlySet<string>): valor is Layout {
  if (!Array.isArray(valor) || valor.length !== idsEsperados.size) return false;
  const vistos = new Set<string>();
  for (const entrada of valor) {
    if (!entrada || typeof entrada !== 'object') return false;
    const { i, x, y, w, h } = entrada as Record<string, unknown>;
    if (typeof i !== 'string' || !idsEsperados.has(i) || vistos.has(i)) return false;
    if (typeof x !== 'number' || typeof y !== 'number' || typeof w !== 'number' || typeof h !== 'number') return false;
    vistos.add(i);
  }
  return true;
}

/** Estado transiente de um arrasto (mover) em andamento — só existe enquanto o
 * ponteiro está pressionado E já passou do limiar de movimento
 * (`LIMIAR_ARRASTO_PX`). `solto=true` durante a animação de assentamento após
 * soltar (o card ainda está em modo "fixed seguindo o ponteiro", só que o alvo
 * de x/y/escala/rotação já é a posição final — ver `finalizarArrasto`). */
type EstadoArrasto = {
  id: string;
  width: number;
  height: number;
  solto: boolean;
};

/**
 * Grade livre (mover/redimensionar com animação, persistida em localStorage) da
 * Central de Comando — só usada em modo institucional (`GlassyDashboard`
 * `institucional`). Fora do modo de edição os cards ficam exatamente onde o
 * layout (padrão ou salvo) manda, sem nenhum ícone de mover visível e sem risco
 * de mexer sem querer. Em mobile (abaixo de `LARGURA_MINIMA_DESKTOP`) cai pra
 * uma pilha simples, sem montar o motor de grade — mesma ideia de
 * `components/board/quadro-widgets.tsx`.
 */
export function GradeComando({ items, layoutPadrao }: GradeComandoProps) {
  // `fecharBuracos` também no arranjo padrão (não só no que o usuário arrasta
  // depois): se o layout padrão hard-coded em LAYOUT_PADRAO_COMANDO (glassy-
  // dashboard.tsx) ficar com colunas de alturas diferentes antes de um card
  // largo, a MESMA função já estica os mais curtos — um só mecanismo cobre os
  // dois casos, em vez de depender de calibrar os números à mão toda vez que
  // o conteúdo de algum card mudar de tamanho.
  const [layout, setLayout] = useState<Layout>(() => fecharBuracosSeguro(layoutPadrao));
  const [editando, setEditando] = useState(false);
  const [arrasto, setArrasto] = useState<EstadoArrasto | null>(null);
  const [redimensionando, setRedimensionando] = useState<string | null>(null);

  // Inicializa como desktop pra bater com o HTML renderizado no servidor; o
  // useEffect corrige assim que o cliente consegue medir o viewport (mesmo
  // padrão de `quadro-widgets.tsx`, evita mismatch de hidratação).
  const [desktop, setDesktop] = useState(true);
  const [containerWidth, setContainerWidth] = useState(0);

  const containerRef = useRef<HTMLDivElement | null>(null);
  // Espelha `layout` de forma síncrona (sem esperar o próximo render) — os
  // handlers de pointermove precisam do valor mais recente a cada frame do
  // gesto, e ler `layout` (state) direto de dentro de um listener registrado no
  // `pointerdown` arriscaria closures presas no valor de quando o gesto
  // começou.
  const layoutRef = useRef<Layout>(layout);
  useEffect(() => { layoutRef.current = layout; }, [layout]);

  const xMotion = useMotionValue(0);
  const yMotion = useMotionValue(0);

  useEffect(() => {
    const mediaQuery = window.matchMedia(`(min-width: ${LARGURA_MINIMA_DESKTOP}px)`);
    setDesktop(mediaQuery.matches);
    function aoMudar(evento: MediaQueryListEvent) {
      setDesktop(evento.matches);
    }
    mediaQuery.addEventListener('change', aoMudar);
    return () => mediaQuery.removeEventListener('change', aoMudar);
  }, []);

  // Lê o arranjo salvo uma única vez, no cliente (evita mismatch de hidratação
  // SSR — o componente nem roda no servidor em termos de efeito). `layoutPadrao`
  // é uma constante de módulo (ver `glassy-dashboard.tsx`), com identidade
  // estável entre renders, então este efeito não refaz a leitura à toa.
  useEffect(() => {
    try {
      const bruto = localStorage.getItem(CHAVE_LAYOUT_COMANDO);
      if (!bruto) return;
      const idsEsperados = new Set(layoutPadrao.map(entrada => entrada.i));
      const parsed: unknown = JSON.parse(bruto);
      if (layoutSalvoValido(parsed, idsEsperados)) setLayout(fecharBuracosSeguro(parsed));
    } catch {
      // JSON inválido ou localStorage indisponível (ex. modo privado) — mantém o padrão.
    }
  }, [layoutPadrao]);

  // Reconciliação com `layoutPadrao`: diferente dos 9 cards fixos (presentes
  // desde o primeiro render), os widgets da IA (`glassy-dashboard.tsx`,
  // `CommandView`) chegam DEPOIS do mount — via hidratação (`GET
  // /api/ia/widgets`) ou confirmação de uma proposta — e o `layout` acima só
  // nasce (no `useState` logo abaixo da declaração do componente) a partir do
  // `layoutPadrao` do PRIMEIRO render. Sem isto, um id que chega depois nunca
  // entra em `layout` e o item correspondente em `items` nunca aparece
  // (`layoutPorId.get(item.id)` undefined ⇒ `return null`, mais abaixo).
  // Mesma ideia pra remoção: um id que sai de `layoutPadrao` (widget apagado)
  // some daqui também, pra não persistir lixo em localStorage. Preserva a
  // posição/tamanho atual (arrastado/redimensionado ou lido do localStorage)
  // dos ids que já existiam — só adiciona os que faltam e tira os que sobram.
  useEffect(() => {
    setLayout(atual => {
      const idsAlvo = new Set(layoutPadrao.map(entrada => entrada.i));
      const idsAtuais = new Set(atual.map(entrada => entrada.i));
      const mesmoConjunto = idsAtuais.size === idsAlvo.size && [...idsAtuais].every(id => idsAlvo.has(id));
      if (mesmoConjunto) return atual;
      const mantidos = atual.filter(entrada => idsAlvo.has(entrada.i));
      const faltando = layoutPadrao.filter(entrada => !idsAtuais.has(entrada.i));
      return fecharBuracosSeguro(cloneLayout([...mantidos, ...faltando]));
    });
  }, [layoutPadrao]);

  // Mede a largura do container — substitui o `WidthProvider` da lib antiga.
  useEffect(() => {
    const el = containerRef.current;
    if (!el || !desktop) return;
    function medir() {
      if (el) setContainerWidth(el.getBoundingClientRect().width);
    }
    medir();
    const observador = new ResizeObserver(medir);
    observador.observe(el);
    return () => observador.disconnect();
  }, [desktop]);

  const itemPorId = useMemo(() => new Map(items.map(item => [item.id, item])), [items]);
  const layoutPorId = useMemo(() => new Map(layout.map(entrada => [entrada.i, entrada])), [layout]);

  const positionParams = useMemo<PositionParams>(() => ({
    margin: MARGEM_GRID_COMANDO,
    containerPadding: [0, 0],
    containerWidth,
    cols: COLUNAS_GRID_COMANDO,
    rowHeight: ALTURA_LINHA_GRID_COMANDO,
    maxRows: Infinity,
  }), [containerWidth]);

  const linhasConteudo = useMemo(
    () => layout.reduce((max, item) => Math.max(max, item.y + item.h), 0),
    [layout],
  );
  const alturaConteudoPx = calcGridItemWHPx(linhasConteudo, ALTURA_LINHA_GRID_COMANDO, MARGEM_GRID_COMANDO[1]);
  const alturaReservaEdicaoPx = calcGridItemWHPx(
    linhasConteudo + LINHAS_EXTRA_RESERVA_EDICAO,
    ALTURA_LINHA_GRID_COMANDO,
    MARGEM_GRID_COMANDO[1],
  );
  const alturaContainerPx = editando ? Math.max(alturaConteudoPx, alturaReservaEdicaoPx) : alturaConteudoPx;

  const persistirLayout = useCallback((novo: Layout) => {
    try {
      localStorage.setItem(
        CHAVE_LAYOUT_COMANDO,
        JSON.stringify(novo.map(({ i, x, y, w, h }) => ({ i, x, y, w, h }))),
      );
    } catch {
      // localStorage indisponível — a sessão atual segue funcionando, só não persiste.
    }
  }, []);

  const aplicarNovoLayout = useCallback((novo: Layout) => {
    layoutRef.current = novo;
    setLayout(novo);
    persistirLayout(novo);
  }, [persistirLayout]);

  /** Teclado: seta (sem Shift) move 1 célula, Shift+seta redimensiona 1 célula —
   * alvo agora é o card inteiro (ver comentário de `PASSO_MOVER_POR_TECLA`). */
  function aoTeclarCard(evento: ReactKeyboardEvent<HTMLDivElement>, id: string) {
    if (!editando) return;
    if (evento.shiftKey) {
      const passo = PASSO_RESIZE_POR_TECLA[evento.key];
      if (!passo) return;
      evento.preventDefault();
      aplicarNovoLayout(redimensionarEntrada(layout, id, passo[0], passo[1], itemPorId.get(id)));
    } else {
      const passo = PASSO_MOVER_POR_TECLA[evento.key];
      if (!passo) return;
      evento.preventDefault();
      aplicarNovoLayout(moverEntrada(layout, id, passo[0], passo[1]));
    }
  }

  /** Prévia AO VIVO (cada `pointermove`): via `calcXY` (pixel→célula, já
   * clampado dentro da grade) + `resolverColisoesSemFecharLacuna` (resolve
   * TODA colisão que sobrar — não só a do item arrastado, qualquer uma —
   * empurrando pra baixo quem colide de verdade, nunca compacta/fecha
   * lacuna). Clona o layout antes de mutar (`cloneLayout`, dentro do
   * resolvedor) pra não tocar nos objetos que já estão no state do React.
   *
   * NUNCA compacta/fecha lacuna aqui (nem a versão "simples" do
   * `verticalCompactor.compact`, nem `fecharBuracosSeguro`) — era exatamente
   * isso que fazia a grade "brigar" com o usuário, recompactando ao vivo a
   * cada frame do arrasto (bug reportado: mover/redimensionar um card pra
   * abrir espaço e outro vizinho preencher à força antes de soltar). O
   * fechamento de lacunas passou a rodar uma única vez, só na transição de
   * SAIR do modo de edição — ver `aoCliclarBotaoEdicao`. */
  function atualizarCandidatoArrasto(id: string, leftFixo: number, topFixo: number) {
    const containerEl = containerRef.current;
    if (!containerEl) return;
    const retanguloContainer = containerEl.getBoundingClientRect();
    const base = cloneLayout(layoutRef.current);
    const alvo = getLayoutItem(base, id);
    if (!alvo) return;
    const { x, y } = calcXY(
      positionParams,
      topFixo - retanguloContainer.top,
      leftFixo - retanguloContainer.left,
      alvo.w,
      alvo.h,
    );
    alvo.x = x;
    alvo.y = y;
    const resolvido = resolverColisoesSemFecharLacuna(base);
    layoutRef.current = resolvido;
    setLayout(resolvido);
  }

  /** Solta o card: NÃO fecha lacuna nenhuma aqui — a prévia ao vivo
   * (`atualizarCandidatoArrasto`) já deixou `layoutRef.current` sem
   * sobreposição (`resolverColisoesSemFecharLacuna`, nunca compacta), e é
   * exatamente esse estado — com a lacuna que o usuário abriu, se abriu — que
   * deve permanecer até "Concluir edição" (`aoCliclarBotaoEdicao`). Só anima x/y (posição
   * "fixed", em pixels de viewport) da posição exata do cursor até o pixel da
   * célula final já commitada em `layout`, com a mesma mola que os outros
   * cards usam pra deslizar — "solta e anima de volta pro lugar final"
   * (pedido do usuário). Só depois que a animação termina é que o card volta
   * a ser um item normal da grade (`setArrasto(null)`): nesse instante ele já
   * está pixel-a-pixel no mesmo lugar que o layout comandaria, então a troca
   * de `position:fixed` pra `position:absolute` é imperceptível. */
  function finalizarArrasto(id: string) {
    const containerEl = containerRef.current;
    const itemFinal = getLayoutItem(layoutRef.current, id);
    if (!containerEl || !itemFinal) {
      setArrasto(null);
      return;
    }
    const retanguloContainer = containerEl.getBoundingClientRect();
    const posFinal = calcGridItemPosition(positionParams, itemFinal.x, itemFinal.y, itemFinal.w, itemFinal.h);
    const destinoX = retanguloContainer.left + posFinal.left;
    const destinoY = retanguloContainer.top + posFinal.top;

    setArrasto(anterior => (anterior && anterior.id === id ? { ...anterior, solto: true } : anterior));

    Promise.all([
      animate(xMotion, destinoX, MOLA_ASSENTAR),
      animate(yMotion, destinoY, MOLA_ASSENTAR),
    ]).then(() => {
      setArrasto(null);
      persistirLayout(layoutRef.current);
    });
  }

  /** Início do arrasto (mover): o card inteiro é a alça, exceto controles
   * internos clicáveis (botão, link, input...) — `closest()` detecta esses
   * alvos e deixa o evento seguir seu curso normal (clique/foco), sem iniciar
   * nenhum arrasto. Só começa a "levantar" visualmente depois que o ponteiro
   * andou mais que `LIMIAR_ARRASTO_PX` (evita flicker num clique parado). */
  function aoPressionarCardParaMover(evento: ReactPointerEvent<HTMLDivElement>, id: string) {
    if (!editando || arrasto || redimensionando) return;
    if (evento.button !== 0 || !evento.isPrimary) return;
    const alvoEvento = evento.target as HTMLElement;
    if (alvoEvento.closest('button, a, input, textarea, select, [role="button"]')) return;

    const retanguloInicial = evento.currentTarget.getBoundingClientRect();
    const offsetX = evento.clientX - retanguloInicial.left;
    const offsetY = evento.clientY - retanguloInicial.top;
    const clienteInicialX = evento.clientX;
    const clienteInicialY = evento.clientY;
    let iniciouArrasto = false;

    function aoMoverPonteiro(e: PointerEvent) {
      const dx = e.clientX - clienteInicialX;
      const dy = e.clientY - clienteInicialY;
      if (!iniciouArrasto) {
        if (Math.hypot(dx, dy) < LIMIAR_ARRASTO_PX) return;
        iniciouArrasto = true;
        xMotion.set(e.clientX - offsetX);
        yMotion.set(e.clientY - offsetY);
        setArrasto({ id, width: retanguloInicial.width, height: retanguloInicial.height, solto: false });
      }
      e.preventDefault();
      const left = e.clientX - offsetX;
      const top = e.clientY - offsetY;
      xMotion.set(left);
      yMotion.set(top);
      atualizarCandidatoArrasto(id, left, top);
    }

    function aoSoltarPonteiro() {
      window.removeEventListener('pointermove', aoMoverPonteiro);
      window.removeEventListener('pointerup', aoSoltarPonteiro);
      window.removeEventListener('pointercancel', aoSoltarPonteiro);
      if (!iniciouArrasto) return; // só foi um clique — nada a commitar.
      finalizarArrasto(id);
    }

    window.addEventListener('pointermove', aoMoverPonteiro);
    window.addEventListener('pointerup', aoSoltarPonteiro);
    window.addEventListener('pointercancel', aoSoltarPonteiro);
  }

  /** Redimensionar via o ícone (canto inferior direito, só handle 'se' — igual
   * a hoje): `calcWH` converte o novo tamanho em pixels pra unidades de grade,
   * clampado pelo `minW`/`minH` real do card (`itensComando`, diferente do
   * nudge por teclado — ver comentário de `moverEntrada`). A prévia ao vivo
   * (cada `pointermove`) só empurra quem colide
   * (`resolverColisoesSemFecharLacuna`) — NUNCA compacta (nem
   * `verticalCompactor.compact` nem `fecharBuracosSeguro`) — era exatamente
   * essa recompactação ao vivo que fazia a grade "preencher à força" o espaço
   * liberado ao encolher um card (bug reportado pelo usuário). O fechamento
   * de lacunas passou a rodar uma única vez, só na transição de SAIR do modo
   * de edição — ver `aoCliclarBotaoEdicao` — nem mais ao soltar o ponteiro. */
  function aoPressionarAlcaResize(evento: ReactPointerEvent<HTMLSpanElement>, id: string) {
    if (!editando || arrasto || redimensionando) return;
    if (evento.button !== 0 || !evento.isPrimary) return;
    evento.preventDefault();
    evento.stopPropagation(); // não deixa borbulhar pro onPointerDown de mover do card.

    const itemInicial = getLayoutItem(layoutRef.current, id);
    if (!itemInicial) return;
    const posInicial = calcGridItemPosition(positionParams, itemInicial.x, itemInicial.y, itemInicial.w, itemInicial.h);
    const clienteInicialX = evento.clientX;
    const clienteInicialY = evento.clientY;
    const minimos = itemPorId.get(id);
    setRedimensionando(id);

    function aoMoverPonteiro(e: PointerEvent) {
      e.preventDefault();
      const novaLargura = posInicial.width + (e.clientX - clienteInicialX);
      const novaAltura = posInicial.height + (e.clientY - clienteInicialY);
      const base = cloneLayout(layoutRef.current);
      const alvo = getLayoutItem(base, id);
      if (!alvo) return;
      const bruto = calcWH(positionParams, novaLargura, novaAltura, alvo.x, alvo.y, 'se');
      alvo.w = Math.max(bruto.w, minimos?.minW ?? 1);
      alvo.h = Math.max(bruto.h, minimos?.minH ?? 1);
      const resolvido = resolverColisoesSemFecharLacuna(base);
      layoutRef.current = resolvido;
      setLayout(resolvido);
    }

    function aoSoltarPonteiro() {
      window.removeEventListener('pointermove', aoMoverPonteiro);
      window.removeEventListener('pointerup', aoSoltarPonteiro);
      window.removeEventListener('pointercancel', aoSoltarPonteiro);
      setRedimensionando(null);
      persistirLayout(layoutRef.current);
    }

    window.addEventListener('pointermove', aoMoverPonteiro);
    window.addEventListener('pointerup', aoSoltarPonteiro);
    window.addEventListener('pointercancel', aoSoltarPonteiro);
  }

  /** Clique no botão da toolbar: entrar em modo de edição não muda nada no
   * layout. SAIR ("Concluir edição") é o ÚNICO instante em que a
   * compactação/fechamento de lacunas roda — uma única vez, com o mesmo
   * resultado final que antes rodava a cada gesto (`fecharBuracosSeguro`,
   * inalterada), só que adiado pro fim da edição em vez de a cada
   * movimento/resize ao vivo (ver os comentários de `atualizarCandidatoArrasto`,
   * `finalizarArrasto`, `aoPressionarAlcaResize`, `moverEntrada` e
   * `redimensionarEntrada`). */
  function aoCliclarBotaoEdicao() {
    if (editando) {
      aplicarNovoLayout(fecharBuracosSeguro(layoutRef.current, COLUNAS_GRID_COMANDO));
    }
    setEditando(valor => !valor);
  }

  // Mobile: pilha simples na ordem recebida, sem grid absoluto nem drag/resize —
  // mesmo comportamento responsivo de sempre, só que sem o motor de grade
  // montado (não há o que compactar/arrastar numa coluna só).
  if (!desktop) {
    return (
      <div className="gd-grade-pilha">
        {items.map(item => <div key={item.id} className="gd-grade-pilha-item" data-grade-id={item.id}>{item.node}</div>)}
      </div>
    );
  }

  return (
    <div className="gd-grade-comando">
      <div className="gd-grade-toolbar">
        <button
          type="button"
          className={editando ? 'gd-primary' : 'gd-secondary'}
          aria-pressed={editando}
          onClick={aoCliclarBotaoEdicao}
        >
          <Pencil aria-hidden="true" />
          {editando ? 'Concluir edição' : 'Editar layout'}
        </button>
      </div>
      <div
        ref={containerRef}
        className="gd-grade-layout"
        style={{ position: 'relative', height: alturaContainerPx }}
      >
        {containerWidth > 0 && items.map(item => {
          const entrada = layoutPorId.get(item.id);
          if (!entrada) return null;
          const arrastoDesteCard = arrasto && arrasto.id === item.id ? arrasto : null;
          const titulo = item.titulo ?? item.id;
          const estilo: MotionStyle = arrastoDesteCard
            ? {
              position: 'fixed',
              top: 0,
              left: 0,
              width: arrastoDesteCard.width,
              height: arrastoDesteCard.height,
              zIndex: 500,
              x: xMotion,
              y: yMotion,
            }
            : (() => {
              const pos = calcGridItemPosition(positionParams, entrada.x, entrada.y, entrada.w, entrada.h);
              return { position: 'absolute', top: pos.top, left: pos.left, width: pos.width, height: pos.height };
            })();

          return (
            <motion.div
              key={item.id}
              layout={arrastoDesteCard ? false : 'position'}
              transition={arrastoDesteCard ? MOLA_ARRASTO : MOLA_REPOSICIONAR}
              animate={arrastoDesteCard ? { scale: arrastoDesteCard.solto ? 1 : 1.03, rotate: arrastoDesteCard.solto ? 0 : 1.6 } : undefined}
              data-grade-id={item.id}
              data-editando={editando ? 'true' : undefined}
              data-arrastando={arrastoDesteCard ? 'true' : undefined}
              data-resizing={redimensionando === item.id ? 'true' : undefined}
              className="gd-grade-item"
              style={estilo}
              onPointerDown={evento => aoPressionarCardParaMover(evento, item.id)}
              tabIndex={editando ? 0 : -1}
              aria-label={editando ? `Mover ${titulo}. Use as setas para mover, Shift+setas para redimensionar.` : undefined}
              onKeyDown={evento => aoTeclarCard(evento, item.id)}
            >
              <div className="gd-grade-conteudo">{item.node}</div>
              {editando && (
                <span
                  className="react-resizable-handle react-resizable-handle-se"
                  aria-hidden="true"
                  onPointerDown={evento => aoPressionarAlcaResize(evento, item.id)}
                >
                  <Maximize2 aria-hidden="true" />
                </span>
              )}
            </motion.div>
          );
        })}
      </div>
    </div>
  );
}
