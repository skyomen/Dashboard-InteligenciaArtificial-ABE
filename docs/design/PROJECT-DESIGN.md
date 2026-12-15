# PROJECT-DESIGN: IA (texto e voz) da Central de Comando

Registro de direção de design para a estação 4 do método (`metodo-design-de-interface.md`
§2 e §8), cápsula `grupo-abe`, projeto `relatorios-abe`. Fonte única: o contrato
`CONTRATO-DIRECAO-IA.md`, construído sobre a decisão `DEC-0093`.

## Configuração do projeto

```yaml
projeto: >-
  Assistente de IA (texto e voz) da Central de Comando, projeto relatorios-abe
tipo: novo
objetivo: >-
  Permitir que o operador tire da carteira já carregada um número que nenhum
  card da tela mostra, com procedência, e decida se esse número vira widget
  permanente na Central.
escopo: >-
  Overlay central de IA disparado pelo gd-ask, conversa em texto e voz,
  oferta e pré-visualização de widget, dock lateral com reflow de layout
  (trilho fixo no desktop, espaço reservado no telefone), retinte
  institucional da Central de Comando inteira, painel de configuração com
  senha simples em rota própria, log de conversas e de perguntas sem
  resposta. O dado é o estado de carteira já carregado em tela; nenhuma
  consulta nova ao legado.
fora_de_escopo: >-
  Autenticação na página (DEC-0088 já revogou o login). Logo real dentro
  do Artifact.
nicho: "Ferramenta interna"
modo_de_visita: operar
tarefa_principal: >-
  Tirar da carteira já carregada um número que nenhum card da tela mostra, e
  decidir se ele merece virar card permanente.
momento_decisivo: >-
  Widget confirmado e adicionado à Central, alcançável com um polegar: ação
  primária de largura inteira no rodapé do painel, em 390px.
tese: >-
  A IA é a barra de busca da Central que aprendeu a responder e a construir.
  Recusa o assistente convidado: orbe flutuante, bolha de gradiente,
  vocabulário de "sparkle".
original: >-
  components/ui/glassy-dashboard.tsx (sistema gd-*, grade de 12 colunas,
  .gd-orb herdado do template de demo); AssistenteFlutuante atual, removido
  como gatilho pela DEC-0093.
referencias_esteticas: >-
  Nenhuma ferramenta de descoberta disponível nesta máquina. Escada de §5.2,
  degrau 3: o próprio produto como anti-referência (AssistenteFlutuante
  atual e o template de demo de origem). Degrau 4: direção derivada das
  sete perguntas de §7.
autoridade_visual: Impeccable
stack_e_componentes: >-
  Next.js 15 App Router, React 19, TypeScript, Tailwind v3, Recharts
  (instalado, ainda não usado na Central de Comando), lucide-react,
  @fontsource-variable/manrope.
temas_e_breakpoints: >-
  Claro e escuro, já existentes. Breakpoints padrão do método, 640/768/1024/1280px
  (o projeto não estende screens do Tailwind). container.screens['2xl'] já
  fixado em 1280px.
dispositivos_alvo: "320, 360, 390, 430, 768, 1024, 1440px"
orcamento_desempenho: >-
  Padrão do §10 do método, sem desvio: LCP ≤2,5s, INP ≤200ms, CLS ≤0,1, TBT
  ≤200ms, JS de rota crítica ≤180KB comprimido, CSS ≤100KB comprimido,
  primeiro viewport ≤1MB. Recharts e o motor de voz entram por import
  dinâmico; nenhum dos dois carrega na rota crítica.
acessibilidade: "WCAG 2.2 AA"
movimento: >-
  Momento focal autoral único: a leitura, com a constelação de fala (6
  círculos que orbitam o orbe e se recolhem para dentro do disco ao fim da
  frase). Varredura de máscara sobre a frase em fala, com o anel do orbe e
  os círculos fechando no mesmo relógio. Demais transições quietas, 150 a
  260ms. prefers-reduced-motion com alternativa própria em cada animação,
  nunca 0.01ms global.
dados_dinamicos: >-
  Carteira: estado já carregado em tela, via app/api/carteira e
  lib/carteira-metricas.ts. Nenhuma consulta nova ao legado (DEC-0093 item
  2, DEC-0088). Config, widgets e log da IA: arquivo ou arquivos JSON no
  servidor.
preview: >-
  Primeira parada (§13): protótipo publicado como Artifact. Segunda parada:
  rota local /design-preview, ainda não criada.
dados: >-
  Dado sintético: Cliente de demonstração, código 0000; valores redondos
  (R$ 480.000, 1.200 títulos, 12 devedores, 60 dias); devedores como
  Devedor A, Devedor B; selo "Dados de demonstração" em todo painel com
  figura; carregamento relativo (hoje às 09:41).
validacao: >-
  Fluxos críticos: abrir a IA, perguntar, responder, pedir widget,
  pré-visualizar, confirmar. Voz: ouvindo, falando, interromper.
  Configuração: senha, formulário, registros. Telas E1 a E14 encadeadas em
  E1→E2→E3→E4→E5→E6, E2→E7→E8 (Interromper volta a E4) e E12→E13→E14.
autorizacoes: >-
  DEC-0093 (decidida pelo usuário em 2026-12-07) autoriza a funcionalidade
  inteira. Na revisão do protótipo v1, o usuário aprovou o retinte
  institucional da Central inteira e o reflow do Dock. Nenhuma instalação,
  assinatura ou publicação nova foi autorizada.
pendencias: >-
  Refero, Mobbin, Stitch e UI UX Pro Max ausentes nesta máquina. Protótipo
  ainda não conferido em navegador. Logo real fora do Artifact. Tese ainda
  não é um DEC-. Detalhe na seção Pendências.
```

