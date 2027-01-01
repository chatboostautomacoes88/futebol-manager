import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeftRight,
  ArrowRight,
  Building2,
  CheckCircle2,
  FileSignature,
  Handshake,
  Plus,
  Search,
  ShieldAlert,
  Trash2,
  UserCheck,
  X,
  XCircle,
} from 'lucide-react';
import {
  CareerSave,
  Club,
  Player,
  PlayerPosition,
  SquadRolePromise,
  TransferPaymentMode,
} from '../../types';
import {
  ClubAgreementTerms,
  ClubNegotiationResponse,
  CompletedLoanInPayload,
  CompletedTransferPayload,
  LoanAgreementTerms,
  LoanNegotiationResponse,
  MAX_SWAP_PLAYERS,
  PlayerContractTerms,
  PlayerNegotiationResponse,
  SQUAD_ROLE_LABELS,
  evaluateClubOffer,
  evaluateLoanInOffer,
  evaluatePlayerOffer,
  evaluateSwapPackageForSeller,
  getClubValuation,
  getCompetingClubsForTarget,
  getPlayerExpectation,
  getPlayerMarketValueEUR,
  getPlayerReleaseClauseBRL,
  getUpfrontTransferCost,
  isFreeAgentPlayer,
} from '../../engine/transferNegotiation';
import { MIN_USER_SQUAD_SIZE } from '../../engine/transferWindow';
import {
  EUR_TO_BRL_RATE,
  formatCurrencyBRL,
  formatCurrencyEUR,
  getOverallTextColor,
  getPositionTextColor,
} from '../../engine/formatters';
import { evaluatePayrollHealthImpact } from '../../engine/financeEngine';
import {
  getPositionSalaryCapBRL,
  getPositionSalaryCapLabel,
} from '../../engine/salaryEngine';
import { ClubBadge } from '../ClubBadge';
import { FreeNumericInput } from '../FreeNumericInput';
import { PlayerAvatar } from '../PlayerAvatar';

interface TransferNegotiationModalProps {
  career: CareerSave;
  userClub: Club;
  player: Player;
  onClose: () => void;
  onCompleteTransfer: (payload: CompletedTransferPayload) => boolean | void;
  onCompleteLoanIn?: (payload: CompletedLoanInPayload) => boolean | void;
}

const GOAL_CLAUSES = [
  '25 jogos ou 10 participações em gol',
  '15 jogos como titular na temporada',
  'Classificação para a Copa Libertadores',
  'Conquista de título nacional ou continental',
];

const SQUAD_ROLES: SquadRolePromise[] = ['ESTRELA', 'TITULAR', 'ROTACAO', 'PROMESSA'];

