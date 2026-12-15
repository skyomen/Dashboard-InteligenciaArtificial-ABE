'use client';

import { AlertTriangle, ChevronDown, CircleOff, Loader2, MessageSquare, Mic, RefreshCw, WifiOff } from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import estilos from '@/app/configuracoes-ia/configuracoes-ia.module.css';
import { buscarLogsIa } from './requisicoes';
import type { CanalConversa, ConversaLog, PerguntaSemResposta } from './tipos';

type Aba = 'conversas' | 'sem-resposta';
type FiltroPeriodo = 0 | 7 | 30;

function diasAtras(iso: string): number {
  const diferenca = Date.now() - new Date(iso).getTime();
  return Math.max(0, Math.floor(diferenca / 86_400_000));
}

function rotuloGrupo(dias: number): string {
  if (dias === 0) return 'hoje';
  if (dias === 1) return 'ontem';
  return `há ${dias} dias`;
}

function horaCurta(iso: string): string {
  return new Date(iso).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
}

function ultimaVezTexto(iso: string): string {
  const dias = diasAtras(iso);
  if (dias === 0) return `hoje às ${horaCurta(iso)}`;
  if (dias === 1) return `ontem às ${horaCurta(iso)}`;
  return `há ${dias} dias`;
}

/** Selo da coluna/campo "Resposta" — os 4 valores são estado de UI, não HTTP
 * (`POST /api/ia/perguntar` sempre responde 200); não existe um 5º valor
 * "widget criado" no log — widgets são uma lista à parte (`/api/ia/widgets`),
 * não um resultado desta conversa. */
function SeloResultado({ resultado }: { resultado: ConversaLog['resultado'] }) {
  if (resultado === 'resposta') {
    return (
      <span className={`${estilos.selo} ${estilos.seloAzul}`}>
        <i aria-hidden="true" />
        Respondida
      </span>
    );
  }
  if (resultado === 'indisponivel') {
    return (
      <span className={`${estilos.selo} ${estilos.seloErro}`}>
        <i aria-hidden="true" />
        Indisponível
      </span>
    );
  }
  return (
    <span className={`${estilos.selo} ${estilos.seloAtencao}`}>
      <i aria-hidden="true" />
      {resultado === 'fora_de_escopo' ? 'Fora de escopo' : 'Sem dado carregado'}
    </span>
  );
}

function IconeCanal({ canal }: { canal: CanalConversa }) {
  return canal === 'voz' ? <Mic aria-hidden="true" /> : <MessageSquare aria-hidden="true" />;
}

/**
 * Registros: conversas + perguntas sem resposta, com filtro de período/canal
 * (só sobre o que já carregou — o contrato não tem parâmetro de filtro,
 * só `cursor`) e paginação via "carregar mais". Independente do carregamento
 * da config: se o resto do formulário já carregou e só os logs falharem, só
 * esta seção mostra erro — o formulário continua editável.
 *
 * Duas colunas do desenho original não têm dado para preencher no contrato
 * real e saem desta versão: "Operador" (o app não tem identidade de usuário
 * em lugar nenhum desde a DEC-0088, que revogou login) e "Canal" na aba
 * Perguntas sem resposta (o agregado soma as duas vias, a API não guarda o
 * canal por pergunta).
 */