## Direção do nicho (§7)

Sete perguntas, respondidas antes de qualquer decisão visual, segmento "Ferramenta interna".

### 1. Tarefa principal

Tirar da carteira já carregada um número que nenhum card da tela mostra, e decidir se ele
merece virar card permanente.

### 2. Conteúdo decisivo

A resposta com procedência: o número, o recorte e a origem do carregamento. Sem
procedência, o número não serve para decidir nada.

### 3. Convenções obrigatórias

A ferramenta interna honra estes padrões:

- Paleta de comando centrada, aberta por um gatilho no topo.
- Esc fecha o painel.
- O foco fica preso no overlay e volta ao elemento de origem ao fechar.
- A conversa usa turnos.
- O microfone mostra um estado explícito.
- A Central mantém o dock lateral.
- Toda ação aceita desfazer.
- O log de auditoria mostra quem, quando e o quê, em tabela.
- Todo valor monetário usa numerais tabulares.

### 4. Momento decisivo

Widget confirmado e adicionado à Central, alcançável com um polegar: ação primária de
largura inteira no rodapé do painel, em 390px.

### 5. Sinal de confiança

Procedência por resposta: origem, recorte e horário do carregamento. Soma a recusa honesta
quando a IA não sabe, e o log auditável. Nada disso é inventável: o protótipo mostra a
forma, com valor sintético marcado.

### 6. Cena de uso

O operador trabalha em mesa, em escritório interno, com luz de dia. O desktop largo é o
aparelho principal; o telefone serve para consulta rápida entre reuniões. A rede
corporativa é estável. Daí vem a decisão: o tema claro é o padrão da cena (o escuro existe
porque a Central já tem os dois), a densidade é alta, e o estado "ouvindo" precisa ficar
legível do outro lado da sala, porque a voz toca em sala aberta, com colegas por perto.

### 7. Recusa

O segmento de ferramenta interna costuma entregar IA como convidada: orbe flutuante no
canto inferior direito, gradiente roxo, vocabulário de "sparkle", avatar com rosto, três
pontinhos pulando, texto datilografado como espetáculo. Este projeto recusa tudo isso.

**Modo de visita: operar.**

## Tese

> A IA é a barra de busca da Central que aprendeu a responder e a construir. Ela ocupa o
> lugar que já existe no cabeçalho, devolve número com procedência em vez de prosa, e o
> mesmo gesto que antes filtrava views agora pergunta. Recusa o assistente convidado: o
> orbe flutuante com brilho no canto inferior direito, a bolha de gradiente e o vocabulário
> de "sparkle" que tratam a IA como anexo do produto, não como o próprio instrumento de
> consulta do painel.

O `.gd-orb` existente é hoje uma bolinha de vidro roxo e ciano, herdada do template de demo
de origem. A tese muda a função dele: ele deixa de ser enfeite e vira o indicador de estado
da IA, um disco em tinta institucional com um anel fino que carrega quatro estados.

