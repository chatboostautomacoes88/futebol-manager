import { useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  FileSignature,
  RefreshCw,
  X,
  XCircle,
} from 'lucide-react';
import { CareerSave, Club, Player, SquadRolePromise } from '../../types';
import {
  CompletedRenewalPayload,
  ContractRenewalResponse,
  PlayerContractTerms,
  SQUAD_ROLE_LABELS,
  evaluateContractRenewalOffer,
  getContractRenewalExpectation,
  getPlayerReleaseClauseBRL,
} from '../../engine/transferNegotiation';
import {
  formatCurrencyBRL,
  getOverallTextColor,
  getPositionFullName,
  getPositionTextColor,
} from '../../engine/formatters';
import { evaluatePayrollHealthImpact } from '../../engine/financeEngine';
import {
  getPositionSalaryCapBRL,
  getPositionSalaryCapLabel,
} from '../../engine/salaryEngine';
import { FreeNumericInput } from '../FreeNumericInput';
import { PlayerAvatar } from '../PlayerAvatar';

interface ContractRenewalModalProps {
  career: CareerSave;
  userClub: Club;
  player: Player;
  onClose: () => void;
  onCompleteRenewal: (payload: CompletedRenewalPayload) => boolean | void;
  onRenewalFailedTransferRequest?: (playerId: string, reason: string) => void;
}

const SQUAD_ROLES: SquadRolePromise[] = ['ESTRELA', 'TITULAR', 'ROTACAO', 'PROMESSA'];

const DISPOSITION_META: Record<
  'MUITO_DISPOSTO' | 'DISPOSTO' | 'HESITANTE' | 'INSATISFEITO',
  { label: string; colorClass: string }
> = {
  MUITO_DISPOSTO: { label: 'Muito disposto a renovar', colorClass: 'text-emerald-400' },
  DISPOSTO: { label: 'Aberto à renovação', colorClass: 'text-sky-400' },
  HESITANTE: { label: 'Hesitante — exige boas condições', colorClass: 'text-amber-300' },
  INSATISFEITO: { label: 'Insatisfeito — risco de pedir saída', colorClass: 'text-rose-400' },
};

