import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Building2,
  CheckCircle2,
  Handshake,
  Repeat2,
  Tag,
  X,
  XCircle,
} from 'lucide-react';
import { CareerSave, Club, Player } from '../../types';
import {
  LoanOutNegotiationResponse,
  LoanOutTerms,
  evaluateLoanOutOffer,
} from '../../engine/transferNegotiation';
import {
  InterestedLoanOutCandidate,
  evaluateInterestedLoanOutClubs,
  getTransferWindowStatus,
} from '../../engine/transferWindow';
import {
  formatCurrencyBRL,
  getOverallTextColor,
  getPositionTextColor,
} from '../../engine/formatters';
import { ClubBadge } from '../ClubBadge';
import { FreeNumericInput } from '../FreeNumericInput';
import { PlayerAvatar } from '../PlayerAvatar';

interface LoanOutModalProps {
  career: CareerSave;
  userClub: Club;
  player: Player;
  onClose: () => void;
  onConfirmLoanOut: (
    playerId: string,
    destinationClubId: string,
    wageCoveragePct: number,
    opcaoCompraBRL: number | null,
    taxaEmprestimoBRL: number
  ) => boolean | void;
  onToggleLoanList?: (playerId: string) => void;
}

const WAGE_PCT_STEPS = [40, 50, 60, 70, 80, 90, 100] as const;