| Estado | Anel |
|---|---|
| Ocioso | Sem anel, disco sólido |
| Pensando | Arco de 90°, girando, 1.1s linear infinito |
| Ouvindo | Anel cheio em dourado institucional, 2px, estático e de alto contraste |
| Falando | Anel traça o progresso da fala, de 0° a 360°, no mesmo relógio da varredura de leitura |

Um elemento, quatro estados, zero gradiente. É a peça que liga o gatilho do cabeçalho ao
momento focal do painel.

## Decisões observáveis

- **Estratégia de cor contida.** Neutros institucionais mais azul como ação e dourado como
  estado de voz. A cor nunca decora aqui; operar não tolera decoração.
- **Composição.** O overlay ancora no topo, não no centro vertical: `margin-block-start` de
  `12vh` no desktop, folha de baixo para cima (bottom sheet) no telefone. A largura máxima
  do painel da IA é 560px, extensão declarada dos 485px do `.gd-dialog`, porque a
  pré-visualização do widget precisa de espaço para o gráfico ficar legível.
- **Input sempre no rodapé do painel.** É conversa, não paleta de filtro. Um input que pula
  de lugar entre o estado vazio e o estado com mensagens é defeito.
- **Elevação declarada uma vez.** Todo elemento novo usa hairline de 1px, sem sombra: bolha
  de mensagem, placa de pré-visualização, linha de log. A dupla borda e sombra do
  `.gd-panel` só é herdada onde o elemento fica lado a lado com os cards existentes da
  grade.
- **Ousadia concentrada num lugar só.** A varredura de leitura do estado "falando" carrega
  toda a expressão visual. O resto fica disciplinado e quieto.
- **Superfícies do navegador saem da paleta.** Seleção de texto, caret, barra de rolagem,
  anel de foco e numerais tabulares têm valor definido; nenhum fica no padrão do navegador.

## Movimento

**Momento focal autoral, único: "a leitura", com a constelação de fala.**

> Os círculos se abrem e orbitam enquanto a IA fala e se recolhem para dentro do disco
> quando a frase termina, para a pessoa ver num relance que a voz está viva e o quanto
> falta para acabar, sem precisar ler nada.

O momento mantém a varredura de leitura: uma máscara percorre a frase sendo dita, e o anel
do orbe fecha no mesmo relógio `--fala`. A isso se soma a constelação de fala: 6 círculos
que orbitam o centro do orbe enquanto a voz está ativa e se recolhem para dentro do disco
sólido quando a frase fecha. A varredura usa `background-image: linear-gradient(...)` com
`background-size` animado, ou `clip-path`/`mask-image` deslizante sobre a frase corrente. O
texto fica sempre legível no estado padrão: a varredura só aumenta o contraste da parte já
dita, e um script que falhar não esconde nada. A duração segue a duração estimada da fala;
o anel do orbe e os 6 círculos usam o mesmo relógio. Não é equalizador, não é onda de
áudio, não é radar, e é por isso que existe.

Regras duras da constelação de fala:

- 6 círculos, raios entre 4px e 22px, numa região limitada a 96×96px. Não vaza para fora do
  cabeçalho do painel.
- Movimento só por `transform: translate()/scale()` e `opacity`. Nunca anima `width`,
  `height`, `top`, `left` ou `r`. `will-change: transform` só enquanto o estado está ativo.
- Cada círculo tem duração e defasagem próprias, entre 2,4s e 4,1s. O conjunto nunca pulsa
  em uníssono, porque uníssono lê como spinner.
- Sobreposição por `mix-blend-mode: multiply` no claro e `screen` no escuro, com fills
  chapados da paleta institucional (`#153981`, `hsl(217 62% 60%)`, `hsl(41 50% 37%)`).
  Proibido glow, neon, `box-shadow` colorido, blur de halo e texto em gradiente.
- A amplitude entra por uma custom property, `--amp`, de 0 a 1, atualizada no máximo a
  30fps. Os círculos leem `scale(calc(0.8 + var(--amp) * 0.35))`. Sem laço de layout, sem
  medir com JavaScript o que o CSS já posiciona.
- O recolhimento final é parte da animação, não um corte: os 6 círculos convergem ao
  centro, e a opacidade cai nos últimos 12% do relógio `--fala`.
- É o único momento focal autoral da superfície. Nenhum outro estado replica círculo
  orbitando: "pensando" segue só com o anel.

