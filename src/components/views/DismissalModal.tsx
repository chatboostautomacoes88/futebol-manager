import { AlertOctagon, ArrowRight, Briefcase, LogOut, ShieldAlert } from 'lucide-react';
import { Club, ClubJobOffer } from '../../types';
import { formatCurrencyBRL, formatDateBR } from '../../engine/formatters';
import { ClubBadge } from '../ClubBadge';

interface DismissalModalProps {
  dismissedClub: Club;
  managerName: string;
  managerReputation: number;
  dismissedDate: string;
  reason: string;
  offers: ClubJobOffer[];
  allClubs: Club[];
  onAcceptOffer: (offerId: string) => void;
  onReturnToMenu: () => void;
}

export function DismissalModal({
  dismissedClub,
  managerName,
  managerReputation,
  dismissedDate,
  reason,
  offers,
  allClubs,
  onAcceptOffer,
  onReturnToMenu,
}: DismissalModalProps) {
  const clubById = new Map(allClubs.map((c) => [c.id, c]));

  return (
    <div className="fixed inset-0 z-50 bg-black/85 backdrop-blur-xs flex items-center justify-center p-3 sm:p-5">
      <div className="bg-[#121824] border border-rose-500/40 rounded-2xl w-full max-w-4xl max-h-[92vh] flex flex-col overflow-hidden shadow-2xl">
        {/* Header */}
        <div className="px-5 sm:px-6 py-4 border-b border-slate-800 bg-rose-950/30 flex items-start gap-3.5">
          <div className="w-10 h-10 rounded-xl bg-rose-500/15 border border-rose-500/40 flex items-center justify-center shrink-0 mt-0.5">
            <AlertOctagon className="w-5 h-5 text-rose-400" />
          </div>
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-x-2 text-xs text-rose-300">
              <span>Comunicado Oficial da Diretoria</span>
              <span aria-hidden="true">·</span>
              <span className="font-mono tabular-nums">{formatDateBR(dismissedDate)}</span>
            </div>
            <h2 className="text-lg sm:text-xl font-bold text-slate-100 mt-0.5 leading-snug">
              Demissão no {dismissedClub.nome}
            </h2>
            <p className="text-xs sm:text-sm text-slate-300 mt-1 leading-relaxed">{reason}</p>
          </div>
        </div>

        {/* Body */}
        <div className="overflow-y-auto flex-1 p-5 sm:p-6 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-slate-800/80 text-xs">
            <div className="flex items-center gap-2.5 text-slate-300">
              <Briefcase className="w-4 h-4 text-emerald-400 shrink-0" />
              <span>
                Carreira de <strong className="text-slate-100">{managerName}</strong> continua ativa — escolha um novo clube para assumir imediatamente
              </span>
            </div>
            <div className="font-mono tabular-nums text-slate-400">
              Reputação atual:{' '}
              <strong className="text-slate-100">{managerReputation}/100</strong>
            </div>
          </div>

          {offers.length === 0 ? (
            <div className="bg-[#0E131E] border border-slate-800 rounded-xl p-6 text-center space-y-2">
              <ShieldAlert className="w-6 h-6 text-amber-400 mx-auto" />
              <div className="text-sm font-semibold text-slate-100">
                Nenhuma proposta disponível no momento
              </div>
              <p className="text-xs text-slate-400">
                Retorne à tela inicial para iniciar uma nova carreira.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              {offers.map((offer) => {
                const club = clubById.get(offer.clubId);
                return (
                  <article
                    key={offer.id}
                    className="bg-[#0E131E] border border-slate-800 rounded-xl p-4 flex flex-col justify-between gap-4"
                  >
                    <div className="space-y-3">
                      <div className="flex items-center gap-3 min-w-0">
                        {club && <ClubBadge club={club} size="md" />}
                        <div className="min-w-0">
                          <div className="text-xs text-slate-400">
                            Série {offer.divisao} · {offer.posicaoAtual}º lugar
                          </div>
                          <h3 className="text-base font-bold text-slate-100 truncate">
                            {offer.clubNome}
                          </h3>
                        </div>
                      </div>

                      <p className="text-xs text-slate-300 leading-relaxed">{offer.mensagem}</p>

                      <dl className="space-y-1.5 pt-2 border-t border-slate-800/80 text-xs">
                        <div className="flex items-center justify-between gap-2">
                          <dt className="text-slate-400">Meta da temporada</dt>
                          <dd className="text-slate-200 font-medium text-right truncate max-w-[160px]" title={offer.expectativaDiretoria}>
                            {offer.expectativaDiretoria}
                          </dd>
                        </div>
                        <div className="flex items-center justify-between gap-2">
                          <dt className="text-slate-400">Caixa atual</dt>
                          <dd className="font-mono font-semibold text-emerald-400 tabular-nums">
                            {formatCurrencyBRL(offer.orcamentoAtual, true)}
                          </dd>
                        </div>
                        <div className="flex items-center justify-between gap-2">
                          <dt className="text-slate-400">Reputação do clube</dt>
                          <dd className="font-mono text-slate-200 tabular-nums">{offer.reputacao}/100</dd>
                        </div>
                        <div className="flex items-center justify-between gap-2">
                          <dt className="text-slate-400">Confiança inicial</dt>
                          <dd className="font-mono text-sky-400 tabular-nums">{offer.confiancaInicial}%</dd>
                        </div>
                      </dl>
                    </div>

                    <button
                      type="button"
                      onClick={() => onAcceptOffer(offer.id)}
                      className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold text-xs transition-colors cursor-pointer"
                    >
                      <span>Assumir {offer.clubSigla}</span>
                      <ArrowRight className="w-3.5 h-3.5 shrink-0" />
                    </button>
                  </article>
                );
              })}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-5 sm:px-6 py-3.5 border-t border-slate-800 bg-[#151D2C] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <span className="text-xs text-slate-400">
            Todo o histórico da temporada, tabelas e sua reputação pessoal são preservados ao assumir o novo clube.
          </span>
          <button
            type="button"
            onClick={onReturnToMenu}
            className="inline-flex items-center justify-center gap-2 px-4 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-xs font-medium text-slate-300 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span>Encerrar e Ir ao Menu</span>
          </button>
        </div>
      </div>
    </div>
  );
}
