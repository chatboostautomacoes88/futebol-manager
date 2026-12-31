import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Briefcase,
  Check,
  RefreshCw,
  ShieldAlert,
  TrendingUp,
  X,
} from 'lucide-react';
import {
  BankLoanContract,
  BankLoanLineId,
  CareerSave,
  Club,
  Player,
  PlayerPosition,
  SponsorOffer,
} from '../../types';
import {
  computeClubSquadSummary,
  formatCurrencyBRL,
  formatDateBR,
  formatNumberBR,
  getPositionFullName,
  getPositionTextColor,
} from '../../engine/formatters';
import {
  buildActiveSponsorRenewalOffer,
  calculateSponsorBreakFee,
  canRenewActiveSponsor,
  isSponsorContractExpired,
} from '../../engine/sponsorshipEngine';
import {
  BankLoanOffer,
  MAX_ACTIVE_BANK_LOANS,
  computeClubMonthlyOperatingCosts,
  computeClubMonthlyRevenueEstimate,
  computeEarlyLoanPayoff,
  estimateAverageHomeMatchday,
  evaluatePayrollHealthImpact,
  getBankLoanLineOffers,
  getClubCreditProfile,
  getFinancialCategoryLabel,
  syncCareerFinancialHealth,
} from '../../engine/financeEngine';
import { getPositionSalaryCapBRL } from '../../engine/salaryEngine';
import { EmptyStateCard } from '../EmptyStateCard';

interface FinancesViewProps {
  career: CareerSave;
  userClub: Club;
  userPlayers: Player[];
  onSignSponsorOffer?: (offer: SponsorOffer) => boolean | void;
  onRenewActiveSponsor?: () => boolean | void;
  onScoutSponsorOffers?: () => void;
  onContractBankLoan?: (lineId: BankLoanLineId) => boolean | void;
  onPayOffBankLoan?: (loanId: string) => boolean | void;
  onSettleOverdueDebts?: (target?: { kind: 'LOAN' | 'OBLIGATION'; id: string }) => boolean | void;
  onDismissSalaryMigration?: () => void;
}