O estado "ouvindo" tem material próprio: o caret do campo vira o medidor de nível, com
largura e opacidade acompanhando a amplitude, e o transcrito aparece ao vivo no lugar do
placeholder. A borda do painel adota o dourado institucional em 2px, o sinal visível do
outro lado da sala.

Demais movimentos, quietos, na superfície de operação:

- Abrir/fechar overlay: 220ms na entrada, 160ms na saída, `cubic-bezier(0.16, 1, 0.3, 1)`,
  opacidade mais `translateY(8px)`.
- Troca overlay/dock: 260ms, só `transform` e `opacity`.
- Chegada de mensagem: 180ms, opacidade mais 6px.
- Widget adicionado à grade: realce de 2px na borda do card novo, por 900ms, decaindo.
- `.gd-prompt` mantém `gd-prompt-in .74s steps(28,end)`.

`prefers-reduced-motion: reduce` (obrigatório, alternativa intencional, nunca `0.01ms`
global):

- Varredura de leitura e constelação de fala: sem deslocamento e sem órbita. A frase
  corrente recebe um realce estático, os círculos renderizam como conjunto concêntrico
  fixo e parado, e uma barra de progresso fina com `role="progressbar"` e `aria-valuenow`
  mostra o progresso. A informação sobre onde a voz está sobrevive.
- Anel girando do "pensando": anel estático, mais o texto "Consultando…" em
  `aria-live="polite"`.
- Caret-medidor: caret estático; o nível vira três marcas discretas que não se movem.
- Overlay: só opacidade, sem `translateY`.
- Realce do widget novo: borda estática por 2s.

## Sistema de gráficos

Rodado com `scripts/validate_palette.js`. Os dois temas passam em todos os seis checks.
Categórica, ordem fixa, nunca ciclada:

| Slot | Papel | Claro | Escuro |
|---|---|---|---|
| 1 | Azul institucional | `#2B5FB8` | `#5280CC` |
| 2 | Dourado institucional | `#9A7A24` | `#B38B2C` |
| 3 | Teal | `#00806A` | `#0E9C7E` |
| 4 | Coral | `#B2432A` | `#CC5A44` |
| — | "Outros" | Neutro (tinta secundária), não é uma quinta cor | mesma regra |

Prova do validador, tema claro, superfície `#FFFFFF`:

- Banda de luminosidade: PASS.
- Piso de croma: PASS.
- Separação CVD, pior par (protan): ΔE 9.1, PASS.
- Piso de visão normal: ΔE 15.6, PASS.
- Contraste: ≥3:1, PASS.

Prova do validador, tema escuro, superfície `#111827`:

- Banda de luminosidade: PASS.
- Piso de croma: PASS.
- Separação CVD (deutan): ΔE 8.4, PASS.
- Piso de visão normal: ΔE 16.8, PASS.
- Contraste: ≥3:1, PASS.

Regras obrigatórias:

- Sequencial (magnitude) usa um matiz só, o azul institucional, do claro ao escuro. Nunca
  vira arco-íris.
- Divergente usa dois polos mais um cinza neutro no meio. Matiz no ponto médio não entra.
- `--success`, `--warning` e `--danger` ficam reservados para estado. Nunca viram uma
  "série 4".
- O eixo é único: o gráfico nunca usa dois eixos Y. Duas medidas de escala diferente viram
  dois gráficos.
- A cor segue a entidade, nunca a posição no ranking.
- As marcas são finas: linha de 2px, marcador de 8px ou mais, extremidade do dado
  arredondada em 4px e ancorada na linha de base, com folga de 2px na cor da superfície
  entre fatias empilhadas e barras vizinhas.
- Grade e eixos ficam recessivos: linha na cor de borda, rótulo na tinta secundária, 11px.
- O rótulo direto é seletivo. Número em cima de todo ponto não entra.
- Com duas séries ou mais, a legenda fica sempre presente; a identidade nunca depende só da
  cor.
- O texto usa a tinta de texto, nunca a cor da série.
- O hover segue uma camada padrão: crosshair mais tooltip em linha e área, tooltip por
  marca em barra e ponto. O tooltip usa `border-radius: .75rem`, borda de 1px na cor de
  linha, fundo da superfície de card, 12px.

## Desvio declarado e itens de §6.1 mantidos

