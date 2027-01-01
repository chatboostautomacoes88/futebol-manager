import { Fragment, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeftRight,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Eye,
  FileSignature,
  Handshake,
  HelpCircle,
  Pencil,
  Repeat2,
  Search,
  Sparkles,
  Tag,
  Trash2,
  UserCheck,
  X,
} from 'lucide-react';
import {
  CareerSave,
  Club,
  Division,
  IncomingTransferOffer,
  Player,
  PlayerPosition,
  PlayerTransferRequest,
} from '../../types';
import { usePersistedState } from '../../utils/uiPersistence';
import { evaluatePayrollHealthImpact, syncCareerFinancialHealth } from '../../engine/financeEngine';
import {
  formatCurrencyBRL,
  formatCurrencyEUR,
  getAttributeTextColor,
  getOverallTextColor,
  getPositionFullName,
  getPositionTextColor,
} from '../../engine/formatters';
import {
  CompletedLoanInPayload,
  CompletedRenewalPayload,
  CompletedTransferPayload,
  getPlayerMarketValueEUR,
  getPlayerReleaseClauseBRL,
  isFreeAgentPlayer,
} from '../../engine/transferNegotiation';
import {
  DirectSaleMode,
  MIN_USER_SQUAD_SIZE,
  evaluateDirectSaleOptions,
  getTransferWindowStatus,
} from '../../engine/transferWindow';
import { getLoanRecallBreakFeeBRL } from '../../engine/developmentEngine';
import { AcronymLegend, GlossaryTerm } from '../GlossaryTerm';
import { ClubBadge } from '../ClubBadge';
import { FreeNumericInput } from '../FreeNumericInput';
import { PlayerAvatar } from '../PlayerAvatar';
import { TransferNegotiationModal } from './TransferNegotiationModal';
import { ContractRenewalModal } from './ContractRenewalModal';
import { LoanOutModal } from './LoanOutModal';
import {
  computeListedPlayers,
  computeListingSuggestions,
  computeScoutingRumors,
  formatOfferDeadline,
} from './marketClubIntel';
import { ListPlayerSheet, MarketFeedSheet } from './MarketSheets';

interface MarketViewProps {
  career: CareerSave;
  userClub: Club;
  isAdmin?: boolean;
  onCompleteTransfer: (payload: CompletedTransferPayload) => boolean | void;
  onCompleteLoanIn?: (payload: CompletedLoanInPayload) => boolean | void;
  onExerciseLoanBuyOption?: (playerId: string) => void;
  onRecallLoanedPlayer?: (playerId: string) => void;
  onCompleteContractRenewal?: (payload: CompletedRenewalPayload) => boolean | void;
  onRenewalFailedTransferRequest?: (playerId: string, reason: string) => void;
  onRespondTransferRequest?: (requestId: string, action: 'LIST' | 'REJECT') => void;
  onSellPlayer: (playerId: string, mode?: DirectSaleMode) => boolean | void;
  onAcceptOffer?: (offerId: string) => void;
  onRejectOffer?: (offerId: string) => void;
  onCounterOffer?: (offerId: string, requestedValueBRL: number) => void;
  onToggleTransferList: (
    playerId: string,
    options?: { askingPriceBRL?: number; forceList?: boolean }
  ) => void;
  onToggleLoanList?: (playerId: string) => void;
  onLoanOutPlayer?: (
    playerId: string,
    destinationClubId: string,
    wageCoveragePct: number,
    opcaoCompraBRL: number | null,
    taxaEmprestimoBRL: number
  ) => boolean | void;
  onNavigateToFinances?: () => void;
}

type MarketTab = 'search' | 'offers' | 'own';
type SearchScope = 'ALL' | 'CLUBS' | 'FREE';

const PAGE_SIZE = 25;