export function TransferNegotiationModal({
  career,
  userClub,
  player,
  onClose,
  onCompleteTransfer,
  onCompleteLoanIn,
}: TransferNegotiationModalProps) {
  const isFreeAgent = isFreeAgentPlayer(player);
  const sellerClub = useMemo(
    () => (isFreeAgent ? null : career.clubes.find((c) => c.id === player.clubId) ?? null),
    [career.clubes, isFreeAgent, player.clubId]
  );

  const sellerSquad = useMemo(
    () => (sellerClub ? career.jogadores.filter((p) => p.clubId === sellerClub.id) : []),
    [career.jogadores, sellerClub]
  );

  const buyerSquad = useMemo(
    () => career.jogadores.filter((p) => p.clubId === userClub.id),
    [career.jogadores, userClub.id]
  );

  const marketValueEUR = useMemo(() => getPlayerMarketValueEUR(player), [player]);
  const releaseClauseBRL = useMemo(
    () => getPlayerReleaseClauseBRL(player, sellerClub?.reputacao ?? 75),
    [player, sellerClub]
  );
  const competingClubs = useMemo(
    () => getCompetingClubsForTarget(career, player, userClub),
    [career, player, userClub]
  );

  const difficulty = career.dificuldade ?? 'FACIL';

  const initialValuation = useMemo(() => {
    if (!sellerClub) return null;
    return getClubValuation(player, sellerClub, sellerSquad, userClub, career.temporada.ano, difficulty);
  }, [player, sellerClub, sellerSquad, userClub, career.temporada.ano, difficulty]);

  const playerExpectation = useMemo(
    () =>
      getPlayerExpectation(player, sellerClub, userClub, buyerSquad, career.temporada.ano, difficulty),
    [player, sellerClub, userClub, buyerSquad, career.temporada.ano, difficulty]
  );

  // Tipo de negócio na Fase 1: Compra Definitiva ou Empréstimo
  const [dealType, setDealType] = useState<'COMPRA' | 'EMPRESTIMO'>('COMPRA');

  // Fase atual: 1 = Clube Vendedor | 2 = Jogador (Salário/Contrato)
  const [phase, setPhase] = useState<1 | 2>(isFreeAgent ? 2 : 1);

  // ==================== ESTADO FASE 1 (COMPRA) ====================
  const [offerValueEUR, setOfferValueEUR] = useState<number>(marketValueEUR);
  const [paymentMode, setPaymentMode] = useState<TransferPaymentMode>('A_VISTA');
  const [bonusMetasBRL, setBonusMetasBRL] = useState<number>(0);
  const [metaDescricao, setMetaDescricao] = useState<string>(GOAL_CLAUSES[0]);
  const [sellOnPercent, setSellOnPercent] = useState<number>(0);
  const [deadlineDays, setDeadlineDays] = useState<2 | 5 | 7>(5);
  const [selectedSwapIds, setSelectedSwapIds] = useState<string[]>([]);
  const [showSwapPicker, setShowSwapPicker] = useState<boolean>(false);
  const [swapSearch, setSwapSearch] = useState<string>('');
  const [swapPosFilter, setSwapPosFilter] = useState<'ALL' | PlayerPosition>('ALL');
  const [clubRound, setClubRound] = useState<number>(0);
  const [clubResponse, setClubResponse] = useState<ClubNegotiationResponse | null>(null);
  const [clubAgreement, setClubAgreement] = useState<ClubAgreementTerms | undefined>(undefined);

  // ==================== ESTADO FASE 1 (EMPRÉSTIMO) ====================
  const [loanFeeBRL, setLoanFeeBRL] = useState<number>(() =>
    Math.max(100_000, Math.round((player.valorMercado * 0.08) / 50_000) * 50_000)
  );
  const [loanWagePct, setLoanWagePct] = useState<number>(80);
  const [includeBuyOption, setIncludeBuyOption] = useState<boolean>(true);
  const [loanBuyOptionBRL, setLoanBuyOptionBRL] = useState<number>(() =>
    Math.max(500_000, Math.round((player.valorMercado * 1.1) / 100_000) * 100_000)
  );
  const [loanRound, setLoanRound] = useState<number>(0);
  const [loanResponse, setLoanResponse] = useState<LoanNegotiationResponse | null>(null);
  const [loanAgreement, setLoanAgreement] = useState<LoanAgreementTerms | null>(null);

  // ==================== ESTADO FASE 2 (JOGADOR) ====================
  const [salaryOffer, setSalaryOffer] = useState<number>(
    Math.max(20_000, Math.round((playerExpectation.salarioEsperado * 0.95) / 5_000) * 5_000)
  );
  const [contractYears, setContractYears] = useState<number>(playerExpectation.anosIdeais);
  const [luvasBRL, setLuvasBRL] = useState<number>(
    Math.round((playerExpectation.luvasEsperadas * 0.85) / 50_000) * 50_000
  );
  const [squadRole, setSquadRole] = useState<SquadRolePromise>(playerExpectation.papelEsperado);
  const [releaseClauseOffer, setReleaseClauseOffer] = useState<number>(
    playerExpectation.clausulaSugeridaBRL
  );
  const [playerRound, setPlayerRound] = useState<number>(0);
  const [playerResponse, setPlayerResponse] = useState<PlayerNegotiationResponse | null>(null);
  const [finalContract, setFinalContract] = useState<PlayerContractTerms | null>(null);

  const eligibleSwapSquad = useMemo(
    () =>
      buyerSquad
        .filter((p) => !p.emprestimo && p.id !== player.id)
        .sort((a, b) => b.valorMercado - a.valorMercado || b.overall - a.overall),
    [buyerSquad, player.id]
  );

  const selectedSwapPlayers = useMemo(
    () =>
      selectedSwapIds
        .map((id) => buyerSquad.find((p) => p.id === id))
        .filter((p): p is Player => Boolean(p)),
    [selectedSwapIds, buyerSquad]
  );

  const swapPackageEval = useMemo(() => {
    if (!sellerClub || selectedSwapPlayers.length === 0) return null;
    return evaluateSwapPackageForSeller(
      selectedSwapPlayers,
      sellerClub,
      sellerSquad,
      career.temporada.ano,
      difficulty,
      player
    );
  }, [selectedSwapPlayers, sellerClub, sellerSquad, career.temporada.ano, difficulty, player]);

  const swapCreditBRL = swapPackageEval?.totalCreditBRL ?? 0;

  const filteredSwapCandidates = useMemo(() => {
    const q = swapSearch.trim().toLowerCase();
    return eligibleSwapSquad.filter((p) => {
      if (swapPosFilter !== 'ALL' && p.posicao !== swapPosFilter) return false;
      if (q && !p.nome.toLowerCase().includes(q) && !p.posicao.toLowerCase().includes(q)) {
        return false;
      }
      return true;
    });
  }, [eligibleSwapSquad, swapSearch, swapPosFilter]);

  const getSwapCandidateBlockReason = (candidate: Player): string | null => {
    if (selectedSwapIds.includes(candidate.id)) return null;
    if (selectedSwapIds.length >= MAX_SWAP_PLAYERS) {
      return `Limite máximo de ${MAX_SWAP_PLAYERS} atletas por negociação.`;
    }
    const nextNetSize = buyerSquad.length - (selectedSwapIds.length + 1) + 1;
    if (nextNetSize < MIN_USER_SQUAD_SIZE) {
      return `Manter elenco mínimo de ${MIN_USER_SQUAD_SIZE} jogadores.`;
    }
    if (candidate.posicao === 'GOL') {
      const remainingGKs =
        buyerSquad.filter(
          (p) => p.posicao === 'GOL' && !selectedSwapIds.includes(p.id) && p.id !== candidate.id
        ).length + (player.posicao === 'GOL' ? 1 : 0);
      if (remainingGKs < 1) {
        return 'Necessário manter ao menos 1 goleiro no elenco.';
      }
    }
    return null;
  };

  const handleToggleSwapPlayer = (candidate: Player) => {
    if (selectedSwapIds.includes(candidate.id)) {
      setSelectedSwapIds((prev) => prev.filter((id) => id !== candidate.id));
      return;
    }
    if (getSwapCandidateBlockReason(candidate)) return;
    setSelectedSwapIds((prev) => [...prev, candidate.id].slice(0, MAX_SWAP_PLAYERS));
  };

  const offerBaseBRL = Math.round(Math.max(0, offerValueEUR) * EUR_TO_BRL_RATE);
  const estimatedUpfrontPhase1 =
    paymentMode === 'A_VISTA' ? offerBaseBRL : Math.round(offerBaseBRL * 0.5);
  const canAffordPhase1 = userClub.orcamentoAtual >= estimatedUpfrontPhase1;
  const canSubmitClubOffer =
    canAffordPhase1 && (offerBaseBRL > 0 || (selectedSwapPlayers.length > 0 && swapCreditBRL > 0));
  const canAffordReleaseClause = releaseClauseBRL > 0 && userClub.orcamentoAtual >= releaseClauseBRL;
  const canAffordLoanFee = userClub.orcamentoAtual >= (loanAgreement?.taxaEmprestimoBRL ?? loanFeeBRL);

  const activeContractForCost: PlayerContractTerms = finalContract ?? {
    salarioMensal: salaryOffer,
    anosContrato: contractYears,
    luvasBRL,
    papelElenco: squadRole,
    clausulaRescisaoBRL: releaseClauseOffer,
  };
  const immediateTotalCost = getUpfrontTransferCost(clubAgreement, activeContractForCost);
  const canAffordFinal = userClub.orcamentoAtual >= immediateTotalCost;

  const positionCapBRL = getPositionSalaryCapBRL(player.posicao);
  const positionCapLabel = getPositionSalaryCapLabel(player.posicao);
  const activeSalaryForImpact = Math.min(positionCapBRL, Math.max(0, activeContractForCost.salarioMensal));
  const salaryExceedsPosCap = !finalContract && salaryOffer > positionCapBRL;

  const agreedSwapIdSet = useMemo(
    () => new Set(clubAgreement?.jogadoresTrocaIds ?? []),
    [clubAgreement?.jogadoresTrocaIds]
  );

  const projectedBuyerSquadForPayroll = useMemo(
    () =>
      agreedSwapIdSet.size > 0
        ? buyerSquad.filter((p) => !agreedSwapIdSet.has(p.id))
        : buyerSquad,
    [buyerSquad, agreedSwapIdSet]
  );

  const payrollImpact = useMemo(
    () =>
      evaluatePayrollHealthImpact(userClub, projectedBuyerSquadForPayroll, activeSalaryForImpact, {
        activeSponsor: career.patrocinioAtivo,
        allPlayers:
          agreedSwapIdSet.size > 0
            ? career.jogadores.filter((p) => !agreedSwapIdSet.has(p.id))
            : career.jogadores,
      }),
    [
      userClub,
      projectedBuyerSquadForPayroll,
      activeSalaryForImpact,
      career.patrocinioAtivo,
      career.jogadores,
      agreedSwapIdSet,
    ]
  );

  const loanMonthlyWageShare = Math.round(
    (player.salarioMensal * (loanAgreement?.salarioPercentualUsuario ?? loanWagePct)) / 100
  );
  const loanPayrollImpact = useMemo(
    () =>
      evaluatePayrollHealthImpact(userClub, buyerSquad, loanMonthlyWageShare, {
        activeSponsor: career.patrocinioAtivo,
        allPlayers: career.jogadores,
      }),
    [userClub, buyerSquad, loanMonthlyWageShare, career.patrocinioAtivo, career.jogadores]
  );

  const handlePayReleaseClause = () => {
    if (!sellerClub || !canAffordReleaseClause) return;
    const agreement: ClubAgreementTerms = {
      valorBaseBRL: releaseClauseBRL,
      valorEntradaBRL: releaseClauseBRL,
      valorParceladoBRL: 0,
      formaPagamento: 'A_VISTA',
      bonusMetasBRL: 0,
      percentualVendaFutura: 0,
      metaDescricao: 'Pagamento integral da cláusula de rescisão',
    };
    setSelectedSwapIds([]);
    setClubAgreement(agreement);
    setPhase(2);
  };

  const handleSendClubOffer = () => {
    if (!sellerClub) return;
    const nextRound = clubRound + 1;
    const res = evaluateClubOffer(
      player,
      sellerClub,
      sellerSquad,
      userClub,
      career.temporada.ano,
      {
        valorBaseBRL: offerBaseBRL,
        formaPagamento: paymentMode,
        bonusMetasBRL,
        metaDescricao,
        percentualVendaFutura: sellOnPercent,
        prazoRespostaDias: deadlineDays,
        rodada: nextRound,
        jogadoresTrocaIds: selectedSwapIds,
      },
      difficulty,
      competingClubs.length,
      buyerSquad
    );
    setClubRound(nextRound);
    setClubResponse(res);
    if (res.status === 'ACEITA' && res.acordoFinal) {
      setClubAgreement(res.acordoFinal);
    }
  };

  const handleSendLoanOffer = () => {
    if (!sellerClub) return;
    const nextRound = loanRound + 1;
    const res = evaluateLoanInOffer(
      player,
      sellerClub,
      sellerSquad,
      userClub,
      career.temporada.ano,
      {
        taxaEmprestimoBRL: Math.max(0, loanFeeBRL),
        salarioPercentualUsuario: loanWagePct,
        opcaoCompraBRL: includeBuyOption && loanBuyOptionBRL > 0 ? loanBuyOptionBRL : null,
        rodada: nextRound,
      },
      difficulty
    );
    setLoanRound(nextRound);
    setLoanResponse(res);
    if (res.status === 'ACEITA' && res.acordoFinal) {
      setLoanAgreement(res.acordoFinal);
    }
  };

  const handleAcceptLoanCounter = () => {
    if (!loanResponse?.contraproposta) return;
    const cp = loanResponse.contraproposta;
    if (userClub.orcamentoAtual < cp.taxaEmprestimoBRL) return;
    setLoanFeeBRL(cp.taxaEmprestimoBRL);
    setLoanWagePct(cp.salarioPercentualUsuario);
    setIncludeBuyOption(cp.opcaoCompraBRL !== null);
    if (cp.opcaoCompraBRL !== null) setLoanBuyOptionBRL(cp.opcaoCompraBRL);
    setLoanAgreement(cp);
    setLoanResponse({
      ...loanResponse,
      status: 'ACEITA',
      mensagem: `Contraproposta de empréstimo aceita! Tudo pronto para confirmar a chegada de ${player.nome}.`,
      acordoFinal: cp,
    });
  };

  const handleFinalizeLoan = () => {
    if (!loanAgreement || !sellerClub || !onCompleteLoanIn) return;
    if (userClub.orcamentoAtual < loanAgreement.taxaEmprestimoBRL) return;
    onCompleteLoanIn({
      playerId: player.id,
      ownerClubId: sellerClub.id,
      loanTerms: loanAgreement,
    });
  };

  const handleAcceptClubCounter = () => {
    if (!clubResponse?.contraproposta) return;
    const cp = clubResponse.contraproposta;
    const valorEntradaBRL =
      cp.formaPagamento === 'A_VISTA'
        ? cp.valorBaseBRL
        : Math.round((cp.valorBaseBRL * 0.5) / 50_000) * 50_000;

    if (userClub.orcamentoAtual < valorEntradaBRL) return;

    const acceptedSwapIds = cp.jogadoresTrocaIds ?? [];
    const acceptedSwapCredit = (clubResponse.swapEvaluations ?? [])
      .filter((ev) => ev.accepted && acceptedSwapIds.includes(ev.playerId))
      .reduce((acc, ev) => acc + ev.creditBRL, 0);

    const agreement: ClubAgreementTerms = {
      valorBaseBRL: cp.valorBaseBRL,
      valorEntradaBRL,
      valorParceladoBRL: Math.max(0, cp.valorBaseBRL - valorEntradaBRL),
      formaPagamento: cp.formaPagamento,
      bonusMetasBRL: cp.bonusMetasBRL,
      percentualVendaFutura: cp.percentualVendaFutura,
      metaDescricao: cp.metaDescricao,
      jogadoresTrocaIds: acceptedSwapIds.length > 0 ? acceptedSwapIds : undefined,
      creditoTrocaBRL: acceptedSwapCredit > 0 ? acceptedSwapCredit : undefined,
    };
    setSelectedSwapIds(acceptedSwapIds);
    setClubAgreement(agreement);
    setPhase(2);
  };

  const handleLoadCounterIntoClubForm = () => {
    if (!clubResponse?.contraproposta) return;
    const cp = clubResponse.contraproposta;
    setOfferValueEUR(Math.max(0, Math.round(cp.valorBaseBRL / EUR_TO_BRL_RATE / 25_000) * 25_000));
    setPaymentMode(cp.formaPagamento);
    setBonusMetasBRL(cp.bonusMetasBRL);
    setSellOnPercent(cp.percentualVendaFutura);
    setMetaDescricao(cp.metaDescricao);
    if (cp.jogadoresTrocaIds) {
      setSelectedSwapIds(cp.jogadoresTrocaIds);
    }
  };

  const handleSendPlayerOffer = () => {
    const nextRound = playerRound + 1;
    const res = evaluatePlayerOffer(
      player,
      sellerClub,
      userClub,
      buyerSquad,
      career.temporada.ano,
      {
        salarioMensal: salaryOffer,
        anosContrato: contractYears,
        luvasBRL,
        papelElenco: squadRole,
        clausulaRescisaoBRL: releaseClauseOffer,
        rodada: nextRound,
      },
      difficulty,
      competingClubs.length
    );
    setPlayerRound(nextRound);
    setPlayerResponse(res);
    if (res.status === 'ACEITA' && res.contratoFinal) {
      setFinalContract(res.contratoFinal);
    }
  };

  const handleAcceptPlayerCounter = () => {
    if (!playerResponse?.contraproposta) return;
    const cp = playerResponse.contraproposta;
    setSalaryOffer(cp.salarioMensal);
    setContractYears(cp.anosContrato);
    setLuvasBRL(cp.luvasBRL);
    setSquadRole(cp.papelElenco);
    if (cp.clausulaRescisaoBRL) setReleaseClauseOffer(cp.clausulaRescisaoBRL);
    setFinalContract(cp);
    setPlayerResponse({
      ...playerResponse,
      status: 'ACEITA',
      mensagem: `Você aceitou a contraproposta do estafe de ${player.nome}. Tudo pronto para assinar o contrato!`,
      contratoFinal: cp,
    });
  };

  const handleFinalizeDeal = () => {
    if (!finalContract) return;
    const totalUpfront = getUpfrontTransferCost(clubAgreement, finalContract);
    if (userClub.orcamentoAtual < totalUpfront) return;

    onCompleteTransfer({
      playerId: player.id,
      isFreeAgent,
      sellerClubId: sellerClub?.id,
      clubAgreement,
      playerContract: finalContract,
      swapPlayerIds: clubAgreement?.jogadoresTrocaIds,
    });
  };

  const clubCounterUpfront = clubResponse?.contraproposta
    ? clubResponse.contraproposta.formaPagamento === 'A_VISTA'
      ? clubResponse.contraproposta.valorBaseBRL
      : Math.round(clubResponse.contraproposta.valorBaseBRL * 0.5)
    : 0;

  return (
    <div className="fixed inset-0 z-[60] bg-black/80 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4">
      <div className="bg-[#121824] border-t sm:border border-slate-700 rounded-t-3xl sm:rounded-xl w-full max-w-3xl max-h-[90dvh] flex flex-col overflow-hidden shadow-2xl">
        {/* Top Header: Player Identity + Stepper */}
        <div className="p-4 sm:p-5 border-b border-slate-800 bg-[#151D2C] space-y-3 sm:space-y-4 shrink-0">
          <div className="flex items-start justify-between gap-4">
            <div className="flex items-center gap-3.5 min-w-0">
              <PlayerAvatar player={player} club={sellerClub} size="lg" />
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <span className={`font-mono font-bold ${getPositionTextColor(player.posicao)}`}>
                    {player.posicao}
                  </span>
                  <span className="text-slate-500">·</span>
                  <span className="text-slate-300">{player.idade} anos</span>
                  <span className="text-slate-500">·</span>
                  <span className={`font-mono font-bold ${getOverallTextColor(player.overall)}`}>
                    Overall {player.overall}
                  </span>
                  <span className="font-mono text-slate-400">(Potencial {player.potencial})</span>
                </div>
                <h2 className="text-lg font-bold text-slate-100 truncate mt-0.5">{player.nome}</h2>
                <div className="flex flex-wrap items-center gap-2 mt-1 text-xs text-slate-400">
                  {sellerClub ? (
                    <span className="inline-flex items-center gap-1.5 text-slate-300">
                      <ClubBadge club={sellerClub} size="xs" />
                      {sellerClub.nome} (Contrato até {player.contratoAteAno})
                    </span>
                  ) : (
                    <span className="text-emerald-400 font-semibold">
                      Jogador Livre (Sem Clube · Passe Gratuito)
                    </span>
                  )}
                  <span className="text-slate-600">·</span>
                  <span className="font-mono text-slate-300">
                    Mercado: {formatCurrencyEUR(marketValueEUR, true)} (
                    {formatCurrencyBRL(player.valorMercado, true)})
                  </span>
                </div>
              </div>
            </div>

            <button
              type="button"
              onClick={onClose}
              aria-label="Fechar negociação"
              className="p-1.5 text-slate-400 hover:text-white rounded-lg hover:bg-slate-800 cursor-pointer shrink-0"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          {/* 2-Phase Stepper */}
          <div className="grid grid-cols-2 gap-2.5 text-xs">
            <div
              className={`px-3.5 py-2 rounded-lg border flex items-center justify-between ${
                isFreeAgent
                  ? 'bg-emerald-950/25 border-emerald-800/50 text-emerald-300'
                  : phase === 1
                    ? 'bg-emerald-500/15 border-emerald-500/50 text-emerald-200 font-semibold'
                    : 'bg-[#0B0F17] border-emerald-700/50 text-emerald-400'
              }`}
            >
              <span className="inline-flex items-center gap-2">
                <Building2 className="w-3.5 h-3.5 shrink-0" />
                Fase 1: Negociação com o Clube
              </span>
              {(isFreeAgent || clubAgreement) && <CheckCircle2 className="w-4 h-4 text-emerald-400" />}
            </div>

            <div
              className={`px-3.5 py-2 rounded-lg border flex items-center justify-between ${
                phase === 2
                  ? 'bg-emerald-500/15 border-emerald-500/50 text-emerald-200 font-semibold'
                  : 'bg-[#0B0F17] border-slate-800 text-slate-500'
              }`}
            >
              <span className="inline-flex items-center gap-2">
                <FileSignature className="w-3.5 h-3.5 shrink-0" />
                Fase 2: Acerto Salarial com Jogador
              </span>
              {finalContract && <CheckCircle2 className="w-4 h-4 text-emerald-400" />}
            </div>
          </div>
        </div>

        {/* Scrollable Negotiation Body */}
        <div className="p-4 sm:p-5 pb-[calc(2rem+env(safe-area-inset-bottom))] sm:pb-5 overflow-y-auto overscroll-contain flex-1 min-h-0 space-y-5">
          {/* Caixa disponível bar */}
          <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 rounded-lg bg-[#0B0F17] border border-slate-800 text-xs">
            <div className="flex items-center gap-2">
              <ClubBadge club={userClub} size="xs" />
              <span className="text-slate-300 font-medium">{userClub.nome}</span>
            </div>
            <div className="font-mono tabular-nums">
              <span className="text-slate-400">Caixa Disponível: </span>
              <strong className="text-emerald-400">
                {formatCurrencyBRL(userClub.orcamentoAtual, true)}
              </strong>
              <span className="text-slate-500 ml-1.5">
                ({formatCurrencyEUR(Math.round(userClub.orcamentoAtual / EUR_TO_BRL_RATE), true)})
              </span>
            </div>
          </div>

          {/* Alerta de Disputa no Mercado */}
          {competingClubs.length > 0 && (
            <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 rounded-lg bg-amber-950/30 border border-amber-700/50 text-xs text-amber-200">
              <div className="flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0" />
                <span>
                  <strong>Disputa no mercado:</strong>{' '}
                  {competingClubs.map((c) => c.nome).join(' e ')} também monitoram {player.nome} — exigência levemente maior.
                </span>
              </div>
            </div>
          )}

          {/* ==================== FASE 1: NEGOCIAÇÃO COM O CLUBE ==================== */}
          {phase === 1 && sellerClub && initialValuation && (
            <div className="space-y-4">
              {/* Seletor Compra Definitiva vs Empréstimo */}
              {onCompleteLoanIn && !player.emprestimo && !clubAgreement && (
                <div className="grid grid-cols-2 gap-1.5 p-1 bg-[#0B0F17] rounded-lg border border-slate-800 text-xs">
                  <button
                    type="button"
                    onClick={() => setDealType('COMPRA')}
                    className={`py-2 px-3 rounded-md font-semibold transition-colors cursor-pointer ${
                      dealType === 'COMPRA'
                        ? 'bg-emerald-500 text-slate-950'
                        : 'text-slate-400 hover:text-slate-100'
                    }`}
                  >
                    Compra Definitiva
                  </button>
                  <button
                    type="button"
                    onClick={() => setDealType('EMPRESTIMO')}
                    className={`py-2 px-3 rounded-md font-semibold transition-colors cursor-pointer ${
                      dealType === 'EMPRESTIMO'
                        ? 'bg-sky-500 text-slate-950'
                        : 'text-slate-400 hover:text-slate-100'
                    }`}
                  >
                    Empréstimo c/ Opção
                  </button>
                </div>
              )}

              {/* Relatório de Olheiro / Postura do Clube Vendedor */}
              <div className="bg-[#0E131E] border border-slate-800 rounded-xl p-4 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-slate-200">
                    Análise do Clube Vendedor ({sellerClub.nome})
                  </span>
                  <span
                    className={`font-mono text-[11px] font-bold px-2 py-0.5 rounded ${
                      initialValuation.importancia === 'INEGOCIAVEL'
                        ? 'bg-rose-500/15 text-rose-300'
                        : initialValuation.importancia === 'ESTRELA' ||
                            initialValuation.importancia === 'TITULAR'
                          ? 'bg-amber-500/15 text-amber-300'
                          : 'bg-emerald-500/15 text-emerald-300'
                    }`}
                  >
                    {initialValuation.importanciaLabel}
                  </span>
                </div>
                <div className="flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-slate-400">
                  {initialValuation.fatores.map((f, idx) => (
                    <span key={idx}>• {f}</span>
                  ))}
                </div>
                {dealType === 'COMPRA' && releaseClauseBRL > 0 && (
                  <div className="pt-2.5 mt-1 border-t border-slate-800/80 flex flex-wrap items-center justify-between gap-2 text-xs">
                    <div className="text-slate-300">
                      Cláusula de rescisão:{' '}
                      <strong className="font-mono text-amber-300 tabular-nums">
                        {formatCurrencyBRL(releaseClauseBRL, true)}
                      </strong>
                    </div>
                    <button
                      type="button"
                      disabled={!canAffordReleaseClause}
                      onClick={handlePayReleaseClause}
                      className="px-3 py-1.5 rounded-md bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/40 text-amber-200 text-[11px] font-semibold disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
                    >
                      Pagar Cláusula e Negociar Direto com Atleta
                    </button>
                  </div>
                )}
              </div>

              {/* ====== FLUXO EMPRÉSTIMO DE ENTRADA ====== */}
              {dealType === 'EMPRESTIMO' && (
                <div className="space-y-4">
                  {loanResponse && (
                    <div
                      className={`rounded-xl border p-4 space-y-3 text-xs ${
                        loanResponse.status === 'ACEITA'
                          ? 'bg-emerald-950/35 border-emerald-700/70 text-emerald-100'
                          : loanResponse.status === 'CONTRAPROPOSTA'
                            ? 'bg-amber-950/30 border-amber-700/70 text-amber-100'
                            : 'bg-rose-950/35 border-rose-800/70 text-rose-100'
                      }`}
                    >
                      <div className="font-bold uppercase tracking-wider text-[11px]">
                        {loanResponse.status === 'ACEITA'
                          ? 'Empréstimo Aprovado!'
                          : loanResponse.status === 'CONTRAPROPOSTA'
                            ? `Contraproposta de Empréstimo (Rodada ${loanRound}/3)`
                            : 'Empréstimo Recusado'}
                      </div>
                      <p className="leading-relaxed opacity-95">{loanResponse.mensagem}</p>
                      {loanResponse.status === 'CONTRAPROPOSTA' && loanResponse.contraproposta && (
                        <button
                          type="button"
                          disabled={userClub.orcamentoAtual < loanResponse.contraproposta.taxaEmprestimoBRL}
                          onClick={handleAcceptLoanCounter}
                          className="px-3.5 py-2 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold text-xs disabled:opacity-40 cursor-pointer"
                        >
                          Aceitar Contraproposta de Empréstimo
                        </button>
                      )}
                      {loanResponse.status === 'ACEITA' && loanAgreement && (
                        <button
                          type="button"
                          disabled={!canAffordLoanFee}
                          onClick={handleFinalizeLoan}
                          className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold text-xs disabled:opacity-40 cursor-pointer"
                        >
                          <CheckCircle2 className="w-4 h-4" />
                          Confirmar Empréstimo ({formatCurrencyBRL(loanAgreement.taxaEmprestimoBRL, true)})
                        </button>
                      )}
                    </div>
                  )}

                  {loanResponse?.status !== 'ACEITA' && loanResponse?.status !== 'RECUSADA_DEFINITIVA' && (
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                      <div className="space-y-1.5">
                        <div className="flex items-center justify-between text-xs">
                          <label className="text-slate-300 font-medium">Taxa de Empréstimo (R$)</label>
                          <span className="font-mono text-sky-300 font-semibold tabular-nums">
                            {formatCurrencyBRL(loanFeeBRL, true)}
                          </span>
                        </div>
                        <FreeNumericInput
                          value={loanFeeBRL}
                          onChange={setLoanFeeBRL}
                          placeholder="0"
                          ariaLabel="Taxa de Empréstimo em reais"
                          className="w-full bg-[#0B0F17] border border-slate-700 rounded-lg px-3 py-2 text-sm font-mono text-slate-100 tabular-nums focus:outline-none focus:border-sky-500"
                        />
                        <div className="text-[11px] text-slate-500">
                          Empréstimo válido até o fim de {career.temporada.ano}.
                        </div>
                      </div>

                      <div className="space-y-1.5">
                        <div className="flex items-center justify-between text-xs">
                          <label className="text-slate-300 font-medium">Divisão Salarial (sua parte)</label>
                          <span className="font-mono text-emerald-400 tabular-nums">
                            {loanWagePct}% ({formatCurrencyBRL(Math.round((player.salarioMensal * loanWagePct) / 100), true)}/mês)
                          </span>
                        </div>
                        <div className="grid grid-cols-4 gap-1.5 p-1 bg-[#0B0F17] rounded-lg border border-slate-800">
                          {[40, 60, 80, 100].map((pct) => (
                            <button
                              key={pct}
                              type="button"
                              onClick={() => setLoanWagePct(pct)}
                              className={`py-2 rounded-md text-xs font-mono font-semibold cursor-pointer ${
                                loanWagePct === pct
                                  ? 'bg-sky-500 text-slate-950'
                                  : 'text-slate-400 hover:text-slate-100'
                              }`}
                            >
                              {pct}%
                            </button>
                          ))}
                        </div>
                      </div>

                      <div className="space-y-2 md:col-span-2">
                        <label className="inline-flex items-center gap-2 text-xs text-slate-300 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={includeBuyOption}
                            onChange={(e) => setIncludeBuyOption(e.target.checked)}
                            className="accent-sky-500"
                          />
                          Incluir cláusula de opção de compra definitiva
                        </label>
                        {includeBuyOption && (
                          <div className="flex flex-wrap items-center gap-2">
                            <FreeNumericInput
                              value={loanBuyOptionBRL}
                              onChange={setLoanBuyOptionBRL}
                              placeholder="Digite o valor em R$"
                              ariaLabel="Valor da opção de compra em reais"
                              className="flex-1 min-w-[180px] bg-[#0B0F17] border border-slate-700 rounded-lg px-3 py-2 text-sm font-mono text-slate-100 tabular-nums focus:outline-none focus:border-sky-500"
                            />
                            <span className="text-xs font-mono text-slate-400">
                              Opção: {formatCurrencyBRL(loanBuyOptionBRL, true)}
                            </span>
                          </div>
                        )}
                      </div>
                    </div>
                  )}

                  {/* Impacto na Folha Salarial (Empréstimo) */}
                  <div
                    className={`rounded-xl border p-3.5 space-y-2 text-xs ${
                      loanPayrollImpact.excedeCritico85
                        ? 'bg-rose-950/30 border-rose-500/45'
                        : loanPayrollImpact.excedeLimite70
                          ? 'bg-amber-950/25 border-amber-500/45'
                          : 'bg-[#0B0F17] border-slate-800'
                    }`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-semibold text-slate-200">
                        Impacto na Folha Salarial (Sua Parte: +{formatCurrencyBRL(loanMonthlyWageShare, true)}/mês)
                      </span>
                      <span
                        className={`font-mono font-bold tabular-nums ${
                          loanPayrollImpact.excedeCritico85
                            ? 'text-rose-300'
                            : loanPayrollImpact.excedeLimite70
                              ? 'text-amber-300'
                              : 'text-emerald-400'
                        }`}
                      >
                        {loanPayrollImpact.percentualAtual}% → {loanPayrollImpact.percentualProjetado}% da receita média
                      </span>
                    </div>
                    {loanPayrollImpact.excedeLimite70 && (
                      <div className="flex items-start gap-2 text-[11px] text-amber-200">
                        <AlertTriangle className="w-3.5 h-3.5 text-amber-400 shrink-0 mt-0.5" />
                        <span>
                          Atenção: com este empréstimo, a folha salarial ({formatCurrencyBRL(loanPayrollImpact.folhaProjetadaMensal, true)}/mês) ultrapassa{' '}
                          <strong>70%</strong> da receita mensal média do clube ({formatCurrencyBRL(loanPayrollImpact.receitaMensalMedia, true)}/mês).
                        </span>
                      </div>
                    )}
                  </div>
                </div>
              )}

              {/* ====== FLUXO COMPRA DEFINITIVA ====== */}
              {dealType === 'COMPRA' && (
                <>
              {/* Resposta da Diretoria Vendedora */}
              {clubResponse && (
                <div
                  className={`rounded-xl border p-4 space-y-3 text-xs ${
                    clubResponse.status === 'ACEITA'
                      ? 'bg-emerald-950/35 border-emerald-700/70 text-emerald-100'
                      : clubResponse.status === 'CONTRAPROPOSTA'
                        ? 'bg-amber-950/30 border-amber-700/70 text-amber-100'
                        : 'bg-rose-950/35 border-rose-800/70 text-rose-100'
                  }`}
                >
                  <div className="flex items-start gap-2.5">
                    {clubResponse.status === 'ACEITA' ? (
                      <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
                    ) : clubResponse.status === 'CONTRAPROPOSTA' ? (
                      <Handshake className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
                    ) : (
                      <XCircle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
                    )}
                    <div className="space-y-1">
                      <div className="font-bold uppercase tracking-wider text-[11px]">
                        {clubResponse.status === 'ACEITA'
                          ? 'Proposta Aceita pelo Clube!'
                          : clubResponse.status === 'CONTRAPROPOSTA'
                            ? `Contraproposta do ${sellerClub.nome} (Rodada ${clubRound}/3)`
                            : 'Negociação Encerrada pelo Clube'}
                      </div>
                      <p className="leading-relaxed opacity-95">{clubResponse.mensagem}</p>
                    </div>
                  </div>

                  {clubResponse.status === 'CONTRAPROPOSTA' && clubResponse.contraproposta && (
                    <div className="pt-2 border-t border-amber-800/50 space-y-3">
                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 font-mono text-[11px] bg-[#0B0F17]/70 p-3 rounded-lg tabular-nums">
                        <div>
                          <div className="text-slate-400 font-sans">Parte em Dinheiro</div>
                          <div className="font-bold text-amber-300">
                            {clubResponse.contraproposta.valorBaseBRL === 0
                              ? 'R$ 0 (Troca Pura)'
                              : formatCurrencyBRL(clubResponse.contraproposta.valorBaseBRL, true)}
                          </div>
                        </div>
                        <div>
                          <div className="text-slate-400 font-sans">Pagamento</div>
                          <div className="text-slate-100">
                            {clubResponse.contraproposta.formaPagamento === 'A_VISTA'
                              ? 'À Vista'
                              : 'Parcelado'}
                          </div>
                        </div>
                        <div>
                          <div className="text-slate-400 font-sans">Bônus Metas</div>
                          <div className="text-slate-100">
                            {formatCurrencyBRL(clubResponse.contraproposta.bonusMetasBRL, true)}
                          </div>
                        </div>
                        <div>
                          <div className="text-slate-400 font-sans">Mais-valia</div>
                          <div className="text-slate-100">
                            {clubResponse.contraproposta.percentualVendaFutura}%
                          </div>
                        </div>
                      </div>

                      {clubResponse.contraproposta.jogadoresTrocaIds &&
                        clubResponse.contraproposta.jogadoresTrocaIds.length > 0 && (
                          <div className="text-[11px] text-emerald-200 bg-emerald-950/30 border border-emerald-800/40 rounded-lg px-3 py-2 flex flex-wrap items-center gap-1.5">
                            <ArrowLeftRight className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                            <span>
                              Atletas aceitos na contraproposta:{' '}
                              <strong>
                                {clubResponse.contraproposta.jogadoresTrocaIds
                                  .map((id) => buyerSquad.find((p) => p.id === id)?.nome ?? 'Atleta')
                                  .join(' e ')}
                              </strong>
                            </span>
                          </div>
                        )}

                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          disabled={userClub.orcamentoAtual < clubCounterUpfront}
                          onClick={handleAcceptClubCounter}
                          className="px-3.5 py-2 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold text-xs whitespace-nowrap disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
                        >
                          Aceitar Contraproposta e Ir para Fase 2
                        </button>
                        <button
                          type="button"
                          onClick={handleLoadCounterIntoClubForm}
                          className="px-3 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 text-xs whitespace-nowrap cursor-pointer"
                        >
                          Copiar Valores para Ajustar
                        </button>
                        {userClub.orcamentoAtual < clubCounterUpfront && (
                          <span className="text-rose-300 text-[11px]">
                            Caixa insuficiente para entrada ({formatCurrencyBRL(clubCounterUpfront, true)})
                          </span>
                        )}
                      </div>
                    </div>
                  )}

                  {clubResponse.status === 'ACEITA' && (
                    <div className="pt-2">
                      <button
                        type="button"
                        onClick={() => setPhase(2)}
                        className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold text-xs cursor-pointer"
                      >
                        Avançar para Fase 2: Negociar com {player.nome}
                        <ArrowRight className="w-4 h-4" />
                      </button>
                    </div>
                  )}
                </div>
              )}

              {/* Formulário de Proposta ao Clube */}
              {clubResponse?.status !== 'ACEITA' && clubResponse?.status !== 'RECUSADA_DEFINITIVA' && (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {/* Valor de compra baseado em marketValueEUR */}
                  <div className="space-y-2 md:col-span-2">
                    <div className="flex items-center justify-between text-xs gap-2">
                      <label className="text-slate-300 font-medium">
                        Parte em Dinheiro (baseado em marketValueEUR)
                      </label>
                      <span className="font-mono text-emerald-400 font-bold tabular-nums">
                        {offerBaseBRL === 0 && selectedSwapPlayers.length > 0
                          ? 'R$ 0 (Troca Pura)'
                          : `${formatCurrencyEUR(offerValueEUR)} ≈ ${formatCurrencyBRL(offerBaseBRL, true)}`}
                      </span>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <FreeNumericInput
                        value={offerValueEUR}
                        onChange={setOfferValueEUR}
                        placeholder="0 para troca pura"
                        ariaLabel="Valor da proposta em euros"
                        className="flex-1 min-w-[160px] bg-[#0B0F17] border border-slate-700 rounded-lg px-3 py-2 text-sm font-mono text-slate-100 tabular-nums focus:outline-none focus:border-emerald-500"
                      />
                      {selectedSwapPlayers.length > 0 && (
                        <button
                          type="button"
                          onClick={() => setOfferValueEUR(0)}
                          className={`px-2.5 py-2 rounded-lg border text-[11px] font-mono whitespace-nowrap cursor-pointer ${
                            offerValueEUR === 0
                              ? 'bg-emerald-500/20 border-emerald-500/60 text-emerald-300 font-bold'
                              : 'bg-slate-800 hover:bg-slate-700 border-slate-700 text-slate-200'
                          }`}
                        >
                          Troca Pura (€ 0)
                        </button>
                      )}
                      {selectedSwapPlayers.length > 0 && swapCreditBRL > 0 && initialValuation && (
                        <button
                          type="button"
                          onClick={() => {
                            const gapBRL = Math.max(0, initialValuation.valorPedidoBRL - swapCreditBRL);
                            const gapEUR = Math.round(gapBRL / EUR_TO_BRL_RATE / 25_000) * 25_000;
                            setOfferValueEUR(Math.max(0, gapEUR));
                          }}
                          className="px-2.5 py-2 rounded-lg bg-sky-500/15 hover:bg-sky-500/25 border border-sky-500/40 text-[11px] font-mono text-sky-300 whitespace-nowrap cursor-pointer"
                        >
                          Completar Saldo
                        </button>
                      )}
                      {[
                        { label: '-15%', mult: 0.85 },
                        { label: 'Mercado', mult: 1.0 },
                        { label: '+15%', mult: 1.15 },
                        { label: '+30%', mult: 1.3 },
                      ].map((preset) => (
                        <button
                          key={preset.label}
                          type="button"
                          onClick={() =>
                            setOfferValueEUR(
                              Math.max(25_000, Math.round((marketValueEUR * preset.mult) / 25_000) * 25_000)
                            )
                          }
                          className="px-2.5 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-[11px] font-mono text-slate-200 whitespace-nowrap cursor-pointer"
                        >
                          {preset.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* Jogadores Envolvidos na Negociação (até 2 atletas) */}
                  <div className="md:col-span-2 bg-[#0E131E] border border-slate-800 rounded-xl p-4 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        <ArrowLeftRight className="w-4 h-4 text-emerald-400 shrink-0" />
                        <span className="text-xs font-semibold text-slate-100">
                          Envolver Jogadores na Negociação
                        </span>
                        <span className="text-xs font-mono text-slate-400 tabular-nums">
                          {selectedSwapIds.length}/{MAX_SWAP_PLAYERS}
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={() => setShowSwapPicker((prev) => !prev)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-xs font-semibold text-slate-200 whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        <Plus className="w-3.5 h-3.5" />
                        {showSwapPicker ? 'Ocultar Elenco' : 'Incluir Atleta'}
                      </button>
                    </div>

                    {selectedSwapPlayers.length === 0 ? (
                      <p className="text-[11px] text-slate-400">
                        Opcional: inclua até {MAX_SWAP_PLAYERS} jogadores do seu elenco como parte do pagamento (ou zere o valor em dinheiro para propor troca pura).
                      </p>
                    ) : (
                      <div className="space-y-2">
                        {selectedSwapPlayers.map((sp) => {
                          const evalItem = swapPackageEval?.items.find(
                            (ev) => ev.playerId === sp.id
                          );
                          return (
                            <div
                              key={sp.id}
                              className="flex items-center justify-between gap-3 px-3 py-2.5 rounded-lg bg-[#0B0F17] border border-slate-800"
                            >
                              <div className="flex items-center gap-2.5 min-w-0">
                                <PlayerAvatar player={sp} club={userClub} size="sm" />
                                <div className="min-w-0">
                                  <div className="text-xs font-semibold text-slate-100 truncate">
                                    {sp.nome}
                                  </div>
                                  <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-slate-400 font-mono tabular-nums">
                                    <span className={getPositionTextColor(sp.posicao)}>
                                      {sp.posicao}
                                    </span>
                                    <span className="text-slate-600">·</span>
                                    <span className={getOverallTextColor(sp.overall)}>
                                      OVR {sp.overall}
                                    </span>
                                    <span className="text-slate-600">·</span>
                                    <span>{sp.idade}a</span>
                                    <span className="text-slate-600">·</span>
                                    <span>Merc. {formatCurrencyBRL(sp.valorMercado, true)}</span>
                                  </div>
                                  {evalItem && (
                                    <div
                                      className={`text-[11px] mt-0.5 ${
                                        evalItem.accepted ? 'text-emerald-400' : 'text-rose-400'
                                      }`}
                                    >
                                      {evalItem.accepted
                                        ? `Aceito (${sellerClub.sigla}) · Crédito ${formatCurrencyBRL(evalItem.creditBRL, true)} · ${evalItem.reason}`
                                        : `Recusado (${sellerClub.sigla}) · ${evalItem.reason}`}
                                    </div>
                                  )}
                                </div>
                              </div>
                              <button
                                type="button"
                                onClick={() => handleToggleSwapPlayer(sp)}
                                aria-label={`Remover ${sp.nome} da troca`}
                                className="p-1.5 rounded-md text-slate-400 hover:text-rose-300 hover:bg-slate-800 shrink-0 cursor-pointer"
                              >
                                <Trash2 className="w-4 h-4" />
                              </button>
                            </div>
                          );
                        })}

                        {/* Resumo do Pacote Combinado */}
                        <div className="grid grid-cols-3 gap-2 px-3 py-2.5 rounded-lg bg-[#0B0F17] border border-slate-800/90 text-[11px] font-mono tabular-nums">
                          <div>
                            <div className="text-slate-400 font-sans">Dinheiro</div>
                            <div className="text-slate-100 font-semibold mt-0.5">
                              {formatCurrencyBRL(offerBaseBRL, true)}
                            </div>
                          </div>
                          <div>
                            <div className="text-slate-400 font-sans">Crédito em Atletas</div>
                            <div
                              className={`font-semibold mt-0.5 ${
                                swapCreditBRL > 0 ? 'text-emerald-400' : 'text-rose-400'
                              }`}
                            >
                              {formatCurrencyBRL(swapCreditBRL, true)}
                            </div>
                          </div>
                          <div>
                            <div className="text-slate-400 font-sans">Pacote Reconhecido</div>
                            <div className="text-sky-300 font-bold mt-0.5">
                              {formatCurrencyBRL(offerBaseBRL + swapCreditBRL, true)}
                            </div>
                          </div>
                        </div>
                      </div>
                    )}

                    {/* Picker de Jogadores do Elenco */}
                    {showSwapPicker && (
                      <div className="pt-2 border-t border-slate-800 space-y-2.5">
                        <div className="flex flex-wrap items-center gap-2">
                          <div className="relative flex-1 min-w-[160px]">
                            <Search className="w-3.5 h-3.5 text-slate-500 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                            <input
                              type="text"
                              value={swapSearch}
                              onChange={(e) => setSwapSearch(e.target.value)}
                              placeholder="Buscar jogador do elenco..."
                              className="w-full bg-[#0B0F17] border border-slate-700 rounded-lg pl-8 pr-3 py-1.5 text-xs text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-emerald-500"
                            />
                          </div>
                          <div className="flex flex-wrap items-center gap-1">
                            {(['ALL', 'GOL', 'ZAG', 'LAT', 'MEI', 'ATA'] as const).map(
                              (pos) => (
                                <button
                                  key={pos}
                                  type="button"
                                  onClick={() => setSwapPosFilter(pos)}
                                  className={`px-2 py-1 rounded text-[11px] font-mono cursor-pointer ${
                                    swapPosFilter === pos
                                      ? 'bg-emerald-500 text-slate-950 font-bold'
                                      : 'bg-[#0B0F17] text-slate-400 hover:text-slate-200 border border-slate-800'
                                  }`}
                                >
                                  {pos === 'ALL' ? 'Todos' : pos}
                                </button>
                              )
                            )}
                          </div>
                        </div>

                        <div className="max-h-52 overflow-y-auto divide-y divide-slate-800/70 rounded-lg border border-slate-800 bg-[#0B0F17]">
                          {filteredSwapCandidates.length === 0 ? (
                            <div className="px-3 py-4 text-center text-xs text-slate-500">
                              Nenhum atleta elegível encontrado para este filtro.
                            </div>
                          ) : (
                            filteredSwapCandidates.map((cand) => {
                              const isSelected = selectedSwapIds.includes(cand.id);
                              const blockReason = getSwapCandidateBlockReason(cand);
                              return (
                                <div
                                  key={cand.id}
                                  className="flex items-center justify-between gap-2.5 px-3 py-2 hover:bg-slate-900/60"
                                >
                                  <div className="flex items-center gap-2.5 min-w-0">
                                    <PlayerAvatar player={cand} club={userClub} size="sm" />
                                    <div className="min-w-0">
                                      <div className="text-xs font-medium text-slate-100 truncate">
                                        {cand.nome}
                                      </div>
                                      <div className="flex items-center gap-1.5 text-[11px] text-slate-400 font-mono tabular-nums">
                                        <span className={getPositionTextColor(cand.posicao)}>
                                          {cand.posicao}
                                        </span>
                                        <span className="text-slate-600">·</span>
                                        <span className={getOverallTextColor(cand.overall)}>
                                          {cand.overall}
                                        </span>
                                        <span className="text-slate-600">·</span>
                                        <span>{cand.idade}a</span>
                                        <span className="text-slate-600">·</span>
                                        <span>{formatCurrencyBRL(cand.valorMercado, true)}</span>
                                      </div>
                                    </div>
                                  </div>
                                  <button
                                    type="button"
                                    disabled={!isSelected && Boolean(blockReason)}
                                    title={blockReason ?? undefined}
                                    onClick={() => handleToggleSwapPlayer(cand)}
                                    className={`px-2.5 py-1 rounded-md text-[11px] font-semibold whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-35 disabled:cursor-not-allowed ${
                                      isSelected
                                        ? 'bg-emerald-500/20 border border-emerald-500/50 text-emerald-300'
                                        : 'bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200'
                                    }`}
                                  >
                                    {isSelected ? 'Remover' : 'Incluir'}
                                  </button>
                                </div>
                              );
                            })
                          )}
                        </div>
                      </div>
                    )}
                  </div>

                  {/* Forma de Pagamento */}
                  <div className="space-y-1.5">
                    <label className="block text-xs text-slate-300 font-medium">
                      Forma de Pagamento
                    </label>
                    <div className="grid grid-cols-2 gap-1.5 p-1 bg-[#0B0F17] rounded-lg border border-slate-800">
                      <button
                        type="button"
                        onClick={() => setPaymentMode('A_VISTA')}
                        className={`py-2 px-2 rounded-md text-xs font-semibold transition-colors cursor-pointer ${
                          paymentMode === 'A_VISTA'
                            ? 'bg-emerald-500 text-slate-950'
                            : 'text-slate-400 hover:text-slate-100'
                        }`}
                      >
                        À Vista (100%)
                      </button>
                      <button
                        type="button"
                        onClick={() => setPaymentMode('PARCELADO')}
                        className={`py-2 px-2 rounded-md text-xs font-semibold transition-colors cursor-pointer ${
                          paymentMode === 'PARCELADO'
                            ? 'bg-emerald-500 text-slate-950'
                            : 'text-slate-400 hover:text-slate-100'
                        }`}
                      >
                        Parcelado (50% ent.)
                      </button>
                    </div>
                    <div className="text-[11px] text-slate-400 font-mono">
                      Entrada imediata: {formatCurrencyBRL(estimatedUpfrontPhase1, true)}
                    </div>
                  </div>

                  {/* Prazo de resposta */}
                  <div className="space-y-1.5">
                    <label className="block text-xs text-slate-300 font-medium">
                      Prazo de Resposta
                    </label>
                    <div className="grid grid-cols-3 gap-1.5 p-1 bg-[#0B0F17] rounded-lg border border-slate-800">
                      {([2, 5, 7] as const).map((days) => (
                        <button
                          key={days}
                          type="button"
                          onClick={() => setDeadlineDays(days)}
                          className={`py-2 rounded-md text-xs font-mono font-semibold transition-colors cursor-pointer ${
                            deadlineDays === days
                              ? 'bg-slate-800 text-emerald-400'
                              : 'text-slate-400 hover:text-slate-100'
                          }`}
                        >
                          {days} dias
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* Bônus por metas */}
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between text-xs">
                      <label className="text-slate-300 font-medium">Bônus por Metas (R$)</label>
                      <span className="font-mono text-slate-300">
                        {formatCurrencyBRL(bonusMetasBRL, true)}
                      </span>
                    </div>
                    <FreeNumericInput
                      value={bonusMetasBRL}
                      onChange={setBonusMetasBRL}
                      placeholder="0"
                      ariaLabel="Bônus por metas em reais"
                      className="w-full bg-[#0B0F17] border border-slate-700 rounded-lg px-3 py-2 text-xs font-mono text-slate-100 focus:outline-none focus:border-emerald-500"
                    />
                    <select
                      value={metaDescricao}
                      onChange={(e) => setMetaDescricao(e.target.value)}
                      className="w-full bg-[#0B0F17] border border-slate-800 rounded-lg px-2.5 py-1.5 text-[11px] text-slate-300 focus:outline-none focus:border-emerald-500 cursor-pointer"
                    >
                      {GOAL_CLAUSES.map((clause) => (
                        <option key={clause} value={clause}>
                          Cláusula: {clause}
                        </option>
                      ))}
                    </select>
                  </div>

                  {/* Percentual em venda futura */}
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between text-xs">
                      <label className="text-slate-300 font-medium">
                        % em Venda Futura (Mais-valia)
                      </label>
                      <span className="font-mono font-bold text-sky-400">{sellOnPercent}%</span>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={25}
                      step={5}
                      value={sellOnPercent}
                      onChange={(e) => setSellOnPercent(Number(e.target.value))}
                      className="w-full accent-emerald-500 cursor-pointer"
                    />
                    <div className="flex justify-between text-[10px] font-mono text-slate-500">
                      <span>0%</span>
                      <span>5%</span>
                      <span>10%</span>
                      <span>15%</span>
                      <span>20%</span>
                      <span>25%</span>
                    </div>
                  </div>
                </div>
              )}

              {!canAffordPhase1 && clubResponse?.status !== 'ACEITA' && (
                <div className="flex items-center gap-2 text-xs text-rose-300 bg-rose-950/35 border border-rose-800/60 rounded-lg px-3.5 py-2.5">
                  <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0" />
                  <span>
                    Entrada imediata ({formatCurrencyBRL(estimatedUpfrontPhase1, true)}) excede seu caixa atual. Experimente parcelar ou reduzir o valor base.
                  </span>
                </div>
              )}
                </>
              )}
            </div>
          )}

          {/* ==================== FASE 2: ACERTO SALARIAL COM O JOGADOR ==================== */}
          {phase === 2 && (
            <div className="space-y-4">
              {/* Resumo do Acordo da Fase 1 ou Passe Livre */}
              {clubAgreement && sellerClub ? (
                <div className="px-4 py-3 rounded-xl bg-emerald-950/25 border border-emerald-800/50 flex flex-wrap items-center justify-between gap-2 text-xs">
                  <span className="text-emerald-200 inline-flex flex-wrap items-center gap-1.5">
                    <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                    Acordo fechado com <strong>{sellerClub.nome}</strong>:{' '}
                    {clubAgreement.valorBaseBRL === 0 &&
                    (clubAgreement.jogadoresTrocaIds?.length ?? 0) > 0 ? (
                      <span className="font-semibold text-emerald-300">Troca pura</span>
                    ) : (
                      <>
                        <span className="font-mono font-bold tabular-nums">
                          {formatCurrencyBRL(clubAgreement.valorBaseBRL, true)}
                        </span>{' '}
                        (
                        {clubAgreement.formaPagamento === 'A_VISTA'
                          ? 'à vista'
                          : `entrada ${formatCurrencyBRL(clubAgreement.valorEntradaBRL, true)}`}
                        )
                      </>
                    )}
                    {clubAgreement.jogadoresTrocaIds &&
                      clubAgreement.jogadoresTrocaIds.length > 0 && (
                        <span className="text-sky-300 font-medium">
                          · Envolvendo{' '}
                          {clubAgreement.jogadoresTrocaIds
                            .map((id) => buyerSquad.find((p) => p.id === id)?.nome ?? 'Atleta')
                            .join(' e ')}
                        </span>
                      )}
                  </span>
                  {clubAgreement.percentualVendaFutura > 0 && (
                    <span className="font-mono text-[11px] text-emerald-300">
                      +{clubAgreement.percentualVendaFutura}% revenda
                    </span>
                  )}
                </div>
              ) : (
                <div className="px-4 py-3 rounded-xl bg-emerald-950/25 border border-emerald-800/50 text-xs text-emerald-200 flex items-center gap-2">
                  <UserCheck className="w-4 h-4 text-emerald-400 shrink-0" />
                  <span>
                    <strong>Jogador Livre no Mercado:</strong> sem taxa de transferência! Negocie diretamente salário, tempo de contrato, luvas e papel no elenco.
                  </span>
                </div>
              )}

              {/* Perfil & Interesse do Jogador */}
              <div className="bg-[#0E131E] border border-slate-800 rounded-xl p-4 space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <span className="font-semibold text-slate-200">
                    Expectativa do Estafe de {player.nome}
                  </span>
                  <span
                    className={`font-mono text-[11px] font-bold px-2 py-0.5 rounded ${
                      playerExpectation.interesseClube === 'MUITO_ALTO' ||
                      playerExpectation.interesseClube === 'ALTO'
                        ? 'bg-emerald-500/15 text-emerald-300'
                        : playerExpectation.interesseClube === 'MODERADO'
                          ? 'bg-amber-500/15 text-amber-300'
                          : 'bg-rose-500/15 text-rose-300'
                    }`}
                  >
                    Interesse: {playerExpectation.interesseClube.replace('_', ' ')}
                  </span>
                </div>
                <div className="flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-slate-400">
                  <span>• Salário atual: {formatCurrencyBRL(player.salarioMensal, true)}/mês</span>
                  <span>• Papel ideal: {SQUAD_ROLE_LABELS[playerExpectation.papelEsperado]}</span>
                  {playerExpectation.fatores.map((f, idx) => (
                    <span key={idx}>• {f}</span>
                  ))}
                </div>
              </div>

              {/* Resposta do Jogador / Empresário */}
              {playerResponse && (
                <div
                  className={`rounded-xl border p-4 space-y-3 text-xs ${
                    playerResponse.status === 'ACEITA'
                      ? 'bg-emerald-950/35 border-emerald-700/70 text-emerald-100'
                      : playerResponse.status === 'CONTRAPROPOSTA'
                        ? 'bg-amber-950/30 border-amber-700/70 text-amber-100'
                        : 'bg-rose-950/35 border-rose-800/70 text-rose-100'
                  }`}
                >
                  <div className="flex items-start gap-2.5">
                    {playerResponse.status === 'ACEITA' ? (
                      <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
                    ) : playerResponse.status === 'CONTRAPROPOSTA' ? (
                      <Handshake className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
                    ) : (
                      <ShieldAlert className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
                    )}
                    <div className="space-y-1">
                      <div className="font-bold uppercase tracking-wider text-[11px]">
                        {playerResponse.status === 'ACEITA'
                          ? 'Acordo Salarial Fechado!'
                          : playerResponse.status === 'CONTRAPROPOSTA'
                            ? `Contraproposta do Empresário (Rodada ${playerRound}/3)`
                            : 'Jogador Recusou o Contrato'}
                      </div>
                      <p className="leading-relaxed opacity-95">{playerResponse.mensagem}</p>
                    </div>
                  </div>

                  {playerResponse.status === 'ACEITA' && finalContract && (
                    <div className="pt-2 border-t border-emerald-800/50 space-y-2.5">
                      {canAffordFinal ? (
                        <button
                          type="button"
                          onClick={handleFinalizeDeal}
                          className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold text-xs cursor-pointer"
                        >
                          <CheckCircle2 className="w-4 h-4" />
                          Assinar Contrato e Transferir {player.nome} para o {userClub.nome} (
                          {formatCurrencyBRL(immediateTotalCost, true)})
                        </button>
                      ) : (
                        <div className="flex items-center gap-2 text-xs text-rose-200 bg-rose-950/50 border border-rose-800/70 rounded-lg px-3 py-2">
                          <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0" />
                          <span>
                            Caixa insuficiente para assinar ({formatCurrencyBRL(immediateTotalCost, true)} necessários; disponível {formatCurrencyBRL(userClub.orcamentoAtual, true)}).
                          </span>
                        </div>
                      )}
                    </div>
                  )}

                  {playerResponse.status === 'CONTRAPROPOSTA' && playerResponse.contraproposta && (
                    <div className="pt-2 border-t border-amber-800/50 space-y-3">
                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 font-mono text-[11px] bg-[#0B0F17]/70 p-3 rounded-lg">
                        <div>
                          <div className="text-slate-400 font-sans">Salário/mês</div>
                          <div className="font-bold text-amber-300">
                            {formatCurrencyBRL(playerResponse.contraproposta.salarioMensal, true)}
                          </div>
                        </div>
                        <div>
                          <div className="text-slate-400 font-sans">Duração</div>
                          <div className="text-slate-100">
                            {playerResponse.contraproposta.anosContrato} ano(s)
                          </div>
                        </div>
                        <div>
                          <div className="text-slate-400 font-sans">Luvas</div>
                          <div className="text-slate-100">
                            {formatCurrencyBRL(playerResponse.contraproposta.luvasBRL, true)}
                          </div>
                        </div>
                        <div>
                          <div className="text-slate-400 font-sans">Papel</div>
                          <div className="text-slate-100 font-sans">
                            {SQUAD_ROLE_LABELS[playerResponse.contraproposta.papelElenco]}
                          </div>
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          onClick={handleAcceptPlayerCounter}
                          className="px-3.5 py-2 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold text-xs cursor-pointer"
                        >
                          Aceitar Contraproposta Salarial
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              )}

              {/* Formulário de Contrato com Jogador */}
              {playerResponse?.status !== 'ACEITA' && playerResponse?.status !== 'RECUSADA_DEFINITIVA' && (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {/* Salário Mensal */}
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between text-xs gap-2">
                      <label className="text-slate-300 font-medium">Salário Mensal (R$)</label>
                      <span className="font-mono font-bold text-emerald-400 tabular-nums">
                        {formatCurrencyBRL(salaryOffer)}/mês
                      </span>
                    </div>
                    <FreeNumericInput
                      value={salaryOffer}
                      onChange={setSalaryOffer}
                      placeholder="Digite o salário em R$"
                      ariaLabel="Salário mensal em reais"
                      className={`w-full bg-[#0B0F17] border rounded-lg px-3 py-2 text-sm font-mono text-slate-100 tabular-nums focus:outline-none ${
                        salaryExceedsPosCap
                          ? 'border-amber-500/70 focus:border-amber-400'
                          : 'border-slate-700 focus:border-emerald-500'
                      }`}
                    />
                    <div className="flex items-center justify-between text-[11px]">
                      <span className="text-slate-400">{positionCapLabel}</span>
                      {salaryExceedsPosCap && (
                        <span className="text-amber-300 font-medium">
                          Acima do teto ({formatCurrencyBRL(positionCapBRL, true)})
                        </span>
                      )}
                    </div>
                    <div className="flex items-center gap-1.5">
                      {[0.9, 1.0, 1.15, 1.3].map((m) => (
                        <button
                          key={m}
                          type="button"
                          onClick={() =>
                            setSalaryOffer(
                              Math.min(
                                positionCapBRL,
                                Math.max(15_000, Math.round((playerExpectation.salarioEsperado * m) / 5_000) * 5_000)
                              )
                            )
                          }
                          className="flex-1 py-1 rounded bg-slate-800 hover:bg-slate-700 text-[10px] font-mono text-slate-300 cursor-pointer"
                        >
                          {m === 1 ? 'Base' : `${m > 1 ? '+' : ''}${Math.round((m - 1) * 100)}%`}
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* Luvas / Bônus de Assinatura */}
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between text-xs">
                      <label className="text-slate-300 font-medium">
                        Luvas / Bônus de Assinatura (R$)
                      </label>
                      <span className="font-mono text-slate-200">
                        {formatCurrencyBRL(luvasBRL, true)}
                      </span>
                    </div>
                    <FreeNumericInput
                      value={luvasBRL}
                      onChange={setLuvasBRL}
                      placeholder="0"
                      ariaLabel="Luvas de assinatura em reais"
                      className="w-full bg-[#0B0F17] border border-slate-700 rounded-lg px-3 py-2 text-sm font-mono text-slate-100 tabular-nums focus:outline-none focus:border-emerald-500"
                    />
                    <div className="text-[11px] text-slate-500">
                      Pago na assinatura (descontado do caixa imediato).
                    </div>
                  </div>

                  {/* Duração do Contrato (1 a 5 anos) */}
                  <div className="space-y-1.5">
                    <label className="block text-xs text-slate-300 font-medium">
                      Tempo de Contrato (até {career.temporada.ano + contractYears})
                    </label>
                    <div className="grid grid-cols-5 gap-1.5 p-1 bg-[#0B0F17] rounded-lg border border-slate-800">
                      {[1, 2, 3, 4, 5].map((yr) => (
                        <button
                          key={yr}
                          type="button"
                          onClick={() => setContractYears(yr)}
                          className={`py-2 rounded-md text-xs font-mono font-semibold transition-colors cursor-pointer ${
                            contractYears === yr
                              ? 'bg-emerald-500 text-slate-950'
                              : 'text-slate-400 hover:text-slate-100'
                          }`}
                        >
                          {yr}a
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* Papel no Elenco */}
                  <div className="space-y-1.5">
                    <label className="block text-xs text-slate-300 font-medium">
                      Papel Prometido no Elenco
                    </label>
                    <div className="grid grid-cols-2 gap-1.5">
                      {SQUAD_ROLES.map((role) => (
                        <button
                          key={role}
                          type="button"
                          onClick={() => setSquadRole(role)}
                          className={`py-2 px-2.5 rounded-lg border text-xs font-medium transition-colors cursor-pointer ${
                            squadRole === role
                              ? 'bg-emerald-500/15 border-emerald-500/50 text-emerald-300 font-semibold'
                              : 'bg-[#0B0F17] border-slate-800 text-slate-400 hover:text-slate-200'
                          }`}
                        >
                          {SQUAD_ROLE_LABELS[role]}
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* Cláusula de Rescisão (Novo Contrato) */}
                  <div className="space-y-1.5 md:col-span-2">
                    <div className="flex items-center justify-between text-xs">
                      <label className="text-slate-300 font-medium">
                        Cláusula de Rescisão do Novo Contrato (R$)
                      </label>
                      <span className="font-mono text-amber-300 font-semibold tabular-nums">
                        {formatCurrencyBRL(releaseClauseOffer, true)}
                      </span>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <FreeNumericInput
                        value={releaseClauseOffer}
                        onChange={setReleaseClauseOffer}
                        placeholder="Digite a cláusula em R$"
                        ariaLabel="Cláusula de rescisão do novo contrato em reais"
                        className="flex-1 min-w-[160px] bg-[#0B0F17] border border-slate-700 rounded-lg px-3 py-2 text-sm font-mono text-slate-100 tabular-nums focus:outline-none focus:border-emerald-500"
                      />
                      {[
                        { label: 'Sugerida', mult: 1.0 },
                        { label: '+25%', mult: 1.25 },
                        { label: '+50%', mult: 1.5 },
                      ].map((preset) => (
                        <button
                          key={preset.label}
                          type="button"
                          onClick={() =>
                            setReleaseClauseOffer(
                              Math.max(
                                500_000,
                                Math.round((playerExpectation.clausulaSugeridaBRL * preset.mult) / 250_000) * 250_000
                              )
                            )
                          }
                          className="px-2.5 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-[11px] font-mono text-slate-200 cursor-pointer"
                        >
                          {preset.label}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              )}

              {/* Impacto na Folha Salarial Mensal */}
              <div
                className={`rounded-xl border p-4 space-y-3 text-xs ${
                  payrollImpact.excedeCritico85
                    ? 'bg-rose-950/30 border-rose-500/50'
                    : payrollImpact.excedeLimite70
                      ? 'bg-amber-950/25 border-amber-500/50'
                      : 'bg-[#0B0F17] border-slate-800'
                }`}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-semibold text-slate-200">
                    Impacto na Folha Salarial Mensal
                  </span>
                  <span
                    className={`font-mono font-bold tabular-nums ${
                      payrollImpact.excedeCritico85
                        ? 'text-rose-300'
                        : payrollImpact.excedeLimite70
                          ? 'text-amber-300'
                          : 'text-emerald-400'
                    }`}
                  >
                    {payrollImpact.percentualAtual}% → {payrollImpact.percentualProjetado}% da receita média
                  </span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 font-mono tabular-nums">
                  <div className="bg-[#121824] border border-slate-800/80 rounded-lg px-3 py-2">
                    <div className="text-[10px] font-sans text-slate-400">Folha Atual</div>
                    <div className="text-slate-200 font-semibold mt-0.5">
                      {formatCurrencyBRL(payrollImpact.folhaAtualMensal, true)}/mês
                    </div>
                  </div>
                  <div className="bg-[#121824] border border-slate-800/80 rounded-lg px-3 py-2">
                    <div className="text-[10px] font-sans text-slate-400">Nova Folha Projetada</div>
                    <div
                      className={`font-bold mt-0.5 ${
                        payrollImpact.excedeCritico85
                          ? 'text-rose-300'
                          : payrollImpact.excedeLimite70
                            ? 'text-amber-300'
                            : 'text-emerald-300'
                      }`}
                    >
                      {formatCurrencyBRL(payrollImpact.folhaProjetadaMensal, true)}/mês
                      <span className="text-[10px] font-normal text-slate-400 ml-1">
                        (+{formatCurrencyBRL(payrollImpact.deltaMensalTotal, true)})
                      </span>
                    </div>
                  </div>
                  <div className="bg-[#121824] border border-slate-800/80 rounded-lg px-3 py-2">
                    <div className="text-[10px] font-sans text-slate-400">Receita Média / Limite 70%</div>
                    <div className="text-slate-200 font-semibold mt-0.5">
                      {formatCurrencyBRL(payrollImpact.receitaMensalMedia, true)}
                      <span className="text-[10px] font-normal text-slate-400 ml-1">
                        (70%: {formatCurrencyBRL(payrollImpact.limiteAlerta70, true)})
                      </span>
                    </div>
                  </div>
                </div>

                {/* Barra visual com marcação do limite de 70% */}
                <div className="space-y-1">
                  <div className="relative h-2 bg-slate-900 rounded-full overflow-hidden border border-slate-800">
                    <div
                      className={`h-full rounded-full transition-all ${
                        payrollImpact.excedeCritico85
                          ? 'bg-rose-500'
                          : payrollImpact.excedeLimite70
                            ? 'bg-amber-400'
                            : 'bg-emerald-500'
                      }`}
                      style={{ width: `${Math.min(100, payrollImpact.percentualProjetado)}%` }}
                    />
                    <div
                      className="absolute top-0 bottom-0 w-0.5 bg-amber-300/85"
                      style={{ left: '70%' }}
                      title="Limite saudável de 70% da receita"
                    />
                  </div>
                  <div className="flex justify-between text-[10px] text-slate-500 font-mono">
                    <span>0%</span>
                    <span>Saudável ≤ 60%</span>
                    <span className="text-amber-400/90">Alerta 70%</span>
                    <span>100%</span>
                  </div>
                </div>

                {payrollImpact.excedeLimite70 && (
                  <div
                    className={`flex items-start gap-2 rounded-lg px-3 py-2 text-[11px] leading-relaxed ${
                      payrollImpact.excedeCritico85
                        ? 'bg-rose-950/60 border border-rose-500/40 text-rose-200'
                        : 'bg-amber-950/50 border border-amber-500/40 text-amber-200'
                    }`}
                  >
                    <AlertTriangle
                      className={`w-4 h-4 shrink-0 mt-0.5 ${
                        payrollImpact.excedeCritico85 ? 'text-rose-400' : 'text-amber-400'
                      }`}
                    />
                    <span>
                      <strong>
                        {payrollImpact.excedeCritico85
                          ? 'Alerta Crítico de Folha Salarial:'
                          : 'Alerta de Sustentabilidade Financeira:'}
                      </strong>{' '}
                      com este salário, a folha mensal passará para{' '}
                      <strong className="font-mono">{payrollImpact.percentualProjetado}%</strong> da receita mensal média (acima do limite saudável de <strong>70%</strong>). Considere reduzir o salário, negociar bônus menores ou vender atletas antes de assinar.
                    </span>
                  </div>
                )}
              </div>

              {/* Resumo de Impacto no Caixa */}
              <div className="bg-[#0B0F17] border border-slate-800 rounded-xl p-4 flex flex-wrap items-center justify-between gap-3 text-xs">
                <div className="space-y-0.5">
                  <div className="text-slate-400">Desembolso Imediato Total (Entrada + Luvas)</div>
                  <div
                    className={`font-mono text-base font-bold tabular-nums ${
                      canAffordFinal ? 'text-emerald-400' : 'text-rose-400'
                    }`}
                  >
                    {formatCurrencyBRL(immediateTotalCost)}
                  </div>
                </div>
                <div className="text-right font-mono tabular-nums">
                  <div className="text-slate-400 font-sans">Saldo Restante Após Assinatura</div>
                  <div
                    className={`font-bold ${
                      canAffordFinal ? 'text-slate-200' : 'text-rose-400'
                    }`}
                  >
                    {formatCurrencyBRL(userClub.orcamentoAtual - immediateTotalCost, true)}
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Modal Footer */}
        <div className="px-5 py-4 border-t border-slate-800 bg-[#151D2C] flex flex-wrap items-center justify-between gap-3">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-medium text-slate-200 cursor-pointer"
          >
            {clubResponse?.status === 'RECUSADA_DEFINITIVA' ||
            playerResponse?.status === 'RECUSADA_DEFINITIVA'
              ? 'Fechar'
              : 'Cancelar Negociação'}
          </button>

          <div className="flex items-center gap-2.5">
            {phase === 1 &&
              dealType === 'COMPRA' &&
              clubResponse?.status !== 'ACEITA' &&
              clubResponse?.status !== 'RECUSADA_DEFINITIVA' && (
                <button
                  type="button"
                  disabled={!canSubmitClubOffer}
                  onClick={handleSendClubOffer}
                  className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold text-xs whitespace-nowrap disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
                >
                  <Handshake className="w-4 h-4" />
                  {clubRound === 0
                    ? offerBaseBRL === 0 && selectedSwapPlayers.length > 0
                      ? 'Enviar Proposta de Troca Pura'
                      : selectedSwapPlayers.length > 0
                        ? 'Enviar Proposta com Troca'
                        : 'Enviar Proposta ao Clube'
                    : `Enviar Nova Oferta (${clubRound + 1}/3)`}
                </button>
              )}

            {phase === 1 &&
              dealType === 'EMPRESTIMO' &&
              loanResponse?.status !== 'ACEITA' &&
              loanResponse?.status !== 'RECUSADA_DEFINITIVA' && (
                <button
                  type="button"
                  disabled={!canAffordLoanFee || (includeBuyOption && loanBuyOptionBRL <= 0)}
                  onClick={handleSendLoanOffer}
                  className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-sky-500 hover:bg-sky-400 text-slate-950 font-bold text-xs disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
                >
                  <Handshake className="w-4 h-4" />
                  {loanRound === 0
                    ? 'Enviar Proposta de Empréstimo'
                    : `Enviar Nova Proposta (${loanRound + 1}/3)`}
                </button>
              )}

            {phase === 1 && dealType === 'EMPRESTIMO' && loanAgreement && (
              <button
                type="button"
                disabled={!canAffordLoanFee}
                onClick={handleFinalizeLoan}
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold text-xs disabled:opacity-40 cursor-pointer"
              >
                <CheckCircle2 className="w-4 h-4" />
                Oficializar Empréstimo ({formatCurrencyBRL(loanAgreement.taxaEmprestimoBRL, true)})
              </button>
            )}

            {phase === 2 &&
              !finalContract &&
              playerResponse?.status !== 'RECUSADA_DEFINITIVA' && (
                <button
                  type="button"
                  disabled={!canAffordFinal || salaryOffer <= 0}
                  onClick={handleSendPlayerOffer}
                  className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold text-xs disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
                >
                  <FileSignature className="w-4 h-4" />
                  {playerRound === 0 ? 'Enviar Proposta Salarial' : `Enviar Nova Proposta (${playerRound + 1}/3)`}
                </button>
              )}

            {phase === 2 && finalContract && (
              <button
                type="button"
                disabled={!canAffordFinal}
                onClick={handleFinalizeDeal}
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold text-xs disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
              >
                <CheckCircle2 className="w-4 h-4" />
                Oficializar Contratação ({formatCurrencyBRL(immediateTotalCost, true)})
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
