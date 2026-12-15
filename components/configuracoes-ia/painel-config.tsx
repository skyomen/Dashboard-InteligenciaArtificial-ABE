'use client';

import { AlertTriangle, Loader2, Table2, X } from 'lucide-react';
import Link from 'next/link';
import { useEffect, useId, useRef, useState } from 'react';
import estilos from '@/app/configuracoes-ia/configuracoes-ia.module.css';
import { salvarConfigIa } from './requisicoes';
import { SecaoRegistros } from './secao-registros';
import type { ConfigIa } from './tipos';

type ChaveSecao = 'prov' | 'comp' | 'lig' | 'lim' | 'reg';

const SECOES: Array<{ chave: ChaveSecao; titulo: string; id: string }> = [
  { chave: 'prov', titulo: 'Provedor e modelo', id: 'sec-prov' },
  { chave: 'comp', titulo: 'Comportamento e dados permitidos', id: 'sec-comp' },
  { chave: 'lig', titulo: 'Ligar e desligar', id: 'sec-lig' },
  { chave: 'lim', titulo: 'Limites de uso', id: 'sec-lim' },
  { chave: 'reg', titulo: 'Registros', id: 'sec-reg' },
];

/**
 * Pílula fixa embaixo (DEC-0098) — clone visual de `.gd-dock`/`.gd-dock-bottom`
 * institucional e do indicador deslizante `.gd-dock-indicator` de
 * `components/ui/glassy-dashboard.tsx` (mesmo mecanismo: ResizeObserver lendo
 * `offsetWidth/offsetHeight/offsetLeft/offsetTop` do item `[aria-current="page"]`
 * ativo), sem importar o componente `Dock` em si — ele está amarrado à troca
 * de views da Central, não às seções desta config. Vale em qualquer largura,
 * sem breakpoint lateral.
 */
function PilulaSecoes({
  secoes,
  ativa,
  aoSelecionar,
}: {
  secoes: typeof SECOES;
  ativa: ChaveSecao;
  aoSelecionar: (chave: ChaveSecao) => void;
}) {
  const nav = useRef<HTMLElement>(null);
  const indicador = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    const container = nav.current;
    const marcador = indicador.current;
    if (!container || !marcador) return;
    const ajustar = () => {
      const atual = container.querySelector<HTMLElement>('[aria-current="page"]');
      if (!atual) return;
      marcador.style.width = `${atual.offsetWidth}px`;
      marcador.style.height = `${atual.offsetHeight}px`;
      marcador.style.transform = `translate(${atual.offsetLeft}px, ${atual.offsetTop}px)`;
      marcador.dataset.ready = 'true';
      atual.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    };
    const observer = new ResizeObserver(ajustar);
    observer.observe(container);
    container.querySelectorAll('button').forEach((botao) => observer.observe(botao));
    ajustar();
    return () => observer.disconnect();
  }, [ativa]);

  return (
    <nav ref={nav} className={estilos.navPilula} aria-label="Seções da configuração">
      <span ref={indicador} className={estilos.navIndicador} aria-hidden="true" />
      {secoes.map((secao) => (
        <button
          key={secao.chave}
          type="button"
          className={estilos.navItem}
          aria-current={ativa === secao.chave ? 'page' : undefined}
          onClick={() => aoSelecionar(secao.chave)}
        >
          {secao.titulo}
        </button>
      ))}
    </nav>
  );
}

/**
 * A referência de credencial não vem de `GET /api/ia/config` — o contrato
 * real não expõe esse campo. Fica como texto fixo nesta tela (nunca lida do
 * `_cofre`, nunca uma chave de verdade): é só o ponteiro de onde a credencial
 * mora, pela mesma regra de segredo da camada global.
 *
 * É UM PAR, não uma chave só, desde DEC-0099 — e desde DEC-0100 o mesmo par serve os
 * TRÊS serviços da AWS que a IA usa: Bedrock (texto e o "pensar" da voz), Transcribe
 * (fala -> texto) e Polly (texto -> fala). Nenhum dos três pede credencial própria:
 * mesma conta, mesma região, três permissões de IAM (`bedrock:InvokeModel`,
 * `transcribe:StartStreamTranscription`, `polly:SynthesizeSpeech`). `AWS_REGION` não é
 * segredo — é configuração, e tem padrão no código (`sa-east-1`) —, por isso aparece
 * aqui como contexto e não como item do cofre.
 */
