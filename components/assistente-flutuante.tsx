'use client';

import { memo, useEffect, useRef, useState } from 'react';
import { Loader2, Mic, MessageCircle, Send, X } from 'lucide-react';
import { responderPerguntaStub, type ContextoCarteira } from '@/lib/assistente-stub';

interface Mensagem {
  id: string;
  autor: 'usuario' | 'assistente';
  texto: string;
}

let proximoId = 0;
function idMensagem(): string {
  proximoId += 1;
  return `msg-${proximoId}`;
}

/**
 * Assistente de IA flutuante do board de relatórios — 100% mock local
 * (ver `lib/assistente-stub.ts`): sem chave da OpenAI configurada nesta
 * sessão, nenhuma chamada de rede acontece. O badge "(demonstração)" deixa
 * isso visível na própria tela, para ninguém confundir com o pipeline real.
 */
export const AssistenteFlutuante = memo(function AssistenteFlutuante({
  contextoCarteira,
}: {
  contextoCarteira?: ContextoCarteira;
}) {
  const [aberto, setAberto] = useState(false);
  const [mensagens, setMensagens] = useState<Mensagem[]>([]);
  const [pergunta, setPergunta] = useState('');
  const [enviando, setEnviando] = useState(false);
  const [avisoVoz, setAvisoVoz] = useState(false);
  const fimDaListaRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const botaoAbrirRef = useRef<HTMLButtonElement>(null);
  const primeiraRenderRef = useRef(true);

  useEffect(() => {
    fimDaListaRef.current?.scrollIntoView({ block: 'nearest' });
  }, [mensagens]);

  useEffect(() => {
    if (!avisoVoz) return;
    const timeout = setTimeout(() => setAvisoVoz(false), 4000);
    return () => clearTimeout(timeout);
  }, [avisoVoz]);

  useEffect(() => {
    if (primeiraRenderRef.current) {
      primeiraRenderRef.current = false;
      return;
    }
    if (aberto) {
      inputRef.current?.focus();
    } else {
      botaoAbrirRef.current?.focus();
    }
  }, [aberto]);

  useEffect(() => {
    if (!aberto) return;
    function aoTeclar(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        setAberto(false);
      }
    }
    document.addEventListener('keydown', aoTeclar);
    return () => document.removeEventListener('keydown', aoTeclar);
  }, [aberto]);

  async function enviar() {
    const texto = pergunta.trim();
    if (!texto || enviando) return;

    setMensagens((atual) => [...atual, { id: idMensagem(), autor: 'usuario', texto }]);
    setPergunta('');
    setEnviando(true);

    const resposta = await responderPerguntaStub(texto, contextoCarteira);

    setMensagens((atual) => [...atual, { id: idMensagem(), autor: 'assistente', texto: resposta }]);
    setEnviando(false);
  }

  return (
    <div className="fixed bottom-5 right-5 z-50 flex flex-col items-end gap-3">
      {aberto && (
        <div className="flex h-[28rem] w-[min(22rem,calc(100vw-2.5rem))] flex-col overflow-hidden rounded-2xl border border-border bg-card shadow-card">
          <div className="flex flex-none items-start justify-between gap-2 border-b border-border p-4">
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="font-display text-sm font-semibold text-foreground">
                  Assistente de Relatórios
                </h2>
                <span className="inline-flex items-center rounded-full bg-accent/10 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-accent">
                  (demonstração)
                </span>
              </div>
              <p className="mt-1 text-xs text-muted-foreground">
                Pergunte em português sobre seus relatórios.
              </p>
            </div>
            <button
              type="button"
              aria-label="Fechar assistente"
              onClick={() => setAberto(false)}
              className="flex h-7 w-7 flex-none items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
            >
              <X className="h-4 w-4" strokeWidth={1.8} />
            </button>
          </div>

          <div
            data-testid="assistente-mensagens"
            className="flex-1 overflow-y-auto p-4"
          >
            {mensagens.length === 0 ? (
              <p className="text-xs text-muted-foreground">
                Nenhuma pergunta ainda — experimente perguntar algo como &ldquo;quanto está em
                aberto este mês?&rdquo;.
              </p>
            ) : (
              <ul className="flex flex-col gap-2.5">
                {mensagens.map((mensagem) => (
                  <li
                    key={mensagem.id}
                    className={`flex ${mensagem.autor === 'usuario' ? 'justify-end' : 'justify-start'}`}
                  >
                    <div
                      className={`max-w-[85%] rounded-2xl px-3.5 py-2 text-sm leading-relaxed ${
                        mensagem.autor === 'usuario'
                          ? 'bg-primary text-primary-foreground'
                          : 'bg-muted text-foreground'
                      }`}
                    >
                      {mensagem.texto}
                    </div>
                  </li>
                ))}
              </ul>
            )}
            {enviando && (
              <div className="mt-2.5 flex items-center gap-1.5 text-xs text-muted-foreground">
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                Pensando…
              </div>
            )}
            <div ref={fimDaListaRef} />
          </div>

          {avisoVoz && (
            <p className="flex-none border-t border-border bg-warning/10 px-4 py-2 text-xs text-warning">
              Voz ainda não configurada — requer integração com a Realtime API da OpenAI.
            </p>
          )}

          <form
            className="flex flex-none items-center gap-2 border-t border-border p-3"
            onSubmit={(e) => {
              e.preventDefault();
              void enviar();
            }}
          >
            <button
              type="button"
              aria-label="Usar microfone (indisponível nesta demonstração)"
              onClick={() => setAvisoVoz(true)}
              className="flex h-9 w-9 flex-none items-center justify-center rounded-xl border border-border text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
            >
              <Mic className="h-4 w-4" strokeWidth={1.8} />
            </button>
            <input
              ref={inputRef}
              data-testid="assistente-input"
              value={pergunta}
              onChange={(e) => setPergunta(e.target.value)}
              disabled={enviando}
              placeholder="Pergunte algo sobre seus relatórios…"
              aria-label="Sua pergunta para o assistente"
              className="flex-1 rounded-xl border border-input bg-background px-3 py-2 text-sm text-foreground outline-none transition-all placeholder:text-muted-foreground/60 focus:border-primary focus:ring-4 focus:ring-primary/15 disabled:opacity-60"
            />
            <button
              type="submit"
              data-testid="assistente-enviar"
              disabled={enviando || pergunta.trim() === ''}
              aria-label="Enviar pergunta"
              className="flex h-9 w-9 flex-none items-center justify-center rounded-xl bg-primary text-primary-foreground transition-colors hover:bg-primary-deep disabled:opacity-60"
            >
              {enviando ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" strokeWidth={1.8} />}
            </button>
          </form>
        </div>
      )}

      {!aberto && (
        <button
          ref={botaoAbrirRef}
          type="button"
          data-testid="assistente-botao-abrir"
          aria-label="Abrir assistente de relatórios"
          onClick={() => setAberto(true)}
          className="flex h-14 w-14 items-center justify-center rounded-full bg-primary text-primary-foreground shadow-card transition-transform hover:scale-105"
        >
          <MessageCircle className="h-6 w-6" strokeWidth={1.8} />
        </button>
      )}
    </div>
  );
});