export function LoanOutModal({
  career,
  userClub,
  player,
  onClose,
  onConfirmLoanOut,
  onToggleLoanList,
}: LoanOutModalProps) {
  const windowStatus = useMemo(
    () => getTransferWindowStatus(career.temporada.dataAtual),
    [career.temporada.dataAtual]
  );

  const candidates = useMemo<InterestedLoanOutCandidate[]>(
    () => (windowStatus.isMarketOpen ? evaluateInterestedLoanOutClubs(career, player).slice(0, 10) : []),
    [career, player, windowStatus.isMarketOpen]
  );

  const [selectedClubId, setSelectedClubId] = useState<string>(candidates[0]?.club.id ?? '');
  const selectedCandidate = useMemo(
    () => candidates.find((c) => c.club.id === selectedClubId) ?? candidates[0] ?? null,
    [candidates, selectedClubId]
  );

  const [loanFeeBRL, setLoanFeeBRL] = useState<number>(candidates[0]?.suggestedFeeBRL ?? 0);
  const [wagePct, setWagePct] = useState<number>(candidates[0]?.suggestedWagePct ?? 75);
  const [includeBuyOption, setIncludeBuyOption] = useState<boolean>(true);
  const [buyOptionBRL, setBuyOptionBRL] = useState<number>(
    candidates[0]?.suggestedBuyOptionBRL ?? Math.max(500_000, player.valorMercado)
  );

  const [round, setRound] = useState<number>(0);
  const [response, setResponse] = useState<LoanOutNegotiationResponse | null>(null);
  const [finalAgreement, setFinalAgreement] = useState<LoanOutTerms | null>(null);

  const difficulty = career.dificuldade ?? 'FACIL';

  const destSquad = useMemo(
    () =>
      selectedCandidate
        ? career.jogadores.filter((p) => p.clubId === selectedCandidate.club.id)
        : [],
    [career.jogadores, selectedCandidate]
  );

  const handleSelectCandidate = (cand: InterestedLoanOutCandidate) => {
    setSelectedClubId(cand.club.id);
    setLoanFeeBRL(cand.suggestedFeeBRL);
    setWagePct(cand.suggestedWagePct);
    setBuyOptionBRL(cand.suggestedBuyOptionBRL);
    setRound(0);
    setResponse(null);
    setFinalAgreement(null);
  };

  const activeWagePct = finalAgreement?.salarioPercentualClubeDestino ?? wagePct;
  const monthlyReliefBRL = Math.round((player.salarioMensal * activeWagePct) / 100);
  const residualMonthlyCostBRL = Math.max(0, player.salarioMensal - monthlyReliefBRL);

  const handleSendOffer = () => {
    if (!selectedCandidate) return;
    const nextRound = round + 1;
    const res = evaluateLoanOutOffer(
      player,
      selectedCandidate.club,
      destSquad,
      career.temporada.ano,
      {
        taxaEmprestimoBRL: Math.max(0, loanFeeBRL),
        salarioPercentualClubeDestino: wagePct,
        opcaoCompraBRL: includeBuyOption && buyOptionBRL > 0 ? buyOptionBRL : null,
        rodada: nextRound,
      },
      difficulty
    );
    setRound(nextRound);
    setResponse(res);
    if (res.status === 'ACEITA' && res.acordoFinal) {
      setFinalAgreement(res.acordoFinal);
    }
  };

  const handleAcceptCounter = () => {
    if (!response?.contraproposta || !selectedCandidate) return;
    const cp = response.contraproposta;
    setLoanFeeBRL(cp.taxaEmprestimoBRL);
    setWagePct(cp.salarioPercentualClubeDestino);
    setIncludeBuyOption(cp.opcaoCompraBRL !== null);
    if (cp.opcaoCompraBRL !== null) setBuyOptionBRL(cp.opcaoCompraBRL);
    setFinalAgreement(cp);
    setResponse({
      ...response,
      status: 'ACEITA',
      mensagem: `Contraproposta aceita! Tudo pronto para confirmar o empréstimo de ${player.nome} ao ${selectedCandidate.club.nome}.`,
      acordoFinal: cp,
    });
  };

  const handleApplyCounterToForm = () => {
    if (!response?.contraproposta) return;
    const cp = response.contraproposta;
    setLoanFeeBRL(cp.taxaEmprestimoBRL);
    setWagePct(cp.salarioPercentualClubeDestino);
    setIncludeBuyOption(cp.opcaoCompraBRL !== null);
    if (cp.opcaoCompraBRL !== null) setBuyOptionBRL(cp.opcaoCompraBRL);
  };

  const handleFinalizeLoanOut = () => {
    if (!finalAgreement || !selectedCandidate) return;
    const ok = onConfirmLoanOut(
      player.id,
      selectedCandidate.club.id,
      finalAgreement.salarioPercentualClubeDestino,
      finalAgreement.opcaoCompraBRL,
      finalAgreement.taxaEmprestimoBRL
    );
    if (ok !== false) {
      onClose();
    }
  };

  return (
    <div className="fixed inset-0 z-[60] bg-black/80 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4">
      <div className="bg-[#121824] border-t sm:border border-slate-700 rounded-t-3xl sm:rounded-xl w-full max-w-3xl max-h-[90dvh] flex flex-col overflow-hidden shadow-2xl">
        {/* Header */}
        <div className="p-4 sm:p-5 border-b border-slate-800 bg-[#151D2C] flex items-start justify-between gap-4 shrink-0">
          <div className="flex items-center gap-3.5 min-w-0">
            <PlayerAvatar player={player} club={userClub} size="lg" />
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-1.5 text-xs font-mono tabular-nums">
                <span className="text-sky-400 font-semibold font-sans">Empréstimo de Saída</span>
                <span className="text-slate-600">·</span>
                <span className={`font-bold ${getPositionTextColor(player.posicao)}`}>
                  {player.posicao}
                </span>
                <span className="text-slate-600">·</span>
                <span className="text-slate-300">{player.idade} anos</span>
                <span className="text-slate-600">·</span>
                <span className={`font-bold ${getOverallTextColor(player.overall)}`}>
                  OVR {player.overall}
                </span>
              </div>
              <h2 className="text-lg font-bold text-slate-100 truncate mt-0.5">{player.nome}</h2>
              <div className="flex flex-wrap items-center gap-2 mt-1 text-xs text-slate-400 font-mono tabular-nums">
                <span>Salário: {formatCurrencyBRL(player.salarioMensal, true)}/mês</span>
                <span className="text-slate-600">·</span>
                <span>Mercado: {formatCurrencyBRL(player.valorMercado, true)}</span>
                <span className="text-slate-600">·</span>
                <span>Vigência: até fim de {career.temporada.ano}</span>
              </div>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar negociação de empréstimo"
            className="p-1.5 text-slate-400 hover:text-white rounded-lg hover:bg-slate-800 cursor-pointer shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body */}
        <div className="p-4 sm:p-5 pb-[calc(2rem+env(safe-area-inset-bottom))] sm:pb-5 overflow-y-auto overscroll-contain flex-1 min-h-0 space-y-5">
          {!windowStatus.isMarketOpen ? (
            <div className="rounded-xl border border-amber-500/40 bg-amber-950/25 p-4 space-y-3 text-xs text-amber-200">
              <div className="flex items-start gap-2.5">
                <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
                <div className="space-y-1">
                  <div className="font-semibold text-amber-100">
                    Janela de transferências fechada
                  </div>
                  <p className="leading-relaxed">
                    Empréstimos diretos só podem ser concluídos com a janela aberta ({windowStatus.nextWindowLabel}). Você pode listar {player.nome} para empréstimo agora e receber propostas automaticamente na reabertura.
                  </p>
                </div>
              </div>
              {onToggleLoanList && !player.listadoEmprestimo && (
                <div>
                  <button
                    type="button"
                    onClick={() => {
                      onToggleLoanList(player.id);
                      onClose();
                    }}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-sky-500 hover:bg-sky-400 text-slate-950 font-semibold text-xs whitespace-nowrap cursor-pointer"
                  >
                    <Tag className="w-3.5 h-3.5" />
                    Listar para Empréstimo
                  </button>
                </div>
              )}
            </div>
          ) : candidates.length === 0 ? (
            <div className="rounded-xl border border-slate-800 bg-[#0B0F17] p-5 space-y-3 text-xs">
              <div className="flex items-start gap-2.5">
                <Building2 className="w-4 h-4 text-slate-400 shrink-0 mt-0.5" />
                <div className="space-y-1">
                  <div className="font-semibold text-slate-100">
                    Nenhum clube interessado imediatamente
                  </div>
                  <p className="text-slate-400 leading-relaxed">
                    No momento, nenhum clube brasileiro combina necessidade de posição, nível compatível e folga na folha salarial para assumir {player.nome} imediatamente. Liste o atleta para empréstimo para receber propostas conforme outros elencos abram espaço.
                  </p>
                </div>
              </div>
              {onToggleLoanList && !player.listadoEmprestimo && (
                <div>
                  <button
                    type="button"
                    onClick={() => {
                      onToggleLoanList(player.id);
                      onClose();
                    }}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-sky-500 hover:bg-sky-400 text-slate-950 font-semibold text-xs whitespace-nowrap cursor-pointer"
                  >
                    <Tag className="w-3.5 h-3.5" />
                    Listar para Empréstimo
                  </button>
                </div>
              )}
            </div>
          ) : (
            <>
              {/* Lista de Clubes Interessados */}
              <div className="space-y-2">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-semibold text-slate-200">
                    1. Escolha o Clube Destino ({candidates.length} interessado(s))
                  </span>
                  <span className="text-[11px] text-slate-400">
                    Filtrados por caixa, folha sustentável e encaixe no elenco
                  </span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 max-h-52 overflow-y-auto pr-0.5">
                  {candidates.map((cand) => {
                    const isSelected = selectedCandidate?.club.id === cand.club.id;
                    return (
                      <button
                        key={cand.club.id}
                        type="button"
                        onClick={() => handleSelectCandidate(cand)}
                        className={`text-left p-3 rounded-xl border transition-colors cursor-pointer flex items-center justify-between gap-2.5 ${
                          isSelected
                            ? 'bg-sky-500/12 border-sky-500/60'
                            : 'bg-[#0B0F17] border-slate-800 hover:border-slate-700'
                        }`}
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <ClubBadge club={cand.club} size="sm" />
                          <div className="min-w-0">
                            <div className="text-xs font-semibold text-slate-100 truncate">
                              {cand.club.nome}
                            </div>
                            <div className="text-[11px] text-slate-400 font-mono tabular-nums truncate">
                              Série {cand.club.divisao} · Caixa{' '}
                              {formatCurrencyBRL(cand.club.orcamentoAtual, true)}
                            </div>
                            <div className="text-[11px] text-sky-400 mt-0.5">
                              {cand.needsPosition ? 'Carência na posição' : 'Composição de elenco'}
                            </div>
                          </div>
                        </div>
                        <div className="text-right font-mono text-[11px] text-slate-300 tabular-nums shrink-0">
                          <div>~{cand.suggestedWagePct}% sal.</div>
                          <div className="text-slate-500">
                            {cand.suggestedFeeBRL > 0
                              ? formatCurrencyBRL(cand.suggestedFeeBRL, true)
                              : 'Sem taxa'}
                          </div>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Resposta da Negociação */}
              {response && selectedCandidate && (
                <div
                  className={`rounded-xl border p-4 space-y-3 text-xs ${
                    response.status === 'ACEITA'
                      ? 'bg-emerald-950/35 border-emerald-700/70 text-emerald-100'
                      : response.status === 'CONTRAPROPOSTA'
                        ? 'bg-amber-950/30 border-amber-700/70 text-amber-100'
                        : 'bg-rose-950/35 border-rose-800/70 text-rose-100'
                  }`}
                >
                  <div className="flex items-start gap-2.5">
                    {response.status === 'ACEITA' ? (
                      <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
                    ) : response.status === 'CONTRAPROPOSTA' ? (
                      <Handshake className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
                    ) : (
                      <XCircle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
                    )}
                    <div className="space-y-1">
                      <div className="font-bold uppercase tracking-wider text-[11px]">
                        {response.status === 'ACEITA'
                          ? `Empréstimo Aprovado pelo ${selectedCandidate.club.nome}`
                          : response.status === 'CONTRAPROPOSTA'
                            ? `Contraproposta do ${selectedCandidate.club.nome} (Rodada ${round}/3)`
                            : `Negociação Encerrada pelo ${selectedCandidate.club.nome}`}
                      </div>
                      <p className="leading-relaxed opacity-95">{response.mensagem}</p>
                    </div>
                  </div>

                  {response.status === 'CONTRAPROPOSTA' && response.contraproposta && (
                    <div className="pt-2 border-t border-amber-800/50 space-y-3">
                      <div className="grid grid-cols-3 gap-2 font-mono text-[11px] bg-[#0B0F17]/70 p-3 rounded-lg tabular-nums">
                        <div>
                          <div className="text-slate-400 font-sans">Taxa</div>
                          <div className="font-bold text-amber-300">
                            {response.contraproposta.taxaEmprestimoBRL > 0
                              ? formatCurrencyBRL(response.contraproposta.taxaEmprestimoBRL, true)
                              : 'Sem taxa'}
                          </div>
                        </div>
                        <div>
                          <div className="text-slate-400 font-sans">Salário Destino</div>
                          <div className="font-bold text-slate-100">
                            {response.contraproposta.salarioPercentualClubeDestino}%
                          </div>
                        </div>
                        <div>
                          <div className="text-slate-400 font-sans">Opção de Compra</div>
                          <div className="text-slate-100">
                            {response.contraproposta.opcaoCompraBRL
                              ? formatCurrencyBRL(response.contraproposta.opcaoCompraBRL, true)
                              : 'Sem opção'}
                          </div>
                        </div>
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          onClick={handleAcceptCounter}
                          className="px-3.5 py-2 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold text-xs whitespace-nowrap cursor-pointer"
                        >
                          Aceitar Contraproposta
                        </button>
                        <button
                          type="button"
                          onClick={handleApplyCounterToForm}
                          className="px-3 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 text-xs whitespace-nowrap cursor-pointer"
                        >
                          Copiar para Ajustar
                        </button>
                      </div>
                    </div>
                  )}

                  {response.status === 'RECUSADA_DEFINITIVA' && candidates.length > 1 && (
                    <div className="text-[11px] text-rose-200/80">
                      Você pode selecionar outro clube interessado na lista acima para iniciar uma nova proposta.
                    </div>
                  )}
                </div>
              )}

              {/* Termos Comerciais */}
              {selectedCandidate &&
                response?.status !== 'ACEITA' &&
                response?.status !== 'RECUSADA_DEFINITIVA' && (
                  <div className="bg-[#0E131E] border border-slate-800 rounded-xl p-4 space-y-4">
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="font-semibold text-slate-100">
                        2. Configurar Termos com {selectedCandidate.club.nome}
                      </span>
                      <span className="text-[11px] text-slate-400 font-mono tabular-nums">
                        Retorno: fim de {career.temporada.ano}
                      </span>
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                      {/* Taxa de Empréstimo */}
                      <div className="space-y-1.5">
                        <div className="flex items-center justify-between text-xs">
                          <label className="text-slate-300 font-medium">
                            Taxa de Empréstimo (R$)
                          </label>
                          <span className="font-mono font-bold text-emerald-400 tabular-nums">
                            {loanFeeBRL > 0 ? formatCurrencyBRL(loanFeeBRL, true) : 'Sem taxa'}
                          </span>
                        </div>
                        <FreeNumericInput
                          value={loanFeeBRL}
                          onChange={setLoanFeeBRL}
                          placeholder="0"
                          ariaLabel="Taxa de empréstimo em reais"
                          className="w-full bg-[#0B0F17] border border-slate-700 rounded-lg px-3 py-2 text-sm font-mono text-slate-100 tabular-nums focus:outline-none focus:border-sky-500"
                        />
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => setLoanFeeBRL(0)}
                            className="px-2.5 py-1 rounded bg-slate-800 hover:bg-slate-700 text-[11px] font-mono text-slate-300 cursor-pointer"
                          >
                            Sem taxa
                          </button>
                          <button
                            type="button"
                            onClick={() => setLoanFeeBRL(selectedCandidate.suggestedFeeBRL)}
                            className="px-2.5 py-1 rounded bg-slate-800 hover:bg-slate-700 text-[11px] font-mono text-slate-300 cursor-pointer"
                          >
                            Sugerida ({formatCurrencyBRL(selectedCandidate.suggestedFeeBRL, true)})
                          </button>
                        </div>
                      </div>

                      {/* Divisão Salarial */}
                      <div className="space-y-1.5">
                        <div className="flex items-center justify-between text-xs">
                          <label className="text-slate-300 font-medium">
                            Salário Pago pelo Destino
                          </label>
                          <span className="font-mono font-bold text-sky-300 tabular-nums">
                            {wagePct}%
                          </span>
                        </div>
                        <div className="grid grid-cols-7 gap-1 p-1 bg-[#0B0F17] rounded-lg border border-slate-800">
                          {WAGE_PCT_STEPS.map((pct) => (
                            <button
                              key={pct}
                              type="button"
                              onClick={() => setWagePct(pct)}
                              className={`py-1.5 rounded text-[11px] font-mono font-semibold cursor-pointer ${
                                wagePct === pct
                                  ? 'bg-sky-500 text-slate-950'
                                  : 'text-slate-400 hover:text-slate-100'
                              }`}
                            >
                              {pct}%
                            </button>
                          ))}
                        </div>
                        <div className="text-[11px] text-slate-400 font-mono tabular-nums">
                          Alívio mensal: <strong className="text-emerald-400">-{formatCurrencyBRL(monthlyReliefBRL, true)}</strong> · Você paga{' '}
                          <strong className="text-slate-200">{formatCurrencyBRL(residualMonthlyCostBRL, true)}</strong>/mês
                        </div>
                      </div>

                      {/* Opção de Compra */}
                      <div className="md:col-span-2 space-y-2 pt-1 border-t border-slate-800/80">
                        <label className="inline-flex items-center gap-2 text-xs text-slate-200 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={includeBuyOption}
                            onChange={(e) => setIncludeBuyOption(e.target.checked)}
                            className="accent-sky-500"
                          />
                          Incluir opção de compra definitiva ao fim do empréstimo
                        </label>
                        {includeBuyOption && (
                          <div className="flex flex-wrap items-center gap-2">
                            <FreeNumericInput
                              value={buyOptionBRL}
                              onChange={setBuyOptionBRL}
                              placeholder="Valor da opção em R$"
                              ariaLabel="Valor da opção de compra em reais"
                              className="flex-1 min-w-[180px] bg-[#0B0F17] border border-slate-700 rounded-lg px-3 py-2 text-sm font-mono text-slate-100 tabular-nums focus:outline-none focus:border-sky-500"
                            />
                            <button
                              type="button"
                              onClick={() => setBuyOptionBRL(selectedCandidate.suggestedBuyOptionBRL)}
                              className="px-2.5 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-[11px] font-mono text-slate-200 whitespace-nowrap cursor-pointer"
                            >
                              Sugerida ({formatCurrencyBRL(selectedCandidate.suggestedBuyOptionBRL, true)})
                            </button>
                          </div>
                        )}
                      </div>
                    </div>
                  </div>
                )}

              {/* Resumo Financeiro */}
              {selectedCandidate && (
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 bg-[#0B0F17] border border-slate-800 rounded-xl p-3.5 text-xs font-mono tabular-nums">
                  <div>
                    <div className="text-[11px] font-sans text-slate-400">Entrada no Caixa</div>
                    <div className="text-emerald-400 font-bold mt-0.5">
                      +{formatCurrencyBRL(finalAgreement?.taxaEmprestimoBRL ?? loanFeeBRL, true)}
                    </div>
                  </div>
                  <div>
                    <div className="text-[11px] font-sans text-slate-400">Economia Mensal na Folha</div>
                    <div className="text-sky-300 font-bold mt-0.5">
                      -{formatCurrencyBRL(monthlyReliefBRL, true)}/mês ({activeWagePct}%)
                    </div>
                  </div>
                  <div>
                    <div className="text-[11px] font-sans text-slate-400">Sua Parte Restante</div>
                    <div className="text-slate-200 font-semibold mt-0.5">
                      {formatCurrencyBRL(residualMonthlyCostBRL, true)}/mês
                    </div>
                  </div>
                </div>
              )}
            </>
          )}
        </div>

        {/* Footer */}
        <div className="px-5 py-4 border-t border-slate-800 bg-[#151D2C] flex flex-wrap items-center justify-between gap-3">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-medium text-slate-200 cursor-pointer"
          >
            Cancelar
          </button>

          <div className="flex items-center gap-2">
            {windowStatus.isMarketOpen &&
              selectedCandidate &&
              !finalAgreement &&
              response?.status !== 'RECUSADA_DEFINITIVA' && (
                <button
                  type="button"
                  disabled={includeBuyOption && buyOptionBRL <= 0}
                  onClick={handleSendOffer}
                  className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-sky-500 hover:bg-sky-400 text-slate-950 font-bold text-xs whitespace-nowrap disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
                >
                  <Repeat2 className="w-4 h-4" />
                  {round === 0
                    ? `Propor Empréstimo ao ${selectedCandidate.club.sigla}`
                    : `Enviar Nova Proposta (${round + 1}/3)`}
                </button>
              )}

            {finalAgreement && selectedCandidate && (
              <button
                type="button"
                onClick={handleFinalizeLoanOut}
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold text-xs whitespace-nowrap cursor-pointer"
              >
                <CheckCircle2 className="w-4 h-4" />
                Oficializar Empréstimo para {selectedCandidate.club.nome}
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