const REFERENCIA_CREDENCIAL = '_cofre/grupo-abe/ia.env#AWS_ACCESS_KEY_ID + #AWS_SECRET_ACCESS_KEY';

/** Só para o texto de ajuda desta tela — o valor efetivo é `AWS_REGION` no servidor,
 * com este mesmo padrão (DEC-0099). Repetido aqui, e não importado de
 * `lib/server/ia-bedrock.ts`, porque este é um componente de cliente. */
const REGIAO_PADRAO = 'sa-east-1';

type StatusSalvar = { tipo: 'sucesso' | 'erro'; mensagem: string } | null;

/**
 * Painel autenticado: cabeçalho persistente (kill switch sempre à vista +
 * Salvar + Fechar), pílula fixa embaixo com as 5 seções (DEC-0098, clone
 * visual do Dock institucional) e o corpo de cada uma. Só a seção ativa
 * aparece (CSS, não desmonte de componente — a aba Registros não perde o que
 * já carregou ao trocar de seção), em QUALQUER largura — sem breakpoint
 * lateral.
 *
 * Recebe `configInicial` já carregado por `ConfiguracoesIaApp` (a mesma
 * chamada que verificou a sessão) — evita um segundo `GET /api/ia/config`
 * logo na entrada só para preencher este painel.
 */