**Achado.** A conversão institucional da Central está pela metade. As superfícies passaram
para o mundo branco e navy da ABE, mas a tinta, as linhas, as cores de série e o anel de
foco continuam no mundo sépia do template de demo de origem: `--gd-ink` em `#25201e`
(marrom quase preto), `--gd-primary` em `#261e1b` (o botão "primário" fica preto-marrom,
não o azul `#153981` que o `globals.css` documenta como a marca), `--gd-coral` em
`#a43c27`, `--gd-teal` em `#09644f`, `--gd-ochre` em `#996300`, `--gd-focus` em `#194b48`
(verde petróleo, sem relação com o azul ou o dourado). O azul institucional só aparece de
fato como um lavado de 6% no gradiente da página.

**Classificação:** divergência conceitual, não defeito local.

O achado continua registrado. A decisão sobre ele mudou.

- O protótipo da IA usa a tinta institucional (`hsl(221 45% 15%)` no claro,
  `hsl(216 28% 90%)` no escuro) e as linhas institucionais, porque a superfície nova precisa
  ler como ABE.
- **Revogado.** A decisão original mantinha o anel de foco no `--gd-focus` sépia existente
  (`#194b48` no claro, `#f9bf9b` no escuro), por consistência de affordance dentro do mesmo
  app. O usuário reviu essa decisão: o anel de foco passa a usar o azul institucional,
  `#153981` no claro e `hsl(217 62% 60%)` no escuro. Muda de cor; nunca de espessura (2px)
  nem de offset (3px).
- **Revogado.** A linha "não se propõe aqui retintar a Central inteira" não vale mais. O
  usuário viu o protótipo v1 e decidiu incluir o retinte da Central inteira nesta mesma
  entrega, não como proposta separada com custo.

Mapeamento de retinte, literal:

| Papel | Era (template sépia) | Claro | Escuro |
|---|---|---|---|
| Tinta primária (corpo, títulos) | `#25201e` | `hsl(221 45% 15%)` | `hsl(216 28% 90%)` |
| Tinta secundária | `#423731` | `hsl(224 14% 42%)` | `hsl(220 15% 62%)` |
| Ação / primário (botão, estado ativo) | `#261e1b` | `#153981` | `hsl(217 62% 60%)` |
| Hover da ação | — | `#213359` | `hsl(217 62% 68%)` |
| Tinta sobre a ação | `#fffaf5` | `#ffffff` | `hsl(222 44% 10%)` |
| Linha / borda | `rgb(74 49 33 / 15%)` | `hsl(218 22% 88%)` | `hsl(221 26% 22%)` |
| Grade de gráfico | `rgb(74 49 33 / 19%)` | `hsl(218 22% 88%)` | `hsl(221 26% 22%)` |
| Anel de foco | `#194b48` / `#f9bf9b` | `#153981` | `hsl(217 62% 60%)` |
| Tinta de gráfico | `#40332d` | `hsl(221 45% 15%)` | `hsl(216 28% 90%)` |
| Série coral/teal/ocre do `gd-*` | `#a43c27`/`#09644f`/`#996300` | os 4 slots validados do §6 | idem |

Retinte não é pintar todo texto de azul. A tinta de corpo é navy, `hsl(221 45% 15%)` no
claro e `hsl(216 28% 90%)` no escuro. `#153981` é a cor de ação. Bisel e raios não mudam: a
forma do produto continua a mesma. O gradiente institucional da página já está certo nos
dois temas e não muda. `--gd-dark-shadow` passa de `35 21 14` (marrom) para `15 23 42` no
claro e `2 6 16` no escuro, para a sombra parar de puxar sépia. Depois da troca, o
contraste precisa ser reconferido nos dois temas: tinta secundária sobre superfície de
card em 4,5:1 ou mais; branco sobre `#153981` em 4,5:1 ou mais.

Itens de §6.1 mantidos, com motivo registrado:

- Raio de card em 20px, e de modal em 23px, fora da faixa de 12 a 16px da lista de recusa.
  Herdados do sistema existente, porque a direção manda reaproveitar a identidade existente.
  Trocar para 16px faria o painel novo destoar de todos os cards da Central.
- Borda e sombra no mesmo elemento (`.gd-panel`): herdado onde o elemento convive com os
  cards existentes. Em tudo que é novo e interno, a elevação é declarada uma vez só.

## Dock fixo

Hoje o Dock flutua por cima do conteúdo. Passa a reservar o próprio espaço e nunca cobre
card nem texto.

