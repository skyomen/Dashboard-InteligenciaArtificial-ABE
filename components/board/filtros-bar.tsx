'use client';

import { Calendar, Filter, MapPin } from 'lucide-react';
import type { Filtros } from '@/lib/tipos-board';

const classeInput =
  'w-full rounded-lg border border-input bg-background px-3 py-2 text-sm text-foreground outline-none transition-all placeholder:text-muted-foreground/60 focus:border-primary focus:ring-4 focus:ring-primary/15';

export function FiltrosBar({
  filtros,
  onChange,
}: {
  filtros: Filtros;
  onChange: (patch: Partial<Filtros>) => void;
}) {
  return (
    <section className="flex-none rounded-2xl border border-border bg-card p-4 shadow-soft">
      <div className="mb-3 flex items-center gap-2">
        <Filter className="h-4 w-4 text-primary" strokeWidth={1.8} />
        <h2 className="text-sm font-semibold text-foreground">Filtros</h2>
      </div>

      <div className="grid gap-3 sm:grid-cols-3">
        <label className="flex flex-col gap-1">
          <span className="inline-flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
            <Calendar className="h-3.5 w-3.5" strokeWidth={1.8} />
            Data início
          </span>
          <input
            type="date"
            value={filtros.dataInicio}
            max={filtros.dataFim || undefined}
            onChange={(e) => onChange({ dataInicio: e.target.value })}
            className={classeInput}
          />
        </label>

        <label className="flex flex-col gap-1">
          <span className="inline-flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
            <Calendar className="h-3.5 w-3.5" strokeWidth={1.8} />
            Data fim
          </span>
          <input
            type="date"
            value={filtros.dataFim}
            min={filtros.dataInicio || undefined}
            onChange={(e) => onChange({ dataFim: e.target.value })}
            className={classeInput}
          />
        </label>

        <label className="flex flex-col gap-1">
          <span className="inline-flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
            <MapPin className="h-3.5 w-3.5" strokeWidth={1.8} />
            UF
          </span>
          <input
            type="text"
            value={filtros.uf}
            maxLength={2}
            placeholder="Ex.: SP"
            onChange={(e) => onChange({ uf: e.target.value.toUpperCase() })}
            className={`${classeInput} uppercase`}
          />
        </label>
      </div>
    </section>
  );
}
