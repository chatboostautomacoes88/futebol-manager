import { useMemo } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Award,
  CheckCircle2,
  GraduationCap,
  Landmark,
  MessageSquareWarning,
  Shield,
  TrendingDown,
  TrendingUp,
  Trophy,
  Wallet,
} from 'lucide-react';
import {
  BoardMeetingRecord,
  BoardObjective,
  BoardObjectiveStatus,
  BoardResponseOptionId,
  CareerSave,
  Club,
  NavSection,
} from '../../types';
import {
  ensureCareerBoardState,
  evaluateSeasonEndBoard,
  getBoardDifficultyProfile,
  getInitialManagerReputation,
} from '../../engine/boardEngine';
import { formatCurrencyBRL, formatDateBR } from '../../engine/formatters';
import { ClubBadge } from '../ClubBadge';
import { EmptyStateCard } from '../EmptyStateCard';

interface BoardViewProps {
  career: CareerSave;
  userClub: Club;
  seasonComplete: boolean;
  onRespondMeeting: (meetingId: string, option: BoardResponseOptionId) => void;
  onNavigate: (section: NavSection) => void;
  onOpenSeasonSummary: () => void;
}

const STATUS_META: Record<
  BoardObjectiveStatus,
  { label: string; textClass: string; barClass: string }
> = {
  SUPERADO: {
    label: 'Superado',
    textClass: 'text-emerald-400',
    barClass: 'bg-emerald-400',
  },
  CUMPRIDO: {
    label: 'Cumprido',
    textClass: 'text-emerald-300',
    barClass: 'bg-emerald-500',
  },
  NO_CAMINHO: {
    label: 'No caminho',
    textClass: 'text-sky-400',
    barClass: 'bg-sky-500',
  },
  EM_RISCO: {
    label: 'Em risco',
    textClass: 'text-amber-400',
    barClass: 'bg-amber-500',
  },
  FRACASSADO: {
    label: 'Não cumprido',
    textClass: 'text-rose-400',
    barClass: 'bg-rose-500',
  },
};

const IMPORTANCE_LABEL: Record<BoardObjective['importancia'], string> = {
  PRIORITARIO: 'Prioritário',
  IMPORTANTE: 'Importante',
  SECUNDARIO: 'Secundário',
};

const CATEGORY_LABEL: Record<BoardObjective['categoria'], string> = {
  LIGA: 'Liga',
  COPAS: 'Copas',
  FINANCEIRO: 'Financeiro',
  BASE: 'Categorias de Base',
};

function getConfidenceDescriptor(
  confidence: number,
  warningThreshold: number,
  ultimatumThreshold: number
): { label: string; textClass: string; barClass: string } {
  if (confidence >= 78) {
    return { label: 'Prestígio Máximo', textClass: 'text-emerald-400', barClass: 'bg-emerald-500' };
  }
  if (confidence >= 60) {
    return { label: 'Estável', textClass: 'text-emerald-300', barClass: 'bg-emerald-500' };
  }
  if (confidence > warningThreshold) {
    return { label: 'Atenção Moderada', textClass: 'text-sky-400', barClass: 'bg-sky-500' };
  }
  if (confidence > ultimatumThreshold) {
    return { label: 'Sob Pressão', textClass: 'text-amber-400', barClass: 'bg-amber-500' };
  }
  return { label: 'Risco Iminente de Demissão', textClass: 'text-rose-400', barClass: 'bg-rose-500' };
}

function getObjectiveIcon(categoria: BoardObjective['categoria']) {
  if (categoria === 'LIGA') return Trophy;
  if (categoria === 'COPAS') return Award;
  if (categoria === 'FINANCEIRO') return Wallet;
  return GraduationCap;
}

function getObjectiveActionTarget(
  categoria: BoardObjective['categoria']
): { label: string; section: NavSection } {
  if (categoria === 'LIGA' || categoria === 'COPAS') {
    return { label: 'Ver Competições', section: 'competitions' };
  }
  if (categoria === 'FINANCEIRO') {
    return { label: 'Abrir Finanças', section: 'finances' };
  }
  return { label: 'Abrir Treino & Base', section: 'training' };
}