export function MarketView({
  career,
  userClub,
  isAdmin: _isAdmin = false,
  onCompleteTransfer,
  onCompleteLoanIn,
  onExerciseLoanBuyOption,
  onRecallLoanedPlayer,
  onCompleteContractRenewal,
  onRenewalFailedTransferRequest,
  onRespondTransferRequest,
  onSellPlayer,
  onAcceptOffer,
  onRejectOffer,
  onCounterOffer,
  onToggleTransferList,
  onToggleLoanList,
  onLoanOutPlayer,
  onNavigateToFinances,
}: MarketViewProps) {
  const [tab, setTab] = usePersistedState<MarketTab>('market_tab_v2', 'search', [
    'search',
    'offers',
    'own',
  ]);
  const [searchScope, setSearchScope] = useState<SearchScope>('ALL');
  const [windowDetailsOpen, setWindowDetailsOpen] = useState(false);
  const [howItWorksOpen, setHowItWorksOpen] = useState(false);
  const [feedSheetOpen, setFeedSheetOpen] = useState(false);
  const [listSheetOpen, setListSheetOpen] = useState(false);
  const [listSheetInitialPlayer, setListSheetInitialPlayer] = useState<Player | null>(null);
  const [loansExpanded, setLoansExpanded] = useState(false);

  const [counterOfferDrafts, setCounterOfferDrafts] = useState<Record<string, number>>({});
  const [activeCounterOfferId, setActiveCounterOfferId] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [posFilter, setPosFilter] = useState<'ALL' | PlayerPosition>('ALL');
  const [divFilter, setDivFilter] = useState<'ALL' | Division>('ALL');
  const [maxAge, setMaxAge] = useState<number>(40);
  const [minOvr, setMinOvr] = useState<number>(50);
  const [affordableOnly, setAffordableOnly] = useState<boolean>(false);
  const [page, setPage] = useState<number>(1);
  const [negotiatingPlayer, setNegotiatingPlayer] = useState<Player | null>(null);
  const [renewingPlayer, setRenewingPlayer] = useState<Player | null>(null);
  const [loaningOutPlayer, setLoaningOutPlayer] = useState<Player | null>(null);
  const [confirmRecallPlayerId, setConfirmRecallPlayerId] = useState<string | null>(null);
  const [confirmSellPlayer, setConfirmSellPlayer] = useState<Player | null>(null);
  const [inspectedPlayerId, setInspectedPlayerId] = useState<string | null>(null);
  const [expandedPlayerId, setExpandedPlayerId] = useState<string | null>(null);

  const clubMap = useMemo(
    () => new Map(career.clubes.map((c) => [c.id, c])),
    [career.clubes]
  );

  const playerMap = useMemo(
    () => new Map(career.jogadores.map((p) => [p.id, p])),
    [career.jogadores]
  );

  const userSquadPlayers = useMemo(
    () => career.jogadores.filter((p) => p.clubId === userClub.id),
    [career.jogadores, userClub.id]
  );
  const userSquadCount = userSquadPlayers.length;

  const freeAgentsCount = useMemo(
    () => career.jogadores.filter((p) => isFreeAgentPlayer(p)).length,
    [career.jogadores]
  );
  const otherClubsPlayersCount = career.jogadores.length - userSquadCount - freeAgentsCount;

  const payrollHealth = useMemo(
    () =>
      evaluatePayrollHealthImpact(userClub, userSquadPlayers, 0, {
        activeSponsor: career.patrocinioAtivo,
        allPlayers: career.jogadores,
      }),
    [userClub, userSquadPlayers, career.patrocinioAtivo, career.jogadores]
  );

  const windowStatus = useMemo(
    () => getTransferWindowStatus(career.temporada.dataAtual),
    [career.temporada.dataAtual]
  );

  const pendingOffers: IncomingTransferOffer[] = useMemo(
    () => (career.propostasRecebidas ?? []).filter((o) => o.status === 'PENDENTE'),
    [career.propostasRecebidas]
  );

  const pendingTransferRequests: PlayerTransferRequest[] = useMemo(
    () =>
      (career.pedidosTransferencia ?? []).filter(
        (r) =>
          r.status === 'PENDENTE' &&
          career.jogadores.some((p) => p.id === r.playerId && p.clubId === userClub.id)
      ),
    [career.pedidosTransferencia, career.jogadores, userClub.id]
  );

  const loanedInPlayers = useMemo(
    () =>
      career.jogadores.filter(
        (p) => p.clubId === userClub.id && p.emprestimo?.clubeDestinoId === userClub.id
      ),
    [career.jogadores, userClub.id]
  );

  const loanedOutPlayers = useMemo(
    () =>
      career.jogadores.filter(
        (p) => p.emprestimo?.clubeOrigemId === userClub.id && p.clubId !== userClub.id
      ),
    [career.jogadores, userClub.id]
  );
  const totalLoansCount = loanedInPlayers.length + loanedOutPlayers.length;

  const marketFeedRecords = useMemo(
    () => career.movimentacoesMercado ?? [],
    [career.movimentacoesMercado]
  );

  const activeObligations = useMemo(
    () => career.obrigacoesTransferencia ?? [],
    [career.obrigacoesTransferencia]
  );

  const financialHealth = useMemo(() => syncCareerFinancialHealth(career), [career]);
  const transferBan = financialHealth.transferBan;
  const isBanActive = Boolean(transferBan?.ativo);

  // Dados reais do clube para a aba Propostas
  const listedPlayers = useMemo(
    () => computeListedPlayers(userSquadPlayers, career.temporada.dataAtual),
    [userSquadPlayers, career.temporada.dataAtual]
  );

  const scoutingRumors = useMemo(
    () =>
      computeScoutingRumors(
        career,
        userClub,
        userSquadPlayers,
        pendingOffers,
        windowStatus.isMarketOpen
      ),
    [career, userClub, userSquadPlayers, pendingOffers, windowStatus.isMarketOpen]
  );

  const listingSuggestions = useMemo(
    () => computeListingSuggestions(userClub, userSquadPlayers, career.temporada.ano),
    [userClub, userSquadPlayers, career.temporada.ano]
  );

  const filteredPlayers = useMemo(() => {
    const q = search.trim().toLowerCase();
    return career.jogadores
      .filter((p) => {
        const isFree = isFreeAgentPlayer(p);
        if (tab === 'search') {
          if (p.clubId === userClub.id) return false;
          if (searchScope === 'CLUBS' && isFree) return false;
          if (searchScope === 'FREE' && !isFree) return false;
          if (p.idade > maxAge) return false;
          if (p.overall < minOvr) return false;
          if (affordableOnly && !isFree && p.valorMercado * 0.5 > userClub.orcamentoAtual) {
            return false;
          }
          const club = isFree ? undefined : clubMap.get(p.clubId);
          if (searchScope !== 'FREE' && divFilter !== 'ALL') {
            if (isFree || club?.divisao !== divFilter) return false;
          }
        } else if (tab === 'own') {
          if (p.clubId !== userClub.id) return false;
        } else {
          return false;
        }

        if (posFilter !== 'ALL' && p.posicao !== posFilter) return false;
        if (q) {
          const club = isFree ? undefined : clubMap.get(p.clubId);
          return (
            p.nome.toLowerCase().includes(q) ||
            (club?.nome.toLowerCase().includes(q) ?? false) ||
            (club?.sigla.toLowerCase().includes(q) ?? false)
          );
        }
        return true;
      })
      .sort((a, b) => b.overall - a.overall || a.idade - b.idade);
  }, [
    career.jogadores,
    tab,
    searchScope,
    userClub.id,
    userClub.orcamentoAtual,
    posFilter,
    maxAge,
    minOvr,
    affordableOnly,
    divFilter,
    clubMap,
    search,
  ]);

  const totalPages = Math.max(1, Math.ceil(filteredPlayers.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const pageItems = filteredPlayers.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE);

  const inspectedPlayer = useMemo(
    () => (inspectedPlayerId ? playerMap.get(inspectedPlayerId) ?? null : null),
    [playerMap, inspectedPlayerId]
  );

  const directSaleEval = useMemo(
    () => (confirmSellPlayer ? evaluateDirectSaleOptions(career, confirmSellPlayer) : null),
    [career, confirmSellPlayer]
  );

  const openListSheet = (player: Player | null = null) => {
    setListSheetInitialPlayer(player);
    setListSheetOpen(true);
  };

  // Texto único da linha de contexto da janela (aparece UMA ÚNICA VEZ em toda a tela)
  const compactWindowHeadline = windowStatus.isMarketOpen
    ? windowStatus.daysUntilClose === 0
      ? 'Janela aberta · fecha hoje'
      : `Janela aberta · fecha em ${windowStatus.daysUntilClose} ${
          windowStatus.daysUntilClose === 1 ? 'dia' : 'dias'
        }`
    : `Janela fechada · abre ${windowStatus.nextOpenDateBR}`;

  const switchTab = (next: MarketTab) => {
    setTab(next);
    setPage(1);
    setExpandedPlayerId(null);
  };

  return (
    <div className="flex flex-col gap-2.5 sm:gap-3">
      {/* 1. TOPO COMPACTO: LINHA DE CONTEXTO SEM CORTE (quebra em 2 linhas se preciso, nunca reticências) */}
      <section className="bg-[#121824] border border-slate-800/90 rounded-2xl overflow-hidden">
        <div className="px-3 py-1.5 sm:px-3.5 sm:py-2 flex flex-wrap items-center justify-between gap-x-2 gap-y-1 text-[11px] sm:text-xs">
          <button
            type="button"
            onClick={() => setWindowDetailsOpen((v) => !v)}
            aria-expanded={windowDetailsOpen}
            className="min-h-[34px] flex items-center gap-1.5 text-left cursor-pointer group"
          >
            <span
              className={`w-2 h-2 rounded-full shrink-0 ${
                windowStatus.isMarketOpen ? 'bg-emerald-400' : 'bg-amber-400'
              }`}
              aria-hidden="true"
            />
            <span
              className={`font-semibold leading-snug ${
                windowStatus.isMarketOpen ? 'text-emerald-300' : 'text-amber-300'
              }`}
            >
              {compactWindowHeadline}
            </span>
            {windowDetailsOpen ? (
              <ChevronUp className="w-3.5 h-3.5 text-slate-400 shrink-0" aria-hidden="true" />
            ) : (
              <ChevronDown className="w-3.5 h-3.5 text-slate-400 shrink-0" aria-hidden="true" />
            )}
          </button>

          <div className="shrink-0 font-mono tabular-nums whitespace-nowrap">
            <span className="text-slate-400 font-sans text-[11px] mr-1">Caixa</span>
            <span
              className={`font-bold ${
                userClub.orcamentoAtual < 0 ? 'text-rose-400' : 'text-emerald-400'
              }`}
            >
              {formatCurrencyBRL(userClub.orcamentoAtual, true)}
            </span>
          </div>
        </div>

        {/* Detalhe sob demanda ao tocar na linha da janela (datas completas nunca duplicadas fora daqui) */}
        {windowDetailsOpen && (
          <div className="px-3.5 pb-3 pt-2 border-t border-slate-800/80 bg-[#0E131E] text-[11px] text-slate-300 flex flex-col gap-1 leading-snug">
            <div>
              <strong className="text-slate-100">{windowStatus.activeWindowLabel}:</strong>{' '}
              <span className="font-mono text-slate-200">{windowStatus.activeRangeShort}</span>
            </div>
            {windowStatus.isMarketOpen ? (
              <div className="text-slate-400">
                Próxima janela: <span className="font-mono">{windowStatus.nextWindowRangeShort}</span>
              </div>
            ) : (
              <div className="text-slate-400">
                Transferências entre clubes fechadas. Atletas livres e renovações seguem disponíveis.
              </div>
            )}
            {activeObligations.length > 0 && (
              <div className="text-slate-400">
                {activeObligations.length} compromisso(s) ativo(s) em parcelas.
              </div>
            )}
          </div>
        )}
      </section>

      {/* Avisos condicionais SOMENTE quando fora do limite saudável */}
      {isBanActive && transferBan && (
        <div className="bg-rose-950/35 border border-rose-500/45 rounded-xl px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs text-rose-200">
          <div className="flex items-start gap-2 min-w-0 flex-1">
            <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" aria-hidden="true" />
            <span className="leading-snug">
              <strong className="text-rose-100">Transfer Ban ativo</strong> — contratações bloqueadas; vendas e renovações liberadas.
            </span>
          </div>
          {onNavigateToFinances && (
            <button
              type="button"
              onClick={onNavigateToFinances}
              className="min-h-[34px] px-2.5 py-1 rounded-lg bg-rose-500/20 hover:bg-rose-500/30 border border-rose-500/40 text-rose-100 font-semibold text-[11px] whitespace-nowrap cursor-pointer"
            >
              Regularizar
            </button>
          )}
        </div>
      )}

      {payrollHealth.excedeLimite70 && (
        <div
          className={`rounded-xl px-3.5 py-2 flex items-center gap-2 text-xs border leading-snug ${
            payrollHealth.excedeCritico85
              ? 'bg-rose-950/30 border-rose-500/45 text-rose-200'
              : 'bg-amber-950/25 border-amber-500/40 text-amber-200'
          }`}
        >
          <AlertTriangle
            className={`w-3.5 h-3.5 shrink-0 ${
              payrollHealth.excedeCritico85 ? 'text-rose-400' : 'text-amber-400'
            }`}
            aria-hidden="true"
          />
          <span>
            <strong className="text-white">
              Folha em {payrollHealth.percentualAtual}% da receita
            </strong>{' '}
            {payrollHealth.excedeCritico85
              ? '— teto crítico atingido, reduza salários para contratar.'
              : '— acima do limite saudável de 70%.'}
          </span>
        </div>
      )}

      {/* 2. TRÊS ABAS INTEIRAS QUE CABEM EM 360px SEM CORTE */}
      <div
        role="tablist"
        aria-label="Seções do mercado"
        className="grid grid-cols-3 gap-1 p-1 rounded-xl bg-[#0B0F17] border border-slate-800/90"
      >
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'search'}
          onClick={() => switchTab('search')}
          className={`min-h-[44px] px-2 py-2 rounded-lg text-xs font-semibold flex items-center justify-center gap-1 transition-colors cursor-pointer ${
            tab === 'search'
              ? 'bg-emerald-500 text-slate-950 font-bold shadow-sm'
              : 'text-slate-300 hover:text-white hover:bg-slate-800/60'
          }`}
        >
          <span>Buscar</span>
        </button>

        <button
          type="button"
          role="tab"
          aria-selected={tab === 'offers'}
          onClick={() => switchTab('offers')}
          className={`min-h-[44px] px-2 py-2 rounded-lg text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${
            tab === 'offers'
              ? 'bg-emerald-500 text-slate-950 font-bold shadow-sm'
              : 'text-slate-300 hover:text-white hover:bg-slate-800/60'
          }`}
        >
          <span>Propostas</span>
          {pendingOffers.length > 0 && (
            <span
              className={`min-w-[18px] h-[18px] px-1 rounded-full font-mono text-[10px] font-bold flex items-center justify-center leading-none ${
                tab === 'offers'
                  ? 'bg-slate-950 text-emerald-300'
                  : 'bg-amber-400 text-slate-950'
              }`}
            >
              {pendingOffers.length}
            </span>
          )}
        </button>

        <button
          type="button"
          role="tab"
          aria-selected={tab === 'own'}
          onClick={() => switchTab('own')}
          className={`min-h-[44px] px-2 py-2 rounded-lg text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${
            tab === 'own'
              ? 'bg-emerald-500 text-slate-950 font-bold shadow-sm'
              : 'text-slate-300 hover:text-white hover:bg-slate-800/60'
          }`}
        >
          <span>Meu elenco</span>
          {pendingTransferRequests.length > 0 && (
            <span
              className={`min-w-[18px] h-[18px] px-1 rounded-full font-mono text-[10px] font-bold flex items-center justify-center leading-none ${
                tab === 'own'
                  ? 'bg-slate-950 text-rose-300'
                  : 'bg-rose-500 text-white'
              }`}
            >
              {pendingTransferRequests.length}
            </span>
          )}
        </button>
      </div>

      {/* ====================================================================
       * ABA 1: PROPOSTAS (Propostas recebidas + Meu mercado real + Utilidades)
       * ==================================================================== */}
      {tab === 'offers' && (
        <div className="flex flex-col gap-3">
          {/* Bloco Principal: Propostas recebidas ou estado vazio curto com ação na mesma tela */}
          <section className="bg-[#121824] border border-slate-800 rounded-2xl overflow-hidden">
            {pendingOffers.length === 0 ? (
              <div className="p-5 flex flex-col items-center text-center gap-3">
                <p className="text-sm font-semibold text-slate-100">Nenhuma proposta ainda</p>
                {windowStatus.isMarketOpen ? (
                  <button
                    type="button"
                    onClick={() => openListSheet(null)}
                    className="min-h-[44px] px-5 py-2.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold text-xs inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                  >
                    <Tag className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                    <span>Listar jogador</span>
                  </button>
                ) : (
                  <div className="flex flex-col items-center gap-2 max-w-xs">
                    <button
                      type="button"
                      disabled
                      className="min-h-[44px] px-5 py-2.5 rounded-xl bg-slate-800/80 border border-slate-700/80 text-slate-500 font-semibold text-xs inline-flex items-center justify-center gap-1.5 cursor-not-allowed"
                    >
                      <Tag className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                      <span>Listar jogador</span>
                    </button>
                    <p className="text-xs text-slate-400 leading-snug">
                      Janela fechada — você poderá listar jogadores quando ela reabrir em{' '}
                      <span className="font-mono text-slate-200">{windowStatus.nextOpenDateBR}</span>.
                    </p>
                  </div>
                )}
              </div>
            ) : (
              <div>
                <div className="px-4 py-3 border-b border-slate-800/80 flex items-center justify-between gap-2">
                  <h2 className="text-xs font-bold uppercase tracking-wider text-slate-300">
                    Propostas recebidas ({pendingOffers.length})
                  </h2>
                  {windowStatus.isMarketOpen && (
                    <button
                      type="button"
                      onClick={() => openListSheet(null)}
                      className="min-h-[34px] px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-[11px] font-semibold text-slate-200 inline-flex items-center gap-1 cursor-pointer"
                    >
                      <Tag className="w-3 h-3 text-emerald-400" aria-hidden="true" />
                      <span>Listar jogador</span>
                    </button>
                  )}
                </div>

                <div className="divide-y divide-slate-800/70">
                  {pendingOffers.map((offer) => {
                    const player = playerMap.get(offer.playerId);
                    const buyer = clubMap.get(offer.buyerClubId);
                    if (!player || !buyer) return null;

                    const isLoanOffer = offer.tipo === 'EMPRESTIMO';
                    const isNewOffer = offer.data === career.temporada.dataAtual;
                    const isCounterOpen = activeCounterOfferId === offer.id;
                    const deadline = formatOfferDeadline(offer.expiraEm, career.temporada.dataAtual);
                    const draftVal =
                      counterOfferDrafts[offer.id] ??
                      Math.max(100_000, Math.round((offer.valorBRL * 1.15) / 50_000) * 50_000);
                    const pctVsMarket =
                      !isLoanOffer && player.valorMercado > 0
                        ? Math.round(((offer.valorBRL - player.valorMercado) / player.valorMercado) * 100)
                        : null;

                    return (
                      <div
                        key={offer.id}
                        className={`p-3.5 sm:p-4 flex flex-col gap-3 ${
                          isNewOffer ? 'bg-emerald-950/15 border-l-2 border-l-emerald-400' : ''
                        }`}
                      >
                        {/* Clube interessado + Tipo + Prazo */}
                        <div className="flex items-start justify-between gap-2.5">
                          <div className="flex items-center gap-2.5 min-w-0">
                            <ClubBadge club={buyer} size="md" className="shrink-0" />
                            <div className="min-w-0">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span className="text-xs sm:text-sm font-bold text-slate-100 truncate">
                                  {buyer.nome}
                                </span>
                                {isNewOffer && (
                                  <span className="px-1.5 py-0.5 rounded bg-emerald-500/20 text-emerald-300 border border-emerald-500/40 font-mono text-[9.5px] font-bold uppercase leading-none">
                                    Nova
                                  </span>
                                )}
                              </div>
                              <div className="text-[11px] text-slate-400 mt-0.5">
                                Série {buyer.divisao} ·{' '}
                                <span className={isLoanOffer ? 'text-sky-300 font-medium' : 'text-emerald-300 font-medium'}>
                                  {isLoanOffer ? 'Empréstimo' : 'Compra'}
                                </span>
                              </div>
                            </div>
                          </div>

                          <span
                            className={`text-[11px] font-mono tabular-nums shrink-0 ${
                              deadline.daysLeft <= 2 ? 'text-rose-300 font-semibold' : 'text-slate-400'
                            }`}
                          >
                            {deadline.text}
                          </span>
                        </div>

                        {/* Jogador alvo */}
                        <button
                          type="button"
                          onClick={() => setInspectedPlayerId(player.id)}
                          className="flex items-center gap-2 text-left text-xs text-slate-200 hover:text-emerald-300 transition-colors cursor-pointer"
                        >
                          <PlayerAvatar player={player} club={userClub} size="xs" />
                          <span className={`font-mono font-bold ${getPositionTextColor(player.posicao)}`}>
                            {player.posicao}
                          </span>
                          <span className="font-semibold truncate">{player.nome}</span>
                          <span className={`font-mono font-bold ${getOverallTextColor(player.overall)}`}>
                            {player.overall}
                          </span>
                        </button>

                        {/* Comparação direta: Oferecido vs Valor de mercado */}
                        <div className="grid grid-cols-2 gap-2 rounded-xl bg-[#0B0F17] border border-slate-800/90 p-2.5 text-xs font-mono tabular-nums">
                          <div>
                            <div className="text-[10px] font-sans text-slate-400">
                              {isLoanOffer ? 'Taxa oferecida' : 'Valor oferecido'}
                            </div>
                            <div className="font-bold text-amber-300 text-sm mt-0.5 flex items-baseline gap-1.5 flex-wrap">
                              <span>{formatCurrencyBRL(offer.valorBRL, true)}</span>
                              {pctVsMarket !== null && (
                                <span
                                  className={`text-[10px] font-semibold ${
                                    pctVsMarket >= 0 ? 'text-emerald-400' : 'text-rose-400'
                                  }`}
                                >
                                  {pctVsMarket >= 0 ? `+${pctVsMarket}%` : `${pctVsMarket}%`}
                                </span>
                              )}
                            </div>
                          </div>
                          <div className="border-l border-slate-800 pl-2.5">
                            <div className="text-[10px] font-sans text-slate-400">
                              Valor de mercado
                            </div>
                            <div className="font-semibold text-slate-200 text-sm mt-0.5">
                              {formatCurrencyBRL(player.valorMercado, true)}
                            </div>
                          </div>
                          {isLoanOffer && (
                            <div className="col-span-2 pt-1.5 border-t border-slate-800/80 text-[11px] font-sans text-sky-300">
                              Salário pago pelo destino: <strong>{offer.salarioPercentualClubeDestino ?? 70}%</strong>
                              {offer.opcaoCompraBRL
                                ? ` · Opção de compra: ${formatCurrencyBRL(offer.opcaoCompraBRL, true)}`
                                : ' · Sem opção de compra'}
                            </div>
                          )}
                        </div>

                        {/* Ações na mesma linha */}
                        <div className="grid grid-cols-3 gap-1.5 sm:flex sm:items-center sm:justify-end">
                          <button
                            type="button"
                            onClick={() => onAcceptOffer?.(offer.id)}
                            className="min-h-[42px] px-2.5 sm:px-3.5 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold text-xs inline-flex items-center justify-center gap-1 transition-colors cursor-pointer"
                          >
                            <Check className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                            <span>Aceitar</span>
                          </button>

                          {onCounterOffer ? (
                            <button
                              type="button"
                              onClick={() => {
                                setActiveCounterOfferId(isCounterOpen ? null : offer.id);
                                setCounterOfferDrafts((prev) => ({
                                  ...prev,
                                  [offer.id]:
                                    prev[offer.id] ??
                                    Math.max(
                                      100_000,
                                      Math.round((offer.valorBRL * 1.15) / 50_000) * 50_000
                                    ),
                                }));
                              }}
                              className="min-h-[42px] px-2 sm:px-3.5 py-2 rounded-xl bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/40 text-amber-200 font-semibold text-xs inline-flex items-center justify-center transition-colors cursor-pointer"
                            >
                              Contrapropor
                            </button>
                          ) : (
                            <div />
                          )}

                          <button
                            type="button"
                            onClick={() => onRejectOffer?.(offer.id)}
                            className="min-h-[42px] px-2.5 sm:px-3.5 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 font-semibold text-xs inline-flex items-center justify-center transition-colors cursor-pointer"
                          >
                            Recusar
                          </button>
                        </div>

                        {/* Contraproposta inline */}
                        {isCounterOpen && onCounterOffer && (
                          <div className="rounded-xl bg-[#0B0F17] border border-amber-500/35 p-3 flex flex-col gap-2.5 text-xs">
                            <span className="text-slate-300 font-medium">
                              {isLoanOffer
                                ? 'Pedir taxa de empréstimo (R$):'
                                : 'Pedir valor de venda (R$):'}
                            </span>
                            <div className="flex items-center gap-2">
                              <FreeNumericInput
                                value={draftVal}
                                onChange={(val) =>
                                  setCounterOfferDrafts((prev) => ({
                                    ...prev,
                                    [offer.id]: val,
                                  }))
                                }
                                placeholder="Valor em R$"
                                ariaLabel="Valor da contraproposta em reais"
                                className="min-h-[42px] flex-1 bg-[#121824] border border-slate-700 rounded-lg px-2.5 py-1.5 font-mono text-slate-100 tabular-nums focus:outline-none focus:border-amber-400"
                              />
                              <span className="font-mono font-semibold text-amber-300 shrink-0">
                                {draftVal > 0 ? formatCurrencyBRL(draftVal, true) : '—'}
                              </span>
                            </div>
                            <div className="grid grid-cols-2 gap-2">
                              <button
                                type="button"
                                onClick={() => setActiveCounterOfferId(null)}
                                className="min-h-[40px] rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 font-medium cursor-pointer"
                              >
                                Cancelar
                              </button>
                              <button
                                type="button"
                                disabled={draftVal <= 0}
                                onClick={() => {
                                  if (draftVal <= 0) return;
                                  onCounterOffer(offer.id, draftVal);
                                  setActiveCounterOfferId(null);
                                }}
                                className="min-h-[40px] rounded-lg bg-amber-400 hover:bg-amber-300 disabled:opacity-40 text-slate-950 font-bold cursor-pointer"
                              >
                                Enviar
                              </button>
                            </div>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </section>

          {/* 5a. MEUS JOGADORES LISTADOS (somente quando há listados) */}
          {listedPlayers.length > 0 && (
            <section className="bg-[#121824] border border-slate-800 rounded-2xl overflow-hidden">
              <div className="px-4 py-2.5 border-b border-slate-800/80 flex items-center justify-between gap-2">
                <span className="text-[11px] font-bold uppercase tracking-wider text-slate-300 inline-flex items-center gap-1.5">
                  <Tag className="w-3.5 h-3.5 text-amber-400" aria-hidden="true" />
                  Listados para venda ({listedPlayers.length})
                </span>
                {windowStatus.isMarketOpen && (
                  <button
                    type="button"
                    onClick={() => openListSheet(null)}
                    className="text-[11px] font-semibold text-emerald-400 hover:text-emerald-300 cursor-pointer"
                  >
                    + Listar
                  </button>
                )}
              </div>

              <div className="divide-y divide-slate-800/60">
                {listedPlayers.map(({ player, daysLabel, askingPriceBRL }) => (
                  <div
                    key={player.id}
                    className="px-3.5 py-3 flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <PlayerAvatar player={player} club={userClub} size="xs" />
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5 text-xs">
                          <span className={`font-mono font-bold ${getPositionTextColor(player.posicao)}`}>
                            {player.posicao}
                          </span>
                          <span className="font-semibold text-slate-100 truncate">
                            {player.nome}
                          </span>
                          <span className={`font-mono font-bold ${getOverallTextColor(player.overall)}`}>
                            {player.overall}
                          </span>
                        </div>
                        <div className="text-[11px] text-slate-400 mt-0.5 font-mono tabular-nums">
                          {daysLabel} · Pedido{' '}
                          <strong className="text-amber-300">
                            {formatCurrencyBRL(askingPriceBRL, true)}
                          </strong>
                        </div>
                      </div>
                    </div>

                    <div className="grid grid-cols-2 sm:flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => openListSheet(player)}
                        className="min-h-[38px] px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-xs font-semibold text-slate-200 inline-flex items-center justify-center gap-1 cursor-pointer"
                      >
                        <Pencil className="w-3 h-3 text-emerald-400" aria-hidden="true" />
                        <span>Ajustar valor</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => onToggleTransferList(player.id)}
                        className="min-h-[38px] px-3 py-1.5 rounded-lg bg-rose-950/30 hover:bg-rose-950/50 border border-rose-500/35 text-xs font-semibold text-rose-200 inline-flex items-center justify-center gap-1 cursor-pointer"
                      >
                        <Trash2 className="w-3 h-3" aria-hidden="true" />
                        <span>Retirar</span>
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </section>
          )}

          {/* 5b. SONDAGENS DE CLUBES DA IA (dados reais sobre destaques e jovens) */}
          {windowStatus.isMarketOpen && scoutingRumors.length > 0 && (
            <section className="bg-[#121824] border border-slate-800 rounded-2xl overflow-hidden">
              <div className="px-4 py-2.5 border-b border-slate-800/80 flex items-center justify-between gap-2">
                <span className="text-[11px] font-bold uppercase tracking-wider text-slate-300 inline-flex items-center gap-1.5">
                  <Eye className="w-3.5 h-3.5 text-sky-400" aria-hidden="true" />
                  Sondagens no seu elenco ({scoutingRumors.length})
                </span>
              </div>

              <div className="divide-y divide-slate-800/60">
                {scoutingRumors.map((rumor) => {
                  const badgeStyle =
                    rumor.interestLevel === 'Preparando proposta'
                      ? 'bg-amber-500/20 text-amber-300 border-amber-500/40'
                      : rumor.interestLevel === 'Interessado'
                        ? 'bg-sky-500/15 text-sky-300 border-sky-500/35'
                        : 'bg-slate-800 text-slate-300 border-slate-700';

                  return (
                    <div
                      key={rumor.id}
                      className="px-3.5 py-2.5 flex items-center justify-between gap-2.5 text-xs"
                    >
                      <div className="flex items-center gap-2.5 min-w-0 flex-1">
                        <ClubBadge club={rumor.interestedClub} size="sm" className="shrink-0" />
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-1.5 leading-snug">
                            <span className="font-semibold text-slate-100 truncate">
                              {rumor.player.nome}
                            </span>
                            <span className={`font-mono text-[10.5px] font-bold ${getPositionTextColor(rumor.player.posicao)}`}>
                              {rumor.player.posicao}
                            </span>
                            <span className={`font-mono text-[10.5px] font-bold ${getOverallTextColor(rumor.player.overall)}`}>
                              {rumor.player.overall}
                            </span>
                          </div>
                          <div className="text-[11px] text-slate-400 truncate mt-0.5">
                            {rumor.interestedClub.nome} · {rumor.reason}
                          </div>
                        </div>
                      </div>

                      <span
                        className={`px-2 py-1 rounded-lg border text-[10.5px] font-semibold whitespace-nowrap shrink-0 ${badgeStyle}`}
                      >
                        {rumor.interestLevel}
                      </span>
                    </div>
                  );
                })}
              </div>
            </section>
          )}

          {/* 5c. SUGESTÕES DE QUEM LISTAR (apenas sugestões com valor estimado, nunca automático) */}
          {windowStatus.isMarketOpen && listingSuggestions.length > 0 && (
            <section className="bg-[#121824] border border-slate-800 rounded-2xl overflow-hidden">
              <div className="px-4 py-2.5 border-b border-slate-800/80 flex items-center justify-between gap-2">
                <span className="text-[11px] font-bold uppercase tracking-wider text-slate-300 inline-flex items-center gap-1.5">
                  <Sparkles className="w-3.5 h-3.5 text-emerald-400" aria-hidden="true" />
                  Sugestões para listar
                </span>
              </div>

              <div className="divide-y divide-slate-800/60">
                {listingSuggestions.map(({ player, reason, estimatedValueBRL }) => (
                  <div
                    key={player.id}
                    className="px-3.5 py-2.5 flex items-center justify-between gap-2.5 text-xs"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5">
                        <span className={`font-mono text-[10.5px] font-bold shrink-0 ${getPositionTextColor(player.posicao)}`}>
                          {player.posicao}
                        </span>
                        <span className="font-semibold text-slate-100 truncate">{player.nome}</span>
                        <span className={`font-mono text-[10.5px] font-bold shrink-0 ${getOverallTextColor(player.overall)}`}>
                          {player.overall}
                        </span>
                      </div>
                      <div className="text-[11px] text-slate-400 mt-0.5 truncate">
                        {reason} · Est.{' '}
                        <span className="font-mono text-slate-200">
                          {formatCurrencyBRL(estimatedValueBRL, true)}
                        </span>
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={() => openListSheet(player)}
                      className="min-h-[38px] px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-xs font-semibold text-slate-200 whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      Listar
                    </button>
                  </div>
                ))}
              </div>
            </section>
          )}

          {/* Utilidades discretas no fim da aba: Movimentações + Como funciona? (recolhido) */}
          <div className="flex flex-col gap-2 pt-1">
            <button
              type="button"
              onClick={() => setFeedSheetOpen(true)}
              className="min-h-[46px] w-full px-3.5 py-2.5 rounded-xl bg-[#121824] hover:bg-slate-800/70 border border-slate-800 flex items-center justify-between gap-2 text-xs font-medium text-slate-200 transition-colors cursor-pointer"
            >
              <span className="inline-flex items-center gap-2">
                <ArrowLeftRight className="w-4 h-4 text-slate-400 shrink-0" aria-hidden="true" />
                <span>
                  {windowStatus.isMarketOpen
                    ? 'Ver movimentações da janela'
                    : 'Ver movimentações da última janela'}
                </span>
              </span>
              <span className="inline-flex items-center gap-1 font-mono text-[11px] text-slate-400">
                <span>{marketFeedRecords.length}</span>
                <ChevronRight className="w-4 h-4" aria-hidden="true" />
              </span>
            </button>

            <div className="rounded-xl bg-[#121824] border border-slate-800 overflow-hidden">
              <button
                type="button"
                onClick={() => setHowItWorksOpen((v) => !v)}
                aria-expanded={howItWorksOpen}
                className="min-h-[44px] w-full px-3.5 py-2.5 flex items-center justify-between gap-2 text-xs font-medium text-slate-400 hover:text-slate-200 transition-colors cursor-pointer"
              >
                <span className="inline-flex items-center gap-2">
                  <HelpCircle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  <span>Como funciona?</span>
                </span>
                {howItWorksOpen ? (
                  <ChevronUp className="w-4 h-4 shrink-0" aria-hidden="true" />
                ) : (
                  <ChevronDown className="w-4 h-4 shrink-0" aria-hidden="true" />
                )}
              </button>

              {howItWorksOpen && (
                <ol className="px-4 pb-3.5 pt-1 border-t border-slate-800/80 text-xs text-slate-400 list-decimal list-inside flex flex-col gap-1.5 leading-relaxed">
                  <li>
                    Liste jogadores que aceita negociar e defina o valor pedido para atrair clubes durante a janela.
                  </li>
                  <li>
                    Avance datas pelo botão <strong className="text-slate-200">Jogo</strong> — clubes também sondam destaques e jovens promissores.
                  </li>
                  <li>
                    Ao receber uma oferta, compare com o valor de mercado e escolha Aceitar, Contrapropor ou Recusar antes do prazo.
                  </li>
                </ol>
              )}
            </div>
          </div>
        </div>
      )}

      {/* ====================================================================
       * ABA 2 & ABA 3: BUSCAR / MEU ELENCO
       * ==================================================================== */}
      {(tab === 'search' || tab === 'own') && (
        <div className="flex flex-col gap-3">
          {/* Pedidos de transferência por insatisfação (somente em Meu elenco) */}
          {tab === 'own' && pendingTransferRequests.length > 0 && (
            <section className="bg-[#121824] border border-rose-500/35 rounded-xl overflow-hidden">
              <div className="px-4 py-2.5 border-b border-rose-500/20 bg-rose-950/20 flex items-center gap-2 text-xs font-semibold text-rose-200">
                <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0" aria-hidden="true" />
                <span>Pedidos de transferência ({pendingTransferRequests.length})</span>
              </div>
              <div className="divide-y divide-slate-800/70">
                {pendingTransferRequests.map((req) => {
                  const p = playerMap.get(req.playerId);
                  if (!p) return null;
                  return (
                    <div
                      key={req.id}
                      className="p-3.5 flex flex-col lg:flex-row lg:items-center justify-between gap-3"
                    >
                      <div className="flex items-start gap-2.5 min-w-0">
                        <PlayerAvatar player={p} club={userClub} size="sm" />
                        <div className="min-w-0 flex flex-col gap-0.5 text-xs">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="font-bold text-slate-100">{p.nome}</span>
                            <span className={`font-mono font-bold ${getPositionTextColor(p.posicao)}`}>
                              {p.posicao}
                            </span>
                            <span className="font-mono text-slate-400">OVR {p.overall}</span>
                            <span className="font-mono text-rose-400">Moral {p.atributos.moral}%</span>
                          </div>
                          <p className="text-slate-300 leading-snug">{req.motivo}</p>
                        </div>
                      </div>
                      <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => onRespondTransferRequest?.(req.id, 'LIST')}
                          className="min-h-[38px] inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-amber-500/20 hover:bg-amber-500/30 border border-amber-500/40 text-amber-200 font-semibold text-xs cursor-pointer"
                        >
                          <Tag className="w-3.5 h-3.5" />
                          Listar
                        </button>
                        <button
                          type="button"
                          onClick={() => setRenewingPlayer(p)}
                          className="min-h-[38px] inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/35 text-emerald-300 font-semibold text-xs cursor-pointer"
                        >
                          <FileSignature className="w-3.5 h-3.5" />
                          Renovar
                        </button>
                        <button
                          type="button"
                          onClick={() => onRespondTransferRequest?.(req.id, 'REJECT')}
                          className="min-h-[38px] px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-xs font-medium text-slate-300 cursor-pointer"
                        >
                          Recusar
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>
          )}

          {/* Empréstimos ativos (seção recolhível dentro de Meu elenco quando existirem) */}
          {tab === 'own' && totalLoansCount > 0 && (
            <section className="bg-[#121824] border border-slate-800 rounded-xl overflow-hidden">
              <button
                type="button"
                onClick={() => setLoansExpanded((v) => !v)}
                aria-expanded={loansExpanded}
                className="min-h-[44px] w-full px-3.5 py-2.5 flex items-center justify-between gap-2 text-xs font-semibold text-slate-200 hover:bg-slate-800/60 transition-colors cursor-pointer"
              >
                <span className="inline-flex items-center gap-2">
                  <Repeat2 className="w-4 h-4 text-sky-400 shrink-0" aria-hidden="true" />
                  <span>Empréstimos ativos ({totalLoansCount})</span>
                </span>
                {loansExpanded ? (
                  <ChevronUp className="w-4 h-4 text-slate-400" aria-hidden="true" />
                ) : (
                  <ChevronDown className="w-4 h-4 text-slate-400" aria-hidden="true" />
                )}
              </button>

              {loansExpanded && (
                <div className="border-t border-slate-800/80 divide-y divide-slate-800/60">
                  {loanedInPlayers.map((p) => {
                    const loan = p.emprestimo!;
                    const originClub = clubMap.get(loan.clubeOrigemId);
                    const userMonthlyShare = Math.round(
                      (p.salarioMensal * loan.salarioPercentualClubeDestino) / 100
                    );
                    const canExerciseOption =
                      Boolean(loan.opcaoCompraBRL && loan.opcaoCompraBRL > 0) &&
                      !isBanActive &&
                      userClub.orcamentoAtual >= (loan.opcaoCompraBRL ?? 0);
                    return (
                      <div
                        key={p.id}
                        className="p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 text-xs"
                      >
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-300 text-[10px] font-mono font-bold">
                              Entrada
                            </span>
                            <span className="font-bold text-slate-100">{p.nome}</span>
                            <span className={`font-mono font-bold ${getPositionTextColor(p.posicao)}`}>
                              {p.posicao}
                            </span>
                            <span className="font-mono text-slate-400">OVR {p.overall}</span>
                          </div>
                          <div className="text-[11px] text-slate-400 mt-0.5">
                            De {originClub?.nome ?? 'Clube'} · Você paga {loan.salarioPercentualClubeDestino}% ({formatCurrencyBRL(userMonthlyShare, true)}/mês)
                          </div>
                        </div>
                        {loan.opcaoCompraBRL && loan.opcaoCompraBRL > 0 && onExerciseLoanBuyOption && (
                          <button
                            type="button"
                            disabled={!canExerciseOption}
                            onClick={() => onExerciseLoanBuyOption(p.id)}
                            className="min-h-[38px] px-3 py-1.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 disabled:opacity-40 text-slate-950 font-semibold text-xs cursor-pointer shrink-0"
                          >
                            Exercer opção ({formatCurrencyBRL(loan.opcaoCompraBRL, true)})
                          </button>
                        )}
                      </div>
                    );
                  })}

                  {loanedOutPlayers.map((p) => {
                    const loan = p.emprestimo!;
                    const destClub = clubMap.get(loan.clubeDestinoId);
                    const breakFeeBRL = getLoanRecallBreakFeeBRL(p);
                    const canAffordBreakFee = userClub.orcamentoAtual >= breakFeeBRL;
                    const isConfirmingRecall = confirmRecallPlayerId === p.id;
                    return (
                      <div key={p.id} className="p-3.5 flex flex-col gap-2.5 text-xs">
                        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="px-1.5 py-0.5 rounded bg-sky-500/15 text-sky-300 text-[10px] font-mono font-bold">
                                Cedido
                              </span>
                              <span className="font-bold text-slate-100">{p.nome}</span>
                              <span className={`font-mono font-bold ${getPositionTextColor(p.posicao)}`}>
                                {p.posicao}
                              </span>
                              <span className="text-sky-300">No {destClub?.nome ?? 'Clube'}</span>
                            </div>
                            <div className="text-[11px] text-slate-400 mt-0.5 font-mono">
                              {p.estatisticas.jogos}j · {p.estatisticas.minutos} min · Destino paga {loan.salarioPercentualClubeDestino}%
                            </div>
                          </div>
                          {onRecallLoanedPlayer && (
                            <button
                              type="button"
                              disabled={!windowStatus.isMarketOpen}
                              onClick={() =>
                                setConfirmRecallPlayerId(isConfirmingRecall ? null : p.id)
                              }
                              className="min-h-[38px] px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-xs font-medium text-slate-200 disabled:opacity-40 cursor-pointer shrink-0"
                            >
                              {!windowStatus.isMarketOpen
                                ? 'Janela fechada'
                                : `Recolher (${formatCurrencyBRL(breakFeeBRL, true)})`}
                            </button>
                          )}
                        </div>

                        {isConfirmingRecall && onRecallLoanedPlayer && (
                          <div className="rounded-lg bg-[#0B0F17] border border-amber-500/40 p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                            <span className="text-[11px] text-amber-200">
                              Taxa de quebra: <strong>{formatCurrencyBRL(breakFeeBRL, true)}</strong>
                              {!canAffordBreakFee && ' (caixa insuficiente)'}
                            </span>
                            <div className="flex items-center gap-2 shrink-0">
                              <button
                                type="button"
                                onClick={() => setConfirmRecallPlayerId(null)}
                                className="px-2.5 py-1.5 rounded-md bg-slate-800 text-slate-300 cursor-pointer"
                              >
                                Cancelar
                              </button>
                              <button
                                type="button"
                                disabled={!canAffordBreakFee}
                                onClick={() => {
                                  onRecallLoanedPlayer(p.id);
                                  setConfirmRecallPlayerId(null);
                                }}
                                className="px-3 py-1.5 rounded-md bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold disabled:opacity-40 cursor-pointer"
                              >
                                Confirmar
                              </button>
                            </div>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </section>
          )}

          {/* Barra de Filtros Compacta */}
          <section className="bg-[#121824] border border-slate-800 rounded-xl p-2.5 sm:p-3 flex flex-col gap-2">
            {/* Filtro de origem (Todos / Clubes / Livres) em uma linha dentro de Buscar */}
            {tab === 'search' && (
              <>
                <div className="flex flex-wrap items-center gap-1 p-1 rounded-lg bg-[#0B0F17] border border-slate-800/90">
                  {(
                    [
                      { id: 'ALL', label: 'Todos' },
                      { id: 'CLUBS', label: `Clubes (${otherClubsPlayersCount})` },
                      { id: 'FREE', label: `Livres (${freeAgentsCount})` },
                    ] as const
                  ).map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => {
                        setSearchScope(item.id);
                        setPage(1);
                      }}
                      className={`flex-auto min-h-[34px] px-2 py-1 rounded-md text-[11px] font-semibold whitespace-nowrap text-center transition-colors cursor-pointer ${
                        searchScope === item.id
                          ? 'bg-slate-800 text-emerald-300 border border-emerald-500/35'
                          : 'text-slate-400 hover:text-slate-200 border border-transparent'
                      }`}
                    >
                      {item.label}
                    </button>
                  ))}
                </div>

                {/* Aviso curto apenas quando o filtro Livres está ativo com janela fechada */}
                {!windowStatus.isMarketOpen && searchScope === 'FREE' && (
                  <p className="text-[11px] text-emerald-300/90 leading-snug px-0.5">
                    Jogadores livres podem assinar mesmo com a janela fechada.
                  </p>
                )}
              </>
            )}

            {tab === 'search' ? (
              <div className="grid grid-cols-2 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)_minmax(0,1.25fr)_minmax(0,1fr)_minmax(0,1.05fr)_auto] gap-2 items-end">
                {/* Campo de busca em largura total sem rótulo duplicado */}
                <div className="col-span-2 lg:col-span-1">
                  <div className="relative">
                    <Search
                      className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                      aria-hidden="true"
                    />
                    <input
                      id="market-search"
                      type="text"
                      aria-label="Buscar jogador ou clube"
                      value={search}
                      onChange={(e) => {
                        setSearch(e.target.value);
                        setPage(1);
                      }}
                      placeholder="Nome, clube ou sigla..."
                      className="min-h-[38px] w-full bg-[#0B0F17] border border-slate-800 rounded-lg pl-9 pr-3 py-1.5 text-xs sm:text-sm text-slate-100 placeholder:text-slate-400 focus:outline-none focus:border-emerald-500"
                    />
                  </div>
                </div>

                {/* Posição (metade esquerda) */}
                <div className="col-span-1">
                  <label
                    htmlFor="market-pos"
                    className="block text-[11px] text-slate-400 mb-1 leading-tight"
                  >
                    Posição
                  </label>
                  <select
                    id="market-pos"
                    value={posFilter}
                    onChange={(e) => {
                      setPosFilter(e.target.value as 'ALL' | PlayerPosition);
                      setPage(1);
                    }}
                    className="min-h-[36px] w-full bg-[#0B0F17] border border-slate-800 rounded-lg px-2 py-1.5 text-xs sm:text-sm text-slate-100 focus:outline-none focus:border-emerald-500 cursor-pointer"
                  >
                    <option value="ALL">Todas</option>
                    <option value="GOL">GOL</option>
                    <option value="ZAG">ZAG</option>
                    <option value="LAT">LAT</option>
                    <option value="MEI">MEI</option>
                    <option value="ATA">ATA</option>
                  </select>
                </div>

                {/* Divisão (metade direita) */}
                <div className="col-span-1">
                  <label
                    htmlFor="market-div"
                    className="block text-[11px] text-slate-400 mb-1 leading-tight"
                  >
                    Divisão
                  </label>
                  <select
                    id="market-div"
                    value={divFilter}
                    onChange={(e) => {
                      setDivFilter(e.target.value as 'ALL' | Division);
                      setPage(1);
                    }}
                    disabled={searchScope === 'FREE'}
                    className="min-h-[36px] w-full bg-[#0B0F17] border border-slate-800 rounded-lg px-2 py-1.5 text-xs sm:text-sm text-slate-100 disabled:opacity-40 focus:outline-none focus:border-emerald-500 cursor-pointer"
                  >
                    <option value="ALL">Séries A e B</option>
                    <option value="A">Série A</option>
                    <option value="B">Série B</option>
                  </select>
                </div>

                {/* OVR mínimo (metade esquerda) */}
                <div className="col-span-1">
                  <label
                    htmlFor="market-ovr"
                    className="block text-[11px] text-slate-400 mb-1 leading-tight"
                  >
                    OVR mínimo
                  </label>
                  <FreeNumericInput
                    id="market-ovr"
                    value={minOvr}
                    emptyValue={0}
                    maxDigits={2}
                    placeholder="0"
                    onChange={(val) => {
                      setMinOvr(val);
                      setPage(1);
                    }}
                    className="min-h-[36px] w-full bg-[#0B0F17] border border-slate-800 rounded-lg px-2.5 py-1.5 text-xs sm:text-sm font-mono text-slate-100 tabular-nums focus:outline-none focus:border-emerald-500"
                  />
                </div>

                {/* Idade máxima (metade direita) */}
                <div className="col-span-1">
                  <label
                    htmlFor="market-age"
                    className="block text-[11px] text-slate-400 mb-1 leading-tight"
                  >
                    Idade máxima
                  </label>
                  <FreeNumericInput
                    id="market-age"
                    value={maxAge}
                    emptyValue={99}
                    maxDigits={2}
                    placeholder="Qualquer"
                    onChange={(val) => {
                      setMaxAge(val);
                      setPage(1);
                    }}
                    className="min-h-[36px] w-full bg-[#0B0F17] border border-slate-800 rounded-lg px-2.5 py-1.5 text-xs sm:text-sm font-mono text-slate-100 tabular-nums focus:outline-none focus:border-emerald-500"
                  />
                </div>

                {/* Viável no caixa */}
                <div className="col-span-2 lg:col-span-1 flex items-center lg:justify-end">
                  <label className="inline-flex items-center gap-2 text-xs text-slate-200 cursor-pointer select-none py-0.5">
                    <input
                      type="checkbox"
                      checked={affordableOnly}
                      onChange={(e) => {
                        setAffordableOnly(e.target.checked);
                        setPage(1);
                      }}
                      className="w-4 h-4 rounded border-slate-700 bg-[#0B0F17] accent-emerald-500"
                    />
                    Viável no caixa
                  </label>
                </div>
              </div>
            ) : (
              <div className="grid grid-cols-[minmax(0,1fr)_7.5rem] gap-2 items-center">
                <div className="relative">
                  <Search
                    className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                    aria-hidden="true"
                  />
                  <input
                    id="market-search"
                    type="text"
                    aria-label="Buscar no meu elenco"
                    value={search}
                    onChange={(e) => {
                      setSearch(e.target.value);
                      setPage(1);
                    }}
                    placeholder="Nome do jogador..."
                    className="min-h-[38px] w-full bg-[#0B0F17] border border-slate-800 rounded-lg pl-9 pr-3 py-1.5 text-xs sm:text-sm text-slate-100 placeholder:text-slate-400 focus:outline-none focus:border-emerald-500"
                  />
                </div>
                <select
                  id="market-pos"
                  aria-label="Filtrar por posição"
                  value={posFilter}
                  onChange={(e) => {
                    setPosFilter(e.target.value as 'ALL' | PlayerPosition);
                    setPage(1);
                  }}
                  className="min-h-[38px] w-full bg-[#0B0F17] border border-slate-800 rounded-lg px-2 py-1.5 text-xs sm:text-sm text-slate-100 focus:outline-none focus:border-emerald-500 cursor-pointer"
                >
                  <option value="ALL">Posição: Todas</option>
                  <option value="GOL">GOL</option>
                  <option value="ZAG">ZAG</option>
                  <option value="LAT">LAT</option>
                  <option value="MEI">MEI</option>
                  <option value="ATA">ATA</option>
                </select>
              </div>
            )}
          </section>

          {/* Tabela de Resultados (sem rolagem lateral) */}
          <section className="bg-[#121824] border border-slate-800 rounded-xl overflow-hidden">
            <div className="px-3 sm:px-4 py-1.5 border-b border-slate-800/80 flex items-center justify-between gap-2 text-xs text-slate-300">
              <span className="tabular-nums text-slate-400">
                {filteredPlayers.length.toLocaleString('pt-BR')} jogador
                {filteredPlayers.length === 1 ? '' : 'es'}
              </span>
              <div className="flex items-center gap-1 shrink-0">
                <button
                  type="button"
                  disabled={safePage <= 1}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                  aria-label="Página anterior"
                  className="min-w-[34px] min-h-[34px] flex items-center justify-center rounded-lg text-slate-300 hover:text-white hover:bg-slate-800 disabled:opacity-30 cursor-pointer"
                >
                  <ChevronLeft className="w-4 h-4" aria-hidden="true" />
                </button>
                <span className="font-mono tabular-nums px-1 text-slate-200">
                  {safePage} / {totalPages}
                </span>
                <button
                  type="button"
                  disabled={safePage >= totalPages}
                  onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                  aria-label="Próxima página"
                  className="min-w-[34px] min-h-[34px] flex items-center justify-center rounded-lg text-slate-300 hover:text-white hover:bg-slate-800 disabled:opacity-30 cursor-pointer"
                >
                  <ChevronRight className="w-4 h-4" aria-hidden="true" />
                </button>
              </div>
            </div>

            <table className="w-full table-fixed text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-800/80 text-slate-400">
                  <th className="w-10 sm:w-12 py-2.5 pl-2.5 sm:pl-4 pr-1 font-medium">
                    <GlossaryTerm term="Pos" />
                  </th>
                  <th className="py-2.5 px-1.5 sm:px-2 font-medium">Jogador</th>
                  {tab !== 'own' && (
                    <th className="hidden md:table-cell w-36 lg:w-44 py-2.5 px-1.5 font-medium">
                      Clube
                    </th>
                  )}
                  <th className="hidden lg:table-cell w-11 py-2.5 px-1.5 font-medium text-right">
                    Id
                  </th>
                  <th className="w-10 sm:w-12 py-2.5 px-1 sm:px-1.5 font-medium text-right">
                    <GlossaryTerm term="OVR" />
                  </th>
                  <th className="hidden lg:table-cell w-11 py-2.5 px-1.5 font-medium text-right">
                    <GlossaryTerm term="POT" />
                  </th>
                  <th className="hidden xl:table-cell w-24 py-2.5 px-1.5 font-medium text-right">
                    Salário/mês
                  </th>
                  <th className="w-[74px] sm:w-24 py-2.5 px-1 sm:px-1.5 font-medium text-right">
                    Valor
                  </th>
                  <th
                    className={`hidden md:table-cell py-2.5 pl-1.5 pr-4 font-medium text-right ${
                      tab === 'own' ? 'w-[225px] lg:w-[275px] xl:w-[365px]' : 'w-32 lg:w-36'
                    }`}
                  >
                    Ação
                  </th>
                  <th className="md:hidden w-7 py-2.5 pl-0.5 pr-2.5 font-medium text-right">
                    <span className="sr-only">Expandir</span>
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/60">
                {pageItems.length === 0 ? (
                  <tr>
                    <td colSpan={tab === 'own' ? 9 : 10} className="p-6 text-center">
                      <p className="text-xs font-semibold text-slate-200">
                        Nenhum jogador encontrado com esses filtros
                      </p>
                      <button
                        type="button"
                        onClick={() => {
                          setSearch('');
                          setSearchScope('ALL');
                          setPosFilter('ALL');
                          setDivFilter('ALL');
                          setMinOvr(50);
                          setMaxAge(40);
                          setAffordableOnly(false);
                          setPage(1);
                        }}
                        className="mt-3 min-h-[38px] px-3.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-xs font-semibold text-emerald-300 cursor-pointer"
                      >
                        Limpar filtros
                      </button>
                    </td>
                  </tr>
                ) : (
                  pageItems.map((player) => {
                    const isFree = isFreeAgentPlayer(player);
                    const club = isFree ? undefined : clubMap.get(player.clubId);
                    const valEur = getPlayerMarketValueEUR(player);
                    const isExpanded = expandedPlayerId === player.id;
                    return (
                      <Fragment key={player.id}>
                        <tr
                          onClick={() => {
                            if (window.innerWidth < 768) {
                              setExpandedPlayerId(isExpanded ? null : player.id);
                            }
                          }}
                          className="hover:bg-slate-800/30 transition-colors md:cursor-default cursor-pointer"
                        >
                          <td
                            className={`py-2.5 pl-2.5 sm:pl-4 pr-1 font-mono font-bold ${getPositionTextColor(
                              player.posicao
                            )}`}
                          >
                            {player.posicao}
                          </td>
                          <td className="py-2.5 px-1.5 sm:px-2 min-w-0">
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                setInspectedPlayerId(player.id);
                              }}
                              className="flex items-center gap-2 text-left group cursor-pointer min-w-0 w-full"
                            >
                              <span className="shrink-0">
                                <PlayerAvatar player={player} club={club} size="xs" />
                              </span>
                              <div className="min-w-0 flex-1">
                                <div className="font-medium text-slate-100 group-hover:text-emerald-300 transition-colors truncate">
                                  {player.nome}
                                  {player.listadoTransferencia && (
                                    <span className="ml-1 text-[10px] text-amber-400">
                                      · Listado
                                    </span>
                                  )}
                                  {player.listadoEmprestimo && (
                                    <span className="ml-1 text-[10px] text-sky-400">
                                      · List. Emp.
                                    </span>
                                  )}
                                  {player.pediuTransferencia && (
                                    <span className="ml-1 text-[10px] text-rose-400 font-semibold">
                                      · Saída
                                    </span>
                                  )}
                                </div>
                                <div className="text-[10px] text-slate-500 truncate">
                                  <span className="md:hidden text-slate-400">
                                    {isFree ? 'Livre' : club?.sigla ?? '—'} · {player.idade}a
                                  </span>
                                  <span className="hidden md:inline">
                                    {player.posicaoDetalhada ?? getPositionFullName(player.posicao)}
                                    {!isFree && (
                                      <span
                                        className={
                                          tab === 'own' && player.contratoAteAno <= career.temporada.ano
                                            ? ' text-rose-400 font-semibold'
                                            : tab === 'own' &&
                                                player.contratoAteAno <= career.temporada.ano + 1
                                              ? ' text-amber-400 font-medium'
                                              : ''
                                        }
                                      >
                                        {` · Contrato ${player.contratoAteAno}`}
                                      </span>
                                    )}
                                    {!isFree && (
                                      <span className="text-slate-500">
                                        {` · Multa ${formatCurrencyBRL(
                                          getPlayerReleaseClauseBRL(player, club?.reputacao ?? 75),
                                          true
                                        )}`}
                                      </span>
                                    )}
                                  </span>
                                </div>
                              </div>
                            </button>
                          </td>
                          {tab !== 'own' && (
                            <td className="hidden md:table-cell py-2.5 px-1.5 min-w-0">
                              {isFree ? (
                                <span className="text-emerald-400 font-medium truncate block">
                                  Livre
                                </span>
                              ) : (
                                club && (
                                  <div className="flex items-center gap-1.5 min-w-0">
                                    <span className="shrink-0">
                                      <ClubBadge club={club} size="xs" />
                                    </span>
                                    <span className="text-slate-300 truncate">{club.nome}</span>
                                    <span className="text-slate-600 text-[10px] shrink-0 hidden lg:inline">
                                      Série {club.divisao}
                                    </span>
                                  </div>
                                )
                              )}
                            </td>
                          )}
                          <td className="hidden lg:table-cell py-2.5 px-1.5 text-right font-mono text-slate-400 tabular-nums">
                            {player.idade}
                          </td>
                          <td
                            className={`py-2.5 px-1 sm:px-1.5 text-right font-mono font-bold text-xs sm:text-sm tabular-nums ${getOverallTextColor(
                              player.overall
                            )}`}
                          >
                            {player.overall}
                          </td>
                          <td className="hidden lg:table-cell py-2.5 px-1.5 text-right font-mono text-slate-400 tabular-nums">
                            {player.potencial}
                          </td>
                          <td className="hidden xl:table-cell py-2.5 px-1.5 text-right font-mono text-slate-400 tabular-nums whitespace-nowrap">
                            {formatCurrencyBRL(player.salarioMensal, true)}
                          </td>
                          <td className="py-2.5 px-1 sm:px-1.5 text-right font-mono tabular-nums whitespace-nowrap">
                            {isFree ? (
                              <span className="text-emerald-400 font-semibold text-[11px] sm:text-xs">
                                Livre
                              </span>
                            ) : (
                              <div>
                                <div className="text-slate-200 font-medium text-[11px] sm:text-xs">
                                  {formatCurrencyEUR(valEur, true)}
                                </div>
                                <div className="text-[10px] text-slate-500">
                                  {formatCurrencyBRL(player.valorMercado, true)}
                                </div>
                              </div>
                            )}
                          </td>
                          <td className="hidden md:table-cell py-2.5 pl-1.5 pr-4 text-right">
                            {tab === 'search' ? (
                              isFree ? (
                                <button
                                  type="button"
                                  disabled={isBanActive}
                                  onClick={() => setNegotiatingPlayer(player)}
                                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md text-xs font-semibold bg-emerald-500 hover:bg-emerald-400 disabled:opacity-40 disabled:cursor-not-allowed text-slate-950 transition-colors cursor-pointer whitespace-nowrap"
                                >
                                  <UserCheck className="w-3.5 h-3.5 shrink-0" />
                                  {isBanActive ? 'Banido' : 'Contratar'}
                                </button>
                              ) : (
                                <button
                                  type="button"
                                  disabled={isBanActive || !windowStatus.isMarketOpen}
                                  onClick={() => setNegotiatingPlayer(player)}
                                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md text-xs font-semibold bg-emerald-500/15 hover:bg-emerald-500/25 disabled:opacity-40 disabled:cursor-not-allowed text-emerald-300 border border-emerald-500/35 transition-colors cursor-pointer whitespace-nowrap"
                                >
                                  <Handshake className="w-3.5 h-3.5 shrink-0" />
                                  {isBanActive
                                    ? 'Banido'
                                    : !windowStatus.isMarketOpen
                                      ? 'Fechada'
                                      : 'Negociar'}
                                </button>
                              )
                            ) : (
                              <div className="flex flex-wrap items-center justify-end gap-1">
                                <button
                                  type="button"
                                  onClick={() => setRenewingPlayer(player)}
                                  className="inline-flex items-center gap-1 px-2 py-1 rounded-md text-[11px] font-semibold bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-300 border border-emerald-500/35 whitespace-nowrap transition-colors cursor-pointer"
                                >
                                  <FileSignature className="w-3 h-3 shrink-0" />
                                  Renovar
                                </button>
                                <button
                                  type="button"
                                  disabled={
                                    Boolean(player.emprestimo) ||
                                    (!player.listadoTransferencia && !windowStatus.isMarketOpen)
                                  }
                                  onClick={() => {
                                    if (player.listadoTransferencia) {
                                      openListSheet(player);
                                    } else {
                                      openListSheet(player);
                                    }
                                  }}
                                  className={`inline-flex items-center gap-1 px-2 py-1 rounded-md text-[11px] font-medium whitespace-nowrap disabled:opacity-35 transition-colors cursor-pointer ${
                                    player.listadoTransferencia
                                      ? 'bg-amber-500/20 text-amber-200 border border-amber-500/40'
                                      : 'bg-slate-800 hover:bg-slate-700 text-slate-300'
                                  }`}
                                >
                                  <Tag className="w-3 h-3 shrink-0" />
                                  {player.listadoTransferencia ? 'Listado' : 'Listar'}
                                </button>
                                {onLoanOutPlayer && (
                                  <button
                                    type="button"
                                    disabled={
                                      !windowStatus.isMarketOpen ||
                                      userSquadCount <= MIN_USER_SQUAD_SIZE ||
                                      Boolean(player.emprestimo)
                                    }
                                    onClick={() => setLoaningOutPlayer(player)}
                                    className="px-2 py-1 rounded-md text-[11px] font-semibold bg-sky-500/15 hover:bg-sky-500/25 text-sky-300 border border-sky-500/35 whitespace-nowrap disabled:opacity-35 disabled:cursor-not-allowed transition-colors cursor-pointer"
                                  >
                                    Emprestar
                                  </button>
                                )}
                                <button
                                  type="button"
                                  disabled={
                                    userSquadCount <= MIN_USER_SQUAD_SIZE ||
                                    Boolean(player.emprestimo)
                                  }
                                  onClick={() => setConfirmSellPlayer(player)}
                                  className="px-2 py-1 rounded-md text-[11px] font-semibold bg-amber-500/15 hover:bg-amber-500/25 text-amber-300 border border-amber-500/30 whitespace-nowrap disabled:opacity-35 transition-colors cursor-pointer"
                                >
                                  Vender
                                </button>
                              </div>
                            )}
                          </td>
                          <td className="md:hidden py-2.5 pl-0.5 pr-2.5 text-right text-slate-500">
                            {isExpanded ? (
                              <ChevronUp className="w-4 h-4 inline" />
                            ) : (
                              <ChevronDown className="w-4 h-4 inline" />
                            )}
                          </td>
                        </tr>

                        {isExpanded && (
                          <tr className="md:hidden bg-[#0E1420]">
                            <td colSpan={5} className="px-3.5 py-3">
                              <div className="flex flex-col gap-2.5">
                                <div className="grid grid-cols-2 gap-2 text-[11px]">
                                  <div className="bg-[#121824] rounded-lg px-2.5 py-1.5 border border-slate-800/80">
                                    <span className="text-slate-500 block text-[10px]">Clube</span>
                                    <span className="text-slate-200 font-medium inline-flex items-center gap-1.5 mt-0.5">
                                      {isFree ? (
                                        <span className="text-emerald-400">Livre no Mercado</span>
                                      ) : (
                                        <>
                                          {club && <ClubBadge club={club} size="xs" />}
                                          <span className="truncate">{club?.nome ?? '—'}</span>
                                        </>
                                      )}
                                    </span>
                                  </div>
                                  <div className="bg-[#121824] rounded-lg px-2.5 py-1.5 border border-slate-800/80 font-mono tabular-nums">
                                    <span className="text-slate-500 block text-[10px] font-sans">
                                      Salário/mês
                                    </span>
                                    <span className="text-slate-200 font-semibold">
                                      {formatCurrencyBRL(player.salarioMensal, true)}
                                    </span>
                                  </div>
                                  <div className="bg-[#121824] rounded-lg px-2.5 py-1.5 border border-slate-800/80 font-mono tabular-nums">
                                    <span className="text-slate-500 block text-[10px] font-sans">
                                      Idade / Potencial
                                    </span>
                                    <span className="text-slate-200 font-semibold">
                                      {player.idade} anos · POT {player.potencial}
                                    </span>
                                  </div>
                                  <div className="bg-[#121824] rounded-lg px-2.5 py-1.5 border border-slate-800/80 font-mono tabular-nums">
                                    <span className="text-slate-500 block text-[10px] font-sans">
                                      Contrato
                                    </span>
                                    <span className="text-slate-200 font-semibold">
                                      {isFree ? 'Livre' : `Até ${player.contratoAteAno}`}
                                    </span>
                                  </div>
                                </div>

                                <div className="flex flex-wrap items-center gap-2">
                                  {tab === 'search' ? (
                                    isFree ? (
                                      <button
                                        type="button"
                                        disabled={isBanActive}
                                        onClick={() => setNegotiatingPlayer(player)}
                                        className="flex-1 min-h-[40px] inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg text-xs font-semibold bg-emerald-500 hover:bg-emerald-400 disabled:opacity-40 text-slate-950 cursor-pointer whitespace-nowrap"
                                      >
                                        <UserCheck className="w-3.5 h-3.5" />
                                        {isBanActive ? 'Transfer Ban' : 'Contratar'}
                                      </button>
                                    ) : (
                                      <button
                                        type="button"
                                        disabled={isBanActive || !windowStatus.isMarketOpen}
                                        onClick={() => setNegotiatingPlayer(player)}
                                        className="flex-1 min-h-[40px] inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg text-xs font-semibold bg-emerald-500/15 hover:bg-emerald-500/25 disabled:opacity-40 text-emerald-300 border border-emerald-500/35 cursor-pointer whitespace-nowrap"
                                      >
                                        <Handshake className="w-3.5 h-3.5" />
                                        {isBanActive
                                          ? 'Transfer Ban'
                                          : !windowStatus.isMarketOpen
                                            ? 'Janela Fechada'
                                            : 'Negociar'}
                                      </button>
                                    )
                                  ) : (
                                    <>
                                      <button
                                        type="button"
                                        onClick={() => setRenewingPlayer(player)}
                                        className="flex-1 min-h-[40px] inline-flex items-center justify-center gap-1 px-2.5 py-2 rounded-lg text-xs font-semibold bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-300 border border-emerald-500/35 whitespace-nowrap cursor-pointer"
                                      >
                                        <FileSignature className="w-3.5 h-3.5" />
                                        Renovar
                                      </button>
                                      <button
                                        type="button"
                                        disabled={
                                          Boolean(player.emprestimo) ||
                                          (!player.listadoTransferencia &&
                                            !windowStatus.isMarketOpen)
                                        }
                                        onClick={() => openListSheet(player)}
                                        className="min-h-[40px] inline-flex items-center justify-center gap-1 px-2.5 py-2 rounded-lg text-xs font-medium bg-slate-800 hover:bg-slate-700 text-slate-200 whitespace-nowrap disabled:opacity-35 cursor-pointer"
                                      >
                                        <Tag className="w-3.5 h-3.5" />
                                        {player.listadoTransferencia ? 'Listado' : 'Listar'}
                                      </button>
                                      {onLoanOutPlayer && (
                                        <button
                                          type="button"
                                          disabled={
                                            !windowStatus.isMarketOpen ||
                                            userSquadCount <= MIN_USER_SQUAD_SIZE ||
                                            Boolean(player.emprestimo)
                                          }
                                          onClick={() => setLoaningOutPlayer(player)}
                                          className="min-h-[40px] px-2.5 py-2 rounded-lg text-xs font-semibold bg-sky-500/15 hover:bg-sky-500/25 text-sky-300 border border-sky-500/35 whitespace-nowrap disabled:opacity-35 cursor-pointer"
                                        >
                                          Emprestar
                                        </button>
                                      )}
                                      <button
                                        type="button"
                                        disabled={
                                          userSquadCount <= MIN_USER_SQUAD_SIZE ||
                                          Boolean(player.emprestimo)
                                        }
                                        onClick={() => setConfirmSellPlayer(player)}
                                        className="min-h-[40px] px-2.5 py-2 rounded-lg text-xs font-semibold bg-amber-500/15 hover:bg-amber-500/25 text-amber-300 border border-amber-500/30 whitespace-nowrap disabled:opacity-35 cursor-pointer"
                                      >
                                        Vender
                                      </button>
                                    </>
                                  )}
                                  <button
                                    type="button"
                                    onClick={() => setInspectedPlayerId(player.id)}
                                    className="min-h-[40px] px-3 py-2 rounded-lg text-xs font-medium bg-slate-800 hover:bg-slate-700 text-slate-200 cursor-pointer"
                                  >
                                    Ficha
                                  </button>
                                </div>
                              </div>
                            </td>
                          </tr>
                        )}
                      </Fragment>
                    );
                  })
                )}
              </tbody>
            </table>

            <AcronymLegend
              items={[
                { term: 'Pos', meaning: 'Posição' },
                { term: 'OVR', meaning: 'Overall (nota geral)' },
                { term: 'POT', meaning: 'Potencial máximo' },
              ]}
            />
          </section>

          {/* Atalho discreto para movimentações no fim de Meu elenco */}
          {tab === 'own' && (
            <button
              type="button"
              onClick={() => setFeedSheetOpen(true)}
              className="min-h-[44px] w-full px-3.5 py-2 rounded-xl bg-[#121824] hover:bg-slate-800/70 border border-slate-800 flex items-center justify-between gap-2 text-xs font-medium text-slate-300 transition-colors cursor-pointer"
            >
              <span className="inline-flex items-center gap-2">
                <ArrowLeftRight className="w-4 h-4 text-slate-400 shrink-0" aria-hidden="true" />
                <span>
                  {windowStatus.isMarketOpen
                    ? 'Ver movimentações da janela'
                    : 'Ver movimentações da última janela'}
                </span>
              </span>
              <span className="inline-flex items-center gap-1 font-mono text-[11px] text-slate-400">
                <span>{marketFeedRecords.length}</span>
                <ChevronRight className="w-4 h-4" aria-hidden="true" />
              </span>
            </button>
          )}
        </div>
      )}

      {/* Folha deslizante: Listar jogador / Ajustar valor pedido */}
      <ListPlayerSheet
        open={listSheetOpen}
        initialPlayer={listSheetInitialPlayer}
        club={userClub}
        players={userSquadPlayers}
        isWindowOpen={windowStatus.isMarketOpen}
        nextOpenDateBR={windowStatus.nextOpenDateBR}
        onConfirmList={(playerId, askingPriceBRL) => {
          onToggleTransferList(playerId, { askingPriceBRL, forceList: true });
        }}
        onUnlist={(playerId) => {
          onToggleTransferList(playerId);
        }}
        onClose={() => {
          setListSheetOpen(false);
          setListSheetInitialPlayer(null);
        }}
      />

      {/* Folha deslizante: Movimentações da janela */}
      <MarketFeedSheet
        open={feedSheetOpen}
        isWindowOpen={windowStatus.isMarketOpen}
        records={marketFeedRecords}
        onClose={() => setFeedSheetOpen(false)}
      />

      {/* Two-Phase Transfer Negotiation Modal */}
      {negotiatingPlayer && (
        <TransferNegotiationModal
          career={career}
          userClub={userClub}
          player={negotiatingPlayer}
          onClose={() => setNegotiatingPlayer(null)}
          onCompleteTransfer={(payload) => {
            const ok = onCompleteTransfer(payload);
            if (ok !== false) {
              setNegotiatingPlayer(null);
            }
            return ok;
          }}
          onCompleteLoanIn={
            onCompleteLoanIn
              ? (payload) => {
                  const ok = onCompleteLoanIn(payload);
                  if (ok !== false) {
                    setNegotiatingPlayer(null);
                  }
                  return ok;
                }
              : undefined
          }
        />
      )}

      {/* Own Squad Contract Renewal Modal */}
      {renewingPlayer && (
        <ContractRenewalModal
          career={career}
          userClub={userClub}
          player={renewingPlayer}
          onClose={() => setRenewingPlayer(null)}
          onCompleteRenewal={(payload) => {
            const ok = onCompleteContractRenewal?.(payload);
            if (ok !== false) {
              setRenewingPlayer(null);
            }
            return ok;
          }}
          onRenewalFailedTransferRequest={onRenewalFailedTransferRequest}
        />
      )}

      {/* Outgoing Loan Direct Negotiation Modal */}
      {loaningOutPlayer && onLoanOutPlayer && (
        <LoanOutModal
          career={career}
          userClub={userClub}
          player={loaningOutPlayer}
          onClose={() => setLoaningOutPlayer(null)}
          onConfirmLoanOut={onLoanOutPlayer}
          onToggleLoanList={onToggleLoanList}
        />
      )}

      {/* Player Details Modal */}
      {inspectedPlayer && (
        <div className="fixed inset-0 z-[60] bg-black/75 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4">
          <div className="bg-[#121824] border-t sm:border border-slate-700 rounded-t-3xl sm:rounded-2xl w-full sm:max-w-lg max-h-[88dvh] flex flex-col overflow-hidden shadow-2xl">
            <div className="p-4 sm:p-5 border-b border-slate-800 bg-[#151D2C] flex items-start justify-between gap-4 shrink-0">
              <div className="flex items-center gap-3 min-w-0">
                <PlayerAvatar
                  player={inspectedPlayer}
                  club={clubMap.get(inspectedPlayer.clubId)}
                  size="lg"
                />
                <div className="min-w-0">
                  <div className="flex items-center gap-2 text-xs">
                    <span className={`font-mono font-bold ${getPositionTextColor(inspectedPlayer.posicao)}`}>
                      {inspectedPlayer.posicao}
                    </span>
                    <span className="text-slate-400 truncate">
                      {inspectedPlayer.posicaoDetalhada ?? getPositionFullName(inspectedPlayer.posicao)}
                    </span>
                  </div>
                  <h3 className="text-base sm:text-lg font-bold text-slate-100 truncate">
                    {inspectedPlayer.nome}
                  </h3>
                  <div className="text-xs text-slate-400 mt-0.5">
                    {inspectedPlayer.idade} anos · {inspectedPlayer.nacionalidade} · Pé{' '}
                    {inspectedPlayer.pePreferido}
                  </div>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setInspectedPlayerId(null)}
                aria-label="Fechar detalhes"
                className="min-w-[40px] min-h-[40px] flex items-center justify-center text-slate-400 hover:text-white rounded-xl hover:bg-slate-800 cursor-pointer shrink-0"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain p-4 sm:p-5 pb-[calc(2rem+env(safe-area-inset-bottom))] sm:pb-5 flex flex-col gap-4">
              <div className="grid grid-cols-5 gap-2 text-center">
                {(
                  [
                    { label: 'OVR', val: inspectedPlayer.overall, isOvr: true },
                    { label: 'ATA', val: inspectedPlayer.atributos.ataque },
                    { label: 'DEF', val: inspectedPlayer.atributos.defesa },
                    { label: 'PAS', val: inspectedPlayer.atributos.passe },
                    { label: 'FIS', val: inspectedPlayer.atributos.fisico },
                  ] as const
                ).map((item) => (
                  <div key={item.label} className="bg-[#0B0F17] border border-slate-800 rounded-lg py-2">
                    <div className="text-[10px] text-slate-500 font-mono">
                      <GlossaryTerm term={item.label} />
                    </div>
                    <div
                      className={`font-mono text-sm font-bold ${
                        'isOvr' in item
                          ? getOverallTextColor(item.val)
                          : getAttributeTextColor(item.val)
                      }`}
                    >
                      {item.val}
                    </div>
                  </div>
                ))}
              </div>

              {inspectedPlayer.clubId !== userClub.id ? (
                <div className="flex justify-end pt-1">
                  <button
                    type="button"
                    disabled={
                      isBanActive ||
                      (!isFreeAgentPlayer(inspectedPlayer) && !windowStatus.isMarketOpen)
                    }
                    onClick={() => {
                      const target = inspectedPlayer;
                      setInspectedPlayerId(null);
                      setNegotiatingPlayer(target);
                    }}
                    className="min-h-[42px] inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 disabled:opacity-40 disabled:cursor-not-allowed text-slate-950 font-semibold text-xs cursor-pointer whitespace-nowrap"
                  >
                    <Handshake className="w-3.5 h-3.5" />
                    {isBanActive
                      ? 'Bloqueado (Transfer Ban)'
                      : !isFreeAgentPlayer(inspectedPlayer) && !windowStatus.isMarketOpen
                        ? 'Janela Fechada'
                        : isFreeAgentPlayer(inspectedPlayer)
                          ? 'Negociar Contrato'
                          : 'Negociar'}
                  </button>
                </div>
              ) : (
                <div className="flex flex-wrap justify-end gap-2 pt-1">
                  {!inspectedPlayer.emprestimo &&
                    (inspectedPlayer.listadoTransferencia || windowStatus.isMarketOpen) && (
                      <button
                        type="button"
                        onClick={() => {
                          const target = inspectedPlayer;
                          setInspectedPlayerId(null);
                          openListSheet(target);
                        }}
                        className="min-h-[42px] inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 font-semibold text-xs whitespace-nowrap cursor-pointer"
                      >
                        <Tag className="w-3.5 h-3.5 text-amber-400" />
                        {inspectedPlayer.listadoTransferencia ? 'Gerenciar listagem' : 'Listar'}
                      </button>
                    )}
                  {onLoanOutPlayer && !inspectedPlayer.emprestimo && (
                    <button
                      type="button"
                      disabled={!windowStatus.isMarketOpen || userSquadCount <= MIN_USER_SQUAD_SIZE}
                      onClick={() => {
                        const target = inspectedPlayer;
                        setInspectedPlayerId(null);
                        setLoaningOutPlayer(target);
                      }}
                      className="min-h-[42px] inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-sky-500/15 hover:bg-sky-500/25 border border-sky-500/35 disabled:opacity-40 disabled:cursor-not-allowed text-sky-300 font-semibold text-xs whitespace-nowrap cursor-pointer"
                    >
                      <Repeat2 className="w-3.5 h-3.5" />
                      Emprestar
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      const target = inspectedPlayer;
                      setInspectedPlayerId(null);
                      setRenewingPlayer(target);
                    }}
                    className="min-h-[42px] inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold text-xs whitespace-nowrap cursor-pointer"
                  >
                    <FileSignature className="w-3.5 h-3.5" />
                    Renovar Contrato
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Confirm Direct Sale Modal */}
      {confirmSellPlayer && directSaleEval && (
        <div className="fixed inset-0 z-[60] bg-black/75 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4">
          <div className="bg-[#121824] border-t sm:border border-slate-700 rounded-t-3xl sm:rounded-2xl w-full sm:max-w-lg max-h-[88dvh] overflow-y-auto overscroll-contain p-5 pb-[calc(2rem+env(safe-area-inset-bottom))] sm:pb-5 flex flex-col gap-4">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="text-base font-bold text-slate-100">
                  Venda Direta — {confirmSellPlayer.nome}
                </h3>
                <p className="text-xs text-slate-400 mt-0.5 font-mono">
                  {confirmSellPlayer.posicao} · OVR {confirmSellPlayer.overall} · {confirmSellPlayer.idade}a · Mercado {formatCurrencyBRL(confirmSellPlayer.valorMercado, true)}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setConfirmSellPlayer(null)}
                aria-label="Fechar venda direta"
                className="min-w-[36px] min-h-[36px] flex items-center justify-center text-slate-400 hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {!directSaleEval.isWindowOpen ? (
              <div className="flex flex-col gap-3">
                <div className="rounded-xl border border-amber-500/40 bg-amber-950/25 p-3.5 text-xs text-amber-200 leading-relaxed">
                  Venda direta indisponível com a janela fechada. Reabre em{' '}
                  <strong className="font-mono text-white">{windowStatus.nextOpenDateBR}</strong>.
                </div>
                <div className="flex justify-end">
                  <button
                    type="button"
                    onClick={() => setConfirmSellPlayer(null)}
                    className="min-h-[40px] px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-xs font-medium text-slate-200 cursor-pointer"
                  >
                    Fechar
                  </button>
                </div>
              </div>
            ) : !directSaleEval.canSellMinimumSquad ? (
              <div className="flex flex-col gap-3">
                <div className="rounded-xl border border-rose-500/40 bg-rose-950/30 p-3.5 text-xs text-rose-200">
                  Seu elenco atingiu o mínimo de {MIN_USER_SQUAD_SIZE} jogadores. Contrate um substituto antes de vender.
                </div>
                <div className="flex justify-end">
                  <button
                    type="button"
                    onClick={() => setConfirmSellPlayer(null)}
                    className="min-h-[40px] px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-xs font-medium text-slate-200 cursor-pointer"
                  >
                    Fechar
                  </button>
                </div>
              </div>
            ) : directSaleEval.eligibleBuyersAtStandard.length > 0 ? (
              <div className="flex flex-col gap-4">
                <div className="bg-[#0B0F17] border border-slate-800 rounded-xl p-3.5 flex flex-col gap-2 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-slate-400">Saída rápida (85% do valor)</span>
                    <span className="font-mono text-base font-bold text-emerald-400 tabular-nums">
                      {formatCurrencyBRL(directSaleEval.standardPriceBRL)}
                    </span>
                  </div>
                  <div className="text-slate-300 leading-relaxed">
                    <strong className="text-emerald-300">
                      {directSaleEval.eligibleBuyersAtStandard.length} clube(s) interessado(s):
                    </strong>{' '}
                    {directSaleEval.eligibleBuyersAtStandard
                      .slice(0, 4)
                      .map((b) => b.club.nome)
                      .join(', ')}
                    {directSaleEval.eligibleBuyersAtStandard.length > 4 ? ' e outros' : ''}.
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setConfirmSellPlayer(null)}
                    className="min-h-[40px] px-3.5 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-xs font-medium text-slate-200 cursor-pointer"
                  >
                    Cancelar
                  </button>
                  {!confirmSellPlayer.listadoTransferencia && (
                    <button
                      type="button"
                      onClick={() => {
                        const target = confirmSellPlayer;
                        setConfirmSellPlayer(null);
                        openListSheet(target);
                      }}
                      className="min-h-[40px] inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-xs font-semibold text-slate-200 cursor-pointer"
                    >
                      <Tag className="w-3.5 h-3.5" />
                      Listar
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      const ok = onSellPlayer(confirmSellPlayer.id, { kind: 'DOMESTIC_STANDARD' });
                      if (ok !== false) setConfirmSellPlayer(null);
                    }}
                    className="min-h-[40px] px-4 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-xs font-bold text-slate-950 cursor-pointer"
                  >
                    Vender Agora (85%)
                  </button>
                </div>
              </div>
            ) : (
              <div className="flex flex-col gap-3">
                <div className="rounded-xl border border-amber-500/40 bg-amber-950/25 p-3 text-xs text-amber-200 leading-relaxed">
                  Sem comprador brasileiro a 85% ({formatCurrencyBRL(directSaleEval.standardPriceBRL, true)}). Escolha uma alternativa:
                </div>

                {directSaleEval.reducedDomesticOption && (
                  <div className="bg-[#0B0F17] border border-emerald-500/35 rounded-xl p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 text-xs">
                    <div>
                      <div className="font-semibold text-slate-100">
                        Reduzir preço (-{directSaleEval.reducedDomesticOption.discountPct}%)
                      </div>
                      <div className="text-[11px] text-slate-400">
                        {directSaleEval.reducedDomesticOption.sampleClubNames.join(', ')}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        const ok = onSellPlayer(confirmSellPlayer.id, {
                          kind: 'DOMESTIC_REDUCED',
                          priceBRL: directSaleEval.reducedDomesticOption!.priceBRL,
                        });
                        if (ok !== false) setConfirmSellPlayer(null);
                      }}
                      className="min-h-[38px] px-3 py-1.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold whitespace-nowrap cursor-pointer shrink-0"
                    >
                      Vender por {formatCurrencyBRL(directSaleEval.reducedDomesticOption.priceBRL, true)}
                    </button>
                  </div>
                )}

                <div className="bg-[#0B0F17] border border-sky-500/35 rounded-xl p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 text-xs">
                  <div>
                    <div className="font-semibold text-slate-100">
                      Vender para o exterior (-{directSaleEval.foreignOption.discountPct}%)
                    </div>
                    <div className="text-[11px] text-slate-400">
                      {directSaleEval.foreignOption.sampleDestinationLabel}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      const ok = onSellPlayer(confirmSellPlayer.id, { kind: 'FOREIGN' });
                      if (ok !== false) setConfirmSellPlayer(null);
                    }}
                    className="min-h-[38px] px-3 py-1.5 rounded-lg bg-sky-500 hover:bg-sky-400 text-slate-950 font-bold whitespace-nowrap cursor-pointer shrink-0"
                  >
                    Exterior ({formatCurrencyBRL(directSaleEval.foreignOption.priceBRL, true)})
                  </button>
                </div>

                <div className="flex justify-end gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => setConfirmSellPlayer(null)}
                    className="min-h-[40px] px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-xs font-medium text-slate-200 cursor-pointer"
                  >
                    Cancelar
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
