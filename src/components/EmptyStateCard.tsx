import React from 'react';

interface EmptyStateAction {
  label: string;
  onClick: () => void;
  variant?: 'primary' | 'secondary';
}

interface EmptyStateCardProps {
  icon: React.ComponentType<{ className?: string }>;
  title: string;
  description: string;
  hints?: string[];
  actions?: EmptyStateAction[];
  compact?: boolean;
}

/**
 * Estado vazio informativo e acionável: explica por que a área está vazia,
 * como preenchê-la e oferece atalhos reais para o próximo passo.
 */
export function EmptyStateCard({
  icon: Icon,
  title,
  description,
  hints,
  actions,
  compact = false,
}: EmptyStateCardProps) {
  return (
    <div
      className={`text-center flex flex-col items-center justify-center ${
        compact ? 'px-4 py-6 space-y-3' : 'px-5 py-8 sm:py-10 space-y-4'
      }`}
    >
      <div className="w-11 h-11 rounded-xl bg-slate-800/80 border border-slate-700/80 flex items-center justify-center text-slate-300">
        <Icon className="w-5 h-5" aria-hidden="true" />
      </div>

      <div className="space-y-1.5 max-w-lg">
        <h4 className="text-sm sm:text-base font-semibold text-slate-100">{title}</h4>
        <p className="text-xs sm:text-sm text-slate-300 leading-relaxed">{description}</p>
      </div>

      {hints && hints.length > 0 && (
        <ul className="w-full max-w-md text-left bg-[#0B0F17] border border-slate-800/90 rounded-xl p-3.5 space-y-2 text-xs text-slate-300">
          {hints.map((hint, idx) => (
            <li key={idx} className="flex items-start gap-2.5 leading-relaxed">
              <span className="font-mono text-[11px] font-bold text-emerald-400 tabular-nums shrink-0 mt-0.5">
                {idx + 1}.
              </span>
              <span>{hint}</span>
            </li>
          ))}
        </ul>
      )}

      {actions && actions.length > 0 && (
        <div className="flex flex-wrap items-center justify-center gap-2.5 pt-1">
          {actions.map((action) => (
            <button
              key={action.label}
              type="button"
              onClick={action.onClick}
              className={`min-h-[44px] sm:min-h-[38px] inline-flex items-center justify-center gap-2 px-4 py-2 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                action.variant === 'primary'
                  ? 'bg-emerald-500 hover:bg-emerald-400 text-slate-950'
                  : 'bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-100'
              }`}
            >
              {action.label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
