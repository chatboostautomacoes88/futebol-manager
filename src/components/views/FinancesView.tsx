import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Briefcase,
  Check,
  RefreshCw,
  Search,
  Sparkles,
  TrendingUp,
  X,
} from 'lucide-react';
import { CareerSave, Club, Player, PlayerPosition, SponsorOffer } from '../../types';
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
  computeClubMonthlyOperatingCosts,
  computeClubMonthlyRevenueEstimate,
  estimateAverageHomeMatchday,
  evaluatePayrollHealthImpact,
  getFinancialCategoryLabel,
  syncClubFinancialHealth,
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
  onDismissSalaryMigration?: () => void;
}

export function FinancesView({
  career,
  userClub,
  userPlayers,
  onSignSponsorOffer,
  onRenewActiveSponsor,
  onScoutSponsorOffers,
  onDismissSalaryMigration,
}: FinancesViewProps) {
  const [confirmOffer, setConfirmOffer] = useState<SponsorOffer | null>(null);
  const [confirmRenewalOpen, setConfirmRenewalOpen] = useState(false);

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
    () => syncClubFinancialHealth(userClub.orcamentoAtual, career.financasEstado, currentDate),
    [userClub.orcamentoAtual, career.financasEstado, currentDate]
  );
  const salaryMigration = career.financasEstado?.migracaoSalarial;
  const showSalaryMigrationNotice = Boolean(
    salaryMigration &&
      !salaryMigration.dispensado &&
      (salaryMigration.ajustadosUsuario.length > 0 || salaryMigration.totalAjustadosGlobal > 0)
  );
  const totalFixedMonthlyOutflow = summary.folhaMensal + monthlyOps.totalMensal;
  const projectedMonthlyBalance = revenueEstimate.receitaMensalTotal - totalFixedMonthlyOutflow;

  const confirmNetImpact = confirmOffer ? confirmOffer.luvasAssinaturaBRL - currentBreakFee : 0;
  const canAffordSwitch =
    !confirmOffer || userClub.orcamentoAtual + confirmOffer.luvasAssinaturaBRL >= currentBreakFee;

  return (
    <div className="space-y-6">
      {/* Financial Crisis / Board Embargo Banner */}
      {financialHealth.nivelCrise !== 'SAUDAVEL' && (
        <section className="bg-rose-950/35 border border-rose-500/45 rounded-2xl p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start gap-3">
            <AlertTriangle className="w-5 h-5 text-rose-400 shrink-0 mt-0.5" />
            <div className="space-y-1">
              <div className="text-sm font-bold text-rose-200">
                {financialHealth.nivelCrise === 'RISCO_DEMISSAO'
                  ? 'Risco Iminente de Demissão — Insolvência Financeira'
                  : financialHealth.nivelCrise === 'CRITICO'
                    ? 'Crise Financeira — Alerta Crítico da Diretoria'
                    : 'Alerta da Diretoria — Caixa Negativo'}
              </div>
              <p className="text-xs text-rose-200/80 leading-relaxed">
                Novas contratações estão <strong className="text-white">bloqueadas</strong> até o
                saldo voltar ao positivo. Venda jogadores ou reduza a folha salarial para evitar
                demissão.
              </p>
            </div>
          </div>
          <div className="flex sm:flex-col items-center sm:items-end gap-3 sm:gap-1 shrink-0 font-mono text-xs tabular-nums">
            <span className="text-rose-300 font-semibold">
              {financialHealth.mesesCaixaNegativoConsecutivos > 0
                ? `${financialHealth.mesesCaixaNegativoConsecutivos} mês(es) no vermelho`
                : 'Déficit em curso'}
            </span>
            <span className="text-[11px] text-rose-400">
              Risco de demissão: {financialHealth.riscoDemissaoFinanceira}%
            </span>
          </div>
        </section>
      )}

      {/* Salary Scale Migration Notice (Legacy Save Adjustment) */}
      {showSalaryMigrationNotice && salaryMigration && (
        <section className="bg-sky-950/30 border border-sky-500/40 rounded-2xl p-4 sm:p-5 space-y-3">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-start gap-3">
              <Sparkles className="w-5 h-5 text-sky-400 shrink-0 mt-0.5" />
              <div className="space-y-1">
                <div className="text-sm font-bold text-sky-100">
                  Readequação Salarial Aplicada — Novos Tetos por Posição
                </div>
                <p className="text-xs text-sky-200/85 leading-relaxed">
                  Contratos vigentes acima dos tetos oficiais (ATA R$ 2,0M · MEI R$ 1,5M · ZAG/LAT R$ 1,0M · GOL R$ 800 mil) foram readequados automaticamente sem perder histórico do save.
                  {salaryMigration.totalAjustadosGlobal > 0 && (
                    <>
                      {' '}
                      Total ajustado no campeonato: <strong>{salaryMigration.totalAjustadosGlobal} atleta(s)</strong>.
                    </>
                  )}
                </p>
              </div>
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
            Custo Fixo / Mês
          </div>
          <div className="font-mono text-lg sm:text-2xl font-bold text-rose-300 mt-1.5 tabular-nums tracking-tight whitespace-nowrap">
            -{formatCurrencyBRL(totalFixedMonthlyOutflow, true)}
          </div>
          <div className="text-[11px] text-slate-500 mt-1.5 tabular-nums truncate">
            Folha {formatCurrencyBRL(summary.folhaMensal, true)} · Ops {formatCurrencyBRL(monthlyOps.totalMensal, true)}
          </div>
        </div>

        <div className="bg-[#121824] border border-slate-800/90 rounded-2xl p-3.5 sm:p-4 flex flex-col justify-between min-h-[104px] sm:min-h-[112px]">
          <div className="text-[11px] sm:text-xs font-medium text-slate-400 truncate">
            Patrocínio / Ano
          </div>
          <div className="font-mono text-lg sm:text-2xl font-bold text-sky-400 mt-1.5 tabular-nums tracking-tight whitespace-nowrap">
            {activeSponsor && !sponsorExpired
              ? formatCurrencyBRL(activeSponsor.valorAnualBRL, true)
              : 'Sem contrato'}
          </div>
          <div className="text-[11px] text-slate-500 mt-1.5 truncate">
            {activeSponsor && !sponsorExpired
              ? `${activeSponsor.empresa} · ${formatCurrencyBRL(activeSponsor.valorMensalBRL, true)}/mês`
              : 'Assine um patrocinador abaixo'}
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

      {/* Master Sponsorship Management */}
      <section className="bg-[#121824] border border-slate-800/90 rounded-2xl overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-800/80 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Briefcase className="w-4 h-4 text-emerald-400" />
            <h2 className="text-sm font-semibold text-slate-100">Patrocínio Master</h2>
          </div>
          <div className="flex items-center gap-2">
            <span className="text-xs text-slate-500 font-mono tabular-nums hidden sm:inline">
              Reputação do Clube: {userClub.reputacao}/100
            </span>
            <button
              type="button"
              onClick={() => onScoutSponsorOffers?.()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-xs font-semibold text-slate-200 transition-colors cursor-pointer"
            >
              <Search className="w-3.5 h-3.5 text-emerald-400" />
              Buscar Propostas no Mercado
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
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold text-xs whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Sparkles className="w-3.5 h-3.5" />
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
                            <>
                              <TrendingUp className="w-3.5 h-3.5" />
                              Quebrar Contrato e Assinar
                            </>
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

          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-slate-800/80 text-slate-400">
                <th className="py-2.5 pl-5 pr-2 font-medium">Jogador</th>
                <th className="py-2.5 px-2 font-medium">Pos</th>
                <th className="py-2.5 px-2 font-medium text-right">Contrato</th>
                <th className="py-2.5 pl-2 pr-5 font-medium text-right">Salário/mês</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/60">
              {topEarners.map((p) => (
                <tr key={p.id} className="hover:bg-slate-800/30">
                  <td className="py-2.5 pl-5 pr-2 font-medium text-slate-100">
                    <div>{p.nome}</div>
                    <div className="text-[10px] font-mono text-slate-500">
                      OVR {p.overall} · {p.idade}a · Teto {formatCurrencyBRL(getPositionSalaryCapBRL(p.posicao), true)}
                    </div>
                  </td>
                  <td className={`py-2.5 px-2 font-mono font-bold ${getPositionTextColor(p.posicao)}`}>
                    {p.posicao}
                  </td>
                  <td className="py-2.5 px-2 text-right font-mono text-slate-400 tabular-nums">
                    {p.contratoAteAno}
                  </td>
                  <td className="py-2.5 pl-2 pr-5 text-right font-mono font-semibold text-slate-200 tabular-nums">
                    {formatCurrencyBRL(p.salarioMensal)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      </div>

      {/* Financial Ledger */}
      <section className="bg-[#121824] border border-slate-800 rounded-xl overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-800/80 flex items-center justify-between">
          <h2 className="text-sm font-semibold text-slate-100">Extrato de Movimentações</h2>
          <span className="text-xs text-slate-400 tabular-nums">
            {career.financasHistorico.length} registro(s)
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs sm:text-sm">
            <thead>
              <tr className="border-b border-slate-800/80 text-xs text-slate-300">
                <th className="py-3 pl-5 pr-2 font-medium">Data</th>
                <th className="py-3 px-2 font-medium">Categoria</th>
                <th className="py-3 px-2 font-medium">Descrição</th>
                <th className="py-3 pl-2 pr-5 font-medium text-right">Valor</th>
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
                    <td className="py-2.5 pl-5 pr-2 font-mono text-xs text-slate-400 tabular-nums whitespace-nowrap">
                      {formatDateBR(tx.data)}
                    </td>
                    <td className="py-2.5 px-2 font-mono text-xs text-slate-400 whitespace-nowrap">
                      {getFinancialCategoryLabel(tx.categoria)}
                    </td>
                    <td className="py-2.5 px-2 text-slate-200">{tx.descricao}</td>
                    <td
                      className={`py-2.5 pl-2 pr-5 text-right font-mono font-semibold tabular-nums whitespace-nowrap ${
                        tx.valor >= 0 ? 'text-emerald-400' : 'text-rose-400'
                      }`}
                    >
                      {tx.valor >= 0 ? '+' : ''}
                      {formatCurrencyBRL(tx.valor)}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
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
    </div>
  );
}
