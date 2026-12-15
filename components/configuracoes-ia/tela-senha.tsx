'use client';

import { AlertTriangle, Lock, Loader2, WifiOff } from 'lucide-react';
import { useId, useState } from 'react';
import estilos from '@/app/configuracoes-ia/configuracoes-ia.module.css';
import { entrarConfigIa } from './requisicoes';

type EstadoEnvio = 'ocioso' | 'enviando';

/**
 * Tela de senha — único conteúdo exibido até existir sessão válida. Cobre os
 * dois jeitos de falhar diferente: senha errada (401 real, quando o backend
 * existir) e API indisponível (o que acontece hoje, backend ainda não
 * mergeado) — mensagens distintas, nenhuma das duas é tela branca.
 */
export function TelaSenha({ aoEntrar }: { aoEntrar: () => void }) {
  const [senha, setSenha] = useState('');
  const [estado, setEstado] = useState<EstadoEnvio>('ocioso');
  const [erro, setErro] = useState<{ tipo: 'credencial' | 'rede'; mensagem: string } | null>(null);
  const idErro = useId();

  async function aoSubmeter(evento: React.FormEvent<HTMLFormElement>) {
    evento.preventDefault();
    if (estado === 'enviando') return;
    setEstado('enviando');
    setErro(null);

    const resultado = await entrarConfigIa(senha);

    if (resultado.ok) {
      setEstado('ocioso');
      setSenha('');
      aoEntrar();
      return;
    }

    setEstado('ocioso');
    if (resultado.motivo === 'credencial') {
      setErro({ tipo: 'credencial', mensagem: resultado.mensagem });
    } else {
      // 'autenticacao' não deveria vir de um login, mas cai no mesmo balde
      // visível de 'rede': ou o backend ainda não existe, ou está fora do ar.
      setErro({ tipo: 'rede', mensagem: resultado.mensagem });
    }
  }

  return (
    <div className={estilos.telaSenhaFundo}>
      <form className={estilos.telaSenha} onSubmit={aoSubmeter} noValidate>
        <span className={estilos.cadeado} aria-hidden="true">
          <Lock className="h-5 w-5" strokeWidth={1.8} />
        </span>
        <div>
          <h1>Configuração da IA</h1>
          <p className={estilos.telaSenhaSub}>Vale para todo mundo que abre a Central de Comando.</p>
        </div>

        <div className={estilos.campo}>
          <label className={estilos.rotulo} htmlFor="cfg-senha">
            Senha
          </label>
          <input
            id="cfg-senha"
            name="senha"
            type="password"
            autoComplete="current-password"
            value={senha}
            onChange={(evento) => setSenha(evento.target.value)}
            aria-describedby={erro ? idErro : undefined}
            aria-invalid={erro ? true : undefined}
            disabled={estado === 'enviando'}
            autoFocus
          />
          {erro ? (
            <p className={estilos.erroCampo} id={idErro} role="alert">
              {erro.tipo === 'rede' ? (
                <WifiOff aria-hidden="true" />
              ) : (
                <AlertTriangle aria-hidden="true" />
              )}
              {erro.mensagem}
            </p>
          ) : null}
        </div>

        <button type="submit" className={`${estilos.botao} ${estilos.botaoPrimario}`} disabled={estado === 'enviando'}>
          {estado === 'enviando' ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : null}
          {estado === 'enviando' ? 'Entrando…' : 'Entrar'}
        </button>
      </form>
    </div>
  );
}
