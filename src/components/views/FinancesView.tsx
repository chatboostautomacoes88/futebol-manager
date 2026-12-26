import { useMemo } from 'react';
import { CareerSave, Club, Player, PlayerPosition } from '../../types';
import {
  computeClubSquadSummary,
  formatCurrencyBRL,
  formatDateBR,
  formatNumberBR,
  getPositionFullName,
  getPositionTextColor,
} from '../../engine/formatters';

interface FinancesViewProps {
  career: CareerSave;
  userClub: Club;
  userPlayers: Player[];
}

export function FinancesView({ career, userClub, userPlayers }: FinancesViewProps) {
  const summary = useMemo(
    () => computeClubSquadSummary(userClub, userPlayers),
    [userClub, userPlayers]
  );

  const payrollByPosition = useMemo(() => {
    const positions: PlayerPosition[] = ['GOL', 'ZAG', 'LAT', 'MEI', 'ATA'];
    return positions.map((pos) => {
      const group = userPlayers.filter((p) => p.posicao === pos);
      const total = group.reduce((acc, p) => acc + p.salarioMensal, 0);
      const pct = summary.folhaMensal > 0 ? Math.round((total / summary.folhaMensal) * 100) : 0;
      return { pos, count: group.length, total, pct };
    });
  }, [userPlayers, summary.folhaMensal]);

  const topEarners = useMemo(() => {
    return [...userPlayers]
      .sort((a, b) => b.salarioMensal - a.salarioMensal)
      .slice(0, 6);
  }, [userPlayers]);

  // Estimativa realista de renda por jogo em casa baseada em capacidade e reputação
  const estimatedAttendance = Math.round(
    userClub.capacidade * (0.35 + (userClub.reputacao / 100) * 0.45)
  );
  const avgTicketPrice = userClub.divisao === 'A' ? 68 : 42;
  const estimatedMatchdayRevenue = estimatedAttendance * avgTicketPrice;
  const annualPayroll = summary.folhaMensal * 12;

  return (
    <div className="space-y-6">
      {/* KPI Strip */}
      <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-[#121824] border border-slate-800 rounded-xl p-4">
          <div className="text-xs text-slate-400">Saldo em Caixa</div>
          <div className="font-mono text-2xl font-bold text-emerald-400 mt-1 tabular-nums">
            {formatCurrencyBRL(userClub.orcamentoAtual, true)}
          </div>
          <div className="text-xs text-slate-500 mt-1 tabular-nums">
            Inicial: {formatCurrencyBRL(userClub.orcamentoInicial, true)}
          </div>
        </div>

        <div className="bg-[#121824] border border-slate-800 rounded-xl p-4">
          <div className="text-xs text-slate-400">Folha Salarial Mensal</div>
          <div className="font-mono text-2xl font-bold text-slate-100 mt-1 tabular-nums">
            {formatCurrencyBRL(summary.folhaMensal, true)}
          </div>
          <div className="text-xs text-slate-500 mt-1 tabular-nums">
            Projeção anual: {formatCurrencyBRL(annualPayroll, true)}
          </div>
        </div>

        <div className="bg-[#121824] border border-slate-800 rounded-xl p-4">
          <div className="text-xs text-slate-400">Patrimônio do Elenco</div>
          <div className="font-mono text-2xl font-bold text-sky-400 mt-1 tabular-nums">
            {formatCurrencyBRL(summary.valorElenco, true)}
          </div>
          <div className="text-xs text-slate-500 mt-1 tabular-nums">
            {userPlayers.length} contratos ativos
          </div>
        </div>

        <div className="bg-[#121824] border border-slate-800 rounded-xl p-4">
          <div className="text-xs text-slate-400">Bilheteria Estimada / Jogo</div>
          <div className="font-mono text-2xl font-bold text-slate-100 mt-1 tabular-nums">
            {formatCurrencyBRL(estimatedMatchdayRevenue, true)}
          </div>
          <div className="text-xs text-slate-500 mt-1 tabular-nums">
            ~{formatNumberBR(estimatedAttendance)} pagantes (R$ {avgTicketPrice} méd.)
          </div>
        </div>
      </section>

      {/* Breakdown & Top Earners */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <section className="lg:col-span-6 bg-[#121824] border border-slate-800 rounded-xl p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold text-slate-100">Folha Salarial por Setor</h2>
            <span className="font-mono text-xs text-slate-400 tabular-nums">
              {formatCurrencyBRL(summary.folhaMensal)}/mês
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
                  <td className="py-2.5 pl-5 pr-2 font-medium text-slate-100">{p.nome}</td>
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
          <span className="text-xs text-slate-500 tabular-nums">
            {career.financasHistorico.length} registro(s)
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs sm:text-sm">
            <thead>
              <tr className="border-b border-slate-800/80 text-xs text-slate-400">
                <th className="py-3 pl-5 pr-2 font-medium">Data</th>
                <th className="py-3 px-2 font-medium">Categoria</th>
                <th className="py-3 px-2 font-medium">Descrição</th>
                <th className="py-3 pl-2 pr-5 font-medium text-right">Valor</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/60">
              {career.financasHistorico.length === 0 ? (
                <tr>
                  <td colSpan={4} className="py-8 text-center text-slate-400 text-xs">
                    Nenhuma movimentação registrada ainda.
                  </td>
                </tr>
              ) : (
                [...career.financasHistorico].reverse().map((tx) => (
                  <tr key={tx.id} className="hover:bg-slate-800/30">
                    <td className="py-2.5 pl-5 pr-2 font-mono text-xs text-slate-400 tabular-nums whitespace-nowrap">
                      {formatDateBR(tx.data)}
                    </td>
                    <td className="py-2.5 px-2 font-mono text-xs text-slate-400 whitespace-nowrap">
                      {tx.categoria}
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
    </div>
  );
}