export function FinancesView({
  career,
  userClub,
  userPlayers,
  onSignSponsorOffer,
  onRenewActiveSponsor,
  onScoutSponsorOffers,
  onContractBankLoan,
  onPayOffBankLoan,
  onSettleOverdueDebts,
  onDismissSalaryMigration,
}: FinancesViewProps) {
  const [confirmOffer, setConfirmOffer] = useState<SponsorOffer | null>(null);
  const [confirmRenewalOpen, setConfirmRenewalOpen] = useState(false);
  const [confirmLoanOffer, setConfirmLoanOffer] = useState<BankLoanOffer | null>(null);
  const [confirmPayoffLoan, setConfirmPayoffLoan] = useState<BankLoanContract | null>(null);

  const summary = useMemo(
    () => computeClubSquadSummary(userClub, userPlayers),
    [userClub, userPlayers]
  );

  const payrollByPosition = useMemo(() => {
    const positions: PlayerPosition[] = ['GOL', 'ZAG', 'LAT', 'MEI', 'ATA'];
    return positions.map((pos) => {
      const group = userPlayers.filter((p) => p.posicao === pos);
      const total = group.reduce((acc, p) => acc + p.salarioMensal, 0);
      const pct = summary.folhaJogadores > 0 ? Math.round((total / summary.folhaJogadores) * 100) : 0;
      return { pos, count: group.length, total, pct };
    });
  }, [userPlayers, summary.folhaJogadores]);

  const topEarners = useMemo(() => {
    return [...userPlayers]
      .sort((a, b) => b.salarioMensal - a.salarioMensal)
      .slice(0, 6);
  }, [userPlayers]);

  const activeSponsor = career.patrocinioAtivo ?? null;
  const currentYear = career.temporada.ano;
  const currentDate = career.temporada.dataAtual;
  const sponsorExpired = isSponsorContractExpired(activeSponsor, currentYear);
  const currentBreakFee = useMemo(
    () => (activeSponsor && !sponsorExpired ? calculateSponsorBreakFee(activeSponsor, currentDate) : 0),
    [activeSponsor, sponsorExpired, currentDate]
  );
  const canRenew = canRenewActiveSponsor(activeSponsor, currentYear);
  const renewalPreview = useMemo(() => {
    if (!activeSponsor || !canRenew) return null;
    return buildActiveSponsorRenewalOffer(
      activeSponsor,
      userClub,
      currentDate,
      career.dificuldade ?? 'FACIL',
      career
    );
  }, [activeSponsor, canRenew, userClub, currentDate, career]);

  const sponsorOffers = useMemo(() => {
    return [...(career.ofertasPatrocinio ?? [])].sort((a, b) => b.valorAnualBRL - a.valorAnualBRL);
  }, [career.ofertasPatrocinio]);

  // Fonte única de verdade (financeEngine): bilheteria líquida média, receita média (TV+Patrocínio+Bilheteria), custos operacionais e saúde financeira
  const avgMatchday = useMemo(() => estimateAverageHomeMatchday(userClub), [userClub]);
  const monthlyOps = useMemo(() => computeClubMonthlyOperatingCosts(userClub), [userClub]);
  const revenueEstimate = useMemo(
    () => computeClubMonthlyRevenueEstimate(userClub, activeSponsor && !sponsorExpired ? activeSponsor : null),
    [userClub, activeSponsor, sponsorExpired]
  );
  const payrollHealth = useMemo(
    () =>
      evaluatePayrollHealthImpact(userClub, userPlayers, 0, {
        activeSponsor: activeSponsor && !sponsorExpired ? activeSponsor : null,
        allPlayers: career.jogadores,
      }),
    [userClub, userPlayers, activeSponsor, sponsorExpired, career.jogadores]
  );
  const financialHealth = useMemo(
    () => syncCareerFinancialHealth(career, currentDate),
    [career, currentDate]
  );
  const activeSponsorValid = activeSponsor && !sponsorExpired ? activeSponsor : null;
  const bankLoans = useMemo(() => career.emprestimosBancarios ?? [], [career.emprestimosBancarios]);
  const activeBankLoans = useMemo(
    () => bankLoans.filter((l) => l.status !== 'QUITADO'),
    [bankLoans]
  );
  const transferInstallments = useMemo(
    () =>
      (career.obrigacoesTransferencia ?? []).filter(
        (ob) =>
          ob.tipo === 'PARCELA' &&
          ((ob.parcelasRestantes ?? 0) > 0 || (ob.valorAtrasadoBRL ?? 0) > 0)
      ),
    [career.obrigacoesTransferencia]
  );
  const creditProfile = useMemo(
    () =>
      getClubCreditProfile(
        userClub,
        activeSponsorValid,
        bankLoans,
        career.obrigacoesTransferencia ?? []
      ),
    [userClub, activeSponsorValid, bankLoans, career.obrigacoesTransferencia]
  );
  const loanLineOffers = useMemo(
    () =>
      getBankLoanLineOffers(
        userClub,
        activeSponsorValid,
        bankLoans,
        career.obrigacoesTransferencia ?? []
      ),
    [userClub, activeSponsorValid, bankLoans, career.obrigacoesTransferencia]
  );
  const overdueItems = useMemo(() => {
    const items: Array<{
      kind: 'LOAN' | 'OBLIGATION';
      id: string;
      credor: string;
      detalhe: string;
      meses: number;
      valorBRL: number;
    }> = [];
    for (const ob of transferInstallments) {
      if ((ob.valorAtrasadoBRL ?? 0) > 0) {
        items.push({
          kind: 'OBLIGATION',
          id: ob.id,
          credor: ob.otherClubNome,
          detalhe: `Parcela de transferência (${ob.playerNome})`,
          meses: Math.max(1, ob.mesesEmAtraso ?? 1),
          valorBRL: ob.valorAtrasadoBRL ?? 0,
        });
      }
    }
    for (const loan of activeBankLoans) {
      if (loan.valorAtrasadoBRL > 0) {
        items.push({
          kind: 'LOAN',
          id: loan.id,
          credor: loan.bancoNome,
          detalhe: `${loan.linhaLabel} (parcela vencida)`,
          meses: Math.max(1, loan.mesesEmAtraso),
          valorBRL: loan.valorAtrasadoBRL,
        });
      }
    }
    return items;
  }, [transferInstallments, activeBankLoans]);

  const transferBan = financialHealth.transferBan;
  const isBanActive = Boolean(transferBan?.ativo);
  const salaryMigration = career.financasEstado?.migracaoSalarial;
  const showSalaryMigrationNotice = Boolean(
    salaryMigration &&
      !salaryMigration.dispensado &&
      (salaryMigration.ajustadosUsuario.length > 0 || salaryMigration.totalAjustadosGlobal > 0)
  );
  const totalFixedMonthlyOutflow =
    summary.folhaMensal +
    monthlyOps.totalMensal +
    creditProfile.parcelaMensalBancosBRL +
    creditProfile.parcelaMensalTransferenciasBRL;
  const projectedMonthlyBalance = revenueEstimate.receitaMensalTotal - totalFixedMonthlyOutflow;

  const confirmNetImpact = confirmOffer ? confirmOffer.luvasAssinaturaBRL - currentBreakFee : 0;
  const canAffordSwitch =
    !confirmOffer || userClub.orcamentoAtual + confirmOffer.luvasAssinaturaBRL >= currentBreakFee;

  const payoffPreview = confirmPayoffLoan ? computeEarlyLoanPayoff(confirmPayoffLoan) : null;
  const canAffordPayoff =
    !payoffPreview || userClub.orcamentoAtual >= payoffPreview.totalQuitarBRL;

  const canSettleAllOverdue =
    creditProfile.dividaTotalAtrasadaBRL > 0 &&
    userClub.orcamentoAtual >= creditProfile.dividaTotalAtrasadaBRL;

  return (
    <div className="space-y-6">
      {/* Transfer Ban / Financial Crisis Banner */}
      {(isBanActive || financialHealth.nivelCrise !== 'SAUDAVEL') && (
        <section
          className={`rounded-xl px-4 py-3.5 flex flex-col lg:flex-row lg:items-center justify-between gap-3 border ${
            isBanActive || financialHealth.nivelCrise === 'RISCO_DEMISSAO'
              ? 'bg-rose-950/30 border-rose-500/40'
              : 'bg-amber-950/20 border-amber-500/35'
          }`}
        >
          <div className="flex items-start gap-2.5 min-w-0">
            {isBanActive ? (
              <ShieldAlert className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
            ) : (
              <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
            )}
            <div className="space-y-0.5 min-w-0">
              <div
                className={`text-xs sm:text-sm font-bold ${
                  isBanActive || financialHealth.nivelCrise === 'RISCO_DEMISSAO'
                    ? 'text-rose-200'
                    : 'text-amber-200'
                }`}
              >
                {financialHealth.nivelCrise === 'RISCO_DEMISSAO'
                  ? 'Insolvência Grave — Transfer Ban e Risco de Demissão'
                  : isBanActive
                    ? `Transfer Ban Ativo — ${
                        transferBan?.motivo === 'CALOTE_TRANSFERENCIA'
                          ? 'Calote CNRD'
                          : transferBan?.motivo === 'CALOTE_BANCARIO'
                            ? 'Inadimplência Bancária'
                            : 'Caixa Negativo Prolongado'
                      }`
                    : userClub.orcamentoAtual < 0
                      ? 'Alerta Financeiro — Caixa Negativo'
                      : `Alerta Financeiro — Crédito em ${creditProfile.percentualUtilizado}% do Limite`}
              </div>
              <p
                className={`text-xs leading-snug ${
                  isBanActive || financialHealth.nivelCrise === 'RISCO_DEMISSAO'
                    ? 'text-rose-200/85'
                    : 'text-amber-200/85'
                }`}
              >
                {isBanActive && transferBan
                  ? transferBan.descricao
                  : userClub.orcamentoAtual < 0
                    ? 'Um 2º mês seguido no negativo ou atraso de parcela ativa Transfer Ban. Use crédito bancário ou negocie atletas.'
                    : 'Dívida bancária acima de 65% do limite. Mantenha parcelas em dia e amortize quando possível.'}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3 shrink-0 font-mono text-xs tabular-nums">
            <div className="flex items-center gap-2.5 text-[11px]">
              <span
                className={
                  isBanActive || financialHealth.nivelCrise === 'RISCO_DEMISSAO'
                    ? 'text-rose-300 font-semibold'
                    : 'text-amber-300 font-semibold'
                }
              >
                {isBanActive && (transferBan?.dividaPendenteBRL ?? 0) > 0
                  ? `Pendência ${formatCurrencyBRL(transferBan!.dividaPendenteBRL, true)}`
                  : financialHealth.mesesCaixaNegativoConsecutivos > 0
                    ? `${financialHealth.mesesCaixaNegativoConsecutivos} mês(es) no vermelho`
                    : `Uso ${creditProfile.percentualUtilizado}%`}
              </span>
              <span className="text-slate-600" aria-hidden="true">·</span>
              <span
                className={
                  financialHealth.nivelCrise === 'RISCO_DEMISSAO'
                    ? 'text-rose-400 font-semibold'
                    : 'text-slate-400'
                }
              >
                Risco {financialHealth.riscoDemissaoFinanceira}%
              </span>
            </div>

            {canSettleAllOverdue && onSettleOverdueDebts ? (
              <button
                type="button"
                onClick={() => onSettleOverdueDebts()}
                className="px-3 py-1.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-sans font-semibold text-xs whitespace-nowrap transition-colors cursor-pointer"
              >
                Quitar ({formatCurrencyBRL(creditProfile.dividaTotalAtrasadaBRL, true)})
              </button>
            ) : (
              <a
                href="#credito-bancario"
                className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-100 font-sans font-semibold text-xs whitespace-nowrap transition-colors"
              >
                Crédito Bancário
              </a>
            )}
          </div>
        </section>
      )}

      {/* Salary Scale Migration Notice (Legacy Save Adjustment) */}
      {showSalaryMigrationNotice && salaryMigration && (
        <section className="bg-sky-950/25 border border-sky-500/35 rounded-xl px-4 py-3 space-y-3">
          <div className="flex items-start justify-between gap-3">
            <div className="space-y-0.5 min-w-0">
              <div className="text-xs sm:text-sm font-bold text-sky-100">
                Readequação Salarial Aplicada — Novos Tetos por Posição
              </div>
              <p className="text-xs text-sky-200/80 leading-snug">
                Contratos acima dos tetos oficiais (ATA R$ 2,0M · MEI R$ 1,5M · ZAG/LAT R$ 1,0M · GOL R$ 800 mil) foram readequados.
                {salaryMigration.totalAjustadosGlobal > 0 && (
                  <>
                    {' '}
                    Ajustados: <strong>{salaryMigration.totalAjustadosGlobal} atleta(s)</strong>.
                  </>
                )}
              </p>
            </div>
            {onDismissSalaryMigration && (
              <button
                type="button"
                onClick={onDismissSalaryMigration}
                aria-label="Dispensar aviso de readequação salarial"
                className="px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-medium text-slate-200 shrink-0 cursor-pointer"
              >
                Entendi
              </button>
            )}
          </div>

          {salaryMigration.ajustadosUsuario.length > 0 && (
            <div className="bg-[#0B0F17]/80 border border-slate-800 rounded-xl overflow-hidden">
              <div className="px-3.5 py-2 border-b border-slate-800 flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="font-semibold text-slate-200">
                  Atletas ajustados no {userClub.nome} ({salaryMigration.ajustadosUsuario.length})
                </span>
                <span className="font-mono font-bold text-emerald-400 tabular-nums">
                  Economia mensal: {formatCurrencyBRL(salaryMigration.economiaMensalUsuarioBRL, true)}/mês
                </span>
              </div>
              <div className="divide-y divide-slate-800/70">
                {salaryMigration.ajustadosUsuario.map((adj) => (
                  <div
                    key={adj.playerId}
                    className="px-3.5 py-2 flex flex-wrap items-center justify-between gap-2 text-xs"
                  >
                    <div className="flex items-center gap-2">
                      <span className={`font-mono font-bold ${getPositionTextColor(adj.posicao)}`}>
                        {adj.posicao}
                      </span>
                      <span className="font-medium text-slate-100">{adj.playerNome}</span>
                      <span className="font-mono text-[11px] text-slate-400">OVR {adj.overall}</span>
                    </div>
                    <div className="font-mono tabular-nums text-[11px] flex items-center gap-2">
                      <span className="text-rose-300 line-through">
                        {formatCurrencyBRL(adj.salarioAnterior, true)}
                      </span>
                      <span className="text-slate-500">→</span>
                      <span className="text-emerald-400 font-bold">
                        {formatCurrencyBRL(adj.salarioNovo, true)}/mês
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </section>
      )}

      {/* KPI Strip */}
      <section className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        <div className="bg-[#121824] border border-slate-800/90 rounded-2xl p-3.5 sm:p-4 flex flex-col justify-between min-h-[104px] sm:min-h-[112px]">
          <div className="text-[11px] sm:text-xs font-medium text-slate-400 truncate">
            Saldo em Caixa
          </div>
          <div
            className={`font-mono text-lg sm:text-2xl font-bold mt-1.5 tabular-nums tracking-tight whitespace-nowrap ${
              userClub.orcamentoAtual < 0 ? 'text-rose-400' : 'text-emerald-400'
            }`}
          >
            {formatCurrencyBRL(userClub.orcamentoAtual, true)}
          </div>
          <div className="text-[11px] text-slate-500 mt-1.5 tabular-nums truncate">
            Inicial: {formatCurrencyBRL(userClub.orcamentoInicial, true)}
          </div>
        </div>

        <div className="bg-[#121824] border border-slate-800/90 rounded-2xl p-3.5 sm:p-4 flex flex-col justify-between min-h-[104px] sm:min-h-[112px]">
          <div className="text-[11px] sm:text-xs font-medium text-slate-400 truncate">
            Compromisso / Mês
          </div>
          <div className="font-mono text-lg sm:text-2xl font-bold text-rose-300 mt-1.5 tabular-nums tracking-tight whitespace-nowrap">
            -{formatCurrencyBRL(totalFixedMonthlyOutflow, true)}
          </div>
          <div className="text-[11px] text-slate-500 mt-1.5 tabular-nums truncate">
            Folha {formatCurrencyBRL(summary.folhaMensal, true)} · Ops {formatCurrencyBRL(monthlyOps.totalMensal, true)}
            {creditProfile.parcelaMensalBancosBRL > 0
              ? ` · Bancos ${formatCurrencyBRL(creditProfile.parcelaMensalBancosBRL, true)}`
              : ''}
          </div>
        </div>

        <div className="bg-[#121824] border border-slate-800/90 rounded-2xl p-3.5 sm:p-4 flex flex-col justify-between min-h-[104px] sm:min-h-[112px]">
          <div className="text-[11px] sm:text-xs font-medium text-slate-400 truncate">
            Dívida Bancária
          </div>
          <div
            className={`font-mono text-lg sm:text-2xl font-bold mt-1.5 tabular-nums tracking-tight whitespace-nowrap ${
              creditProfile.dividaAtrasadaBancosBRL > 0
                ? 'text-rose-400'
                : creditProfile.percentualUtilizado > 65
                  ? 'text-amber-300'
                  : creditProfile.dividaPrincipalAtivaBRL > 0
                    ? 'text-slate-100'
                    : 'text-emerald-400'
            }`}
          >
            {creditProfile.dividaPrincipalAtivaBRL > 0
              ? formatCurrencyBRL(creditProfile.dividaPrincipalAtivaBRL, true)
              : 'Livre'}
          </div>
          <div className="text-[11px] text-slate-500 mt-1.5 tabular-nums truncate">
            Disp. {formatCurrencyBRL(creditProfile.limiteDisponivelBRL, true)} · {creditProfile.percentualUtilizado}% lim.
          </div>
        </div>

        <div className="bg-[#121824] border border-slate-800/90 rounded-2xl p-3.5 sm:p-4 flex flex-col justify-between min-h-[104px] sm:min-h-[112px]">
          <div className="text-[11px] sm:text-xs font-medium text-slate-400 truncate">
            Bilheteria Líq. / Jogo
          </div>
          <div className="font-mono text-lg sm:text-2xl font-bold text-slate-100 mt-1.5 tabular-nums tracking-tight whitespace-nowrap">
            {formatCurrencyBRL(avgMatchday.rendaLiquida, true)}
          </div>
          <div className="text-[11px] text-slate-500 mt-1.5 tabular-nums truncate">
            ~{formatNumberBR(avgMatchday.publico)} pag. · R$ {avgMatchday.precoMedioIngresso}
          </div>
        </div>
      </section>

      {/* Sustainable Monthly Revenue vs Payroll Health */}
      <section className="bg-[#121824] border border-slate-800/90 rounded-2xl p-4 sm:p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-semibold text-slate-100">
              Sustentabilidade: Receita Mensal Média vs. Folha Salarial
            </h2>
            <p className="text-xs text-slate-400 mt-0.5">
              Orçamento salarial recomendado até 60% da receita; alerta da diretoria acima de 70%.
            </p>
          </div>
          <div className="text-right font-mono tabular-nums">
            <div
              className={`text-sm font-bold ${
                payrollHealth.excedeCritico85
                  ? 'text-rose-400'
                  : payrollHealth.excedeLimite70
                    ? 'text-amber-300'
                    : 'text-emerald-400'
              }`}
            >
              Folha: {payrollHealth.percentualAtual}% da receita
            </div>
            <div
              className={`text-[11px] ${
                projectedMonthlyBalance >= 0 ? 'text-emerald-300' : 'text-rose-300'
              }`}
            >
              Saldo operacional est.: {projectedMonthlyBalance >= 0 ? '+' : ''}
              {formatCurrencyBRL(projectedMonthlyBalance, true)}/mês
            </div>
          </div>
        </div>

        <div className="grid grid-cols-2 lg:grid-cols-5 gap-3 text-xs font-mono tabular-nums">
          <div className="bg-[#0B0F17] border border-slate-800 rounded-xl p-3">
            <div className="text-[11px] font-sans text-slate-400">Patrocínio/mês</div>
            <div className="text-sky-400 font-bold mt-1">
              {formatCurrencyBRL(revenueEstimate.patrocinioMensal, true)}
            </div>
          </div>
          <div className="bg-[#0B0F17] border border-slate-800 rounded-xl p-3">
            <div className="text-[11px] font-sans text-slate-400">Direitos de TV/mês</div>
            <div className="text-emerald-400 font-bold mt-1">
              {formatCurrencyBRL(revenueEstimate.cotaTvMensal, true)}
            </div>
          </div>
          <div className="bg-[#0B0F17] border border-slate-800 rounded-xl p-3">
            <div className="text-[11px] font-sans text-slate-400">Bilheteria média/mês</div>
            <div className="text-slate-100 font-bold mt-1">
              {formatCurrencyBRL(revenueEstimate.bilheteriaMensal, true)}
            </div>
          </div>
          <div className="bg-[#0B0F17] border border-slate-800 rounded-xl p-3">
            <div className="text-[11px] font-sans text-slate-400">Receita Mensal Total</div>
            <div className="text-emerald-300 font-bold mt-1">
              {formatCurrencyBRL(revenueEstimate.receitaMensalTotal, true)}
            </div>
          </div>
          <div className="bg-[#0B0F17] border border-slate-800 rounded-xl p-3 col-span-2 lg:col-span-1">
            <div className="text-[11px] font-sans text-slate-400">Orçamento Folha (60%)</div>
            <div className="text-amber-300 font-bold mt-1">
              {formatCurrencyBRL(revenueEstimate.orcamentoSalarialRecomendado, true)}
            </div>
          </div>
        </div>

        <div className="space-y-1.5">
          <div className="relative h-2.5 bg-[#0B0F17] rounded-full overflow-hidden border border-slate-800">
            <div
              className={`h-full rounded-full transition-all ${
                payrollHealth.excedeCritico85
                  ? 'bg-rose-500'
                  : payrollHealth.excedeLimite70
                    ? 'bg-amber-400'
                    : 'bg-emerald-500'
              }`}
              style={{ width: `${Math.min(100, payrollHealth.percentualAtual)}%` }}
            />
            <div
              className="absolute top-0 bottom-0 w-0.5 bg-amber-300/85"
              style={{ left: '70%' }}
              title="Limite de alerta: 70% da receita mensal"
            />
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-400 font-mono">
            <span>Folha atual: {formatCurrencyBRL(summary.folhaMensal, true)}/mês</span>
            <span className="text-amber-300/90">
              Limite alerta (70%): {formatCurrencyBRL(revenueEstimate.limiteAlertaFolha70, true)}/mês
            </span>
          </div>
        </div>
      </section>

      {/* Bank Credit Lines, Overdue Debts & Active Loans */}
      <section
        id="credito-bancario"
        className="bg-[#121824] border border-slate-800/90 rounded-2xl overflow-hidden"
      >
        <div className="px-5 py-3.5 border-b border-slate-800/80 flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-sm font-semibold text-slate-100">
            Crédito Bancário &amp; Gestão de Dívidas
          </h2>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs font-mono tabular-nums text-slate-400">
            <span>Limite: {formatCurrencyBRL(creditProfile.limiteTotalBRL, true)}</span>
            <span aria-hidden="true">·</span>
            <span>
              Contratos: {creditProfile.contratosAtivos}/{MAX_ACTIVE_BANK_LOANS}
            </span>
            <span aria-hidden="true">·</span>
            <span
              className={
                creditProfile.podeContratarNovoCredito ? 'text-emerald-400' : 'text-rose-400'
              }
            >
              {creditProfile.podeContratarNovoCredito ? 'Crédito aprovado' : 'Crédito bloqueado'}
            </span>
          </div>
        </div>

        <div className="p-5 space-y-6">
          {/* Credit Limit Bar */}
          <div className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs tabular-nums">
              <span className="text-slate-300 font-medium">
                Limite de Crédito Utilizado ({creditProfile.percentualUtilizado}%)
              </span>
              <span className="font-mono text-slate-300">
                Em uso: {formatCurrencyBRL(creditProfile.dividaPrincipalAtivaBRL, true)} · Disponível:{' '}
                <strong className="text-emerald-400">
                  {formatCurrencyBRL(creditProfile.limiteDisponivelBRL, true)}
                </strong>
              </span>
            </div>
            <div className="relative h-2 bg-[#0B0F17] rounded-full overflow-hidden border border-slate-800">
              <div
                className={`h-full rounded-full transition-all ${
                  creditProfile.percentualUtilizado >= 90
                    ? 'bg-rose-500'
                    : creditProfile.percentualUtilizado > 65
                      ? 'bg-amber-400'
                      : 'bg-emerald-500'
                }`}
                style={{ width: `${Math.min(100, creditProfile.percentualUtilizado)}%` }}
              />
            </div>
            {creditProfile.motivoBloqueioCredito && (
              <p className="text-xs text-rose-300">{creditProfile.motivoBloqueioCredito}</p>
            )}
          </div>

          {/* Overdue Debts Settlement Block */}
          {overdueItems.length > 0 && (
            <div className="pt-4 border-t border-slate-800/80 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-sm font-semibold text-rose-200">
                    Pendências em Atraso ({overdueItems.length}) — Causa do Transfer Ban
                  </h3>
                  <p className="text-xs text-slate-400 mt-0.5">
                    Parcelas vencidas sofrem mora mensal de 2% e mantêm o Transfer Ban ativo até quitação.
                  </p>
                </div>
                {onSettleOverdueDebts && (
                  <button
                    type="button"
                    disabled={!canSettleAllOverdue}
                    onClick={() => onSettleOverdueDebts()}
                    className="px-3.5 py-2 rounded-lg bg-emerald-500 hover:bg-emerald-400 disabled:opacity-40 disabled:cursor-not-allowed text-slate-950 font-semibold text-xs whitespace-nowrap transition-colors cursor-pointer"
                  >
                    Quitar Tudo ({formatCurrencyBRL(creditProfile.dividaTotalAtrasadaBRL, true)})
                  </button>
                )}
              </div>

              <div className="overflow-hidden border border-rose-500/30 rounded-xl bg-[#0B0F17]">
                <table className="w-full table-fixed text-left border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-slate-800/80 text-slate-400">
                      <th className="py-2.5 pl-3 sm:pl-4 pr-1.5 font-medium">Credor</th>
                      <th className="hidden sm:table-cell w-40 py-2.5 px-1.5 font-medium">Origem</th>
                      <th className="w-16 sm:w-20 py-2.5 px-1.5 font-medium text-right">Atraso</th>
                      <th className="w-20 sm:w-24 py-2.5 px-1.5 font-medium text-right">Valor</th>
                      <th className="w-[68px] sm:w-20 py-2.5 pl-1 pr-3 sm:pr-4 font-medium text-right">Ação</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/60">
                    {overdueItems.map((item) => {
                      const canAffordItem = userClub.orcamentoAtual >= item.valorBRL;
                      return (
                        <tr key={`${item.kind}-${item.id}`} className="hover:bg-slate-800/25">
                          <td className="py-2.5 pl-3 sm:pl-4 pr-1.5 min-w-0">
                            <div className="font-semibold text-slate-100 truncate">{item.credor}</div>
                            <div className="sm:hidden text-[10px] text-slate-400 truncate">{item.detalhe}</div>
                          </td>
                          <td className="hidden sm:table-cell py-2.5 px-1.5 text-slate-300 truncate">{item.detalhe}</td>
                          <td className="py-2.5 px-1.5 text-right font-mono text-rose-300 tabular-nums whitespace-nowrap">
                            {item.meses}m
                          </td>
                          <td className="py-2.5 px-1.5 text-right font-mono font-bold text-rose-400 tabular-nums whitespace-nowrap">
                            {formatCurrencyBRL(item.valorBRL, true)}
                          </td>
                          <td className="py-2.5 pl-1 pr-3 sm:pr-4 text-right whitespace-nowrap">
                            {onSettleOverdueDebts && (
                              <button
                                type="button"
                                disabled={!canAffordItem}
                                onClick={() =>
                                  onSettleOverdueDebts({ kind: item.kind, id: item.id })
                                }
                                title={
                                  canAffordItem
                                    ? 'Quitar esta pendência agora'
                                    : 'Saldo insuficiente — contrate uma linha de crédito ou venda um atleta'
                                }
                                className="px-2.5 py-1.5 rounded-md bg-emerald-500/15 hover:bg-emerald-500/25 disabled:opacity-40 disabled:cursor-not-allowed border border-emerald-500/35 text-emerald-300 font-semibold text-xs whitespace-nowrap transition-colors cursor-pointer"
                              >
                                Quitar
                              </button>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* 3 Structured Credit Lines */}
          <div className="pt-4 border-t border-slate-800/80 space-y-3">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h3 className="text-sm font-semibold text-slate-100">
                Linhas de Crédito Disponíveis (3 Modalidades)
              </h3>
              <span className="text-xs text-slate-400">
                Parcelas fixas (Tabela Price) · Quitação antecipada isenta de juros futuros
              </span>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-3 gap-3.5">
              {loanLineOffers.map((offer) => (
                <div
                  key={offer.linha}
                  className="bg-[#0B0F17] border border-slate-800 rounded-xl p-4 flex flex-col justify-between gap-4"
                >
                  <div className="space-y-2.5">
                    <div className="text-xs text-slate-400 font-mono tabular-nums">
                      <span>{offer.prazoMeses} meses</span>
                      <span className="mx-1.5 text-slate-600" aria-hidden="true">
                        ·
                      </span>
                      <span className="text-amber-300">
                        {(offer.taxaJurosMensal * 100).toFixed(2).replace('.', ',')}% a.m.
                      </span>
                    </div>

                    <div>
                      <h4 className="text-sm font-bold text-slate-100">{offer.titulo}</h4>
                      <div className="text-xs text-slate-400 mt-0.5">{offer.bancoNome}</div>
                      <p className="text-[11px] text-slate-500 mt-1 leading-relaxed">
                        {offer.subtitulo}
                      </p>
                    </div>

                    <div className="grid grid-cols-2 gap-2.5 pt-2.5 border-t border-slate-800/80 text-xs font-mono tabular-nums">
                      <div>
                        <div className="text-[11px] font-sans text-slate-500">Valor Liberado</div>
                        <div className="text-emerald-400 font-bold mt-0.5">
                          {formatCurrencyBRL(offer.valorBRL, true)}
                        </div>
                      </div>
                      <div>
                        <div className="text-[11px] font-sans text-slate-500">Parcela / Mês</div>
                        <div className="text-slate-100 font-semibold mt-0.5">
                          {formatCurrencyBRL(offer.parcelaMensalBRL, true)}
                        </div>
                      </div>
                      <div>
                        <div className="text-[11px] font-sans text-slate-500">Total a Pagar</div>
                        <div className="text-slate-300 mt-0.5">
                          {formatCurrencyBRL(offer.totalPagarBRL, true)}
                        </div>
                      </div>
                      <div>
                        <div className="text-[11px] font-sans text-slate-500">Juros Totais</div>
                        <div className="text-amber-300/90 mt-0.5">
                          {formatCurrencyBRL(offer.totalJurosBRL, true)}
                        </div>
                      </div>
                    </div>
                  </div>

                  <button
                    type="button"
                    disabled={!offer.disponivel || !onContractBankLoan}
                    onClick={() => setConfirmLoanOffer(offer)}
                    title={offer.motivoIndisponivel}
                    className="w-full py-2 px-4 rounded-lg bg-emerald-500 hover:bg-emerald-400 disabled:bg-slate-800 disabled:text-slate-500 disabled:cursor-not-allowed text-slate-950 font-semibold text-xs whitespace-nowrap transition-colors cursor-pointer"
                  >
                    {offer.disponivel ? 'Contratar Crédito' : 'Indisponível'}
                  </button>
                </div>
              ))}
            </div>
          </div>

          {/* Active Bank Loans Table */}
          <div className="pt-4 border-t border-slate-800/80 space-y-3">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h3 className="text-sm font-semibold text-slate-100">
                Empréstimos Bancários Ativos ({activeBankLoans.length})
              </h3>
              {creditProfile.parcelaMensalBancosBRL > 0 && (
                <span className="text-xs font-mono tabular-nums text-rose-300">
                  Serviço mensal: -{formatCurrencyBRL(creditProfile.parcelaMensalBancosBRL, true)}/mês
                </span>
              )}
            </div>

            {activeBankLoans.length === 0 ? (
              <p className="text-xs text-slate-400 py-2">
                Nenhum empréstimo bancário ativo no momento — o clube está livre de dívidas com bancos.
              </p>
            ) : (
              <div className="overflow-hidden border border-slate-800 rounded-xl bg-[#0B0F17]">
                <table className="w-full table-fixed text-left border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-slate-800/80 text-slate-400">
                      <th className="py-2.5 pl-3 sm:pl-4 pr-1.5 font-medium">Linha / Banco</th>
                      <th className="w-[74px] sm:w-24 py-2.5 px-1.5 font-medium text-right">Saldo</th>
                      <th className="hidden sm:table-cell w-24 py-2.5 px-1.5 font-medium text-right">Parcela/mês</th>
                      <th className="hidden md:table-cell w-16 py-2.5 px-1.5 font-medium text-right">Parc.</th>
                      <th className="hidden lg:table-cell w-28 py-2.5 px-1.5 font-medium">Situação</th>
                      <th className="w-[72px] sm:w-36 py-2.5 pl-1 pr-3 sm:pr-4 font-medium text-right">Quitação</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/60">
                    {activeBankLoans.map((loan) => {
                      const preview = computeEarlyLoanPayoff(loan);
                      const canPayOff = userClub.orcamentoAtual >= preview.totalQuitarBRL;
                      return (
                        <tr key={loan.id} className="hover:bg-slate-800/25">
                          <td className="py-2.5 pl-3 sm:pl-4 pr-1.5 min-w-0">
                            <div className="font-semibold text-slate-100 truncate">{loan.linhaLabel}</div>
                            <div className="text-[10px] sm:text-[11px] text-slate-500 truncate">
                              {loan.bancoNome} · {(loan.taxaJurosMensal * 100).toFixed(2).replace('.', ',')}% a.m.
                            </div>
                            <div className="lg:hidden text-[10px] font-mono tabular-nums mt-0.5 truncate">
                              <span className="sm:hidden text-rose-300">-{formatCurrencyBRL(loan.parcelaMensalBRL, true)}/mês · </span>
                              <span className="md:hidden text-slate-400">{loan.parcelasPagas}/{loan.totalParcelas} · </span>
                              {loan.valorAtrasadoBRL > 0 ? (
                                <span className="text-rose-400 font-semibold">
                                  Atraso ({formatCurrencyBRL(loan.valorAtrasadoBRL, true)})
                                </span>
                              ) : (
                                <span className="text-emerald-400">Em dia</span>
                              )}
                            </div>
                          </td>
                          <td className="py-2.5 px-1.5 text-right font-mono font-semibold text-slate-200 tabular-nums whitespace-nowrap">
                            {formatCurrencyBRL(loan.saldoPrincipalBRL, true)}
                          </td>
                          <td className="hidden sm:table-cell py-2.5 px-1.5 text-right font-mono text-rose-300 tabular-nums whitespace-nowrap">
                            -{formatCurrencyBRL(loan.parcelaMensalBRL, true)}
                          </td>
                          <td className="hidden md:table-cell py-2.5 px-1.5 text-right font-mono text-slate-300 tabular-nums whitespace-nowrap">
                            {loan.parcelasPagas}/{loan.totalParcelas}
                          </td>
                          <td className="hidden lg:table-cell py-2.5 px-1.5 truncate">
                            {loan.valorAtrasadoBRL > 0 ? (
                              <span className="text-rose-400 font-semibold font-mono tabular-nums">
                                Atraso ({formatCurrencyBRL(loan.valorAtrasadoBRL, true)})
                              </span>
                            ) : (
                              <span className="text-emerald-400 font-medium">Em dia</span>
                            )}
                          </td>
                          <td className="py-2.5 pl-1 pr-3 sm:pr-4 text-right whitespace-nowrap">
                            {onPayOffBankLoan && (
                              <button
                                type="button"
                                disabled={!canPayOff}
                                onClick={() => setConfirmPayoffLoan(loan)}
                                title={
                                  canPayOff
                                    ? `Quitar por ${formatCurrencyBRL(preview.totalQuitarBRL, true)}`
                                    : `Saldo insuficiente (necessário ${formatCurrencyBRL(preview.totalQuitarBRL, true)})`
                                }
                                className="px-2.5 py-1.5 rounded-md bg-slate-800 hover:bg-slate-700 disabled:opacity-40 disabled:cursor-not-allowed border border-slate-700 text-slate-100 font-semibold text-xs whitespace-nowrap transition-colors cursor-pointer"
                              >
                                <span className="sm:hidden">Quitar</span>
                                <span className="hidden sm:inline">Quitar Antecipado</span>
                              </button>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {/* Upcoming Transfer Installments (CNRD visibility) */}
          {transferInstallments.length > 0 && (
            <div className="pt-4 border-t border-slate-800/80 space-y-2.5">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <h3 className="text-sm font-semibold text-slate-100">
                  Parcelas de Compras em Aberto ({transferInstallments.length})
                </h3>
                <span className="text-xs text-slate-400">
                  Falta de caixa no fechamento mensal gera calote CNRD e Transfer Ban
                </span>
              </div>
              <div className="overflow-hidden border border-slate-800 rounded-xl bg-[#0B0F17]">
                <table className="w-full table-fixed text-left border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-slate-800/80 text-slate-400">
                      <th className="py-2.5 pl-3 sm:pl-4 pr-1.5 font-medium">Atleta / Credor</th>
                      <th className="w-20 sm:w-24 py-2.5 px-1.5 font-medium text-right">Parcela</th>
                      <th className="hidden sm:table-cell w-16 py-2.5 px-1.5 font-medium text-right">Rest.</th>
                      <th className="w-20 sm:w-24 py-2.5 pl-1.5 pr-3 sm:pr-4 font-medium text-right">Saldo</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/60">
                    {transferInstallments.map((ob) => (
                      <tr key={ob.id} className="hover:bg-slate-800/25">
                        <td className="py-2.5 pl-3 sm:pl-4 pr-1.5 min-w-0">
                          <div className="truncate">
                            <span className="font-semibold text-slate-100">{ob.playerNome}</span>
                            <span className="text-slate-500"> · {ob.otherClubNome}</span>
                          </div>
                          <div className="sm:hidden text-[10px] text-slate-500 font-mono">
                            {ob.parcelasRestantes ?? 0}x restantes
                          </div>
                        </td>
                        <td className="py-2.5 px-1.5 text-right font-mono text-rose-300 tabular-nums whitespace-nowrap">
                          -{formatCurrencyBRL(ob.parcelaMensalBRL ?? 0, true)}
                        </td>
                        <td className="hidden sm:table-cell py-2.5 px-1.5 text-right font-mono text-slate-300 tabular-nums whitespace-nowrap">
                          {ob.parcelasRestantes ?? 0}x
                        </td>
                        <td className="py-2.5 pl-1.5 pr-3 sm:pr-4 text-right font-mono font-semibold text-slate-200 tabular-nums whitespace-nowrap">
                          {formatCurrencyBRL(ob.valorRestanteBRL, true)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      </section>

      {/* Master Sponsorship Management */}
      <section className="bg-[#121824] border border-slate-800/90 rounded-2xl overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-800/80 flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-sm font-semibold text-slate-100">Patrocínio Master</h2>
          <div className="flex items-center gap-2">
            <span className="text-xs text-slate-500 font-mono tabular-nums hidden sm:inline">
              Reputação do Clube: {userClub.reputacao}/100
            </span>
            <button
              type="button"
              onClick={() => onScoutSponsorOffers?.()}
              className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-xs font-semibold text-slate-200 transition-colors cursor-pointer"
            >
              Buscar Propostas
            </button>
          </div>
        </div>

        <div className="p-5 space-y-5">
          {/* Active Sponsor Contract Card */}
          {activeSponsor ? (
            <div className="bg-[#0B0F17] border border-slate-800 rounded-xl p-4 sm:p-5 space-y-4">
              <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
                <div className="flex items-center gap-3.5 min-w-0">
                  <span
                    className="w-12 h-12 rounded-lg flex items-center justify-center font-mono text-base font-bold text-slate-950 shrink-0"
                    style={{ backgroundColor: activeSponsor.corMarca }}
                  >
                    {activeSponsor.sigla}
                  </span>
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      <span className="text-slate-400">{activeSponsor.setorLabel}</span>
                      <span className="text-slate-600">·</span>
                      <span
                        className={
                          sponsorExpired
                            ? 'text-rose-400 font-semibold'
                            : canRenew
                              ? 'text-amber-300 font-semibold'
                              : 'text-emerald-400 font-medium'
                        }
                      >
                        {sponsorExpired
                          ? `Contrato encerrado em ${activeSponsor.anoFim}`
                          : `Vigente ${activeSponsor.anoInicio}–${activeSponsor.anoFim}`}
                      </span>
                    </div>
                    <h3 className="text-lg font-bold text-slate-100 truncate">
                      {activeSponsor.empresa}
                    </h3>
                    <p className="text-xs text-slate-400 mt-0.5 line-clamp-2">
                      {activeSponsor.descricao}
                    </p>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  {canRenew && renewalPreview && (
                    <button
                      type="button"
                      onClick={() => setConfirmRenewalOpen(true)}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold text-xs transition-colors cursor-pointer"
                    >
                      <RefreshCw className="w-3.5 h-3.5" />
                      Renovar ({formatCurrencyBRL(renewalPreview.valorAnualBRL, true)}/ano)
                    </button>
                  )}
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 pt-3 border-t border-slate-800/80 text-xs tabular-nums">
                <div>
                  <div className="text-[11px] text-slate-500">Valor Anual</div>
                  <div className="font-mono font-bold text-emerald-400 mt-0.5">
                    {formatCurrencyBRL(activeSponsor.valorAnualBRL, true)}
                  </div>
                </div>
                <div>
                  <div className="text-[11px] text-slate-500">Parcela Mensal</div>
                  <div className="font-mono font-semibold text-slate-200 mt-0.5">
                    {formatCurrencyBRL(activeSponsor.valorMensalBRL, true)}
                  </div>
                </div>
                <div>
                  <div className="text-[11px] text-slate-500">Bônus por Título</div>
                  <div className="font-mono font-semibold text-sky-400 mt-0.5">
                    {formatCurrencyBRL(activeSponsor.bonusTituloBRL, true)}
                  </div>
                </div>
                <div>
                  <div className="text-[11px] text-slate-500">Total Recebido</div>
                  <div className="font-mono font-semibold text-slate-200 mt-0.5">
                    {formatCurrencyBRL(activeSponsor.totalRecebidoBRL, true)}
                  </div>
                </div>
                <div>
                  <div className="text-[11px] text-slate-500">Multa Rescisória Atual</div>
                  <div className="font-mono font-semibold text-amber-300 mt-0.5">
                    {currentBreakFee > 0 ? formatCurrencyBRL(currentBreakFee, true) : 'Isento'}
                  </div>
                </div>
              </div>
            </div>
          ) : (
            <div className="bg-[#0B0F17] border border-amber-500/30 rounded-xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div>
                <div className="text-sm font-semibold text-slate-100">
                  Nenhum Patrocinador Master ativo no momento
                </div>
                <p className="text-xs text-slate-400 mt-1">
                  Busque propostas de empresas de tecnologia, IA, casas de apostas e multinacionais com valores proporcionais à reputação, divisão e desempenho do clube.
                </p>
              </div>
              <button
                type="button"
                onClick={() => onScoutSponsorOffers?.()}
                className="px-4 py-2 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold text-xs whitespace-nowrap shrink-0 cursor-pointer"
              >
                Buscar Patrocinadores
              </button>
            </div>
          )}

          {/* Competing Market Sponsor Offers */}
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-300">
                Propostas Disponíveis no Mercado ({sponsorOffers.length})
              </h3>
              <span className="text-xs text-slate-400">
                Novas marcas chegam ao longo da temporada conforme o desempenho do clube
              </span>
            </div>

            {sponsorOffers.length === 0 ? (
              <div className="bg-[#0B0F17] border border-slate-800/80 rounded-xl">
                <EmptyStateCard
                  compact
                  icon={Briefcase}
                  title="Nenhuma proposta de patrocínio na mesa hoje"
                  description={`Consulte empresas interessadas em estampar a marca na camisa do ${userClub.nome}.`}
                  actions={
                    onScoutSponsorOffers
                      ? [
                          {
                            label: 'Buscar Propostas no Mercado',
                            onClick: onScoutSponsorOffers,
                            variant: 'primary',
                          },
                        ]
                      : undefined
                  }
                />
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
                {sponsorOffers.map((offer) => {
                  const diffAnnual =
                    activeSponsor && !sponsorExpired
                      ? offer.valorAnualBRL - activeSponsor.valorAnualBRL
                      : null;
                  const isBetter = diffAnnual !== null && diffAnnual > 0;
                  return (
                    <div
                      key={offer.id}
                      className={`bg-[#0B0F17] border rounded-xl p-4 flex flex-col justify-between gap-3 ${
                        isBetter ? 'border-emerald-500/45' : 'border-slate-800'
                      }`}
                    >
                      <div className="space-y-2.5">
                        <div className="flex items-start justify-between gap-3">
                          <div className="flex items-center gap-2.5 min-w-0">
                            <span
                              className="w-9 h-9 rounded-lg flex items-center justify-center font-mono text-xs font-bold text-slate-950 shrink-0"
                              style={{ backgroundColor: offer.corMarca }}
                            >
                              {offer.sigla}
                            </span>
                            <div className="min-w-0">
                              <div className="text-sm font-bold text-slate-100 truncate">
                                {offer.empresa}
                              </div>
                              <div className="text-[11px] text-slate-400">
                                {offer.setorLabel} · {offer.duracaoAnos}{' '}
                                {offer.duracaoAnos === 1 ? 'ano' : 'anos'}
                              </div>
                            </div>
                          </div>
                          <div className="text-right shrink-0">
                            <div className="font-mono text-sm font-bold text-emerald-400 tabular-nums">
                              {formatCurrencyBRL(offer.valorAnualBRL, true)}/ano
                            </div>
                            {diffAnnual !== null && (
                              <div
                                className={`font-mono text-[10px] font-semibold tabular-nums ${
                                  diffAnnual > 0
                                    ? 'text-emerald-300'
                                    : diffAnnual < 0
                                      ? 'text-slate-500'
                                      : 'text-slate-400'
                                }`}
                              >
                                {diffAnnual > 0 ? '+' : ''}
                                {formatCurrencyBRL(diffAnnual, true)}/ano vs atual
                              </div>
                            )}
                          </div>
                        </div>

                        <p className="text-xs text-slate-400 leading-relaxed">{offer.descricao}</p>

                        <div className="grid grid-cols-3 gap-2 pt-2 border-t border-slate-800/70 text-[11px] font-mono tabular-nums">
                          <div>
                            <div className="text-[10px] text-slate-500 font-sans">Luvas</div>
                            <div className="text-slate-200">
                              {formatCurrencyBRL(offer.luvasAssinaturaBRL, true)}
                            </div>
                          </div>
                          <div>
                            <div className="text-[10px] text-slate-500 font-sans">Bônus Título</div>
                            <div className="text-sky-300">
                              {formatCurrencyBRL(offer.bonusTituloBRL, true)}
                            </div>
                          </div>
                          <div>
                            <div className="text-[10px] text-slate-500 font-sans">Parcela/mês</div>
                            <div className="text-slate-200">
                              {formatCurrencyBRL(offer.valorMensalBRL, true)}
                            </div>
                          </div>
                        </div>
                      </div>

                      <div className="flex items-center justify-between gap-2 pt-2 border-t border-slate-800/70">
                        <span className="text-[10px] text-slate-500 font-mono">
                          {offer.expiraEm ? `Válida até ${formatDateBR(offer.expiraEm)}` : 'Oferta ativa'}
                        </span>
                        <button
                          type="button"
                          onClick={() => setConfirmOffer(offer)}
                          className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                            currentBreakFee > 0
                              ? 'bg-amber-500/20 hover:bg-amber-500/30 border border-amber-500/40 text-amber-200'
                              : 'bg-emerald-500 hover:bg-emerald-400 text-slate-950'
                          }`}
                        >
                          {currentBreakFee > 0 ? (
                            'Quebrar Contrato e Assinar'
                          ) : (
                            <>
                              <Check className="w-3.5 h-3.5" />
                              Assinar Patrocínio
                            </>
                          )}
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </section>

      {/* Breakdown & Top Earners */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <section className="lg:col-span-6 bg-[#121824] border border-slate-800 rounded-xl p-5 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-sm font-semibold text-slate-100">Despesas Mensais Fixas</h2>
            <span className="font-mono text-xs text-rose-300 font-semibold tabular-nums">
              -{formatCurrencyBRL(totalFixedMonthlyOutflow)}/mês
            </span>
          </div>

          <div className="space-y-4 pt-1">
            {payrollByPosition.map((item) => (
              <div key={item.pos} className="space-y-1.5">
                <div className="flex items-center justify-between text-xs">
                  <div className="flex items-center gap-2">
                    <span className={`font-mono font-bold ${getPositionTextColor(item.pos)}`}>
                      {item.pos}
                    </span>
                    <span className="text-slate-300">{getPositionFullName(item.pos)}</span>
                    <span className="text-slate-500">({item.count})</span>
                  </div>
                  <div className="font-mono text-slate-200 tabular-nums">
                    {formatCurrencyBRL(item.total, true)}{' '}
                    <span className="text-slate-500">({item.pct}%)</span>
                  </div>
                </div>
                <div className="h-2 bg-[#0B0F17] rounded-full overflow-hidden border border-slate-800/80">
                  <div
                    className="h-full bg-emerald-500/80 rounded-full"
                    style={{ width: `${item.pct}%` }}
                  />
                </div>
              </div>
            ))}
          </div>

          <div className="pt-3 border-t border-slate-800/80 space-y-2 text-xs tabular-nums">
            <div className="flex items-center justify-between text-slate-300">
              <span>Comissão técnica &amp; staff</span>
              <span className="font-mono font-semibold text-slate-200">
                {formatCurrencyBRL(summary.comissaoTecnica, true)}/mês
              </span>
            </div>
            <div className="flex items-center justify-between text-slate-300">
              <span>Estádio, CT e estrutura operacional</span>
              <span className="font-mono font-semibold text-slate-200">
                {formatCurrencyBRL(monthlyOps.totalMensal, true)}/mês
              </span>
            </div>
            <div className="flex items-center justify-between text-slate-400 text-[11px] pt-1 border-t border-slate-800/60">
              <span>Projeção anual (folha + operacional)</span>
              <span className="font-mono font-semibold text-rose-300">
                -{formatCurrencyBRL(totalFixedMonthlyOutflow * 12, true)}/ano
              </span>
            </div>
          </div>
        </section>

        <section className="lg:col-span-6 bg-[#121824] border border-slate-800 rounded-xl overflow-hidden">
          <div className="px-5 py-3.5 border-b border-slate-800/80 flex items-center justify-between">
            <h2 className="text-sm font-semibold text-slate-100">Maiores Salários do Clube</h2>
            <span className="text-xs text-slate-500">Top 6 mensal</span>
          </div>

          <table className="w-full table-fixed text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-slate-800/80 text-slate-400">
                <th className="py-2.5 pl-3.5 sm:pl-5 pr-1.5 font-medium">Jogador</th>
                <th className="w-10 sm:w-12 py-2.5 px-1 font-medium text-center">Pos</th>
                <th className="hidden sm:table-cell w-16 py-2.5 px-1.5 font-medium text-right">Contrato</th>
                <th className="w-[88px] sm:w-28 py-2.5 pl-1.5 pr-3.5 sm:pr-5 font-medium text-right">Salário/mês</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/60">
              {topEarners.map((p) => (
                <tr key={p.id} className="hover:bg-slate-800/30">
                  <td className="py-2.5 pl-3.5 sm:pl-5 pr-1.5 font-medium text-slate-100 min-w-0">
                    <div className="truncate">{p.nome}</div>
                    <div className="text-[10px] font-mono text-slate-500 truncate">
                      OVR {p.overall} · {p.idade}a
                      <span className="sm:hidden"> · {p.contratoAteAno}</span>
                      <span className="hidden sm:inline"> · Teto {formatCurrencyBRL(getPositionSalaryCapBRL(p.posicao), true)}</span>
                    </div>
                  </td>
                  <td className={`py-2.5 px-1 text-center font-mono font-bold ${getPositionTextColor(p.posicao)}`}>
                    {p.posicao}
                  </td>
                  <td className="hidden sm:table-cell py-2.5 px-1.5 text-right font-mono text-slate-400 tabular-nums">
                    {p.contratoAteAno}
                  </td>
                  <td className="py-2.5 pl-1.5 pr-3.5 sm:pr-5 text-right font-mono font-semibold text-slate-200 tabular-nums whitespace-nowrap">
                    {formatCurrencyBRL(p.salarioMensal, true)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      </div>

      {/* Financial Ledger */}
      <section className="bg-[#121824] border border-slate-800 rounded-xl overflow-hidden">
        <div className="px-4 sm:px-5 py-3.5 border-b border-slate-800/80 flex items-center justify-between">
          <h2 className="text-sm font-semibold text-slate-100">Extrato de Movimentações</h2>
          <span className="text-xs text-slate-400 tabular-nums">
            {career.financasHistorico.length} registro(s)
          </span>
        </div>

        <table className="w-full table-fixed text-left border-collapse text-xs sm:text-sm">
          <thead>
            <tr className="border-b border-slate-800/80 text-xs text-slate-300">
              <th className="w-[78px] sm:w-[96px] py-3 pl-3.5 sm:pl-5 pr-1.5 font-medium">Data</th>
              <th className="hidden sm:table-cell w-28 md:w-36 py-3 px-1.5 font-medium">Categoria</th>
              <th className="py-3 px-1.5 font-medium">Descrição</th>
              <th className="w-[88px] sm:w-[116px] py-3 pl-1.5 pr-3.5 sm:pr-5 font-medium text-right">Valor</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-800/60">
            {career.financasHistorico.length === 0 ? (
              <tr>
                <td colSpan={4}>
                  <EmptyStateCard
                    compact
                    icon={TrendingUp}
                    title="Nenhuma movimentação financeira ainda"
                    description="Bilheteria de jogos em casa, parcelas de patrocínio, transferências e folha salarial mensal serão registradas automaticamente aqui."
                  />
                </td>
              </tr>
            ) : (
              [...career.financasHistorico].reverse().map((tx) => (
                <tr key={tx.id} className="hover:bg-slate-800/30">
                  <td className="py-2.5 pl-3.5 sm:pl-5 pr-1.5 font-mono text-[11px] sm:text-xs text-slate-400 tabular-nums whitespace-nowrap">
                    {formatDateBR(tx.data)}
                  </td>
                  <td className="hidden sm:table-cell py-2.5 px-1.5 font-mono text-xs text-slate-400 truncate">
                    {getFinancialCategoryLabel(tx.categoria)}
                  </td>
                  <td className="py-2.5 px-1.5 text-slate-200 min-w-0">
                    <div className="sm:hidden text-[10px] font-mono text-slate-400 truncate">
                      {getFinancialCategoryLabel(tx.categoria)}
                    </div>
                    <div className="truncate sm:whitespace-normal">{tx.descricao}</div>
                  </td>
                  <td
                    className={`py-2.5 pl-1.5 pr-3.5 sm:pr-5 text-right font-mono font-semibold tabular-nums whitespace-nowrap text-xs sm:text-sm ${
                      tx.valor >= 0 ? 'text-emerald-400' : 'text-rose-400'
                    }`}
                  >
                    {tx.valor >= 0 ? '+' : ''}
                    {formatCurrencyBRL(tx.valor, true)}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </section>

      {/* Confirm Sign / Break Sponsor Modal */}
      {confirmOffer && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-[#121824] border border-slate-700 rounded-xl w-full max-w-md p-6 space-y-4">
            <div className="flex items-start justify-between gap-3">
              <h3 className="text-base font-bold text-slate-100">
                {currentBreakFee > 0 ? 'Quebrar Contrato e Trocar Patrocínio' : 'Confirmar Patrocínio Master'}
              </h3>
              <button
                type="button"
                onClick={() => setConfirmOffer(null)}
                aria-label="Fechar confirmação de patrocínio"
                className="p-1 text-slate-400 hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="bg-[#0B0F17] border border-slate-800 rounded-lg p-3.5 space-y-2 text-xs tabular-nums">
              <div className="flex items-center justify-between">
                <span className="text-slate-400">Novo Patrocinador</span>
                <span className="font-bold text-slate-100">{confirmOffer.empresa}</span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-slate-400">Valor Anual ({confirmOffer.duracaoAnos} ano(s))</span>
                <span className="font-mono font-bold text-emerald-400">
                  {formatCurrencyBRL(confirmOffer.valorAnualBRL, true)}/ano
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-slate-400">Luvas de Assinatura</span>
                <span className="font-mono text-emerald-300">
                  +{formatCurrencyBRL(confirmOffer.luvasAssinaturaBRL, true)}
                </span>
              </div>
              {currentBreakFee > 0 && activeSponsor && (
                <>
                  <div className="flex items-center justify-between pt-2 border-t border-slate-800">
                    <span className="text-amber-300">Multa ({activeSponsor.empresa})</span>
                    <span className="font-mono font-semibold text-rose-400">
                      -{formatCurrencyBRL(currentBreakFee, true)}
                    </span>
                  </div>
                  <div className="flex items-center justify-between font-semibold">
                    <span className="text-slate-300">Impacto Imediato no Caixa</span>
                    <span
                      className={`font-mono ${
                        confirmNetImpact >= 0 ? 'text-emerald-400' : 'text-rose-400'
                      }`}
                    >
                      {confirmNetImpact >= 0 ? '+' : ''}
                      {formatCurrencyBRL(confirmNetImpact, true)}
                    </span>
                  </div>
                </>
              )}
            </div>

            {!canAffordSwitch && (
              <div className="rounded-lg border border-rose-500/40 bg-rose-950/30 p-3 flex items-start gap-2 text-xs text-rose-200">
                <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
                <span>
                  Saldo insuficiente para cobrir a multa rescisória (caixa atual:{' '}
                  {formatCurrencyBRL(userClub.orcamentoAtual, true)}).
                </span>
              </div>
            )}

            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setConfirmOffer(null)}
                className="px-4 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-medium text-slate-200 cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={!canAffordSwitch}
                onClick={() => {
                  const ok = onSignSponsorOffer?.(confirmOffer);
                  if (ok !== false) setConfirmOffer(null);
                }}
                className="px-4 py-2 rounded-lg bg-emerald-500 hover:bg-emerald-400 disabled:opacity-40 text-xs font-semibold text-slate-950 cursor-pointer"
              >
                {currentBreakFee > 0 ? 'Pagar Multa e Assinar' : 'Confirmar Assinatura'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Confirm Renew Active Sponsor Modal */}
      {confirmRenewalOpen && activeSponsor && renewalPreview && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-[#121824] border border-slate-700 rounded-xl w-full max-w-md p-6 space-y-4">
            <div className="flex items-start justify-between gap-3">
              <h3 className="text-base font-bold text-slate-100">
                Renovar Patrocínio — {activeSponsor.empresa}
              </h3>
              <button
                type="button"
                onClick={() => setConfirmRenewalOpen(false)}
                aria-label="Fechar renovação de patrocínio"
                className="p-1 text-slate-400 hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-xs text-slate-300 leading-relaxed">{renewalPreview.descricao}</p>
            <div className="bg-[#0B0F17] border border-slate-800 rounded-lg p-3.5 space-y-2 text-xs tabular-nums">
              <div className="flex items-center justify-between">
                <span className="text-slate-400">Novo Valor Anual</span>
                <span className="font-mono font-bold text-emerald-400">
                  {formatCurrencyBRL(renewalPreview.valorAnualBRL, true)}/ano
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-slate-400">Nova Vigência</span>
                <span className="font-mono text-slate-200">
                  {renewalPreview.duracaoAnos} anos (até {currentYear + renewalPreview.duracaoAnos - 1})
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-slate-400">Luvas de Renovação</span>
                <span className="font-mono text-emerald-300">
                  +{formatCurrencyBRL(renewalPreview.luvasAssinaturaBRL, true)}
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-slate-400">Bônus por Título</span>
                <span className="font-mono text-sky-300">
                  {formatCurrencyBRL(renewalPreview.bonusTituloBRL, true)}
                </span>
              </div>
            </div>
            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setConfirmRenewalOpen(false)}
                className="px-4 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-medium text-slate-200 cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={() => {
                  const ok = onRenewActiveSponsor?.();
                  if (ok !== false) setConfirmRenewalOpen(false);
                }}
                className="px-4 py-2 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-xs font-semibold text-slate-950 cursor-pointer"
              >
                Confirmar Renovação
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Confirm Contract Bank Loan Modal */}
      {confirmLoanOffer && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-[#121824] border border-slate-700 rounded-xl w-full max-w-md p-6 space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div>
                <div className="text-xs text-slate-400">{confirmLoanOffer.bancoNome}</div>
                <h3 className="text-base font-bold text-slate-100 mt-0.5">
                  Confirmar {confirmLoanOffer.titulo}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setConfirmLoanOffer(null)}
                aria-label="Fechar confirmação de empréstimo bancário"
                className="p-1 text-slate-400 hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="bg-[#0B0F17] border border-slate-800 rounded-lg p-3.5 space-y-2 text-xs tabular-nums">
              <div className="flex items-center justify-between">
                <span className="text-slate-400">Valor Creditado Agora</span>
                <span className="font-mono font-bold text-emerald-400">
                  +{formatCurrencyBRL(confirmLoanOffer.valorBRL, true)}
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-slate-400">Novo Saldo em Caixa</span>
                <span
                  className={`font-mono font-semibold ${
                    userClub.orcamentoAtual + confirmLoanOffer.valorBRL >= 0
                      ? 'text-emerald-300'
                      : 'text-rose-300'
                  }`}
                >
                  {formatCurrencyBRL(userClub.orcamentoAtual + confirmLoanOffer.valorBRL, true)}
                </span>
              </div>
              <div className="flex items-center justify-between pt-2 border-t border-slate-800">
                <span className="text-slate-400">Prazo e Taxa</span>
                <span className="font-mono text-slate-200">
                  {confirmLoanOffer.prazoMeses}x · {(confirmLoanOffer.taxaJurosMensal * 100).toFixed(2).replace('.', ',')}% a.m.
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-slate-400">Parcela Mensal Fixa</span>
                <span className="font-mono font-semibold text-rose-300">
                  -{formatCurrencyBRL(confirmLoanOffer.parcelaMensalBRL, true)}/mês
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-slate-400">Total com Juros</span>
                <span className="font-mono text-amber-300">
                  {formatCurrencyBRL(confirmLoanOffer.totalPagarBRL, true)} (juros:{' '}
                  {formatCurrencyBRL(confirmLoanOffer.totalJurosBRL, true)})
                </span>
              </div>
            </div>

            <p className="text-xs text-slate-400 leading-relaxed">
              A 1ª parcela será cobrada no próximo fechamento mensal. Você pode quitar o saldo principal antecipadamente a qualquer momento sem pagar juros futuros.
            </p>

            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setConfirmLoanOffer(null)}
                className="px-4 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-medium text-slate-200 cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={() => {
                  const ok = onContractBankLoan?.(confirmLoanOffer.linha);
                  if (ok !== false) setConfirmLoanOffer(null);
                }}
                className="px-4 py-2 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-xs font-semibold text-slate-950 whitespace-nowrap cursor-pointer"
              >
                Assinar e Receber Crédito
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Confirm Early Loan Payoff Modal */}
      {confirmPayoffLoan && payoffPreview && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-[#121824] border border-slate-700 rounded-xl w-full max-w-md p-6 space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div>
                <div className="text-xs text-slate-400">{confirmPayoffLoan.bancoNome}</div>
                <h3 className="text-base font-bold text-slate-100 mt-0.5">
                  Quitação Antecipada — {confirmPayoffLoan.linhaLabel}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setConfirmPayoffLoan(null)}
                aria-label="Fechar quitação antecipada"
                className="p-1 text-slate-400 hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="bg-[#0B0F17] border border-slate-800 rounded-lg p-3.5 space-y-2 text-xs tabular-nums">
              <div className="flex items-center justify-between">
                <span className="text-slate-400">Saldo Principal Restante</span>
                <span className="font-mono text-slate-200">
                  {formatCurrencyBRL(payoffPreview.principalRestanteBRL, true)}
                </span>
              </div>
              {payoffPreview.valorAtrasadoBRL > 0 && (
                <div className="flex items-center justify-between">
                  <span className="text-rose-300">Parcelas em Atraso</span>
                  <span className="font-mono text-rose-400">
                    {formatCurrencyBRL(payoffPreview.valorAtrasadoBRL, true)}
                  </span>
                </div>
              )}
              <div className="flex items-center justify-between pt-2 border-t border-slate-800 font-semibold">
                <span className="text-slate-200">Total a Debitar Agora</span>
                <span className="font-mono text-rose-300">
                  -{formatCurrencyBRL(payoffPreview.totalQuitarBRL, true)}
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-emerald-300">Economia de Juros Futuros</span>
                <span className="font-mono font-bold text-emerald-400">
                  +{formatCurrencyBRL(payoffPreview.jurosEconomizadosBRL, true)}
                </span>
              </div>
            </div>

            {!canAffordPayoff && (
              <div className="rounded-lg border border-rose-500/40 bg-rose-950/30 p-3 flex items-start gap-2 text-xs text-rose-200">
                <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
                <span>
                  Saldo insuficiente para quitar este contrato (caixa atual:{' '}
                  {formatCurrencyBRL(userClub.orcamentoAtual, true)}).
                </span>
              </div>
            )}

            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setConfirmPayoffLoan(null)}
                className="px-4 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-medium text-slate-200 cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={!canAffordPayoff}
                onClick={() => {
                  const ok = onPayOffBankLoan?.(confirmPayoffLoan.id);
                  if (ok !== false) setConfirmPayoffLoan(null);
                }}
                className="px-4 py-2 rounded-lg bg-emerald-500 hover:bg-emerald-400 disabled:opacity-40 text-xs font-semibold text-slate-950 whitespace-nowrap cursor-pointer"
              >
                Confirmar Quitação
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