export function ContractRenewalModal({
  career,
  userClub,
  player,
  onClose,
  onCompleteRenewal,
  onRenewalFailedTransferRequest,
}: ContractRenewalModalProps) {
  const difficulty = career.dificuldade ?? 'FACIL';
  const currentYear = career.temporada.ano;

  const userSquad = useMemo(
    () => career.jogadores.filter((p) => p.clubId === userClub.id),
    [career.jogadores, userClub.id]
  );

  const expectation = useMemo(
    () => getContractRenewalExpectation(player, userClub, userSquad, currentYear, difficulty),
    [player, userClub, userSquad, currentYear, difficulty]
  );

  const [salaryOffer, setSalaryOffer] = useState<number>(() =>
    Math.max(15_000, Math.round((expectation.salarioEsperado * 0.96) / 5_000) * 5_000)
  );
  const [contractYears, setContractYears] = useState<number>(expectation.anosIdeais);
  const [luvasBRL, setLuvasBRL] = useState<number>(() =>
    Math.max(0, Math.round((expectation.luvasEsperadas * 0.85) / 50_000) * 50_000)
  );
  const [squadRole, setSquadRole] = useState<SquadRolePromise>(expectation.papelEsperado);
  const [releaseClauseOffer, setReleaseClauseOffer] = useState<number>(
    expectation.clausulaSugeridaBRL
  );
  const [round, setRound] = useState<number>(0);
  const [response, setResponse] = useState<ContractRenewalResponse | null>(null);
  const [finalContract, setFinalContract] = useState<PlayerContractTerms | null>(null);
  const notifiedTransferRequestRef = useRef(false);

  const currentClauseBRL = useMemo(
    () => getPlayerReleaseClauseBRL(player, userClub.reputacao),
    [player, userClub.reputacao]
  );

  const activeLuvas = finalContract ? finalContract.luvasBRL : luvasBRL;
  const canAfford = userClub.orcamentoAtual >= activeLuvas;
  const isLocked = response?.status === 'RECUSADA_DEFINITIVA' || Boolean(finalContract);

  const positionCapBRL = getPositionSalaryCapBRL(player.posicao);
  const positionCapLabel = getPositionSalaryCapLabel(player.posicao);
  const activeSalary = finalContract ? finalContract.salarioMensal : salaryOffer;
  const effectiveSalaryForImpact = Math.min(positionCapBRL, Math.max(0, activeSalary));
  const salaryExceedsPosCap = !finalContract && salaryOffer > positionCapBRL;

  const payrollImpact = useMemo(
    () =>
      evaluatePayrollHealthImpact(
        userClub,
        userSquad,
        effectiveSalaryForImpact - player.salarioMensal,
        {
          activeSponsor: career.patrocinioAtivo,
          allPlayers: career.jogadores,
        }
      ),
    [
      userClub,
      userSquad,
      effectiveSalaryForImpact,
      player.salarioMensal,
      career.patrocinioAtivo,
      career.jogadores,
    ]
  );

  const handleSendOffer = () => {
    if (isLocked) return;
    const nextRound = round + 1;
    const res = evaluateContractRenewalOffer(
      player,
      userClub,
      userSquad,
      currentYear,
      {
        salarioMensal: Math.max(0, salaryOffer),
        anosContrato: contractYears,
        luvasBRL: Math.max(0, luvasBRL),
        papelElenco: squadRole,
        clausulaRescisaoBRL: Math.max(0, releaseClauseOffer),
        rodada: nextRound,
      },
      difficulty
    );
    setRound(nextRound);
    setResponse(res);
    if (res.status === 'ACEITA' && res.contratoFinal) {
      setFinalContract(res.contratoFinal);
    } else if (
      res.status === 'RECUSADA_DEFINITIVA' &&
      res.pediuListaTransferencia &&
      !notifiedTransferRequestRef.current
    ) {
      notifiedTransferRequestRef.current = true;
      onRenewalFailedTransferRequest?.(player.id, res.mensagem);
    }
  };

  const handleApplyCounter = () => {
    if (!response?.contraproposta) return;
    const cp = response.contraproposta;
    setSalaryOffer(cp.salarioMensal);
    setContractYears(cp.anosContrato);
    setLuvasBRL(cp.luvasBRL);
    setSquadRole(cp.papelElenco);
    if (cp.clausulaRescisaoBRL) setReleaseClauseOffer(cp.clausulaRescisaoBRL);
  };

  const handleAcceptCounter = () => {
    if (!response?.contraproposta) return;
    const cp = response.contraproposta;
    setSalaryOffer(cp.salarioMensal);
    setContractYears(cp.anosContrato);
    setLuvasBRL(cp.luvasBRL);
    setSquadRole(cp.papelElenco);
    if (cp.clausulaRescisaoBRL) setReleaseClauseOffer(cp.clausulaRescisaoBRL);
    setFinalContract(cp);
    setResponse({
      ...response,
      status: 'ACEITA',
      mensagem: `Você aceitou a contraproposta de ${player.nome}. Tudo pronto para assinar a renovação até ${
        currentYear + cp.anosContrato
      }!`,
      contratoFinal: cp,
    });
  };

  const handleSignRenewal = () => {
    if (!finalContract || !canAfford) return;
    const ok = onCompleteRenewal({
      playerId: player.id,
      contract: finalContract,
    });
    if (ok !== false) {
      onClose();
    }
  };

  const dispInfo = DISPOSITION_META[expectation.disposicao];
  const yearsRemaining = Math.max(0, player.contratoAteAno - currentYear);

  return (
    <div className="fixed inset-0 z-[60] bg-black/80 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4">
      <div className="bg-[#121824] border-t sm:border border-slate-700 rounded-t-3xl sm:rounded-xl w-full max-w-2xl max-h-[90dvh] flex flex-col overflow-hidden shadow-2xl">
        {/* Header */}
        <div className="p-4 sm:p-5 border-b border-slate-800 bg-[#151D2C] flex items-start justify-between gap-4 shrink-0">
          <div className="flex items-center gap-3.5 min-w-0">
            <PlayerAvatar player={player} club={userClub} size="lg" />
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <span className={`font-mono font-bold ${getPositionTextColor(player.posicao)}`}>
                  {player.posicao}
                </span>
                <span className="text-slate-400">
                  {player.posicaoDetalhada ?? getPositionFullName(player.posicao)}
                </span>
                <span className="text-slate-600">·</span>
                <span className={`font-mono font-bold ${getOverallTextColor(player.overall)}`}>
                  Overall {player.overall}
                </span>
              </div>
              <h3 className="text-base sm:text-lg font-bold text-slate-100 truncate">
                Renovação de Contrato — {player.nome}
              </h3>
              <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-xs text-slate-400 mt-0.5 tabular-nums">
                <span>{player.idade} anos</span>
                <span>·</span>
                <span>Atual: {formatCurrencyBRL(player.salarioMensal, true)}/mês</span>
                <span>·</span>
                <span className={yearsRemaining <= 1 ? 'text-amber-300 font-medium' : ''}>
                  Contrato até {player.contratoAteAno}
                </span>
                <span>·</span>
                <span className="text-amber-300/90">
                  Multa atual: {formatCurrencyBRL(currentClauseBRL, true)}
                </span>
                <span>·</span>
                <span
                  className={
                    player.atributos.moral <= 55
                      ? 'text-rose-400 font-medium'
                      : player.atributos.moral >= 80
                        ? 'text-emerald-400'
                        : 'text-slate-300'
                  }
                >
                  Moral {player.atributos.moral}%
                </span>
              </div>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar negociação de renovação"
            className="p-1.5 text-slate-400 hover:text-white rounded-lg hover:bg-slate-800 cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="p-4 sm:p-5 pb-[calc(2rem+env(safe-area-inset-bottom))] sm:pb-5 space-y-4 flex-1 min-h-0 overflow-y-auto overscroll-contain">
          {player.pediuTransferencia && (
            <div className="rounded-lg border border-rose-500/35 bg-rose-950/30 p-3 flex items-start gap-2.5 text-xs text-rose-200">
              <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
              <div>
                <div className="font-semibold text-rose-200">
                  Atleta pediu para ser colocado na lista de transferências
                </div>
                <p className="text-rose-300/80 mt-0.5">
                  {player.motivoInsatisfacao ??
                    'Está insatisfeito no clube. Uma renovação com valorização e papel de destaque pode convencê-lo a ficar.'}
                </p>
              </div>
            </div>
          )}

          {/* Player & Agent Expectations Summary */}
          <div className="bg-[#0B0F17] border border-slate-800 rounded-lg p-3.5 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="text-slate-400 font-medium">Expectativa do Empresário</span>
              <span className={`font-semibold ${dispInfo.colorClass}`}>{dispInfo.label}</span>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs tabular-nums">
              <div className="bg-[#121824] border border-slate-800/80 rounded-md px-2.5 py-2">
                <div className="text-[10px] text-slate-500">Salário Alvo</div>
                <div className="font-mono font-semibold text-slate-100 mt-0.5">
                  {formatCurrencyBRL(expectation.salarioEsperado, true)}/mês
                </div>
              </div>
              <div className="bg-[#121824] border border-slate-800/80 rounded-md px-2.5 py-2">
                <div className="text-[10px] text-slate-500">Luvas Esperadas</div>
                <div className="font-mono font-semibold text-slate-100 mt-0.5">
                  {formatCurrencyBRL(expectation.luvasEsperadas, true)}
                </div>
              </div>
              <div className="bg-[#121824] border border-slate-800/80 rounded-md px-2.5 py-2">
                <div className="text-[10px] text-slate-500">Duração Ideal</div>
                <div className="font-mono font-semibold text-slate-100 mt-0.5">
                  {expectation.anosIdeais} {expectation.anosIdeais === 1 ? 'ano' : 'anos'}
                </div>
              </div>
              <div className="bg-[#121824] border border-slate-800/80 rounded-md px-2.5 py-2">
                <div className="text-[10px] text-slate-500">Papel Desejado</div>
                <div className="font-semibold text-slate-100 mt-0.5 truncate">
                  {SQUAD_ROLE_LABELS[expectation.papelEsperado]}
                </div>
              </div>
            </div>

            {expectation.fatores.length > 0 && (
              <ul className="space-y-1 text-[11px] text-slate-400 pt-1">
                {expectation.fatores.map((f, idx) => (
                  <li key={idx} className="flex items-start gap-1.5">
                    <span className="text-slate-600">•</span>
                    <span>{f}</span>
                  </li>
                ))}
              </ul>
            )}
          </div>

          {/* Offer Controls */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            {/* Salary */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-xs">
                <label htmlFor="renewal-salary" className="font-medium text-slate-300">
                  Novo Salário Mensal (R$)
                </label>
                <span className="font-mono text-[11px] text-emerald-400 tabular-nums">
                  {formatCurrencyBRL(salaryOffer, true)}/mês
                </span>
              </div>
              <FreeNumericInput
                id="renewal-salary"
                disabled={isLocked}
                value={salaryOffer}
                onChange={setSalaryOffer}
                placeholder="Digite o salário em R$"
                className={`w-full bg-[#0B0F17] border rounded-lg px-3 py-2 text-sm font-mono text-slate-100 tabular-nums focus:outline-none disabled:opacity-50 ${
                  salaryExceedsPosCap
                    ? 'border-amber-500/70 focus:border-amber-400'
                    : 'border-slate-700 focus:border-emerald-500'
                }`}
              />
              <div className="flex items-center justify-between text-[11px]">
                <span className="text-slate-400">{positionCapLabel}</span>
                {salaryExceedsPosCap && (
                  <span className="text-amber-300 font-medium">
                    Teto: {formatCurrencyBRL(positionCapBRL, true)}
                  </span>
                )}
              </div>
              <div className="flex flex-wrap gap-1.5">
                {[
                  { label: 'Atual', val: Math.min(positionCapBRL, player.salarioMensal) },
                  { label: 'Esperado', val: Math.min(positionCapBRL, expectation.salarioEsperado) },
                  {
                    label: '+10%',
                    val: Math.min(
                      positionCapBRL,
                      Math.round((expectation.salarioEsperado * 1.1) / 5_000) * 5_000
                    ),
                  },
                ].map((preset) => (
                  <button
                    key={preset.label}
                    type="button"
                    disabled={isLocked}
                    onClick={() => setSalaryOffer(preset.val)}
                    className="px-2 py-1 rounded bg-slate-800 hover:bg-slate-700 disabled:opacity-40 text-[10px] font-medium text-slate-300 cursor-pointer"
                  >
                    {preset.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Luvas */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-xs">
                <label htmlFor="renewal-luvas" className="font-medium text-slate-300">
                  Luvas de Renovação (R$)
                </label>
                <span className="font-mono text-[11px] text-slate-400 tabular-nums">
                  Caixa: {formatCurrencyBRL(userClub.orcamentoAtual, true)}
                </span>
              </div>
              <FreeNumericInput
                id="renewal-luvas"
                disabled={isLocked}
                value={luvasBRL}
                onChange={setLuvasBRL}
                placeholder="0"
                className="w-full bg-[#0B0F17] border border-slate-700 rounded-lg px-3 py-2 text-sm font-mono text-slate-100 tabular-nums focus:outline-none focus:border-emerald-500 disabled:opacity-50"
              />
              <div className="flex flex-wrap gap-1.5">
                {[
                  { label: 'Sem luvas', val: 0 },
                  {
                    label: '50%',
                    val: Math.round((expectation.luvasEsperadas * 0.5) / 50_000) * 50_000,
                  },
                  { label: 'Esperado', val: expectation.luvasEsperadas },
                ].map((preset) => (
                  <button
                    key={preset.label}
                    type="button"
                    disabled={isLocked}
                    onClick={() => setLuvasBRL(preset.val)}
                    className="px-2 py-1 rounded bg-slate-800 hover:bg-slate-700 disabled:opacity-40 text-[10px] font-medium text-slate-300 cursor-pointer"
                  >
                    {preset.label}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* Contract Duration */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between text-xs">
              <span className="font-medium text-slate-300">Duração do Novo Contrato</span>
              <span className="font-mono text-slate-400 tabular-nums">
                Novo término: {currentYear + contractYears}
              </span>
            </div>
            <div className="grid grid-cols-5 gap-2">
              {[1, 2, 3, 4, 5].map((yr) => (
                <button
                  key={yr}
                  type="button"
                  disabled={isLocked}
                  onClick={() => setContractYears(yr)}
                  className={`py-2 rounded-lg border text-xs font-mono font-semibold transition-colors cursor-pointer disabled:opacity-50 ${
                    contractYears === yr
                      ? 'bg-emerald-500/15 border-emerald-500/70 text-emerald-300'
                      : 'bg-[#0B0F17] border-slate-800 text-slate-400 hover:border-slate-700 hover:text-slate-200'
                  }`}
                >
                  {yr} {yr === 1 ? 'ano' : 'anos'}
                </button>
              ))}
            </div>
          </div>

          {/* Squad Role Promise */}
          <div className="space-y-1.5">
            <span className="block text-xs font-medium text-slate-300">Papel Prometido no Elenco</span>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              {SQUAD_ROLES.map((role) => (
                <button
                  key={role}
                  type="button"
                  disabled={isLocked}
                  onClick={() => setSquadRole(role)}
                  className={`px-2.5 py-2 rounded-lg border text-xs font-medium transition-colors cursor-pointer disabled:opacity-50 ${
                    squadRole === role
                      ? 'bg-emerald-500/15 border-emerald-500/70 text-emerald-200'
                      : 'bg-[#0B0F17] border-slate-800 text-slate-400 hover:border-slate-700 hover:text-slate-200'
                  }`}
                >
                  {SQUAD_ROLE_LABELS[role]}
                </button>
              ))}
            </div>
          </div>

          {/* Release Clause */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between text-xs">
              <label htmlFor="renewal-clause" className="font-medium text-slate-300">
                Cláusula de Rescisão (R$)
              </label>
              <span className="font-mono text-amber-300 tabular-nums">
                {formatCurrencyBRL(releaseClauseOffer, true)}
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <FreeNumericInput
                id="renewal-clause"
                disabled={isLocked}
                value={releaseClauseOffer}
                onChange={setReleaseClauseOffer}
                placeholder="Digite a cláusula em R$"
                className="flex-1 min-w-[160px] bg-[#0B0F17] border border-slate-700 rounded-lg px-3 py-2 text-sm font-mono text-slate-100 tabular-nums focus:outline-none focus:border-emerald-500 disabled:opacity-50"
              />
              {[
                { label: 'Sugerida', val: expectation.clausulaSugeridaBRL },
                {
                  label: '+25%',
                  val: Math.round((expectation.clausulaSugeridaBRL * 1.25) / 250_000) * 250_000,
                },
                {
                  label: '+50%',
                  val: Math.round((expectation.clausulaSugeridaBRL * 1.5) / 250_000) * 250_000,
                },
              ].map((preset) => (
                <button
                  key={preset.label}
                  type="button"
                  disabled={isLocked}
                  onClick={() => setReleaseClauseOffer(preset.val)}
                  className="px-2.5 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 disabled:opacity-40 text-[11px] font-mono text-slate-300 cursor-pointer"
                >
                  {preset.label}
                </button>
              ))}
            </div>
          </div>

          {/* Impacto na Folha Salarial Mensal */}
          <div
            className={`rounded-lg border p-3.5 space-y-2.5 text-xs ${
              payrollImpact.excedeCritico85
                ? 'bg-rose-950/30 border-rose-500/45'
                : payrollImpact.excedeLimite70
                  ? 'bg-amber-950/25 border-amber-500/45'
                  : 'bg-[#0B0F17] border-slate-800'
            }`}
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-semibold text-slate-200">
                Impacto na Folha Salarial do Clube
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
            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono tabular-nums text-slate-300">
              <span>
                Nova folha: <strong>{formatCurrencyBRL(payrollImpact.folhaProjetadaMensal, true)}/mês</strong>{' '}
                <span
                  className={
                    payrollImpact.deltaMensalTotal > 0
                      ? 'text-amber-300'
                      : payrollImpact.deltaMensalTotal < 0
                        ? 'text-emerald-400'
                        : 'text-slate-400'
                  }
                >
                  ({payrollImpact.deltaMensalTotal >= 0 ? '+' : ''}
                  {formatCurrencyBRL(payrollImpact.deltaMensalTotal, true)})
                </span>
              </span>
              <span className="text-slate-400">
                Receita média: {formatCurrencyBRL(payrollImpact.receitaMensalMedia, true)}/mês
              </span>
            </div>
            {payrollImpact.excedeLimite70 && (
              <div className="flex items-start gap-2 rounded-md bg-amber-950/50 border border-amber-500/35 px-2.5 py-2 text-[11px] text-amber-200">
                <AlertTriangle className="w-3.5 h-3.5 text-amber-400 shrink-0 mt-0.5" />
                <span>
                  Atenção: esta renovação leva a folha salarial acima de <strong>70%</strong> da receita mensal média ({payrollImpact.percentualProjetado}%). Avalie reduzir o salário ou negociar o atleta.
                </span>
              </div>
            )}
          </div>

          {/* Response Feedback */}
          {response && (
            <div
              className={`rounded-lg border p-3.5 space-y-3 ${
                response.status === 'ACEITA'
                  ? 'bg-emerald-950/35 border-emerald-500/45'
                  : response.status === 'CONTRAPROPOSTA'
                    ? 'bg-amber-950/30 border-amber-500/45'
                    : 'bg-rose-950/35 border-rose-500/45'
              }`}
            >
              <div className="flex items-start gap-2.5">
                {response.status === 'ACEITA' ? (
                  <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
                ) : response.status === 'CONTRAPROPOSTA' ? (
                  <RefreshCw className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
                ) : (
                  <XCircle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
                )}
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span
                      className={`font-bold ${
                        response.status === 'ACEITA'
                          ? 'text-emerald-300'
                          : response.status === 'CONTRAPROPOSTA'
                            ? 'text-amber-300'
                            : 'text-rose-300'
                      }`}
                    >
                      {response.status === 'ACEITA'
                        ? 'Proposta de Renovação Aceita'
                        : response.status === 'CONTRAPROPOSTA'
                          ? 'Contraproposta do Empresário'
                          : 'Renovação Encerrada'}
                    </span>
                    <span className="font-mono text-[11px] text-slate-400 tabular-nums">
                      Rodada {round} / 3
                    </span>
                  </div>
                  <p className="text-xs text-slate-200 leading-relaxed">{response.mensagem}</p>
                </div>
              </div>

              {response.status === 'CONTRAPROPOSTA' && response.contraproposta && (
                <div className="flex flex-wrap items-center gap-2 pt-1">
                  <button
                    type="button"
                    onClick={handleApplyCounter}
                    className="px-3 py-1.5 rounded-md bg-slate-800 hover:bg-slate-700 border border-slate-700 text-xs font-medium text-slate-200 cursor-pointer"
                  >
                    Carregar Valores no Formulário
                  </button>
                  <button
                    type="button"
                    onClick={handleAcceptCounter}
                    className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-md bg-amber-400 hover:bg-amber-300 text-slate-950 font-semibold text-xs cursor-pointer"
                  >
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    Aceitar Contraproposta
                  </button>
                </div>
              )}

              {response.status === 'ACEITA' && finalContract && (
                <div className="pt-2 border-t border-emerald-500/25 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="text-xs text-emerald-200 font-mono tabular-nums">
                    {formatCurrencyBRL(finalContract.salarioMensal, true)}/mês · até{' '}
                    {currentYear + finalContract.anosContrato}
                    {finalContract.luvasBRL > 0 &&
                      ` · Luvas ${formatCurrencyBRL(finalContract.luvasBRL, true)}`}
                  </div>
                  <button
                    type="button"
                    disabled={!canAfford}
                    onClick={handleSignRenewal}
                    className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-lg bg-emerald-500 hover:bg-emerald-400 disabled:opacity-40 text-slate-950 font-bold text-xs cursor-pointer whitespace-nowrap"
                  >
                    <FileSignature className="w-4 h-4" />
                    Assinar Renovação
                  </button>
                </div>
              )}
            </div>
          )}

          {!canAfford && (
            <p className="text-xs text-rose-400">
              Caixa insuficiente para pagar as luvas de {formatCurrencyBRL(activeLuvas, true)} (disponível:{' '}
              {formatCurrencyBRL(userClub.orcamentoAtual, true)}). Reduza as luvas ou gere receitas.
            </p>
          )}
        </div>

        {/* Footer */}
        <div className="px-4 sm:px-5 py-3.5 border-t border-slate-800 bg-[#0E131E] flex items-center justify-between gap-3">
          <span className="text-[11px] text-slate-400 font-mono tabular-nums">
            Rodada {round} / 3
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-3.5 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-medium text-slate-200 cursor-pointer"
            >
              {response?.status === 'RECUSADA_DEFINITIVA' ? 'Fechar' : 'Cancelar'}
            </button>
            {!isLocked && (
              <button
                type="button"
                disabled={!canAfford || salaryOffer <= 0}
                onClick={handleSendOffer}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-emerald-500 hover:bg-emerald-400 disabled:opacity-40 text-slate-950 font-semibold text-xs cursor-pointer"
              >
                <FileSignature className="w-3.5 h-3.5" />
                {round === 0 ? 'Enviar Proposta de Renovação' : 'Enviar Nova Oferta'}
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
