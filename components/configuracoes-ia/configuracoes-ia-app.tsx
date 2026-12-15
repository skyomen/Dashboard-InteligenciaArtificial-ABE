'use client';

import '@fontsource-variable/manrope';
import { Loader2 } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import estilos from '@/app/configuracoes-ia/configuracoes-ia.module.css';
import { PainelConfig } from './painel-config';
import { buscarConfigIa } from './requisicoes';
import { TelaSenha } from './tela-senha';
import type { ConfigIa } from './tipos';

type Fase = 'verificando' | 'senha' | 'painel';

/**
 * Raiz da rota `/configuracoes-ia`. Decide entre as duas telas do PASSO 3:
 * sem sessão válida (sem cookie, 401, ou a chamada falhando por qualquer
 * outro motivo — API fora do ar conta igual) mostra só a tela de senha;
 * com sessão, o painel completo. A mesma verificação roda de novo depois de
 * um login bem-sucedido, porque é ela que também busca a config inicial.
 */
export function ConfiguracoesIaApp() {
  const [fase, setFase] = useState<Fase>('verificando');
  const [config, setConfig] = useState<ConfigIa | null>(null);

  const verificarSessao = useCallback(async () => {
    const resultado = await buscarConfigIa();
    if (resultado.ok) {
      setConfig(resultado.dados);
      setFase('painel');
    } else {
      setFase('senha');
    }
  }, []);

  useEffect(() => {
    verificarSessao();
  }, [verificarSessao]);

  return (
    <div className={estilos.raiz}>
      {fase === 'verificando' ? (
        <div className={estilos.telaSenhaFundo}>
          <p className={`${estilos.aviso} ${estilos.avisoNeutro}`} role="status" aria-live="polite">
            <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
            Verificando sessão…
          </p>
        </div>
      ) : null}
      {fase === 'senha' ? <TelaSenha aoEntrar={verificarSessao} /> : null}
      {fase === 'painel' && config ? <PainelConfig configInicial={config} /> : null}
    </div>
  );
}