export function BoardView({
  career,
  userClub,
  seasonComplete,
  onRespondMeeting,
  onNavigate,
  onOpenSeasonSummary,
}: BoardViewProps) {
  const syncedCareer = useMemo(() => ensureCareerBoardState(career), [career]);
  const board = syncedCareer.diretoria!;
  const difficulty = syncedCareer.dificuldade ?? 'FACIL';
  const profile = useMemo(() => getBoardDifficultyProfile(difficulty), [difficulty]);
  const managerRep =
    syncedCareer.reputacaoTecnico ?? getInitialManagerReputation(userClub);

  const confidenceMeta = getConfidenceDescriptor(
    board.confianca,
    profile.warningThreshold,
    profile.ultimatumThreshold
  );

  const pendingMeetings = useMemo(
    () => board.reunioes.filter((m) => m.exigeResposta && !m.respondida),
    [board.reunioes]
  );

  const seasonPreview = useMemo(
    () => (seasonComplete ? evaluateSeasonEndBoard(syncedCareer) : null),
    [seasonComplete, syncedCareer]
  );

  const recentConfidenceLog = useMemo(
    () => [...board.historicoConfianca].reverse().slice(0, 12),
    [board.historicoConfianca]
  );

  const streakSummary =
    board.derrotasConsecutivas >= 2
      ? `${board.derrotasConsecutivas} derrotas seguidas`
      : board.jogosSemVencer >= 3
        ? `${board.jogosSemVencer} jogos sem vencer`
        : board.vitoriasConsecutivas >= 2
          ? `${board.vitoriasConsecutivas} vitórias seguidas`
          : 'Sequência neutra';

  const streakClass =
    board.derrotasConsecutivas >= 2 || board.jogosSemVencer >= 3
      ? 'text-rose-400'
      : board.vitoriasConsecutivas >= 2
        ? 'text-emerald-400'
        : 'text-slate-300';

  return (
    <div className="space-y-6">
      {/* Header & Primary Confidence Anchor */}
      <section className="bg-[#121824] border border-slate-800/90 rounded-2xl p-4 sm:p-6 space-y-5">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="flex items-center gap-3.5 min-w-0">
            <ClubBadge club={userClub} size="lg" />
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-400">
                <span>Conselho Deliberativo</span>
                <span aria-hidden="true">·</span>
                <span>Temporada {board.temporadaAno}</span>
                <span aria-hidden="true">·</span>
                <span className={difficulty === 'DIFICIL' ? 'text-rose-400 font-medium' : 'text-emerald-400 font-medium'}>
                  Nível {difficulty === 'DIFICIL' ? 'Difícil' : 'Fácil'} ({profile.label})
                </span>
              </div>
              <h2 className="text-lg sm:text-2xl font-bold text-slate-100 mt-0.5 leading-tight">
                Diretoria do {userClub.nome}
              </h2>
              <p className="text-xs text-slate-400 mt-1 max-w-2xl leading-relaxed">
                {profile.description}
              </p>
            </div>
          </div>

          {/* Manager Reputation & Primary Confidence Metric */}
          <div className="flex items-center gap-6 sm:gap-8 border-t lg:border-t-0 pt-4 lg:pt-0 border-slate-800 shrink-0">
            <div>
              <div className="text-[11px] text-slate-400">Reputação do Técnico</div>
              <div className="font-mono text-2xl font-bold text-slate-100 tabular-nums mt-0.5">
                {managerRep}
                <span className="text-sm text-slate-500 font-normal">/100</span>
              </div>
              <div className="text-[11px] text-slate-500 mt-0.5 truncate max-w-[140px]">
                Téc. {syncedCareer.nomeTecnico}
              </div>
            </div>
            <div className="h-12 w-px bg-slate-800" aria-hidden="true" />
            <div>
              <div className="text-[11px] text-slate-400">Confiança da Diretoria</div>
              <div className={`font-mono text-3xl font-bold tabular-nums mt-0.5 ${confidenceMeta.textClass}`}>
                {board.confianca}%
              </div>
              <div className={`text-[11px] font-medium mt-0.5 ${confidenceMeta.textClass}`}>
                {confidenceMeta.label}
              </div>
            </div>
          </div>
        </div>

        {/* Confidence Meter with Difficulty Threshold Markers */}
        <div className="space-y-2 pt-1">
          <div className="relative h-2.5 bg-slate-900 rounded-full overflow-hidden border border-slate-800">
            <div
              className={`h-full transition-all duration-300 ${confidenceMeta.barClass}`}
              style={{ width: `${Math.max(2, board.confianca)}%` }}
            />
            <div
              className="absolute top-0 bottom-0 w-px bg-rose-400/80"
              style={{ left: `${profile.ultimatumThreshold}%` }}
              title={`Limite de ultimato: ${profile.ultimatumThreshold}%`}
            />
            <div
              className="absolute top-0 bottom-0 w-px bg-amber-400/80"
              style={{ left: `${profile.warningThreshold}%` }}
              title={`Zona de alerta: ${profile.warningThreshold}%`}
            />
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-400 tabular-nums">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
              <span>Demissão: 0%</span>
              <span aria-hidden="true">·</span>
              <span className="text-rose-400/90">Ultimato: ≤ {profile.ultimatumThreshold}%</span>
              <span aria-hidden="true">·</span>
              <span className="text-amber-400/90">Alerta: ≤ {profile.warningThreshold}%</span>
            </div>
            <div className="flex items-center gap-2">
              <span className="text-slate-500">Momento recente:</span>
              <span className={`font-medium ${streakClass}`}>{streakSummary}</span>
            </div>
          </div>
        </div>
      </section>

      {/* Active Ultimatum Banner */}
      {board.ultimatoAtivo && board.ultimatoAtivo.ativo && (
        <section className="bg-rose-950/35 border border-rose-500/45 rounded-2xl p-4 sm:p-5 space-y-3">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-start gap-3">
              <AlertTriangle className="w-5 h-5 text-rose-400 shrink-0 mt-0.5" />
              <div>
                <div className="text-xs font-semibold text-rose-300">
                  Ultimato em andamento · Iniciado em {formatDateBR(board.ultimatoAtivo.criadoEm)}
                </div>
                <h3 className="text-base font-bold text-slate-100 mt-0.5">
                  Somar {board.ultimatoAtivo.pontosAlvo} pontos nos próximos {board.ultimatoAtivo.jogosTotal} jogos
                </h3>
                <p className="text-xs text-rose-200/85 mt-1 leading-relaxed">
                  {board.ultimatoAtivo.motivo}. Se não atingir a pontuação exigida no prazo, a confiança sofrerá punição severa com risco direto de demissão.
                </p>
              </div>
            </div>
            <div className="sm:text-right shrink-0 font-mono tabular-nums">
              <div className="text-xl font-bold text-slate-100">
                {board.ultimatoAtivo.pontosObtidos} / {board.ultimatoAtivo.pontosAlvo} pts
              </div>
              <div className="text-xs text-rose-300">
                Restam {board.ultimatoAtivo.jogosRestantes} jogo(s)
              </div>
            </div>
          </div>
          <div className="h-2 bg-rose-950/80 rounded-full overflow-hidden border border-rose-500/30">
            <div
              className="h-full bg-rose-400 transition-all duration-300"
              style={{
                width: `${Math.min(
                  100,
                  Math.round(
                    (board.ultimatoAtivo.pontosObtidos / Math.max(1, board.ultimatoAtivo.pontosAlvo)) *
                      100
                  )
                )}%`,
              }}
            />
          </div>
        </section>
      )}

      {/* Season-Complete Evaluation Preview Banner */}
      {seasonPreview && (
        <section className="bg-emerald-950/25 border border-emerald-500/40 rounded-2xl p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="text-xs font-semibold text-emerald-400">
              Avaliação de Fim de Temporada {seasonPreview.ano} · Nota {seasonPreview.nota}
            </div>
            <h3 className="text-base font-bold text-slate-100">{seasonPreview.titulo}</h3>
            <p className="text-xs text-slate-300 leading-relaxed max-w-2xl">
              {seasonPreview.resumo}
            </p>
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs font-mono tabular-nums pt-1">
              {seasonPreview.bonusOrcamentoBRL > 0 && (
                <span className="text-emerald-400">
                  Bônus de orçamento: +{formatCurrencyBRL(seasonPreview.bonusOrcamentoBRL, true)}
                </span>
              )}
              <span
                className={
                  seasonPreview.deltaReputacaoTecnico >= 0 ? 'text-sky-400' : 'text-rose-400'
                }
              >
                Reputação do técnico:{' '}
                {seasonPreview.deltaReputacaoTecnico >= 0
                  ? `+${seasonPreview.deltaReputacaoTecnico}`
                  : seasonPreview.deltaReputacaoTecnico}
              </span>
            </div>
          </div>
          <button
            type="button"
            onClick={onOpenSeasonSummary}
            className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold text-xs transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <span>Abrir Resumo &amp; Virada</span>
            <ArrowRight className="w-4 h-4 shrink-0" />
          </button>
        </section>
      )}

      {/* Pending Board Meetings Requiring Manager Response */}
      {pendingMeetings.length > 0 && (
        <section className="space-y-3">
          {pendingMeetings.map((meeting) => (
            <div
              key={meeting.id}
              className="bg-amber-950/25 border border-amber-500/45 rounded-2xl p-4 sm:p-5 space-y-4"
            >
              <div className="flex items-start gap-3">
                <MessageSquareWarning className="w-5 h-5 text-amber-400 shrink-0 mt-0.5" />
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-x-2 text-xs text-amber-300">
                    <span>Reunião Convocada pela Diretoria</span>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono tabular-nums">{formatDateBR(meeting.data)}</span>
                  </div>
                  <h3 className="text-base font-bold text-slate-100 mt-0.5">{meeting.titulo}</h3>
                  <p className="text-xs sm:text-sm text-slate-200/90 mt-1.5 leading-relaxed">
                    {meeting.mensagem}
                  </p>
                </div>
              </div>

              <div className="pt-3 border-t border-amber-500/20 flex flex-col sm:flex-row flex-wrap items-stretch sm:items-center gap-2.5">
                <button
                  type="button"
                  onClick={() => onRespondMeeting(meeting.id, 'PROMETER_RECUPERACAO')}
                  className="px-4 py-2.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold text-xs transition-colors cursor-pointer text-left sm:text-center"
                >
                  Assumir meta imediata ({profile.ultimatumPointsTarget} pts em {profile.ultimatumGames} jogos) · +{difficulty === 'DIFICIL' ? 5 : 7}%
                </button>
                <button
                  type="button"
                  onClick={() => onRespondMeeting(meeting.id, 'PEDIR_PACIENCIA')}
                  className="px-4 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-100 font-semibold text-xs transition-colors cursor-pointer text-left sm:text-center"
                >
                  Pedir paciência pelo projeto
                </button>
                <button
                  type="button"
                  onClick={() => onRespondMeeting(meeting.id, 'AJUSTAR_TATICA')}
                  className="px-4 py-2.5 rounded-xl bg-slate-800/70 hover:bg-slate-800 border border-slate-700/80 text-slate-200 font-medium text-xs transition-colors cursor-pointer text-left sm:text-center"
                >
                  Reconhecer momento e prometer ajustes
                </button>
              </div>
            </div>
          ))}
        </section>
      )}

      {/* 4 Season Objectives Grid */}
      <section className="space-y-3">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <div>
            <h3 className="text-base font-bold text-slate-100">Objetivos da Temporada {board.temporadaAno}</h3>
            <p className="text-xs text-slate-400 mt-0.5">
              Cumprir e superar as metas garante bônus no orçamento de transferências e aumento de reputação na virada do ano.
            </p>
          </div>
          <span className="text-xs text-slate-400 font-mono tabular-nums">
            {board.objetivos.filter((o) => o.status === 'CUMPRIDO' || o.status === 'SUPERADO').length}/
            {board.objetivos.length} concluído(s)
          </span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {board.objetivos.map((obj) => {
            const statusMeta = STATUS_META[obj.status];
            const Icon = getObjectiveIcon(obj.categoria);
            const actionTarget = getObjectiveActionTarget(obj.categoria);

            return (
              <article
                key={obj.id}
                className="bg-[#121824] border border-slate-800/90 rounded-2xl p-4 sm:p-5 flex flex-col justify-between gap-4"
              >
                <div className="space-y-2.5">
                  <div className="flex items-center justify-between gap-3">
                    <div className="flex items-center gap-2 text-xs text-slate-400 min-w-0">
                      <Icon className="w-4 h-4 text-slate-400 shrink-0" />
                      <span className="font-medium text-slate-300">{CATEGORY_LABEL[obj.categoria]}</span>
                      <span aria-hidden="true">·</span>
                      <span>{IMPORTANCE_LABEL[obj.importancia]}</span>
                    </div>
                    <span className={`text-xs font-semibold shrink-0 ${statusMeta.textClass}`}>
                      {statusMeta.label}
                    </span>
                  </div>

                  <div>
                    <h4 className="text-sm sm:text-base font-bold text-slate-100 leading-snug">
                      {obj.titulo}
                    </h4>
                    <p className="text-xs text-slate-400 mt-1 leading-relaxed">{obj.descricao}</p>
                  </div>
                </div>

                <div className="space-y-2.5 pt-2 border-t border-slate-800/70">
                  <div className="h-1.5 bg-slate-900 rounded-full overflow-hidden">
                    <div
                      className={`h-full transition-all duration-300 ${statusMeta.barClass}`}
                      style={{ width: `${Math.max(4, obj.progressoPct)}%` }}
                    />
                  </div>
                  <div className="flex items-center justify-between gap-3 text-xs">
                    <span className="text-slate-300 font-mono tabular-nums truncate">
                      {obj.progressoTexto}
                    </span>
                    <button
                      type="button"
                      onClick={() => onNavigate(actionTarget.section)}
                      className="text-emerald-400 hover:text-emerald-300 font-medium whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      {actionTarget.label}
                    </button>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      </section>

      {/* Bottom 2-Column Split: Meetings Feed + Confidence History / Past Evaluations */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* Meetings & Communications */}
        <section className="lg:col-span-7 bg-[#121824] border border-slate-800/90 rounded-2xl overflow-hidden">
          <div className="px-4 sm:px-5 py-3.5 border-b border-slate-800/80 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Landmark className="w-4 h-4 text-slate-400 shrink-0" />
              <h3 className="text-sm font-bold text-slate-100">Comunicados &amp; Reuniões</h3>
            </div>
            <span className="text-xs text-slate-400 font-mono tabular-nums">
              {board.reunioes.length} registro(s)
            </span>
          </div>

          <div className="divide-y divide-slate-800/70 max-h-[420px] overflow-y-auto">
            {board.reunioes.length === 0 ? (
              <EmptyStateCard
                compact
                icon={Landmark}
                title="Nenhum comunicado da diretoria até o momento"
                description="A diretoria entra em contato em sequências negativas, crises financeiras, ultimatos ou momentos de destaque ao longo da temporada."
                actions={[
                  {
                    label: 'Ir para Dia de Jogo',
                    onClick: () => onNavigate('matchday'),
                    variant: 'primary',
                  },
                ]}
              />
            ) : (
              board.reunioes.map((item: BoardMeetingRecord) => {
                const isDanger =
                  item.tipo === 'ULTIMATO' ||
                  item.tipo === 'DEMISSAO' ||
                  item.tipo === 'CRISE_FINANCEIRA';
                const isWarning = item.tipo === 'SEQUENCIA_RUIM' || item.tipo === 'CONFIANCA_BAIXA';
                const isPositive = item.tipo === 'ELOGIO';
                const accentClass = isDanger
                  ? 'text-rose-400'
                  : isWarning
                    ? 'text-amber-400'
                    : isPositive
                      ? 'text-emerald-400'
                      : 'text-sky-400';

                return (
                  <div key={item.id} className="px-4 sm:px-5 py-3.5 space-y-1.5">
                    <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                      <span className={`font-semibold ${accentClass}`}>
                        {item.tipo === 'ULTIMATO'
                          ? 'Ultimato'
                          : item.tipo === 'SEQUENCIA_RUIM'
                            ? 'Cobrança por sequência'
                            : item.tipo === 'CONFIANCA_BAIXA'
                              ? 'Alerta de confiança'
                              : item.tipo === 'CRISE_FINANCEIRA'
                                ? 'Alerta financeiro'
                                : item.tipo === 'ELOGIO'
                                  ? 'Reconhecimento'
                                  : item.tipo === 'DEMISSAO'
                                    ? 'Demissão'
                                    : 'Comunicado oficial'}
                      </span>
                      <span className="font-mono text-slate-500 tabular-nums">
                        {formatDateBR(item.data)}
                      </span>
                    </div>
                    <div className="text-xs sm:text-sm font-semibold text-slate-100 leading-snug">
                      {item.titulo}
                    </div>
                    <p className="text-xs text-slate-400 leading-relaxed">{item.mensagem}</p>
                    {item.respostaTexto && (
                      <div className="pt-1 text-xs text-emerald-300/90 flex items-start gap-1.5">
                        <CheckCircle2 className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                        <span>{item.respostaTexto}</span>
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </div>
        </section>

        {/* Confidence Log & Past Season Evaluations */}
        <div className="lg:col-span-5 space-y-5">
          {/* Confidence Log */}
          <section className="bg-[#121824] border border-slate-800/90 rounded-2xl overflow-hidden">
            <div className="px-4 sm:px-5 py-3.5 border-b border-slate-800/80 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Shield className="w-4 h-4 text-slate-400 shrink-0" />
                <h3 className="text-sm font-bold text-slate-100">Variação da Confiança</h3>
              </div>
              <span className="text-xs text-slate-500">Últimos eventos</span>
            </div>

            <div className="divide-y divide-slate-800/70 max-h-[300px] overflow-y-auto">
              {recentConfidenceLog.map((entry, idx) => (
                <div
                  key={`${entry.data}-${idx}`}
                  className="px-4 sm:px-5 py-2.5 flex items-center justify-between gap-3 text-xs"
                >
                  <div className="min-w-0">
                    <div className="text-slate-200 truncate">{entry.evento}</div>
                    <div className="text-[11px] text-slate-500 font-mono tabular-nums">
                      {formatDateBR(entry.data)}
                    </div>
                  </div>
                  <div className="flex items-center gap-2.5 shrink-0 font-mono tabular-nums">
                    <span
                      className={`inline-flex items-center gap-0.5 font-semibold ${
                        entry.delta > 0
                          ? 'text-emerald-400'
                          : entry.delta < 0
                            ? 'text-rose-400'
                            : 'text-slate-500'
                      }`}
                    >
                      {entry.delta > 0 ? (
                        <TrendingUp className="w-3 h-3" />
                      ) : entry.delta < 0 ? (
                        <TrendingDown className="w-3 h-3" />
                      ) : null}
                      {entry.delta > 0 ? `+${entry.delta}%` : `${entry.delta}%`}
                    </span>
                    <span className="text-slate-300 w-9 text-right">{entry.confiancaResultante}%</span>
                  </div>
                </div>
              ))}
            </div>
          </section>

          {/* Past Season Evaluations */}
          <section className="bg-[#121824] border border-slate-800/90 rounded-2xl overflow-hidden">
            <div className="px-4 sm:px-5 py-3.5 border-b border-slate-800/80 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Trophy className="w-4 h-4 text-slate-400 shrink-0" />
                <h3 className="text-sm font-bold text-slate-100">Avaliações de Temporadas</h3>
              </div>
              <span className="text-xs text-slate-500 font-mono tabular-nums">
                {(board.avaliacoesPassadas ?? []).length} ano(s)
              </span>
            </div>

            {(board.avaliacoesPassadas ?? []).length === 0 ? (
              <div className="p-5 text-xs text-slate-400 leading-relaxed">
                Ao concluir a temporada {board.temporadaAno}, a avaliação oficial (nota A+ a F, bônus de orçamento e ganho de reputação) ficará registrada aqui.
              </div>
            ) : (
              <div className="divide-y divide-slate-800/70">
                {(board.avaliacoesPassadas ?? []).map((ev) => {
                  const gradeColor =
                    ev.nota === 'A+' || ev.nota === 'A'
                      ? 'text-emerald-400'
                      : ev.nota === 'B'
                        ? 'text-sky-400'
                        : ev.nota === 'C'
                          ? 'text-amber-400'
                          : 'text-rose-400';

                  return (
                    <div key={`${ev.ano}-${ev.clubId}`} className="px-4 sm:px-5 py-3.5 space-y-1.5">
                      <div className="flex items-center justify-between gap-2">
                        <div className="text-xs font-semibold text-slate-100">
                          {ev.ano} · {ev.clubNome}
                        </div>
                        <span className={`font-mono text-sm font-bold tabular-nums ${gradeColor}`}>
                          Nota {ev.nota}
                        </span>
                      </div>
                      <p className="text-xs text-slate-400 leading-relaxed">{ev.titulo}</p>
                      <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[11px] font-mono tabular-nums text-slate-400">
                        {ev.bonusOrcamentoBRL > 0 && (
                          <span className="text-emerald-400">
                            Bônus +{formatCurrencyBRL(ev.bonusOrcamentoBRL, true)}
                          </span>
                        )}
                        <span
                          className={
                            ev.deltaReputacaoTecnico >= 0 ? 'text-sky-400' : 'text-rose-400'
                          }
                        >
                          Rep. técnico{' '}
                          {ev.deltaReputacaoTecnico >= 0
                            ? `+${ev.deltaReputacaoTecnico}`
                            : ev.deltaReputacaoTecnico}
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        </div>
      </div>
    </div>
  );
}
