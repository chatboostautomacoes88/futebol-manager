import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Briefcase,
  Building2,
  Calendar,
  CalendarClock,
  Camera,
  Check,
  FastForward,
  Loader2,
  MapPin,
  Newspaper,
  Shield,
  TrendingUp,
  Trophy,
  Users,
  X,
} from 'lucide-react';
import { CareerSave, Club, NavSection, Player } from '../../types';
import {
  computeClubSquadSummary,
  formatCurrencyBRL,
  formatDateBR,
  formatDateShortBR,
  formatNumberBR,
  getOverallTextColor,
  getPositionTextColor,
} from '../../engine/formatters';
import { prepareImageUrlForSave, useDebouncedImagePreview } from '../../engine/imageResolver';
import { buildAllClubsMap } from '../../engine/clubResolver';
import { syncClubFinancialHealth } from '../../engine/financeEngine';
import { ensureCareerBoardState, getBoardDifficultyProfile } from '../../engine/boardEngine';
import { deduplicateNewsFeed } from '../../engine/newsFeed';
import { ClubBadge } from '../ClubBadge';
import { CompetitionBadge } from '../CompetitionBadge';
import { EmptyStateCard } from '../EmptyStateCard';
import { AcronymLegend, GlossaryTerm } from '../GlossaryTerm';
import { PlayerAvatar } from '../PlayerAvatar';

interface OverviewViewProps {
  career: CareerSave;
  userClub: Club;
  userPlayers: Player[];
  seasonComplete: boolean;
  isAdmin?: boolean;
  onNavigate: (section: NavSection) => void;
  onAdvanceDate: () => void;
  onSimulateRound: () => void;
  onOpenSeasonSummary: () => void;
  onUpdateClubLogoUrl: (clubId: string, logoUrl: string) => void;
  onUpdatePlayerPhotoUrl: (playerId: string, photoUrl: string) => void;
}