export function SecaoRegistros() {
  const [carregando, setCarregando] = useState(true);
  const [carregandoMais, setCarregandoMais] = useState(false);
  const [erro, setErro] = useState('');
  const [conversas, setConversas] = useState<ConversaLog[]>([]);
  const [perguntasSemResposta, setPerguntasSemResposta] = useState<PerguntaSemResposta[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [aba, setAba] = useState<Aba>('conversas');
  const [periodo, setPeriodo] = useState<FiltroPeriodo>(30);
  const [canal, setCanal] = useState<'todos' | CanalConversa>('todos');

  const carregar = useCallback(async () => {
    setCarregando(true);
    setErro('');
    const resultado = await buscarLogsIa(null);
    setCarregando(false);
    if (resultado.ok) {
      setConversas(resultado.dados.conversas);
      setPerguntasSemResposta(resultado.dados.perguntasSemResposta);
      setCursor(resultado.dados.proximoCursor);
    } else {
      setErro(resultado.mensagem);
    }
  }, []);

  useEffect(() => {
    carregar();
  }, [carregar]);

  async function carregarMais() {
    if (!cursor || carregandoMais) return;
    setCarregandoMais(true);
    const resultado = await buscarLogsIa(cursor);
    setCarregandoMais(false);
    if (resultado.ok) {
      setConversas((atual) => {
        const vistos = new Set(atual.map((item) => item.id));
        const novas = resultado.dados.conversas.filter((item) => !vistos.has(item.id));
        return [...atual, ...novas];
      });
      // agregado sobre TODO o log, não a página — sempre substitui, nunca concatena.
      setPerguntasSemResposta(resultado.dados.perguntasSemResposta);
      setCursor(resultado.dados.proximoCursor);
    } else {
      setErro(resultado.mensagem);
    }
  }

  const conversasFiltradas = useMemo(
    () =>
      conversas
        .filter((item) => diasAtras(item.quando) <= periodo && (canal === 'todos' || item.canal === canal))
        .sort((a, b) => new Date(b.quando).getTime() - new Date(a.quando).getTime()),
    [conversas, periodo, canal],
  );
  // sem canal no agregado: o filtro de canal não se aplica a esta aba.
  const semRespostaFiltradas = useMemo(
    () =>
      perguntasSemResposta
        .filter((item) => diasAtras(item.quando) <= periodo)
        .sort((a, b) => b.vezes - a.vezes),
    [perguntasSemResposta, periodo],
  );

  const gruposConversas = useMemo(() => {
    const grupos: Array<{ rotulo: string; itens: ConversaLog[] }> = [];
    for (const item of conversasFiltradas) {
      const rotulo = rotuloGrupo(diasAtras(item.quando));
      const grupoAtual = grupos[grupos.length - 1];
      if (grupoAtual && grupoAtual.rotulo === rotulo) {
        grupoAtual.itens.push(item);
      } else {
        grupos.push({ rotulo, itens: [item] });
      }
    }
    return grupos;
  }, [conversasFiltradas]);

  const totalCarregado = aba === 'conversas' ? conversas.length : perguntasSemResposta.length;
  const totalFiltrado = aba === 'conversas' ? conversasFiltradas.length : semRespostaFiltradas.length;

  function limparFiltros() {
    setPeriodo(30);
    setCanal('todos');
  }

  function aoNavegarAbas(evento: React.KeyboardEvent<HTMLButtonElement>) {
    const indiceAtual = aba === 'conversas' ? 0 : 1;
    const delta = evento.key === 'ArrowRight' ? 1 : evento.key === 'ArrowLeft' ? -1 : 0;
    if (delta === 0) return;
    evento.preventDefault();
    const proximo = (indiceAtual + delta + 2) % 2;
    setAba(proximo === 0 ? 'conversas' : 'sem-resposta');
  }

  if (carregando) {
    return (
      <p className={`${estilos.aviso} ${estilos.avisoNeutro}`} role="status" aria-live="polite">
        <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
        Carregando registros…
      </p>
    );
  }

  if (erro && conversas.length === 0 && perguntasSemResposta.length === 0) {
    return (
      <div className={`${estilos.aviso} ${estilos.avisoErro}`} role="alert">
        <WifiOff aria-hidden="true" />
        <span>{erro}</span>
        <span className={estilos.avisoAcoes}>
          <button type="button" className={estilos.botao} onClick={carregar}>
            <RefreshCw aria-hidden="true" />
            Tentar de novo
          </button>
        </span>
      </div>
    );
  }

  return (
    <div className={estilos.pilha}>
      {erro ? (
        <p className={`${estilos.aviso} ${estilos.avisoErro}`} role="alert">
          <AlertTriangle aria-hidden="true" />
          <span>{erro}</span>
        </p>
      ) : null}

      <div className={estilos.filtro}>
        <p className={`${estilos.campo} ${estilos.campoLinha}`}>
          <label className={estilos.rotulo} htmlFor="f-periodo">
            Período
          </label>
          <span className={estilos.seletor}>
            <select
              id="f-periodo"
              value={periodo}
              onChange={(evento) => setPeriodo(Number(evento.target.value) as FiltroPeriodo)}
            >
              <option value={0}>Hoje</option>
              <option value={7}>Últimos 7 dias</option>
              <option value={30}>Últimos 30 dias</option>
            </select>
            <ChevronDown aria-hidden="true" />
          </span>
        </p>
        <p className={`${estilos.campo} ${estilos.campoLinha}`}>
          <label className={estilos.rotulo} htmlFor="f-canal">
            Canal
          </label>
          <span className={estilos.seletor}>
            <select
              id="f-canal"
              value={canal}
              onChange={(evento) => setCanal(evento.target.value as 'todos' | CanalConversa)}
              disabled={aba === 'sem-resposta'}
            >
              <option value="todos">Todos os canais</option>
              <option value="texto">Texto</option>
              <option value="voz">Voz</option>
            </select>
            <ChevronDown aria-hidden="true" />
          </span>
        </p>
        <p className={estilos.conta} role="status">
          {totalFiltrado} de {totalCarregado} registros
        </p>
      </div>

      <div className={estilos.abas} role="tablist" aria-label="Registros da IA">
        <button
          type="button"
          role="tab"
          id="aba-conversas"
          aria-controls="p-conversas"
          aria-selected={aba === 'conversas'}
          tabIndex={aba === 'conversas' ? 0 : -1}
          className={`${estilos.aba} ${aba === 'conversas' ? estilos.abaAtiva : ''}`}
          onClick={() => setAba('conversas')}
          onKeyDown={aoNavegarAbas}
        >
          Conversas
        </button>
        <button
          type="button"
          role="tab"
          id="aba-sem"
          aria-controls="p-sem"
          aria-selected={aba === 'sem-resposta'}
          tabIndex={aba === 'sem-resposta' ? 0 : -1}
          className={`${estilos.aba} ${aba === 'sem-resposta' ? estilos.abaAtiva : ''}`}
          onClick={() => setAba('sem-resposta')}
          onKeyDown={aoNavegarAbas}
        >
          Perguntas sem resposta
        </button>
      </div>

      {aba === 'conversas' ? (
        <div className={estilos.painelAba} role="tabpanel" id="p-conversas" aria-labelledby="aba-conversas" tabIndex={0}>
          {conversasFiltradas.length === 0 ? (
            <div className={estilos.vazio}>
              <CircleOff aria-hidden="true" />
              Nenhum registro neste recorte.
              <button type="button" className={`${estilos.botao} ${estilos.botaoFantasma}`} onClick={limparFiltros}>
                Limpar filtros
              </button>
            </div>
          ) : (
            <div className={estilos.tabelaEnvoltorio}>
              <table className={estilos.tabela}>
                <caption>Quem perguntou, por qual canal e o que a IA devolveu</caption>
                <thead>
                  <tr>
                    <th scope="col">Quando</th>
                    <th scope="col">Canal</th>
                    <th scope="col">Pergunta</th>
                    <th scope="col">Resposta</th>
                  </tr>
                </thead>
                {gruposConversas.map((grupo) => (
                  <tbody key={grupo.rotulo + grupo.itens[0]?.id}>
                    <tr>
                      <th scope="colgroup" colSpan={4}>
                        {grupo.rotulo}
                      </th>
                    </tr>
                    {grupo.itens.map((item) => (
                      <tr key={item.id}>
                        <th scope="row" data-rotulo="Quando">
                          {horaCurta(item.quando)}
                        </th>
                        <td data-rotulo="Canal">
                          <span className={estilos.canal}>
                            <IconeCanal canal={item.canal} />
                            {item.canal === 'voz' ? 'Voz' : 'Texto'}
                          </span>
                        </td>
                        <td data-rotulo="Pergunta">{item.pergunta}</td>
                        <td data-rotulo="Resposta">
                          <SeloResultado resultado={item.resultado} />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                ))}
              </table>
            </div>
          )}
          {cursor ? (
            <button
              type="button"
              className={`${estilos.botao} ${estilos.carregarMais}`}
              onClick={carregarMais}
              disabled={carregandoMais}
            >
              {carregandoMais ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : null}
              {carregandoMais ? 'Carregando…' : 'Carregar mais registros'}
            </button>
          ) : null}
        </div>
      ) : (
        <div className={estilos.painelAba} role="tabpanel" id="p-sem" aria-labelledby="aba-sem" tabIndex={0}>
          {semRespostaFiltradas.length === 0 ? (
            <div className={estilos.vazio}>
              <CircleOff aria-hidden="true" />
              Nenhum registro neste recorte.
              <button type="button" className={`${estilos.botao} ${estilos.botaoFantasma}`} onClick={limparFiltros}>
                Limpar filtros
              </button>
            </div>
          ) : (
            <div className={estilos.tabelaEnvoltorio}>
              <table className={estilos.tabela}>
                <caption>Perguntas que a IA não respondeu, da mais frequente para a menos</caption>
                <thead>
                  <tr>
                    <th scope="col" aria-sort="descending">
                      Vezes
                    </th>
                    <th scope="col">Pergunta</th>
                    <th scope="col">Última vez</th>
                  </tr>
                </thead>
                <tbody>
                  {semRespostaFiltradas.map((item) => (
                    <tr key={item.pergunta}>
                      <th scope="row" data-rotulo="Vezes">
                        {item.vezes} {item.vezes === 1 ? 'vez' : 'vezes'}
                      </th>
                      <td data-rotulo="Pergunta">{item.pergunta}</td>
                      <td data-rotulo="Última vez">{ultimaVezTexto(item.quando)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