export function PainelConfig({ configInicial }: { configInicial: ConfigIa }) {
  const [config, setConfig] = useState<ConfigIa>(configInicial);
  const [rascunho, setRascunho] = useState<ConfigIa>(configInicial);
  const [secaoAtiva, setSecaoAtiva] = useState<ChaveSecao>('prov');
  const [salvando, setSalvando] = useState(false);
  const [statusSalvar, setStatusSalvar] = useState<StatusSalvar>(null);
  const [alternandoKill, setAlternandoKill] = useState(false);
  const idStatusSalvar = useId();
  const primeiraRenderizacao = useRef(true);

  // Foco segue o título da seção ao trocar — inclusive na primeira
  // renderização? Não: só depois de um clique real na pílula. A pílula fica
  // fixa embaixo em qualquer largura agora (DEC-0098), então o scroll até o
  // topo da seção vale sempre, não só abaixo de 1024px como antes.
  useEffect(() => {
    if (primeiraRenderizacao.current) {
      primeiraRenderizacao.current = false;
      return;
    }
    const alvo = SECOES.find((secao) => secao.chave === secaoAtiva);
    if (!alvo) return;
    const elementoSecao = document.getElementById(alvo.id);
    const titulo = elementoSecao?.querySelector('h2');
    elementoSecao?.scrollIntoView({ block: 'start' });
    (titulo as HTMLElement | null)?.focus();
  }, [secaoAtiva]);

  async function alternarKillSwitch() {
    if (alternandoKill) return;
    const novoValor = !config.ligado;
    const anterior = config;
    setAlternandoKill(true);
    setConfig({ ...config, ligado: novoValor });
    const resultado = await salvarConfigIa({ ...config, ligado: novoValor });
    setAlternandoKill(false);
    if (resultado.ok) {
      setConfig(resultado.dados);
      setRascunho((atual) => ({ ...atual, ligado: resultado.dados.ligado }));
    } else {
      // reverte: o estado mais consequente da tela não pode mentir sobre o que foi salvo de verdade.
      setConfig(anterior);
      setStatusSalvar({ tipo: 'erro', mensagem: `Não foi possível mudar o interruptor: ${resultado.mensagem}` });
    }
  }

  async function aoSalvar(evento: React.FormEvent) {
    evento.preventDefault();
    if (salvando) return;
    setSalvando(true);
    setStatusSalvar(null);
    const resultado = await salvarConfigIa(rascunho);
    setSalvando(false);
    if (resultado.ok) {
      setConfig(resultado.dados);
      setRascunho(resultado.dados);
      setStatusSalvar({ tipo: 'sucesso', mensagem: 'Alterações salvas.' });
    } else {
      setStatusSalvar({ tipo: 'erro', mensagem: `Não foi possível salvar: ${resultado.mensagem}` });
    }
  }

  const estadoBadge = config.ligado
    ? { classe: `${estilos.selo} ${estilos.seloOk}`, texto: 'IA ativa' }
    : { classe: `${estilos.selo} ${estilos.seloErro}`, texto: 'IA desligada' };

  return (
    <div>
      <header className={estilos.cabeca}>
        <div className={estilos.cabecaNome}>
          <h1>Configuração da IA</h1>
          <p>Vale para todo mundo que abre a Central de Comando.</p>
        </div>
        <span className={estadoBadge.classe}>
          <i aria-hidden="true" />
          {estadoBadge.texto}
        </span>
        <div className={estilos.cabecaAcoes}>
          <button
            type="submit"
            form="form-config-ia"
            className={`${estilos.botao} ${estilos.botaoPrimario}`}
            disabled={salvando}
          >
            {salvando ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : null}
            {salvando ? 'Salvando…' : 'Salvar alterações'}
          </button>
          <Link href="/" className={estilos.botao}>
            <X aria-hidden="true" />
            Fechar configuração
          </Link>
        </div>
      </header>

      <div className={estilos.corpo}>
        {statusSalvar ? (
          <p
            id={idStatusSalvar}
            role="status"
            aria-live="polite"
            className={`${estilos.aviso} ${statusSalvar.tipo === 'erro' ? estilos.avisoErro : estilos.avisoSucesso}`}
          >
            {statusSalvar.tipo === 'erro' ? <AlertTriangle aria-hidden="true" /> : null}
            {statusSalvar.mensagem}
          </p>
        ) : null}

        <form id="form-config-ia" onSubmit={aoSalvar}>
            <div className={estilos.secoes}>
              <section
                className={`${estilos.secao} ${secaoAtiva === 'prov' ? estilos.secaoAtiva : ''}`}
                id="sec-prov"
                aria-labelledby="t-prov"
              >
                <h2 id="t-prov" tabIndex={-1}>
                  Provedor e modelo
                </h2>
                <div className={estilos.grade}>
                  <p className={estilos.campo}>
                    <label className={estilos.rotulo} htmlFor="cfg-prov">
                      Provedor
                    </label>
                    <input
                      id="cfg-prov"
                      type="text"
                      value={rascunho.provedor}
                      onChange={(evento) => setRascunho({ ...rascunho, provedor: evento.target.value })}
                    />
                  </p>
                  <p className={estilos.campo}>
                    <label className={estilos.rotulo} htmlFor="cfg-modelo-texto">
                      Modelo (texto)
                    </label>
                    <input
                      id="cfg-modelo-texto"
                      type="text"
                      value={rascunho.modelo.texto}
                      onChange={(evento) =>
                        setRascunho({ ...rascunho, modelo: { ...rascunho.modelo, texto: evento.target.value } })
                      }
                    />
                  </p>
                  <p className={estilos.campo}>
                    <label className={estilos.rotulo} htmlFor="cfg-modelo-voz">
                      Voz (Amazon Polly)
                    </label>
                    <input
                      id="cfg-modelo-voz"
                      type="text"
                      value={rascunho.modelo.voz}
                      onChange={(evento) =>
                        setRascunho({ ...rascunho, modelo: { ...rascunho.modelo, voz: evento.target.value } })
                      }
                    />
                    <span className={estilos.ajuda}>
                      Quem PENSA na voz é o mesmo modelo do texto; este campo é só quem LÊ a resposta em voz alta.
                      Vozes pt-BR: Camila, Vitoria, Ricardo (e Thiago, só onde o engine neural existe).
                    </span>
                  </p>
                  <p className={estilos.campo}>
                    <span className={estilos.rotulo}>Credencial</span>
                    <span className={estilos.referencia}>{REFERENCIA_CREDENCIAL}</span>
                    <span className={estilos.ajuda}>
                      O par fica no cofre. Esta tela mostra só a referência. O mesmo par atende Bedrock, Transcribe e
                      Polly na região {REGIAO_PADRAO}.
                    </span>
                  </p>
                </div>
              </section>

              <section
                className={`${estilos.secao} ${secaoAtiva === 'comp' ? estilos.secaoAtiva : ''}`}
                id="sec-comp"
                aria-labelledby="t-comp"
              >
                <h2 id="t-comp" tabIndex={-1}>
                  Comportamento e dados permitidos
                </h2>
                <p className={estilos.campo}>
                  <label className={estilos.rotulo} htmlFor="cfg-dados">
                    Dados permitidos
                  </label>
                  <textarea
                    id="cfg-dados"
                    value={rascunho.dadosPermitidos}
                    onChange={(evento) => setRascunho({ ...rascunho, dadosPermitidos: evento.target.value })}
                  />
                  <span className={estilos.ajuda}>O que a IA pode tocar ao responder — descrito em texto, não uma lista de permissões.</span>
                </p>
                <p className={estilos.campo}>
                  <label className={estilos.rotulo} htmlFor="cfg-instr">
                    Instrução fixa
                  </label>
                  <textarea
                    id="cfg-instr"
                    value={rascunho.instrucoes}
                    onChange={(evento) => setRascunho({ ...rascunho, instrucoes: evento.target.value })}
                  />
                </p>
              </section>

              <section
                className={`${estilos.secao} ${secaoAtiva === 'lig' ? estilos.secaoAtiva : ''}`}
                id="sec-lig"
                aria-labelledby="t-lig"
              >
                <h2 id="t-lig" tabIndex={-1}>
                  Ligar e desligar
                </h2>
                <div className={estilos.interruptorLinha}>
                  <button
                    type="button"
                    className={`${estilos.interruptor} ${config.ligado ? estilos.interruptorLigado : ''}`}
                    role="switch"
                    aria-checked={config.ligado}
                    onClick={alternarKillSwitch}
                    disabled={alternandoKill}
                  >
                    <span className={estilos.trilha} aria-hidden="true">
                      <span className={estilos.bolinha} />
                    </span>
                    <span>{config.ligado ? 'IA ativa' : 'IA desligada'}</span>
                  </button>
                  <p>Desligado, o botão do cabeçalho para de abrir o assistente.</p>
                </div>
              </section>

              <section
                className={`${estilos.secao} ${secaoAtiva === 'lim' ? estilos.secaoAtiva : ''}`}
                id="sec-lim"
                aria-labelledby="t-lim"
              >
                <h2 id="t-lim" tabIndex={-1}>
                  Limites de uso
                </h2>
                <p className={estilos.ajuda}>
                  Esta versão da API ainda não devolve quanto já foi usado — só o teto configurável de cada limite.
                </p>
                <div className={estilos.grade}>
                  <p className={estilos.campo}>
                    <label className={estilos.rotulo} htmlFor="cfg-lim-texto">
                      Perguntas por dia (texto)
                    </label>
                    <input
                      id="cfg-lim-texto"
                      type="number"
                      min={0}
                      max={9999}
                      value={rascunho.limiteTextoPorDia}
                      onChange={(evento) =>
                        setRascunho({ ...rascunho, limiteTextoPorDia: Number(evento.target.value) })
                      }
                    />
                  </p>
                  <p className={estilos.campo}>
                    <label className={estilos.rotulo} htmlFor="cfg-lim-voz">
                      Minutos de voz por dia
                    </label>
                    <input
                      id="cfg-lim-voz"
                      type="number"
                      min={0}
                      max={9999}
                      value={rascunho.limiteVozMinutosPorDia}
                      onChange={(evento) =>
                        setRascunho({ ...rascunho, limiteVozMinutosPorDia: Number(evento.target.value) })
                      }
                    />
                  </p>
                </div>
              </section>

              <section
                className={`${estilos.secao} ${secaoAtiva === 'reg' ? estilos.secaoAtiva : ''}`}
                id="sec-reg"
                aria-labelledby="t-reg"
              >
                <div className={estilos.registrosTopo}>
                  <h2 id="t-reg" tabIndex={-1}>
                    Registros
                  </h2>
                  <span className={estilos.selo}>
                    <Table2 aria-hidden="true" className="h-3.5 w-3.5" />
                    Conversas e perguntas sem resposta
                  </span>
                </div>
                <SecaoRegistros />
              </section>
            </div>
          </form>
      </div>

      <PilulaSecoes secoes={SECOES} ativa={secaoAtiva} aoSelecionar={setSecaoAtiva} />
    </div>
  );
}