- Em telas de 1024px ou mais, o Dock vira trilho vertical fixo à esquerda, com 72px de
  largura, altura cheia, somando `env(safe-area-inset-left)`. A área de conteúdo começa
  depois dele, resolvida por coluna de grade (`grid-template-columns: 72px 1fr`), nunca por
  `padding-inline-start` chutado nem por `position: absolute`.
- Abaixo de 1024px, o Dock continua embaixo, fixo, e a página reserva
  `padding-block-end: calc(<altura-do-dock> + env(safe-area-inset-bottom) + 12px)`. Nenhum
  card fica debaixo dele, mesmo com a página rolada até o fim.
- As barras fixas somadas continuam limitadas a 20% da altura no telefone.
- O item ativo se marca por forma e palavra, nunca só por cor.
- Todo item tem alvo de toque de 44px ou mais, com 8px entre alvos.

## Composição da configuração e dos registros

Não é troca de cor: é composição. O contrato, a tipografia e os tokens continuam os
mesmos. Nem a tese nem a paleta reabrem aqui.

**Configuração (E13).** Hoje a tela é uma coluna longa que obriga a rolar para achar o que
importa.

- Em telas de 1024px ou mais, a tela usa duas colunas. À esquerda, o índice vertical das 5
  seções, com o item ativo marcado por forma e palavra. À direita, só a seção ativa. Acaba
  a rolagem infinita.
- Abaixo de 1024px, a tela usa uma coluna, com as 5 seções empilhadas. O índice vira uma
  lista no topo que salta para a seção por âncora real, movendo o foco para o cabeçalho da
  seção.
- Uma faixa de cabeçalho persiste em qualquer seção: o nome da tela, o estado do kill
  switch sempre à vista, porque é o controle mais consequente da tela, e o botão `Fechar
  configuração`.
- No formulário, o rótulo fica acima do campo e o erro abaixo. O placeholder nunca
  substitui o rótulo. O input usa no mínimo 16px. Os blocos se agrupam com divisor raro,
  sem contorno em toda linha.
- Os limites de uso ganham um medidor: uma barra fina mais o valor em numeral tabular e um
  rótulo textual, por exemplo `420 de 1.000 mensagens`, nunca só a barra.
- A credencial aparece só como referência (`credential_ref`), nunca como campo de chave.
  Regra de segredo da camada global.

**Registros (E14).** Hoje a tela é uma lista frouxa.

- Uma barra de filtro numa linha só, acima da tabela, cobre período e canal. Um filtro que
  não devolve nada tem vazio próprio, distinto de "sem dados".
- Em telas de 768px ou mais, os registros usam tabela de verdade, com as colunas `Quando`,
  `Canal`, `Pergunta`, `Resposta` e `Operador`. `Quando` e as contagens usam numeral
  tabular. O cabeçalho fica fixo na rolagem do painel. Sem zebra: agrupamento por bloco e
  divisor raro.
- Abaixo de 768px, a mesma informação vira lista de cartões empilhados. Nenhuma rolagem
  horizontal na página.
- A aba `Perguntas sem resposta` usa a mesma estrutura, mais a contagem de vezes que a
  pergunta foi feita, da mais frequente para a menos. É leitura do log que a `DEC-0093` já
  prevê.
- Nenhuma função nova de produto entra aqui. Sem "transformar em instrução", sem exportar,
  sem editar o log. Só ver, filtrar e ordenar.
- O canal, texto ou voz, se marca por ícone e palavra, nunca só por cor.

## Tokens de referência

### Cor, tema claro

```
background:
  radial-gradient(ellipse at 15% -10%, hsl(220 71% 30% / 6%), transparent 55%),
  radial-gradient(ellipse at 85% 110%, hsl(41 50% 37% / 5%), transparent 55%),
  hsl(216 33% 97%);
```

| Papel | Valor |
|---|---|
| Superfície de modal/painel | `#ffffff` |
| Superfície de card | `rgb(255 255 255 / 46%)` sobre o gradiente |
| Fundo de input / `.gd-ask` | `rgb(255 255 255 / 37%)` |
| Hover de controle | `rgb(255 255 255 / 81%)` |
| Tinta primária | `hsl(221 45% 15%)` |
| Tinta secundária | `hsl(224 14% 42%)` |
| Linha / borda | `hsl(218 22% 88%)` |
| Azul institucional | `hsl(220 71% 30%)` = `#153981` |
| Azul profundo (hover) | `hsl(221 46% 22%)` = `#213359` |
| Dourado institucional | `hsl(41 50% 37%)` |
| Sucesso | `hsl(162 36% 36%)` |
| Atenção | `hsl(38 54% 37%)` |
| Erro | `hsl(0 56% 48%)` |
| Anel de foco | `#153981` (institucional; a emenda v2 revisou o valor herdado `#194b48`) |
| Seleção de texto | `hsl(220 71% 30% / 0.22)` |
| Bisel claro (inset) | `rgb(255 255 255 / 84%)` |