export function OverviewView({
  career,
  userClub,
  userPlayers,
  seasonComplete,
  isAdmin = false,
  onNavigate,
  onAdvanceDate,
  onSimulateRound,
  onOpenSeasonSummary,
  onUpdateClubLogoUrl,
  onUpdatePlayerPhotoUrl,
}: OverviewViewProps) {
  const [logoModalOpen, setLogoModalOpen] = useState(false);
  const [logoDraft, setLogoDraft] = useState(userClub.logoUrl ?? '');
  const [logoError, setLogoError] = useState<string | null>(null);
  const [savingLogo, setSavingLogo] = useState(false);
  const [photoModalPlayer, setPhotoModalPlayer] = useState<Player | null>(null);
  const [photoDraft, setPhotoDraft] = useState('');
  const [photoError, setPhotoError] = useState<string | null>(null);
  const [savingPhoto, setSavingPhoto] = useState(false);
  const [newsFilter, setNewsFilter] = useState<'ALL' | 'PITCH' | 'MARKET'>('ALL');

  const previewLogoUrl = useDebouncedImagePreview(logoDraft);
  const previewPhotoUrl = useDebouncedImagePreview(photoDraft);

  const clubMap = useMemo(() => buildAllClubsMap(career.clubes), [career.clubes]);
  const playerMap = useMemo(
    () => new Map(career.jogadores.map((p) => [p.id, p])),
    [career.jogadores]
  );
  const deduplicatedNews = useMemo(
    () => deduplicateNewsFeed(career.noticias, 50),
    [career.noticias]
  );
  const recentNews = useMemo(() => {
    const pitchTypes = new Set(['RESULTADO', 'DESTAQUE', 'RECORDE', 'BASE', 'LESAO', 'SUSPENSAO']);
    const marketTypes = new Set(['CONTRATACAO', 'VENDA', 'PROPOSTA', 'RENOVACAO', 'INSATISFACAO', 'PATROCINIO', 'FINANCEIRO', 'DIRETORIA']);
    const filtered =
      newsFilter === 'PITCH'
        ? deduplicatedNews.filter((n) => pitchTypes.has(n.tipo))
        : newsFilter === 'MARKET'
          ? deduplicatedNews.filter((n) => marketTypes.has(n.tipo))
          : deduplicatedNews;
    return filtered.slice(0, 8);
  }, [deduplicatedNews, newsFilter]);

  const boardState = useMemo(() => ensureCareerBoardState(career).diretoria!, [career]);
  const boardProfile = useMemo(
    () => getBoardDifficultyProfile(career.dificuldade ?? 'FACIL'),
    [career.dificuldade]
  );
  const pendingBoardMeetingsCount = useMemo(
    () => boardState.reunioes.filter((m) => m.exigeResposta && !m.respondida).length,
    [boardState.reunioes]
  );

  const activeSponsor = career.patrocinioAtivo ?? null;
  const sponsorExpired = !activeSponsor || career.temporada.ano > activeSponsor.anoFim;
  const pendingTransferRequestsCount = useMemo(
    () =>
      (career.pedidosTransferencia ?? []).filter(
        (r) =>
          r.status === 'PENDENTE' &&
          career.jogadores.some((p) => p.id === r.playerId && p.clubId === userClub.id)
      ).length,
    [career.pedidosTransferencia, career.jogadores, userClub.id]
  );
  const betterSponsorOffer = useMemo(() => {
    const offers = career.ofertasPatrocinio ?? [];
    if (offers.length === 0) return null;
    const best = [...offers].sort((a, b) => b.valorAnualBRL - a.valorAnualBRL)[0];
    if (!best) return null;
    if (!activeSponsor || sponsorExpired) return best;
    return best.valorAnualBRL > activeSponsor.valorAnualBRL ? best : null;
  }, [career.ofertasPatrocinio, activeSponsor, sponsorExpired]);

  const summary = useMemo(
    () => computeClubSquadSummary(userClub, userPlayers),
    [userClub, userPlayers]
  );

  const leagueComp = useMemo(
    () =>
      career.temporada.competicoes.find(
        (c) => c.tipo === 'LEAGUE' && c.divisao === userClub.divisao
      ),
    [career.temporada.competicoes, userClub.divisao]
  );

  const standings = useMemo(() => {
    if (!leagueComp) return [];
    return career.temporada.classificacoes[leagueComp.id] ?? [];
  }, [career.temporada.classificacoes, leagueComp]);

  const userStanding = useMemo(
    () => standings.find((s) => s.clubId === userClub.id),
    [standings, userClub.id]
  );

  const nextFixture = useMemo(() => {
    return career.temporada.partidas
      .filter(
        (f) =>
          f.status === 'AGENDADO' &&
          (f.homeClubId === userClub.id || f.awayClubId === userClub.id)
      )
      .sort((a, b) => a.data.localeCompare(b.data))[0];
  }, [career.temporada.partidas, userClub.id]);

  const topPlayers = useMemo(() => {
    return [...userPlayers].sort((a, b) => b.overall - a.overall).slice(0, 6);
  }, [userPlayers]);

  const nextHomeClub = nextFixture ? clubMap.get(nextFixture.homeClubId) : undefined;
  const nextAwayClub = nextFixture ? clubMap.get(nextFixture.awayClubId) : undefined;
  const nextComp = nextFixture
    ? career.temporada.competicoes.find((c) => c.id === nextFixture.competitionId)
    : undefined;

  const isCustomSquad = career.elencosCustomizadosIds.includes(userClub.id);

  // Mini-tabela centrada na posição do usuário (8 linhas)
  const miniTable = useMemo(() => {
    if (standings.length === 0) return [];
    const idx = standings.findIndex((s) => s.clubId === userClub.id);
    const start = Math.max(0, Math.min(standings.length - 8, idx - 3));
    return standings.slice(start, start + 8);
  }, [standings, userClub.id]);

  return (
    <div className="space-y-6">
      {/* Club Identity Header Strip */}
      <section className="bg-[#121824] border border-slate-800/90 rounded-2xl p-4 sm:p-5 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          {/* Top Lockup: Crest + Name + Concise 1-line Kicker */}
          <div className="flex items-center gap-3.5 sm:gap-4 min-w-0">
            {isAdmin ? (
              <button
                type="button"
                onClick={() => {
                  setLogoDraft(userClub.logoUrl ?? '');
                  setLogoError(null);
                  setLogoModalOpen(true);
                }}
                title="Clique para editar URL do escudo do clube"
                aria-label="Editar URL do escudo do clube"
                className="relative group shrink-0 cursor-pointer"
              >
                <ClubBadge club={userClub} size="lg" />
                <span className="absolute -bottom-1 -right-1 w-5 h-5 rounded-full bg-slate-900 border border-slate-700 flex items-center justify-center text-slate-300 group-hover:border-emerald-400 group-hover:text-emerald-400 transition-colors">
                  <Camera className="w-2.5 h-2.5" />
                </span>
              </button>
            ) : (
              <div className="shrink-0">
                <ClubBadge club={userClub} size="lg" />
              </div>
            )}
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[11px] sm:text-xs text-slate-400">
                <span className="whitespace-nowrap">
                  {leagueComp?.nomeCurto ?? `Série ${userClub.divisao}`} {career.temporada.ano}
                </span>
                <span className="text-slate-600" aria-hidden="true">·</span>
                <span className="whitespace-nowrap">
                  {userClub.cidade}/{userClub.estado}
                </span>
                <span className="text-slate-600" aria-hidden="true">·</span>
                <span className="whitespace-nowrap font-mono tabular-nums">
                  Reputação {userClub.reputacao}/100
                </span>
                {isAdmin && isCustomSquad && (
                  <>
                    <span className="text-slate-600" aria-hidden="true">·</span>
                    <span className="text-emerald-400 whitespace-nowrap">Elenco Customizado</span>
                  </>
                )}
              </div>
              <h2 className="text-lg sm:text-2xl font-bold text-slate-100 mt-0.5 leading-tight truncate">
                {userClub.nomeCompleto}
              </h2>
            </div>
          </div>

          {/* Primary Quick Actions */}
          <div className="grid grid-cols-2 sm:flex items-center gap-2.5 w-full lg:w-auto shrink-0">
            <button
              type="button"
              onClick={() => onNavigate('squad')}
              className="min-h-[42px] inline-flex items-center justify-center gap-2 px-3.5 sm:px-4 py-2 rounded-xl bg-slate-800/90 hover:bg-slate-700 border border-slate-700/80 text-xs font-semibold text-slate-100 transition-colors whitespace-nowrap cursor-pointer"
            >
              <Users className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
              <span>
                <span className="sm:hidden">Elenco</span>
                <span className="hidden sm:inline">Gerenciar Elenco</span>
              </span>
            </button>
            <button
              type="button"
              onClick={() => onNavigate('market')}
              className="min-h-[42px] inline-flex items-center justify-center gap-2 px-3.5 sm:px-4 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold text-xs transition-colors whitespace-nowrap cursor-pointer"
            >
              <TrendingUp className="w-3.5 h-3.5 shrink-0" />
              <span>
                <span className="sm:hidden">Mercado</span>
                <span className="hidden sm:inline">Explorar Mercado</span>
              </span>
            </button>
          </div>
        </div>

        {/* Clean Hairline Metadata Strip */}
        <div className="pt-3.5 border-t border-slate-800/80 grid grid-cols-1 md:grid-cols-3 gap-2.5 text-[11px] sm:text-xs">
          <div className="flex items-center gap-2 text-slate-300 min-w-0">
            <Building2 className="w-3.5 h-3.5 text-slate-500 shrink-0" />
            <span className="truncate">
              {userClub.estadio}{' '}
              <span className="text-slate-500 font-mono tabular-nums">
                ({formatNumberBR(userClub.capacidade)})
              </span>
            </span>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('board')}
            className="flex items-center gap-2 text-left text-slate-300 hover:text-emerald-300 transition-colors min-w-0 cursor-pointer"
          >
            <Shield className="w-3.5 h-3.5 text-slate-500 shrink-0" />
            <span className="truncate">
              Meta: {userClub.expectativaDiretoria}{' '}
              <span
                className={`font-mono tabular-nums font-semibold ${
                  boardState.confianca >= 60
                    ? 'text-emerald-400'
                    : boardState.confianca > boardProfile.ultimatumThreshold
                      ? 'text-amber-400'
                      : 'text-rose-400'
                }`}
              >
                · Confiança {boardState.confianca}%
              </span>
            </span>
          </button>
          <button
            type="button"
            onClick={() => onNavigate('finances')}
            className="flex items-center gap-2 text-left text-emerald-400 hover:text-emerald-300 transition-colors min-w-0 cursor-pointer"
          >
            <Briefcase className="w-3.5 h-3.5 shrink-0" />
            <span className="truncate font-medium">
              {activeSponsor && !sponsorExpired
                ? `${activeSponsor.empresa} · ${formatCurrencyBRL(
                    activeSponsor.valorAnualBRL,
                    true
                  )}/ano`
                : 'Assinar Patrocínio Master'}
            </span>
          </button>
        </div>
      </section>

      {/* 4-Column KPI Row */}
      <section className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        <div className="bg-[#121824] border border-slate-800/90 rounded-2xl p-3.5 sm:p-4 flex flex-col justify-between min-h-[104px] sm:min-h-[112px]">
          <div className="text-xs font-medium text-slate-300 truncate">
            Classificação ({leagueComp?.nomeCurto ?? `Série ${userClub.divisao}`})
          </div>
          <div className="font-mono text-xl sm:text-2xl font-bold text-slate-100 mt-1.5 tabular-nums whitespace-nowrap">
            {userStanding ? `${userStanding.posicao}º` : '—'}
          </div>
          <div className="text-xs text-slate-400 mt-1.5 tabular-nums truncate">
            {userStanding
              ? `${userStanding.pontos} pts · ${userStanding.jogos} jogos`
              : 'Temporada por iniciar'}
          </div>
        </div>

        <div className="bg-[#121824] border border-slate-800/90 rounded-2xl p-3.5 sm:p-4 flex flex-col justify-between min-h-[104px] sm:min-h-[112px]">
          <div className="text-xs font-medium text-slate-300 truncate">
            Força do XI Titular
          </div>
          <div
            className={`font-mono text-xl sm:text-2xl font-bold mt-1.5 tabular-nums whitespace-nowrap ${getOverallTextColor(
              summary.mediaTitulares
            )}`}
          >
            {summary.mediaTitulares.toFixed(1)}
          </div>
          <div className="text-xs text-slate-400 mt-1.5 tabular-nums truncate">
            Elenco {summary.mediaOverall.toFixed(1)} · {userClub.tatica.formacao}
          </div>
        </div>

        <div className="bg-[#121824] border border-slate-800/90 rounded-2xl p-3.5 sm:p-4 flex flex-col justify-between min-h-[104px] sm:min-h-[112px]">
          <div className="text-xs font-medium text-slate-300 truncate">
            Caixa Disponível
          </div>
          <div
            className={`font-mono text-lg sm:text-2xl font-bold mt-1.5 tabular-nums tracking-tight whitespace-nowrap ${
              userClub.orcamentoAtual < 0 ? 'text-rose-400' : 'text-emerald-400'
            }`}
          >
            {formatCurrencyBRL(userClub.orcamentoAtual, true)}
          </div>
          <div className="text-xs text-slate-400 mt-1.5 tabular-nums truncate">
            Folha: {formatCurrencyBRL(summary.folhaMensal, true)}/mês
          </div>
        </div>

        <div className="bg-[#121824] border border-slate-800/90 rounded-2xl p-3.5 sm:p-4 flex flex-col justify-between min-h-[104px] sm:min-h-[112px]">
          <div className="text-xs font-medium text-slate-300 truncate">
            Moral / Energia
          </div>
          <div className="font-mono text-lg sm:text-2xl font-bold text-slate-100 mt-1.5 tabular-nums whitespace-nowrap">
            {summary.mediaMoral}% <span className="text-slate-500 text-sm sm:text-lg">/</span>{' '}
            <span className="text-sky-400">{summary.mediaEnergia}%</span>
          </div>
          <div className="text-xs text-slate-400 mt-1.5 tabular-nums truncate">
            {summary.totalJogadores} atletas · {summary.mediaIdade} anos
          </div>
        </div>
      </section>

      {/* Actionable Alerts (Financial Crisis, Transfer Requests & Better Sponsor Offers) */}
      {(() => {
        const finHealth = syncClubFinancialHealth(
          userClub.orcamentoAtual,
          career.financasEstado,
          career.temporada.dataAtual
        );
        const hasFinancialAlert = finHealth.nivelCrise !== 'SAUDAVEL';
        const hasBoardAlert =
          Boolean(boardState.ultimatoAtivo?.ativo) ||
          pendingBoardMeetingsCount > 0 ||
          boardState.confianca <= boardProfile.warningThreshold;
        if (
          !hasFinancialAlert &&
          !hasBoardAlert &&
          pendingTransferRequestsCount === 0 &&
          !betterSponsorOffer
        ) {
          return null;
        }
        return (
          <section className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {hasBoardAlert && (
              <div
                className={`rounded-2xl px-4 py-3.5 flex items-center justify-between gap-3 md:col-span-2 ${
                  boardState.ultimatoAtivo?.ativo ||
                  boardState.confianca <= boardProfile.ultimatumThreshold
                    ? 'bg-rose-950/35 border border-rose-500/45'
                    : 'bg-amber-950/25 border border-amber-500/40'
                }`}
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <AlertTriangle
                    className={`w-4 h-4 shrink-0 ${
                      boardState.ultimatoAtivo?.ativo ||
                      boardState.confianca <= boardProfile.ultimatumThreshold
                        ? 'text-rose-400'
                        : 'text-amber-400'
                    }`}
                  />
                  <div className="min-w-0">
                    <div className="text-xs font-semibold text-slate-100 truncate">
                      {boardState.ultimatoAtivo?.ativo
                        ? `Ultimato ativo: ${boardState.ultimatoAtivo.pontosObtidos}/${boardState.ultimatoAtivo.pontosAlvo} pts (restam ${boardState.ultimatoAtivo.jogosRestantes} jogo(s))`
                        : pendingBoardMeetingsCount > 0
                          ? `Diretoria convocou reunião — Confiança em ${boardState.confianca}%`
                          : `Diretoria em alerta — Confiança caiu para ${boardState.confianca}%`}
                    </div>
                    <div className="text-[11px] text-slate-300/80 truncate">
                      {pendingBoardMeetingsCount > 0
                        ? 'Acesse Diretoria para se posicionar e evitar desgaste maior.'
                        : 'Melhore os resultados e o caixa para recuperar respaldo do conselho.'}
                    </div>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => onNavigate('board')}
                  className="px-3 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-100 text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer"
                >
                  Diretoria
                </button>
              </div>
            )}

            {hasFinancialAlert && (
              <div className="bg-rose-950/30 border border-rose-500/45 rounded-2xl px-4 py-3.5 flex items-center justify-between gap-3 md:col-span-2">
                <div className="flex items-center gap-2.5 min-w-0">
                  <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0" />
                  <div className="min-w-0">
                    <div className="text-xs font-semibold text-rose-200 truncate">
                      {finHealth.nivelCrise === 'RISCO_DEMISSAO'
                        ? `Risco de demissão (${finHealth.riscoDemissaoFinanceira}%) — ${finHealth.mesesCaixaNegativoConsecutivos} meses no vermelho`
                        : 'Caixa negativo — contratações bloqueadas pela diretoria'}
                    </div>
                    <div className="text-[11px] text-rose-200/75 truncate">
                      Regularize o saldo vendendo atletas ou reduzindo a folha salarial.
                    </div>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => onNavigate('finances')}
                  className="px-3 py-2 rounded-xl bg-rose-500/20 hover:bg-rose-500/30 border border-rose-500/40 text-rose-200 text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer"
                >
                  Finanças
                </button>
              </div>
            )}

            {pendingTransferRequestsCount > 0 && (
              <div className="bg-[#121824] border border-rose-500/35 rounded-2xl px-4 py-3.5 flex items-center justify-between gap-3">
                <div className="flex items-center gap-2.5 min-w-0">
                  <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0" />
                  <div className="min-w-0">
                    <div className="text-xs font-semibold text-rose-200 truncate">
                      {pendingTransferRequestsCount === 1
                        ? '1 jogador pediu transferência'
                        : `${pendingTransferRequestsCount} jogadores pediram transferência`}
                    </div>
                    <div className="text-[11px] text-slate-400 truncate">
                      Avalie listar ou negociar renovação.
                    </div>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => onNavigate('market')}
                  className="px-3 py-2 rounded-xl bg-rose-500/20 hover:bg-rose-500/30 border border-rose-500/40 text-rose-200 text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer"
                >
                  Mercado
                </button>
              </div>
            )}

            {betterSponsorOffer && (
              <div className="bg-[#121824] border border-emerald-500/35 rounded-2xl px-4 py-3.5 flex items-center justify-between gap-3">
                <div className="flex items-center gap-2.5 min-w-0">
                  <Briefcase className="w-4 h-4 text-emerald-400 shrink-0" />
                  <div className="min-w-0">
                    <div className="text-xs font-semibold text-emerald-200 truncate">
                      Oferta: {betterSponsorOffer.empresa} (
                      {formatCurrencyBRL(betterSponsorOffer.valorAnualBRL, true)}/ano)
                    </div>
                    <div className="text-[11px] text-slate-400 truncate">
                      {betterSponsorOffer.setorLabel} · Confira em Finanças.
                    </div>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => onNavigate('finances')}
                  className="px-3 py-2 rounded-xl bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-500/40 text-emerald-200 text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer"
                >
                  Finanças
                </button>
              </div>
            )}
          </section>
        );
      })()}

      {/* Main 12-Col Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 sm:gap-6 items-start">
        {/* Left Column (7 cols): Next Match + Key Players */}
        <div className="lg:col-span-7 space-y-5 sm:space-y-6">
          {/* Next Match Card */}
          <section className="bg-[#121824] border border-slate-800/90 rounded-2xl overflow-hidden">
            <div className="px-4 sm:px-5 py-3.5 border-b border-slate-800/80 flex items-center justify-between gap-3">
              <h3 className="text-sm font-semibold text-slate-100 whitespace-nowrap">
                Próximo Compromisso
              </h3>
              <button
                type="button"
                onClick={() => onNavigate('calendar')}
                className="text-xs text-emerald-400 hover:text-emerald-300 inline-flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <span className="sm:hidden">Calendário</span>
                <span className="hidden sm:inline">Ver Calendário</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>

            {seasonComplete ? (
              <div className="p-5 sm:p-6 text-center space-y-3.5">
                <div className="w-11 h-11 rounded-xl bg-amber-500/15 border border-amber-500/30 flex items-center justify-center mx-auto">
                  <Trophy className="w-5 h-5 text-amber-400" />
                </div>
                <div>
                  <h4 className="text-base font-bold text-slate-100">
                    Temporada {career.temporada.ano} Encerrada!
                  </h4>
                  <p className="text-xs text-slate-400 max-w-md mx-auto mt-1 leading-relaxed">
                    Todas as 38 rodadas das Séries A e B foram concluídas. Confira os campeões, artilheiros, rebaixados, promovidos e avance para {career.temporada.ano + 1}.
                  </p>
                </div>
                <div className="flex flex-wrap items-center justify-center gap-2.5 pt-1">
                  <button
                    type="button"
                    onClick={onOpenSeasonSummary}
                    className="min-h-[42px] inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-amber-400 hover:bg-amber-300 text-slate-950 font-bold text-xs transition-colors whitespace-nowrap cursor-pointer"
                  >
                    <Trophy className="w-3.5 h-3.5" />
                    Abrir Resumo &amp; Virada
                  </button>
                  <button
                    type="button"
                    onClick={() => onNavigate('competitions')}
                    className="min-h-[42px] inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 font-semibold text-xs transition-colors whitespace-nowrap cursor-pointer"
                  >
                    Classificação Final
                  </button>
                </div>
              </div>
            ) : nextFixture && nextHomeClub && nextAwayClub ? (
              <div className="p-4 sm:p-5 space-y-4">
                {/* Competition & Date Header */}
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
                  <div className="flex items-center gap-2 min-w-0">
                    <CompetitionBadge competition={nextComp} size="xs" />
                    <span className="text-slate-200 font-medium truncate">
                      {nextComp?.nome} ·{' '}
                      {nextFixture.fase
                        ? `${nextFixture.fase}${
                            nextFixture.perna === 1
                              ? ' (Ida)'
                              : nextFixture.perna === 2
                                ? ' (Volta)'
                                : ''
                          }`
                        : `Rodada ${nextFixture.rodada}`}
                    </span>
                  </div>
                  <span className="font-mono text-[11px] sm:text-xs text-slate-400 tabular-nums inline-flex items-center gap-1.5 shrink-0">
                    <Calendar className="w-3.5 h-3.5 text-slate-500" />
                    {formatDateBR(nextFixture.data)} às {nextFixture.horario}
                  </span>
                </div>

                {/* Matchup Box — Zero Overlap on Mobile */}
                <div className="rounded-xl bg-[#0B0F17]/75 border border-slate-800/70 px-3 sm:px-5 py-4 space-y-3">
                  <div className="grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-3 sm:gap-5">
                    <div className="flex flex-col items-center text-center gap-2 min-w-0">
                      <ClubBadge club={nextHomeClub} size="lg" />
                      <div className="w-full min-w-0">
                        <div className="font-semibold text-xs sm:text-sm text-slate-100 leading-tight line-clamp-2">
                          {nextHomeClub.nome}
                        </div>
                        <div className="text-[10px] sm:text-xs text-slate-500 mt-0.5">Mandante</div>
                      </div>
                    </div>

                    <div className="px-1.5 text-center shrink-0">
                      <div className="font-mono text-base sm:text-2xl font-bold text-slate-500 tracking-widest">
                        VS
                      </div>
                    </div>

                    <div className="flex flex-col items-center text-center gap-2 min-w-0">
                      <ClubBadge club={nextAwayClub} size="lg" />
                      <div className="w-full min-w-0">
                        <div className="font-semibold text-xs sm:text-sm text-slate-100 leading-tight line-clamp-2">
                          {nextAwayClub.nome}
                        </div>
                        <div className="text-[10px] sm:text-xs text-slate-500 mt-0.5">Visitante</div>
                      </div>
                    </div>
                  </div>

                  {/* Dedicated Centered Stadium Line */}
                  <div className="pt-2.5 border-t border-slate-800/70 flex items-center justify-center gap-1.5 text-[11px] sm:text-xs text-slate-400">
                    <MapPin className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                    <span className="truncate">{nextFixture.estadio}</span>
                  </div>
                </div>

                {/* Tactics + Clean Responsive Action Grid */}
                <div className="space-y-3">
                  <div className="text-[11px] sm:text-xs text-slate-400 flex flex-wrap items-center gap-x-1.5 gap-y-0.5">
                    <span>Tática:</span>
                    <strong className="font-mono text-slate-200">{userClub.tatica.formacao}</strong>
                    <span className="text-slate-600" aria-hidden="true">·</span>
                    <span>{userClub.tatica.mentalidade}</span>
                    <span className="text-slate-600" aria-hidden="true">·</span>
                    <span>{userClub.tatica.estiloPasse ?? 'Misto'}</span>
                    <span className="text-slate-600" aria-hidden="true">·</span>
                    <span>{userClub.tatica.marcacao ?? 'Normal'}</span>
                  </div>

                  <div className="grid grid-cols-2 sm:flex sm:flex-wrap sm:items-center sm:justify-end gap-2">
                    <button
                      type="button"
                      onClick={onAdvanceDate}
                      className="min-h-[42px] inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl bg-slate-800/90 hover:bg-slate-700 border border-slate-700/80 text-slate-100 font-semibold text-xs transition-colors whitespace-nowrap cursor-pointer"
                    >
                      <CalendarClock className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                      <span>
                        <span className="sm:hidden">Avançar Data</span>
                        <span className="hidden sm:inline">
                          {career.temporada.dataAtual < nextFixture.data
                            ? 'Avançar Data até Jogo'
                            : 'Avançar Data'}
                        </span>
                      </span>
                    </button>
                    <button
                      type="button"
                      onClick={onSimulateRound}
                      className="min-h-[42px] inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl bg-slate-800/90 hover:bg-slate-700 border border-slate-700/80 text-slate-100 font-semibold text-xs transition-colors whitespace-nowrap cursor-pointer"
                    >
                      <FastForward className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                      Simular Rodada
                    </button>
                    <button
                      type="button"
                      onClick={() => onNavigate('matchday')}
                      className="col-span-2 sm:col-span-1 min-h-[44px] sm:min-h-[42px] inline-flex items-center justify-center gap-2 px-4 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold text-xs transition-colors whitespace-nowrap cursor-pointer"
                    >
                      Ir para Dia de Jogo
                      <ArrowRight className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              </div>
            ) : (
              <div className="p-8 text-center text-sm text-slate-400">
                Nenhuma partida agendada no calendário atual.
              </div>
            )}
          </section>

          {/* Key Players Table */}
          <section className="bg-[#121824] border border-slate-800/90 rounded-2xl overflow-hidden">
            <div className="px-4 sm:px-5 py-3.5 border-b border-slate-800/80 flex items-center justify-between gap-3">
              <h3 className="text-sm font-semibold text-slate-100 truncate">
                <span className="sm:hidden">Principais Jogadores</span>
                <span className="hidden sm:inline">Principais Jogadores do Elenco</span>
              </h3>
              <button
                type="button"
                onClick={() => onNavigate('squad')}
                className="text-xs text-emerald-400 hover:text-emerald-300 inline-flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <span className="sm:hidden">Elenco ({userPlayers.length})</span>
                <span className="hidden sm:inline">Elenco Completo ({userPlayers.length})</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs sm:text-sm">
                <thead>
                  <tr className="border-b border-slate-800/80 text-[11px] sm:text-xs text-slate-400">
                    <th className="py-2.5 pl-4 sm:pl-5 pr-1.5 font-medium">#</th>
                    <th className="py-2.5 px-2 font-medium">Jogador</th>
                    <th className="py-2.5 px-2 font-medium">
                      <GlossaryTerm term="Pos" />
                    </th>
                    <th className="py-2.5 px-2 font-medium text-right">
                      <GlossaryTerm term="Id" />
                    </th>
                    <th className="py-2.5 px-2 font-medium text-right">
                      <GlossaryTerm term="OVR" />
                    </th>
                    <th className="py-2.5 pl-2 pr-4 sm:pr-5 font-medium text-right">Valor</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/60">
                  {topPlayers.map((player) => (
                    <tr key={player.id} className="hover:bg-slate-800/30 transition-colors">
                      <td className="py-2.5 pl-4 sm:pl-5 pr-1.5 font-mono text-[11px] sm:text-xs text-slate-500 tabular-nums">
                        {player.numeroCamisa}
                      </td>
                      <td className="py-2.5 px-2 font-medium text-slate-100 whitespace-nowrap">
                        {isAdmin ? (
                          <button
                            type="button"
                            onClick={() => {
                              setPhotoModalPlayer(player);
                              setPhotoDraft(player.photoUrl ?? '');
                              setPhotoError(null);
                            }}
                            title="Clique para editar URL da foto do atleta"
                            className="inline-flex items-center gap-2 sm:gap-2.5 group cursor-pointer text-left"
                          >
                            <PlayerAvatar player={player} club={userClub} size="sm" />
                            <span className="group-hover:text-emerald-300 transition-colors text-xs sm:text-sm">
                              {player.nome}
                              {userClub.tatica.capitaoId === player.id && (
                                <span className="ml-1.5 text-[11px] text-amber-400 font-mono">(C)</span>
                              )}
                            </span>
                          </button>
                        ) : (
                          <div className="inline-flex items-center gap-2 sm:gap-2.5 text-left">
                            <PlayerAvatar player={player} club={userClub} size="sm" />
                            <span className="text-xs sm:text-sm">
                              {player.nome}
                              {userClub.tatica.capitaoId === player.id && (
                                <span className="ml-1.5 text-[11px] text-amber-400 font-mono">(C)</span>
                              )}
                            </span>
                          </div>
                        )}
                      </td>
                      <td className={`py-2.5 px-2 font-mono text-[11px] sm:text-xs font-semibold ${getPositionTextColor(player.posicao)}`}>
                        {player.posicao}
                      </td>
                      <td className="py-2.5 px-2 text-right font-mono text-[11px] sm:text-xs text-slate-400 tabular-nums">
                        {player.idade}
                      </td>
                      <td className={`py-2.5 px-2 text-right font-mono text-xs sm:text-sm font-bold tabular-nums ${getOverallTextColor(player.overall)}`}>
                        {player.overall}
                      </td>
                      <td className="py-2.5 pl-2 pr-4 sm:pr-5 text-right font-mono text-[11px] sm:text-xs text-slate-300 tabular-nums whitespace-nowrap">
                        {formatCurrencyBRL(player.valorMercado, true)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <AcronymLegend
              items={[
                { term: 'Pos', meaning: 'Posição' },
                { term: 'Id', meaning: 'Idade' },
                { term: 'OVR', meaning: 'Overall (nota geral)' },
              ]}
            />
          </section>
        </div>

        {/* Right Column (5 cols): Mini Standings + Squad Composition */}
        <div className="lg:col-span-5 space-y-5 sm:space-y-6">
          {/* Mini League Table */}
          <section className="bg-[#121824] border border-slate-800/90 rounded-2xl overflow-hidden">
            <div className="px-4 sm:px-5 py-3.5 border-b border-slate-800/80 flex items-center justify-between gap-3">
              <h3 className="text-sm font-semibold text-slate-100 truncate">
                Tabela — {leagueComp?.nomeCurto ?? `Série ${userClub.divisao}`}
              </h3>
              <button
                type="button"
                onClick={() => onNavigate('competitions')}
                className="text-xs text-emerald-400 hover:text-emerald-300 inline-flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <span className="sm:hidden">Completa</span>
                <span className="hidden sm:inline">Tabela Completa</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-slate-800/80 text-slate-400">
                    <th className="py-2.5 pl-4 pr-2 font-medium w-8">#</th>
                    <th className="py-2.5 px-2 font-medium">Clube</th>
                    <th className="py-2.5 px-2 font-medium text-right">
                      <GlossaryTerm term="J" />
                    </th>
                    <th className="py-2.5 px-2 font-medium text-right">
                      <GlossaryTerm term="SG" />
                    </th>
                    <th className="py-2.5 pl-2 pr-4 font-medium text-right">
                      <GlossaryTerm term="PTS" />
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/50">
                  {miniTable.map((row) => {
                    const club = clubMap.get(row.clubId);
                    if (!club) return null;
                    const isUser = club.id === userClub.id;
                    return (
                      <tr
                        key={row.clubId}
                        className={isUser ? 'bg-emerald-500/10' : 'hover:bg-slate-800/30'}
                      >
                        <td className="py-2 pl-4 pr-2 font-mono text-slate-400 tabular-nums">
                          {row.posicao}
                        </td>
                        <td className="py-2 px-2">
                          <div className="flex items-center gap-2 min-w-0">
                            <ClubBadge club={club} size="xs" />
                            <span
                              className={`truncate ${
                                isUser ? 'font-semibold text-emerald-300' : 'text-slate-200'
                              }`}
                            >
                              {club.nome}
                            </span>
                          </div>
                        </td>
                        <td className="py-2 px-2 text-right font-mono text-slate-400 tabular-nums">
                          {row.jogos}
                        </td>
                        <td className="py-2 px-2 text-right font-mono text-slate-400 tabular-nums">
                          {row.saldoGols > 0 ? `+${row.saldoGols}` : row.saldoGols}
                        </td>
                        <td className="py-2 pl-2 pr-4 text-right font-mono font-bold text-slate-100 tabular-nums">
                          {row.pontos}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <AcronymLegend
              items={[
                { term: 'J', meaning: 'Jogos' },
                { term: 'SG', meaning: 'Saldo de Gols' },
                { term: 'PTS', meaning: 'Pontos' },
              ]}
            />
          </section>

          {/* Squad Distribution & Financials Summary */}
          <section className="bg-[#121824] border border-slate-800/90 rounded-2xl p-4 sm:p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold text-slate-100">Distribuição do Elenco</h3>
              <span className="font-mono text-xs text-slate-400 tabular-nums">
                {summary.totalJogadores} jogadores
              </span>
            </div>

            <div className="grid grid-cols-5 gap-2 text-center pt-1">
              {(['GOL', 'ZAG', 'LAT', 'MEI', 'ATA'] as const).map((pos) => (
                <div key={pos} className="bg-[#0B0F17] border border-slate-800/80 rounded-xl py-2.5 px-1">
                  <div className={`font-mono text-[11px] sm:text-xs font-semibold ${getPositionTextColor(pos)}`}>
                    <GlossaryTerm term={pos} />
                  </div>
                  <div className="font-mono text-base sm:text-lg font-bold text-slate-100 mt-0.5 tabular-nums">
                    {summary.contagemPorPosicao[pos]}
                  </div>
                </div>
              ))}
            </div>

            <div className="pt-3 border-t border-slate-800/80 space-y-2 text-xs">
              <div className="flex items-center justify-between gap-2">
                <span className="text-slate-400">Valor total de mercado</span>
                <span className="font-mono font-semibold text-slate-200 tabular-nums whitespace-nowrap">
                  {formatCurrencyBRL(summary.valorElenco, true)}
                </span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-slate-400">Folha salarial mensal</span>
                <span className="font-mono font-semibold text-slate-200 tabular-nums whitespace-nowrap">
                  {formatCurrencyBRL(summary.folhaMensal, true)}
                </span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-slate-400">Atletas da base / coringas</span>
                <span className="font-mono text-slate-200 tabular-nums">
                  {userPlayers.filter((p) => p.ehBaseOuCoringa).length}
                </span>
              </div>
            </div>
          </section>

          {/* Boletim de Notícias & Clube */}
          <section className="bg-[#121824] border border-slate-800/90 rounded-2xl overflow-hidden">
            <div className="px-4 sm:px-5 py-3.5 border-b border-slate-800/80 flex flex-wrap items-center justify-between gap-2.5">
              <h3 className="text-sm font-semibold text-slate-100 inline-flex items-center gap-2 whitespace-nowrap">
                <Newspaper className="w-4 h-4 text-emerald-400 shrink-0" />
                Boletim de Notícias
              </h3>
              <div
                role="group"
                aria-label="Filtrar notícias"
                className="flex items-center gap-1 bg-[#0B0F17] border border-slate-800 rounded-lg p-0.5 text-xs"
              >
                {(
                  [
                    { id: 'ALL', label: 'Todas' },
                    { id: 'PITCH', label: 'Campo' },
                    { id: 'MARKET', label: 'Mercado' },
                  ] as const
                ).map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    aria-pressed={newsFilter === tab.id}
                    onClick={() => setNewsFilter(tab.id)}
                    className={`min-h-[38px] sm:min-h-[30px] px-2.5 py-1 rounded-md font-medium transition-colors cursor-pointer ${
                      newsFilter === tab.id
                        ? 'bg-slate-800 text-slate-100'
                        : 'text-slate-300 hover:text-white'
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>
            </div>
            {recentNews.length === 0 ? (
              <EmptyStateCard
                compact
                icon={Newspaper}
                title={
                  newsFilter === 'ALL'
                    ? 'Nenhuma notícia publicada ainda'
                    : 'Nenhuma notícia nesta categoria'
                }
                description={
                  newsFilter === 'ALL'
                    ? 'Dispute rodadas ou negocie no Mercado para acompanhar resultados, destaques, base, departamento médico e transferências.'
                    : 'Alterne para "Todas" ou avance a temporada para ver eventos desta categoria.'
                }
                actions={
                  newsFilter !== 'ALL'
                    ? [
                        {
                          label: 'Mostrar Todas',
                          onClick: () => setNewsFilter('ALL'),
                          variant: 'primary',
                        },
                      ]
                    : [
                        {
                          label: 'Ir para Dia de Jogo',
                          onClick: () => onNavigate('matchday'),
                          variant: 'primary',
                        },
                      ]
                }
              />
            ) : (
              <div className="divide-y divide-slate-800/60 max-h-[540px] overflow-y-auto">
                {recentNews.map((item) => {
                  const newsPlayer = item.playerId ? playerMap.get(item.playerId) : undefined;
                  const newsClub = item.clubId ? clubMap.get(item.clubId) : userClub;
                  const badgeColor =
                    item.tipo === 'CONTRATACAO' || item.tipo === 'PATROCINIO' || item.tipo === 'BASE'
                      ? 'text-emerald-400'
                      : item.tipo === 'PROPOSTA' ||
                          item.tipo === 'VENDA' ||
                          item.tipo === 'SUSPENSAO' ||
                          item.tipo === 'RECORDE'
                        ? 'text-amber-400'
                        : item.tipo === 'INSATISFACAO' ||
                            item.tipo === 'LESAO' ||
                            item.tipo === 'FINANCEIRO'
                          ? 'text-rose-400'
                          : item.tipo === 'DIRETORIA'
                            ? 'text-amber-300'
                            : 'text-sky-400';
                  const badgeLabel =
                    item.tipo === 'CONTRATACAO'
                      ? 'Contratação Oficial'
                      : item.tipo === 'PROPOSTA'
                        ? 'Proposta Recebida'
                        : item.tipo === 'VENDA'
                          ? 'Venda Concluída'
                          : item.tipo === 'PATROCINIO'
                            ? 'Patrocínio Master'
                            : item.tipo === 'RENOVACAO'
                              ? 'Renovação Oficial'
                              : item.tipo === 'LESAO'
                                ? 'Departamento Médico'
                                : item.tipo === 'SUSPENSAO'
                                  ? 'Suspensão'
                                  : item.tipo === 'FINANCEIRO'
                                    ? 'Alerta Financeiro'
                                    : item.tipo === 'INSATISFACAO'
                                      ? 'Alerta no Elenco'
                                      : item.tipo === 'RESULTADO'
                                        ? 'Resultado da Rodada'
                                        : item.tipo === 'DESTAQUE'
                                          ? 'Destaque em Campo'
                                          : item.tipo === 'RECORDE'
                                            ? 'Marca & Recorde'
                                            : item.tipo === 'BASE'
                                              ? 'Categorias de Base'
                                              : item.tipo === 'DIRETORIA'
                                                ? 'Diretoria'
                                                : 'Clube';

                  return (
                    <div key={item.id} className="p-4 flex items-start gap-3">
                      {newsPlayer ? (
                        <PlayerAvatar player={newsPlayer} club={newsClub} size="sm" />
                      ) : (
                        <ClubBadge club={newsClub ?? userClub} size="sm" />
                      )}
                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="flex items-center justify-between gap-2 text-[10px]">
                          <span className={`font-mono font-bold uppercase ${badgeColor}`}>
                            {badgeLabel}
                          </span>
                          <span className="font-mono text-slate-500">
                            {formatDateShortBR(item.data)}
                          </span>
                        </div>
                        <div className="text-xs font-semibold text-slate-100 leading-snug">
                          {item.titulo}
                        </div>
                        <p className="text-[11px] text-slate-400 leading-relaxed">{item.resumo}</p>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        </div>
      </div>

      {/* Quick Club Logo URL Modal */}
      {logoModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-[#121824] border border-slate-700 rounded-xl w-full max-w-md p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-slate-100">
                Editar Escudo — {userClub.nome}
              </h3>
              <button
                type="button"
                onClick={() => setLogoModalOpen(false)}
                aria-label="Fechar edição de escudo"
                className="p-1 text-slate-400 hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="flex items-center gap-4">
              <ClubBadge
                club={{ ...userClub, logoUrl: previewLogoUrl || undefined }}
                size="lg"
              />
              <div className="flex-1 space-y-1.5">
                <label className="block text-xs text-slate-400">
                  Link da Imagem (PNG, JPG, WebP, SVG ou share.google)
                </label>
                <input
                  type="url"
                  value={logoDraft}
                  onChange={(e) => {
                    setLogoDraft(e.target.value);
                    setLogoError(null);
                  }}
                  placeholder="https://... ou https://share.google/..."
                  className="w-full bg-[#0B0F17] border border-slate-700 rounded-lg px-3 py-2 text-xs text-slate-100 focus:outline-none focus:border-emerald-500"
                />
              </div>
            </div>
            {logoError && <p className="text-xs text-rose-400">{logoError}</p>}
            <p className="text-[11px] text-slate-500">
              Suporta links diretos de imagem e links compartilhados do Google (share.google / Drive). Deixe em branco para restaurar o escudo vetorial.
            </p>
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setLogoModalOpen(false)}
                disabled={savingLogo}
                className="px-3.5 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 disabled:opacity-50 text-xs text-slate-200 cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={savingLogo}
                onClick={async () => {
                  setSavingLogo(true);
                  setLogoError(null);
                  try {
                    const res = await prepareImageUrlForSave(logoDraft);
                    if (!res.ok) {
                      setLogoError(res.error ?? 'Link de imagem inválido.');
                      return;
                    }
                    onUpdateClubLogoUrl(userClub.id, res.url);
                    setLogoModalOpen(false);
                  } finally {
                    setSavingLogo(false);
                  }
                }}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-emerald-500 hover:bg-emerald-400 disabled:opacity-60 text-slate-950 font-semibold text-xs cursor-pointer"
              >
                {savingLogo ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Check className="w-3.5 h-3.5" />
                )}
                {savingLogo ? 'Resolvendo...' : 'Salvar Escudo'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Quick Player Photo URL Modal */}
      {photoModalPlayer && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-[#121824] border border-slate-700 rounded-xl w-full max-w-md p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-slate-100">
                Editar Foto — {photoModalPlayer.nome}
              </h3>
              <button
                type="button"
                onClick={() => setPhotoModalPlayer(null)}
                aria-label="Fechar edição de foto"
                className="p-1 text-slate-400 hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="flex items-center gap-4">
              <PlayerAvatar
                player={{ ...photoModalPlayer, photoUrl: previewPhotoUrl || undefined }}
                club={userClub}
                size="lg"
              />
              <div className="flex-1 space-y-1.5">
                <label className="block text-xs text-slate-400">
                  URL da Foto (JPG, PNG, WebP ou share.google)
                </label>
                <input
                  type="url"
                  value={photoDraft}
                  onChange={(e) => {
                    setPhotoDraft(e.target.value);
                    setPhotoError(null);
                  }}
                  placeholder="https://... ou https://share.google/..."
                  className="w-full bg-[#0B0F17] border border-slate-700 rounded-lg px-3 py-2 text-xs text-slate-100 focus:outline-none focus:border-emerald-500"
                />
              </div>
            </div>
            {photoError && <p className="text-xs text-rose-400">{photoError}</p>}
            <p className="text-[11px] text-slate-500">
              Links do Google Imagens (share.google) e Google Drive são convertidos automaticamente para a imagem real.
            </p>
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setPhotoModalPlayer(null)}
                disabled={savingPhoto}
                className="px-3.5 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 disabled:opacity-50 text-xs text-slate-200 cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={savingPhoto}
                onClick={async () => {
                  setSavingPhoto(true);
                  setPhotoError(null);
                  try {
                    const res = await prepareImageUrlForSave(photoDraft);
                    if (!res.ok) {
                      setPhotoError(res.error ?? 'Link de imagem inválido.');
                      return;
                    }
                    onUpdatePlayerPhotoUrl(photoModalPlayer.id, res.url);
                    setPhotoModalPlayer(null);
                  } finally {
                    setSavingPhoto(false);
                  }
                }}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-emerald-500 hover:bg-emerald-400 disabled:opacity-60 text-slate-950 font-semibold text-xs cursor-pointer"
              >
                {savingPhoto ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Check className="w-3.5 h-3.5" />
                )}
                {savingPhoto ? 'Resolvendo...' : 'Salvar Foto'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
