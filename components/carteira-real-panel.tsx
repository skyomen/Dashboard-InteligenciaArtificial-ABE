'use client';

import { useState } from 'react';
import { AlertTriangle, Loader2, RefreshCw } from 'lucide-react';
import type { ContextoCarteira } from '@/lib/assistente-stub';

interface ResultadoCarteiraApi {
  nome: string;
  delphi: Record<string, unknown>[] | null;
  web: Record<string, unknown>[] | null;
  erro?: string;
}

const LINHAS_EXIBIDAS = 20;

function paraNumero(valor: unknown): number {
  if (typeof valor === 'number') return Number.isFinite(valor) ? valor : 0;
  if (typeof valor !== 'string') return 0;

  const texto = valor.trim();
  if (texto === '') return 0;

  // Números do Delphi/ABEWEB costumam vir em formato pt-BR (vírgula decimal,
  // às vezes com ponto de milhar) — normaliza antes de converter.
  if (texto.includes(',')) {
    const numero = Number(texto.replace(/\./g, '').replace(',', '.'));
    return Number.isFinite(numero) ? numero : 0;
  }

  const numero = Number(texto);
  return Number.isFinite(numero) ? numero : 0;
}

function encontrarChaveSaldo(linha: Record<string, unknown>): string | null {
  const chave = Object.keys(linha).find((nomeColuna) => {
    const normalizada = nomeColuna
      .normalize('NFD')
      .replace(/[̀-ͯ]/g, '')
      .toLowerCase();
    return normalizada.includes('saldo devedor');
  });
  return chave ?? null;
}

function montarContexto(resultado: ResultadoCarteiraApi): ContextoCarteira {
  const linhas = resultado.delphi ?? [];
  let valorTotalSaldo: number | undefined;

  if (linhas.length > 0) {
    let soma = 0;
    let encontrouChave = false;

    for (const linha of linhas) {
      const chave = encontrarChaveSaldo(linha);
      if (chave) {
        encontrouChave = true;
        soma += paraNumero(linha[chave]);
      }
    }

    if (encontrouChave) valorTotalSaldo = soma;
  }

  return { nome: resultado.nome, totalTitulos: linhas.length, valorTotalSaldo };
}

/**
 * Carregamento MANUAL (DEC-0088) da carteira real do cliente de teste fixo
 * (LUPO, código 8427 — só existe no Delphi). Nunca dispara sozinho: só ao
 * clicar no botão, por causa do risco documentado na ADR-0005 (consultar o
 * SQL Server 2005 do Delphi em tempo real pode travar a operação).
 */
export function CarteiraRealPanel({ onCarregado }: { onCarregado: (contexto: ContextoCarteira) => void }) {
  const [carregando, setCarregando] = useState(false);
  const [resultado, setResultado] = useState<ResultadoCarteiraApi | null>(null);
  const [erroRequisicao, setErroRequisicao] = useState<string | null>(null);

  async function carregar() {
    setCarregando(true);
    setErroRequisicao(null);

    try {
      const resposta = await fetch('/api/carteira', { method: 'POST' });
      const corpo = (await resposta.json()) as ResultadoCarteiraApi;
      setResultado(corpo);

      if (corpo.delphi || corpo.web) {
        onCarregado(montarContexto(corpo));
      }
    } catch {
      setErroRequisicao('Não foi possível falar com o servidor agora. Tente novamente.');
    } finally {
      setCarregando(false);
    }
  }

  const linhas = resultado?.delphi ?? [];
  const colunas = linhas.length > 0 ? Object.keys(linhas[0]) : [];

  return (
    <section className="flex flex-none flex-col gap-3 rounded-2xl border border-border bg-card p-4 shadow-card">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-sm font-semibold text-foreground">Carteira do cliente (dados reais)</h2>
          <p className="text-xs text-muted-foreground">
            Cliente de teste fixo: LUPO · código 8427 (Delphi) — carregamento manual, nunca automático.
          </p>
        </div>
        <button
          type="button"
          data-testid="botao-carregar-carteira"
          onClick={() => void carregar()}
          disabled={carregando}
          className="inline-flex flex-none items-center gap-1.5 rounded-lg border border-border px-2.5 py-1.5 text-xs font-semibold text-foreground transition-colors hover:bg-muted disabled:cursor-not-allowed disabled:opacity-60"
        >
          {carregando ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
          ) : (
            <RefreshCw className="h-3.5 w-3.5" strokeWidth={1.8} />
          )}
          Carregar dados do cliente
        </button>
      </div>

      {erroRequisicao && (
        <p
          role="alert"
          className="rounded-lg border border-danger/30 bg-danger/10 px-3 py-2 text-sm font-medium text-danger"
        >
          {erroRequisicao}
        </p>
      )}

      {resultado && (
        <div data-testid="resultado-carteira" className="flex flex-col gap-2">
          <p className="text-sm text-foreground">
            Cliente: <span className="font-medium">{resultado.nome}</span>
            {linhas.length > 0 && (
              <span className="text-muted-foreground"> · {linhas.length} título(s) encontrados</span>
            )}
          </p>

          {resultado.erro && (
            <p
              role="alert"
              className="flex items-start gap-1.5 rounded-lg border border-danger/30 bg-danger/10 px-3 py-2 text-sm font-medium text-danger"
            >
              <AlertTriangle className="mt-0.5 h-4 w-4 flex-none" strokeWidth={1.8} />
              {resultado.erro}
            </p>
          )}

          {linhas.length > 0 && (
            <div className="overflow-x-auto rounded-lg border border-border">
              <table className="min-w-full text-left text-xs">
                <thead className="bg-muted text-muted-foreground">
                  <tr>
                    {colunas.map((coluna) => (
                      <th key={coluna} className="whitespace-nowrap px-3 py-2 font-semibold">
                        {coluna}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {linhas.slice(0, LINHAS_EXIBIDAS).map((linha, indice) => (
                    <tr key={indice}>
                      {colunas.map((coluna) => (
                        <td key={coluna} className="whitespace-nowrap px-3 py-2 text-foreground">
                          {String(linha[coluna] ?? '')}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
              {linhas.length > LINHAS_EXIBIDAS && (
                <p className="border-t border-border px-3 py-1.5 text-[11px] text-muted-foreground">
                  Mostrando {LINHAS_EXIBIDAS} de {linhas.length} linhas.
                </p>
              )}
            </div>
          )}
        </div>
      )}
    </section>
  );
}