### Cor, tema escuro

```
background:
  radial-gradient(ellipse at 15% -10%, hsl(217 62% 60% / 10%), transparent 55%),
  radial-gradient(ellipse at 85% 110%, hsl(41 52% 58% / 8%), transparent 55%),
  hsl(222 44% 8%);
```

| Papel | Valor |
|---|---|
| Superfície de modal/painel | `hsl(221 40% 11%)` ≈ `#111827` |
| Superfície de card | `rgb(17 24 39 / 53%)` |
| Fundo de input | `rgb(30 41 59 / 49%)` |
| Hover de controle | `rgb(30 41 59 / 82%)` |
| Tinta primária | `hsl(216 28% 90%)` |
| Tinta secundária | `hsl(220 15% 62%)` |
| Linha / borda | `hsl(221 26% 22%)` |
| Azul institucional | `hsl(217 62% 60%)` |
| Dourado institucional | `hsl(41 52% 58%)` |
| Sucesso | `hsl(162 40% 48%)` |
| Atenção | `hsl(41 54% 58%)` |
| Erro | `hsl(0 60% 64%)` |
| Anel de foco | `hsl(217 62% 60%)` (institucional; a emenda v2 revisou o valor herdado `#f9bf9b`) |

### Escala tipográfica

Família da tela: Manrope Variable (`"Manrope Variable", Manrope, system-ui, sans-serif`),
pesos 400 a 800 variável, carregado via Google Fonts no protótipo. Fallback real:
`system-ui, sans-serif`.

| Elemento | Tamanho | Peso | Tracking |
|---|---|---|---|
| Base do `.gd-app` | 13px | 550 | `font-variant-numeric: tabular-nums` |
| Nome do workspace | 12px | 850 | `.17em` |
| `.gd-prompt` (botão de busca) | 12px | 750 | |
| Título de view (`h1`) | `clamp(29px, 3.35vw, 49px)` | 760 | `-.062em` |
| Título de card (`h2`) | 14px | 810 | `-.024em` |
| Subtítulo de card | 11px | | |
| Valor de KPI | `clamp(18px, 13.5cqw, 46px)` | 815 | `-.052em` |
| Título de modal (`h2`) | 24px | 830 | `-.045em` |
| Botões | 11.5px | 790 | |
| Badge `.gd-status` | 10px | 790 | |
| Tabela, cabeçalho (`th`) | 10px | 800 | |
| Tabela, célula (`td`) | 11px | | |

Input de formulário usa mínimo 16px (§9 do método, evita o zoom do iOS). O produto usa 14px
no `.gd-command-input input`; o protótipo sobe para 16px, e isso é correção declarada, não
divergência silenciosa.

## Pendências

- Refero e Mobbin ausentes nesta máquina (estação 1b). Usei a escada de §5.2, degrau 3: o
  próprio produto como anti-referência, o `AssistenteFlutuante` atual e o template de demo
  de origem, mais o degrau 4, direção derivada de §7.
- Stitch ausente (estação 5). A composição saiu direto no protótipo.
- UI UX Pro Max ausente. No lugar dele entraram §6.1, §7 e a autoridade visual escolhida.
- O protótipo ainda não foi conferido em navegador. As estações 6 a 9 não rodaram; é a
  próxima parada, depois da aprovação do usuário.
- O logo real (`public/brand/grupo-abe-logo.png`) não entra no Artifact. O protótipo usa um
  marcador com as letras ABE na métrica certa.
- A tese ainda não é um `DEC-`. Ela vira decisão da cápsula quando o usuário aprovar o
  protótipo.
- A emenda v2 (constelação de fala, retinte institucional da Central, Dock fixo e
  composição de configuração/registros) chegou relatada pela sessão de orquestração, depois
  de o usuário revisar o protótipo v1. Este registro não reflete uma conversa direta com o
  usuário.
