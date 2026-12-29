import {
  ArrowDownCircle,
  ArrowRight,
  ArrowUpCircle,
  Award,
  Sparkles,
  TrendingDown,
  TrendingUp,
  Trophy,
  UserMinus,
  X,
} from 'lucide-react';
import { SeasonSummaryData } from '../../engine/seasonEngine';
import { formatCurrencyBRL } from '../../engine/formatters';
import { ClubBadge } from '../ClubBadge';

interface SeasonSummaryModalProps {
  summary: SeasonSummaryData;
  onConfirmRollover: () => void;
  onClose: () => void;
}

export function SeasonSummaryModal({
  summary,
  onConfirmRollover,
  onClose,
}: SeasonSummaryModalProps) {
  const nextYear = summary.ano + 1;

  return (
    <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-xs flex items-center justify-center p-3 sm:p-5">
      <div className="bg-[#121824] border border-slate-700 rounded-2xl w-full max-w-5xl max-h-[92vh] flex flex-col overflow-hidden shadow-2xl">
        {/* Header */}
        <div className="px-4 sm:px-6 py-3.5 sm:py-4 border-b border-slate-800 bg-[#151D2C] flex items-start sm:items-center justify-between gap-3">
          <div className="flex items-start sm:items-center gap-3 min-w-0 flex-1">
            <div className="w-9 h-9 sm:w-10 sm:h-10 rounded-xl bg-amber-500/15 border border-amber-500/30 flex items-center justify-center shrink-0 mt-0.5 sm:mt-0">
              <Trophy className="w-4 h-4 sm:w-5 sm:h-5 text-amber-400" />
            </div>
            <div className="min-w-0 flex-1">
              <h2 className="text-base sm:text-lg font-bold text-slate-100 leading-snug">
                Resumo da Temporada {summary.ano}
              </h2>
              <p className="text-xs text-slate-400 leading-relaxed mt-0.5">
                38 rodadas concluídas nas Séries A e B · Revise os resultados antes da virada para {nextYear}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar resumo da temporada"
            className="p-2 text-slate-400 hover:text-white rounded-lg hover:bg-slate-800 cursor-pointer shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Scrollable Content */}
        <div className="overflow-y-auto flex-1 p-4 sm:p-6 space-y-5 sm:space-y-6">
          {/* User Club Campaign Summary */}
          <section className="bg-[#0E1522] border border-emerald-500/30 rounded-xl p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="flex items-start sm:items-center gap-3 sm:gap-4 min-w-0">
              <div className="shrink-0 sm:hidden">
                <ClubBadge club={summary.userClub} size="md" />
              </div>
              <div className="shrink-0 hidden sm:block">
                <ClubBadge club={summary.userClub} size="lg" />
              </div>
              <div className="min-w-0 flex-1">
                <div className="text-xs text-emerald-400 font-semibold">
                  Sua Campanha · Série {summary.userDivision}
                </div>
                <h3 className="text-base sm:text-lg font-bold text-slate-100 leading-snug mt-0.5">
                  {summary.userClub.nome} — {summary.userStanding.posicao}º Lugar
                </h3>
                <p className="text-xs text-slate-300 mt-1 leading-relaxed">{summary.userOutcomeLabel}</p>
                <div className="text-xs text-slate-400 font-mono tabular-nums mt-1.5 flex flex-wrap items-center gap-x-1.5 gap-y-0.5">
                  <span>{summary.userStanding.pontos} pts</span>
                  <span aria-hidden="true">·</span>
                  <span>
                    {summary.userStanding.vitorias}V {summary.userStanding.empates}E {summary.userStanding.derrotas}D
                  </span>
                  <span aria-hidden="true">·</span>
                  <span>
                    SG{' '}
                    {summary.userStanding.saldoGols > 0
                      ? `+${summary.userStanding.saldoGols}`
                      : summary.userStanding.saldoGols}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span>{Math.round(summary.userStanding.aproveitamento)}% aprov.</span>
                </div>
              </div>
            </div>
            <div className="sm:text-right shrink-0 border-t sm:border-t-0 pt-3 sm:pt-0 border-slate-800">
              <div className="text-[11px] text-slate-400">Premiação da Temporada</div>
              <div className="font-mono text-xl font-bold text-emerald-400 tabular-nums mt-0.5">
                +{formatCurrencyBRL(summary.prizeMoney, true)}
              </div>
              <div className="text-[11px] text-slate-500">Creditada na virada do ano</div>
            </div>
          </section>

          {/* End-of-Season Board Evaluation & Rewards */}
          {summary.boardEvaluation && (() => {
            const evalData = summary.boardEvaluation;
            const isPositive =
              evalData.veredito === 'SUPEROU_META' || evalData.veredito === 'CUMPRIU_META';
            const gradeColor =
              evalData.nota === 'A+' || evalData.nota === 'A'
                ? 'text-emerald-400 border-emerald-500/40 bg-emerald-500/10'
                : evalData.nota === 'B'
                  ? 'text-sky-400 border-sky-500/40 bg-sky-500/10'
                  : evalData.nota === 'C'
                    ? 'text-amber-400 border-amber-500/40 bg-amber-500/10'
                    : 'text-rose-400 border-rose-500/40 bg-rose-500/10';
            const statusLabels: Record<string, { label: string; cls: string }> = {
              SUPERADO: { label: 'Superado', cls: 'text-emerald-400' },
              CUMPRIDO: { label: 'Cumprido', cls: 'text-emerald-300' },
              NO_CAMINHO: { label: 'Parcial', cls: 'text-sky-400' },
              EM_RISCO: { label: 'Abaixo', cls: 'text-amber-400' },
              FRACASSADO: { label: 'Não cumprido', cls: 'text-rose-400' },
            };

            return (
              <section
                className={`rounded-xl p-4 sm:p-5 border space-y-4 ${
                  isPositive
                    ? 'bg-[#0E1621] border-emerald-500/30'
                    : 'bg-[#121622] border-slate-700'
                }`}
              >
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                  <div className="flex items-start gap-3.5 min-w-0">
                    <div
                      className={`w-12 h-12 rounded-xl border flex flex-col items-center justify-center shrink-0 font-mono font-bold text-lg tabular-nums ${gradeColor}`}
                    >
                      {evalData.nota}
                    </div>
                    <div className="min-w-0">
                      <div className="text-xs font-semibold text-slate-400">
                        Avaliação Final da Diretoria · Confiança {evalData.confiancaFinal}%
                      </div>
                      <h3 className="text-sm sm:text-base font-bold text-slate-100 mt-0.5 leading-snug">
                        {evalData.titulo}
                      </h3>
                      <p className="text-xs text-slate-300 mt-1 leading-relaxed">
                        {evalData.resumo}
                      </p>
                    </div>
                  </div>
                  <div className="flex flex-wrap sm:flex-col items-start sm:items-end gap-x-4 gap-y-1 shrink-0 font-mono text-xs tabular-nums border-t sm:border-t-0 pt-3 sm:pt-0 border-slate-800">
                    {evalData.bonusOrcamentoBRL > 0 ? (
                      <div className="text-emerald-400 font-bold">
                        Bônus Diretoria: +{formatCurrencyBRL(evalData.bonusOrcamentoBRL, true)}
                      </div>
                    ) : (
                      <div className="text-slate-500">Sem bônus extra de meta</div>
                    )}
                    <div
                      className={
                        evalData.deltaReputacaoTecnico >= 0 ? 'text-sky-400' : 'text-rose-400'
                      }
                    >
                      Reputação Técnico:{' '}
                      {evalData.deltaReputacaoTecnico >= 0
                        ? `+${evalData.deltaReputacaoTecnico}`
                        : evalData.deltaReputacaoTecnico}
                    </div>
                    {evalData.deltaReputacaoClube !== 0 && (
                      <div
                        className={
                          evalData.deltaReputacaoClube > 0 ? 'text-emerald-300' : 'text-rose-300'
                        }
                      >
                        Reputação Clube:{' '}
                        {evalData.deltaReputacaoClube > 0
                          ? `+${evalData.deltaReputacaoClube}`
                          : evalData.deltaReputacaoClube}
                      </div>
                    )}
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-3 border-t border-slate-800/80 text-xs">
                  {evalData.objetivosResumo.map((item) => {
                    const st = statusLabels[item.status] ?? {
                      label: item.status,
                      cls: 'text-slate-300',
                    };
                    return (
                      <div
                        key={`${item.categoria}-${item.titulo}`}
                        className="flex items-start justify-between gap-2 bg-[#0B101A] border border-slate-800/80 rounded-lg px-3 py-2"
                      >
                        <div className="min-w-0">
                          <div className="font-medium text-slate-200 truncate">{item.titulo}</div>
                          <div className="text-[11px] text-slate-400 truncate mt-0.5">
                            {item.progressoTexto}
                          </div>
                        </div>
                        <span className={`font-semibold shrink-0 ${st.cls}`}>{st.label}</span>
                      </div>
                    );
                  })}
                </div>
              </section>
            );
          })()}

          {/* Champions & Top Scorers */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {/* Série A */}
            <section className="bg-[#0E131E] border border-slate-800 rounded-xl p-4 sm:p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-semibold text-amber-400 uppercase tracking-wider inline-flex items-center gap-1.5">
                  <Trophy className="w-3.5 h-3.5" />
                  Campeão Série A
                </span>
                <span className="font-mono text-xs text-slate-400 tabular-nums">
                  {summary.campeaoSerieA.row.pontos} pts
                </span>
              </div>
              <div className="flex items-center gap-3">
                <ClubBadge club={summary.campeaoSerieA.club} size="md" />
                <div className="min-w-0 flex-1">
                  <div className="text-base font-bold text-slate-100 leading-snug">
                    {summary.campeaoSerieA.club.nome}
                  </div>
                  <div className="text-xs text-slate-400 font-mono tabular-nums mt-0.5">
                    {summary.campeaoSerieA.row.vitorias}V {summary.campeaoSerieA.row.empates}E{' '}
                    {summary.campeaoSerieA.row.derrotas}D · SG{' '}
                    {summary.campeaoSerieA.row.saldoGols >= 0
                      ? `+${summary.campeaoSerieA.row.saldoGols}`
                      : summary.campeaoSerieA.row.saldoGols}
                  </div>
                </div>
              </div>
              <div className="pt-3 border-t border-slate-800/80 flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="text-slate-400 inline-flex items-center gap-1.5 shrink-0">
                  <Award className="w-3.5 h-3.5 text-emerald-400" />
                  Artilheiro
                </span>
                {summary.artilheiroSerieA ? (
                  <span className="text-slate-200 font-medium text-right">
                    {summary.artilheiroSerieA.playerNome}{' '}
                    <span className="text-slate-400">({summary.artilheiroSerieA.club.sigla})</span>{' '}
                    <strong className="font-mono text-emerald-400 tabular-nums">
                      {summary.artilheiroSerieA.gols} gols
                    </strong>
                  </span>
                ) : (
                  <span className="text-slate-500">—</span>
                )}
              </div>
            </section>

            {/* Série B */}
            <section className="bg-[#0E131E] border border-slate-800 rounded-xl p-4 sm:p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-semibold text-sky-400 uppercase tracking-wider inline-flex items-center gap-1.5">
                  <Trophy className="w-3.5 h-3.5" />
                  Campeão Série B
                </span>
                <span className="font-mono text-xs text-slate-400 tabular-nums">
                  {summary.campeaoSerieB.row.pontos} pts
                </span>
              </div>
              <div className="flex items-center gap-3">
                <ClubBadge club={summary.campeaoSerieB.club} size="md" />
                <div className="min-w-0 flex-1">
                  <div className="text-base font-bold text-slate-100 leading-snug">
                    {summary.campeaoSerieB.club.nome}
                  </div>
                  <div className="text-xs text-slate-400 font-mono tabular-nums mt-0.5">
                    {summary.campeaoSerieB.row.vitorias}V {summary.campeaoSerieB.row.empates}E{' '}
                    {summary.campeaoSerieB.row.derrotas}D · SG{' '}
                    {summary.campeaoSerieB.row.saldoGols >= 0
                      ? `+${summary.campeaoSerieB.row.saldoGols}`
                      : summary.campeaoSerieB.row.saldoGols}
                  </div>
                </div>
              </div>
              <div className="pt-3 border-t border-slate-800/80 flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="text-slate-400 inline-flex items-center gap-1.5 shrink-0">
                  <Award className="w-3.5 h-3.5 text-sky-400" />
                  Artilheiro
                </span>
                {summary.artilheiroSerieB ? (
                  <span className="text-slate-200 font-medium text-right">
                    {summary.artilheiroSerieB.playerNome}{' '}
                    <span className="text-slate-400">({summary.artilheiroSerieB.club.sigla})</span>{' '}
                    <strong className="font-mono text-sky-400 tabular-nums">
                      {summary.artilheiroSerieB.gols} gols
                    </strong>
                  </span>
                ) : (
                  <span className="text-slate-500">—</span>
                )}
              </div>
            </section>
          </div>

          {/* Copas Nacionais, Estaduais, Continentais e Mundial */}
          {(summary.campeaoCopaBrasil ||
            summary.campeaoSupercopaBrasil ||
            summary.campeaoLibertadores ||
            summary.campeaoSulAmericana ||
            summary.campeaoRecopaSulAmericana ||
            summary.campeaoMundial ||
            summary.estadualUsuario?.campeao) && (
            <section className="bg-[#0E131E] border border-slate-800 rounded-xl p-4">
              <div className="text-xs font-semibold text-slate-300 mb-3">
                Campeões das Copas, Estaduais &amp; Torneios Internacionais ({summary.ano})
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                {[
                  {
                    label: summary.estadualUsuario?.compNome ?? 'Estadual',
                    club: summary.estadualUsuario?.campeao ?? null,
                    accent: 'text-sky-400',
                  },
                  {
                    label: 'Supercopa do Brasil',
                    club: summary.campeaoSupercopaBrasil,
                    accent: 'text-yellow-300',
                  },
                  {
                    label: 'Copa do Brasil',
                    club: summary.campeaoCopaBrasil,
                    accent: 'text-emerald-400',
                  },
                  {
                    label: 'Recopa Sul-Americana',
                    club: summary.campeaoRecopaSulAmericana,
                    accent: 'text-teal-300',
                  },
                  {
                    label: 'Libertadores',
                    club: summary.campeaoLibertadores,
                    accent: 'text-amber-400',
                  },
                  {
                    label: 'Sul-Americana',
                    club: summary.campeaoSulAmericana,
                    accent: 'text-indigo-400',
                  },
                  {
                    label: 'Mundial de Clubes',
                    club: summary.campeaoMundial,
                    accent: 'text-pink-400',
                  },
                ]
                  .filter((item) => item.club !== null)
                  .map((item) => (
                    <div
                      key={item.label}
                      className="bg-[#121824] border border-slate-800 rounded-lg p-3 space-y-2"
                    >
                      <div className={`text-[10px] font-semibold uppercase tracking-wider ${item.accent}`}>
                        {item.label}
                      </div>
                      <div className="flex items-center gap-2 min-w-0">
                        <ClubBadge club={item.club!} size="xs" />
                        <span className="text-xs font-bold text-slate-100 truncate">
                          {item.club!.nome}
                        </span>
                      </div>
                    </div>
                  ))}
              </div>
            </section>
          )}

          {/* 4 Promovidos & 4 Rebaixados */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <section className="bg-[#0E131E] border border-slate-800 rounded-xl overflow-hidden">
              <div className="px-4 py-3 border-b border-slate-800/80 flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-xs font-semibold text-emerald-400 inline-flex items-center gap-1.5">
                  <ArrowUpCircle className="w-4 h-4 shrink-0" />
                  4 Promovidos para a Série A {nextYear}
                </h3>
                <span className="text-[11px] text-slate-500 shrink-0">G-4 Série B</span>
              </div>
              <div className="divide-y divide-slate-800/60">
                {summary.promovidosSerieB.map(({ club, row }) => (
                  <div
                    key={club.id}
                    className="px-4 py-2.5 flex items-center justify-between gap-2 text-xs"
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="font-mono font-bold text-emerald-400 w-5 shrink-0 tabular-nums">
                        {row.posicao}º
                      </span>
                      <ClubBadge club={club} size="xs" />
                      <span className="font-medium text-slate-100 truncate">{club.nome}</span>
                    </div>
                    <span className="font-mono text-slate-300 tabular-nums shrink-0">
                      {row.pontos} pts ({row.saldoGols >= 0 ? `+${row.saldoGols}` : row.saldoGols})
                    </span>
                  </div>
                ))}
              </div>
            </section>

            <section className="bg-[#0E131E] border border-slate-800 rounded-xl overflow-hidden">
              <div className="px-4 py-3 border-b border-slate-800/80 flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-xs font-semibold text-rose-400 inline-flex items-center gap-1.5">
                  <ArrowDownCircle className="w-4 h-4 shrink-0" />
                  4 Rebaixados para a Série B {nextYear}
                </h3>
                <span className="text-[11px] text-slate-500 shrink-0">Z-4 Série A</span>
              </div>
              <div className="divide-y divide-slate-800/60">
                {summary.rebaixadosSerieA.map(({ club, row }) => (
                  <div
                    key={club.id}
                    className="px-4 py-2.5 flex items-center justify-between gap-2 text-xs"
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="font-mono font-bold text-rose-400 w-5 shrink-0 tabular-nums">
                        {row.posicao}º
                      </span>
                      <ClubBadge club={club} size="xs" />
                      <span className="font-medium text-slate-100 truncate">{club.nome}</span>
                    </div>
                    <span className="font-mono text-slate-300 tabular-nums shrink-0">
                      {row.pontos} pts ({row.saldoGols >= 0 ? `+${row.saldoGols}` : row.saldoGols})
                    </span>
                  </div>
                ))}
              </div>
            </section>
          </div>

          {/* Squad Aging / Evolution / Decline / Retirement Preview */}
          <section className="bg-[#0E131E] border border-slate-800 rounded-xl p-4 sm:p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-semibold text-slate-100 inline-flex items-center gap-2">
                <Sparkles className="w-4 h-4 text-emerald-400 shrink-0" />
                Ciclo de Virada para a Temporada {nextYear}
              </h3>
              <span className="text-xs text-slate-400">
                Aplicado a todos os 40 clubes das Séries A e B
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
              <div className="bg-[#121824] border border-slate-800 rounded-lg p-3.5 space-y-1">
                <div className="text-emerald-400 font-semibold inline-flex items-center gap-1.5">
                  <TrendingUp className="w-3.5 h-3.5 shrink-0" />
                  Evolução de Jovens (≤ 25 anos)
                </div>
                <p className="text-slate-300 leading-relaxed">
                  <strong className="font-mono text-slate-100 tabular-nums">
                    {summary.evolvingUserPlayersCount}
                  </strong>{' '}
                  atleta(s) do {summary.userClub.sigla} evoluíram/consolidarão atributos conforme minutos, nota e potencial.
                </p>
              </div>

              <div className="bg-[#121824] border border-slate-800 rounded-lg p-3.5 space-y-1">
                <div className="text-amber-400 font-semibold inline-flex items-center gap-1.5">
                  <TrendingDown className="w-3.5 h-3.5 shrink-0" />
                  Declínio de Veteranos (≥ 32 anos)
                </div>
                <p className="text-slate-300 leading-relaxed">
                  <strong className="font-mono text-slate-100 tabular-nums">
                    {summary.decliningUserPlayersCount}
                  </strong>{' '}
                  atleta(s) do {summary.userClub.sigla} perderão físico e técnica com o avanço da idade (+1 ano).
                </p>
              </div>

              <div className="bg-[#121824] border border-slate-800 rounded-lg p-3.5 space-y-1">
                <div className="text-rose-400 font-semibold inline-flex items-center gap-1.5">
                  <UserMinus className="w-3.5 h-3.5 shrink-0" />
                  Aposentadorias, Base &amp; Empréstimos
                </div>
                {summary.retiringUserPlayers.length === 0 ? (
                  <p className="text-slate-300 leading-relaxed">
                    Sem aposentadorias no {summary.userClub.sigla}. Nova fornada anual da base em {nextYear}
                    {summary.returningLoansCount > 0
                      ? ` e retorno de ${summary.returningLoansCount} emprestado(s).`
                      : '.'}
                  </p>
                ) : (
                  <p className="text-slate-300 leading-relaxed">
                    Se aposentam:{' '}
                    <span className="text-slate-100 font-medium">
                      {summary.retiringUserPlayers.map((p) => p.nome).join(', ')}
                    </span>
                    . Nova fornada da base em {nextYear}
                    {summary.returningLoansCount > 0
                      ? ` + ${summary.returningLoansCount} retorno(s) de empréstimo.`
                      : '.'}
                  </p>
                )}
              </div>
            </div>

            {summary.expiringUserPlayers.length > 0 && (
              <div className="bg-amber-950/30 border border-amber-500/40 rounded-lg p-3.5 text-xs text-amber-200 space-y-1">
                <div className="font-semibold text-amber-300">
                  Atenção — Fim de Contrato ({summary.expiringUserPlayers.length} atleta(s))
                </div>
                <p className="leading-relaxed text-amber-100/90">
                  Sem renovação antes de iniciar {nextYear}, sairão de graça para o mercado livre:{' '}
                  <strong className="text-white">
                    {summary.expiringUserPlayers.map((p) => `${p.nome} (${p.posicao})`).join(', ')}
                  </strong>
                  . Feche este resumo e acesse <strong>Mercado &gt; Elenco &amp; Contratos</strong> se quiser renovar antes da virada.
                </p>
              </div>
            )}
          </section>
        </div>

        {/* Footer */}
        <div className="px-4 sm:px-6 py-3.5 sm:py-4 border-t border-slate-800 bg-[#151D2C] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <span className="text-xs text-slate-400 leading-relaxed">
            Os elencos das divisões serão atualizados e o novo calendário de 38 rodadas de {nextYear} será gerado automaticamente.
          </span>
          <div className="flex flex-col-reverse sm:flex-row items-stretch sm:items-center gap-2 sm:gap-2.5 w-full sm:w-auto shrink-0">
            <button
              type="button"
              onClick={onClose}
              className="w-full sm:w-auto inline-flex items-center justify-center px-4 py-2.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-xs font-semibold text-slate-200 transition-colors cursor-pointer"
            >
              Fechar e Ver Tabelas
            </button>
            <button
              type="button"
              onClick={onConfirmRollover}
              className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold text-xs transition-colors cursor-pointer"
            >
              <span>Iniciar Temporada {nextYear}</span>
              <ArrowRight className="w-4 h-4 shrink-0" />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
