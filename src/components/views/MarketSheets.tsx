import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  ArrowLeftRight,
  Search,
  Tag,
  Trash2,
  X,
} from 'lucide-react';
import { Club, MarketTransferRecord, Player } from '../../types';
import { formatCurrencyBRL, getOverallTextColor, getPositionTextColor } from '../../engine/formatters';
import { FreeNumericInput } from '../FreeNumericInput';
import { PlayerAvatar } from '../PlayerAvatar';

function useModalBodyLock(open: boolean) {
  useEffect(() => {
    if (!open) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prev;
    };
  }, [open]);
}

function roundToStep(value: number): number {
  const step = value >= 10_000_000 ? 250_000 : value >= 2_000_000 ? 100_000 : 50_000;
  return Math.max(50_000, Math.round(value / step) * step);
}

/* ============================================================================
 * 1. ListPlayerSheet — Escolher jogador do elenco e definir valor pedido
 * ========================================================================== */
interface ListPlayerSheetProps {
  open: boolean;
  initialPlayer: Player | null;
  club: Club;
  players: Player[];
  isWindowOpen: boolean;
  nextOpenDateBR: string;
  onConfirmList: (playerId: string, askingPriceBRL: number) => void;
  onUnlist: (playerId: string) => void;
  onClose: () => void;
}

export const ListPlayerSheet: React.FC<ListPlayerSheetProps> = ({
  open,
  initialPlayer,
  club,
  players,
  isWindowOpen,
  nextOpenDateBR,
  onConfirmList,
  onUnlist,
  onClose,
}) => {
  const [selectedPlayer, setSelectedPlayer] = useState<Player | null>(initialPlayer);
  const [askingPrice, setAskingPrice] = useState<number>(0);
  const [query, setQuery] = useState('');

  useModalBodyLock(open);

  useEffect(() => {
    if (!open) {
      setQuery('');
      return;
    }
    setSelectedPlayer(initialPlayer);
    if (initialPlayer) {
      setAskingPrice(
        initialPlayer.valorPedidoBRL && initialPlayer.valorPedidoBRL > 0
          ? initialPlayer.valorPedidoBRL
          : initialPlayer.valorMercado
      );
    } else {
      setAskingPrice(0);
    }
  }, [open, initialPlayer]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  const starterSet = useMemo(() => new Set(club.tatica.titularesIds), [club.tatica.titularesIds]);
  const reserveSet = useMemo(() => new Set(club.tatica.reservasIds ?? []), [club.tatica.reservasIds]);

  const eligiblePlayers = useMemo(() => {
    const q = query.trim().toLowerCase();
    return players
      .filter((p) => {
        if (p.emprestimo) return false;
        if (!q) return true;
        return (
          p.nome.toLowerCase().includes(q) ||
          p.posicao.toLowerCase().includes(q)
        );
      })
      .sort((a, b) => {
        // Mostra não-listados fora do time titular primeiro para facilitar decisão
        const rank = (p: Player) => {
          if (p.listadoTransferencia) return 3;
          if (!starterSet.has(p.id) && !reserveSet.has(p.id)) return 0;
          if (!starterSet.has(p.id)) return 1;
          return 2;
        };
        const rDiff = rank(a) - rank(b);
        if (rDiff !== 0) return rDiff;
        return b.overall - a.overall;
      });
  }, [players, query, starterSet, reserveSet]);

  if (!open) return null;

  const handlePickPlayer = (p: Player) => {
    setSelectedPlayer(p);
    setAskingPrice(
      p.valorPedidoBRL && p.valorPedidoBRL > 0 ? p.valorPedidoBRL : p.valorMercado
    );
  };

  const getRoleLabel = (p: Player) => {
    if (starterSet.has(p.id)) return 'Titular';
    if (reserveSet.has(p.id)) return 'Reserva';
    return 'Fora';
  };

  const isEditingExisting = Boolean(selectedPlayer?.listadoTransferencia);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="list-player-sheet-title"
      className="fixed inset-0 z-[60] flex items-end md:items-center justify-center"
    >
      <div
        className="fixed inset-0 bg-black/75 backdrop-blur-[2px]"
        onClick={onClose}
        aria-hidden="true"
      />

      <div className="relative z-10 w-full md:max-w-lg bg-[#0E131E] border-t md:border border-slate-700/90 rounded-t-3xl md:rounded-2xl max-h-[88dvh] flex flex-col overflow-hidden shadow-2xl">
        <div className="md:hidden flex justify-center pt-2.5 pb-1 shrink-0" aria-hidden="true">
          <div className="w-10 h-1 rounded-full bg-slate-700" />
        </div>

        {/* Header */}
        <div className="px-4 pt-1.5 md:pt-3.5 pb-3 border-b border-slate-800 flex items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-2 min-w-0">
            {selectedPlayer && !initialPlayer && (
              <button
                type="button"
                onClick={() => setSelectedPlayer(null)}
                aria-label="Voltar para lista do elenco"
                className="min-w-[36px] min-h-[36px] -ml-1 rounded-lg flex items-center justify-center text-slate-300 hover:text-white hover:bg-slate-800 cursor-pointer shrink-0"
              >
                <ArrowLeft className="w-4 h-4" />
              </button>
            )}
            <Tag className="w-4 h-4 text-emerald-400 shrink-0" aria-hidden="true" />
            <h3
              id="list-player-sheet-title"
              className="text-sm font-bold text-slate-100 leading-snug truncate"
            >
              {selectedPlayer
                ? isEditingExisting
                  ? 'Ajustar valor pedido'
                  : 'Definir valor pedido'
                : 'Listar jogador'}
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar janela de listagem"
            className="min-w-[44px] min-h-[44px] rounded-xl flex items-center justify-center text-slate-300 hover:text-white hover:bg-slate-800 shrink-0 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body */}
        {!isWindowOpen && !isEditingExisting ? (
          <div className="p-5 pb-[calc(1.5rem+env(safe-area-inset-bottom))] flex flex-col gap-3 text-xs text-amber-200">
            <p className="leading-relaxed">
              Janela fechada — você poderá listar jogadores quando ela reabrir em{' '}
              <strong className="font-mono text-white">{nextOpenDateBR}</strong>.
            </p>
            <button
              type="button"
              onClick={onClose}
              className="min-h-[44px] w-full rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 font-semibold cursor-pointer"
            >
              Fechar
            </button>
          </div>
        ) : !selectedPlayer ? (
          <div className="flex-1 min-h-0 flex flex-col overflow-hidden">
            <div className="px-4 pt-3 pb-2 shrink-0">
              <div className="relative">
                <Search
                  className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                  aria-hidden="true"
                />
                <input
                  type="text"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Buscar jogador do elenco..."
                  aria-label="Buscar jogador do elenco para listar"
                  className="min-h-[44px] w-full bg-[#0B0F17] border border-slate-800 rounded-xl pl-9 pr-3 py-2 text-xs text-slate-100 placeholder:text-slate-400 focus:outline-none focus:border-emerald-500"
                />
              </div>
            </div>

            <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain px-4 pb-[calc(2rem+env(safe-area-inset-bottom))] flex flex-col gap-1.5">
              {eligiblePlayers.length === 0 ? (
                <p className="text-xs text-slate-400 text-center py-6">
                  Nenhum jogador encontrado.
                </p>
              ) : (
                eligiblePlayers.map((p) => {
                  const role = getRoleLabel(p);
                  return (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => handlePickPlayer(p)}
                      className="w-full min-h-[56px] px-3 py-2 rounded-xl bg-[#121824] hover:bg-slate-800/80 border border-slate-800/90 flex items-center justify-between gap-2.5 text-left transition-colors cursor-pointer"
                    >
                      <div className="flex items-center gap-2.5 min-w-0 flex-1">
                        <div className="shrink-0">
                          <PlayerAvatar player={p} club={club} size="xs" />
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-1.5 min-w-0">
                            <span className={`font-mono text-[10.5px] font-bold shrink-0 ${getPositionTextColor(p.posicao)}`}>
                              {p.posicao}
                            </span>
                            <span className="text-xs font-semibold text-slate-100 truncate">
                              {p.nome}
                            </span>
                            {p.listadoTransferencia && (
                              <span className="px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-300 font-mono text-[9.5px] font-bold shrink-0 leading-none">
                                Listado
                              </span>
                            )}
                          </div>
                          <div className="text-[11px] text-slate-400 mt-0.5">
                            {role} · {p.idade}a · Contrato {p.contratoAteAno}
                          </div>
                        </div>
                      </div>
                      <div className="text-right font-mono tabular-nums shrink-0">
                        <div className={`text-xs font-bold ${getOverallTextColor(p.overall)}`}>
                          OVR {p.overall}
                        </div>
                        <div className="text-[11px] text-slate-300">
                          {formatCurrencyBRL(p.valorMercado, true)}
                        </div>
                      </div>
                    </button>
                  );
                })
              )}
            </div>
          </div>
        ) : (
          <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain p-4 pb-[calc(2rem+env(safe-area-inset-bottom))] flex flex-col gap-4">
            {/* Selected Player Card */}
            <div className="rounded-xl bg-[#121824] border border-slate-800 p-3 flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 min-w-0">
                <PlayerAvatar player={selectedPlayer} club={club} size="sm" />
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5 text-xs">
                    <span className={`font-mono font-bold ${getPositionTextColor(selectedPlayer.posicao)}`}>
                      {selectedPlayer.posicao}
                    </span>
                    <span className="font-bold text-slate-100 truncate">{selectedPlayer.nome}</span>
                  </div>
                  <div className="text-[11px] text-slate-400 mt-0.5 font-mono tabular-nums">
                    OVR {selectedPlayer.overall} · {selectedPlayer.idade}a · Contrato {selectedPlayer.contratoAteAno}
                  </div>
                </div>
              </div>
              <div className="text-right shrink-0">
                <div className="text-[10px] text-slate-400">Valor de mercado</div>
                <div className="font-mono text-xs font-bold text-slate-200 tabular-nums">
                  {formatCurrencyBRL(selectedPlayer.valorMercado, true)}
                </div>
              </div>
            </div>

            {/* Asking Price Picker */}
            <div className="flex flex-col gap-2">
              <label
                htmlFor="asking-price-input"
                className="text-xs font-semibold text-slate-200"
              >
                Valor pedido (R$)
              </label>

              <div className="grid grid-cols-4 gap-1.5">
                {[
                  { label: '-10%', mult: 0.9 },
                  { label: 'Mercado', mult: 1.0 },
                  { label: '+15%', mult: 1.15 },
                  { label: '+30%', mult: 1.3 },
                ].map((opt) => {
                  const val = roundToStep(selectedPlayer.valorMercado * opt.mult);
                  const active = Math.abs(askingPrice - val) <= 50_000;
                  return (
                    <button
                      key={opt.label}
                      type="button"
                      onClick={() => setAskingPrice(val)}
                      className={`min-h-[40px] px-2 py-1.5 rounded-xl text-[11px] font-semibold border transition-colors cursor-pointer ${
                        active
                          ? 'bg-emerald-500 border-emerald-400 text-slate-950 font-bold'
                          : 'bg-[#0B0F17] border-slate-800 text-slate-300 hover:bg-slate-800'
                      }`}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>

              <div className="flex items-center gap-2.5 mt-1">
                <FreeNumericInput
                  id="asking-price-input"
                  value={askingPrice}
                  onChange={setAskingPrice}
                  placeholder="Informe o valor em R$"
                  ariaLabel="Valor pedido em reais"
                  className="min-h-[44px] flex-1 bg-[#0B0F17] border border-slate-700 rounded-xl px-3 py-2 font-mono text-sm text-slate-100 tabular-nums focus:outline-none focus:border-emerald-400"
                />
                <span className="font-mono text-xs font-bold text-emerald-400 tabular-nums shrink-0 min-w-[78px] text-right">
                  {askingPrice > 0 ? formatCurrencyBRL(askingPrice, true) : '—'}
                </span>
              </div>
            </div>

            {/* Actions */}
            <div className="flex flex-col gap-2 pt-1">
              <button
                type="button"
                disabled={askingPrice <= 0}
                onClick={() => {
                  if (askingPrice <= 0) return;
                  onConfirmList(selectedPlayer.id, askingPrice);
                  onClose();
                }}
                className="min-h-[46px] w-full px-4 py-2.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 disabled:opacity-40 text-slate-950 font-bold text-xs transition-colors cursor-pointer"
              >
                {isEditingExisting ? 'Salvar novo valor' : 'Colocar na lista'}
              </button>

              {isEditingExisting && (
                <button
                  type="button"
                  onClick={() => {
                    onUnlist(selectedPlayer.id);
                    onClose();
                  }}
                  className="min-h-[44px] w-full px-4 py-2 rounded-xl bg-rose-950/30 hover:bg-rose-950/50 border border-rose-500/35 text-rose-200 font-semibold text-xs inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Retirar da lista</span>
                </button>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

/* ============================================================================
 * 2. MarketFeedSheet — Movimentações da janela (ou da última janela)
 * ========================================================================== */
interface MarketFeedSheetProps {
  open: boolean;
  isWindowOpen: boolean;
  records: MarketTransferRecord[];
  onClose: () => void;
}

export const MarketFeedSheet: React.FC<MarketFeedSheetProps> = ({
  open,
  isWindowOpen,
  records,
  onClose,
}) => {
  const [filter, setFilter] = useState<'ALL' | 'USER' | 'AI' | 'LOAN'>('ALL');

  useModalBodyLock(open);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  const filtered = useMemo(() => {
    return records.filter((rec) => {
      if (filter === 'AI') return !rec.envolveUsuario;
      if (filter === 'USER') return Boolean(rec.envolveUsuario);
      if (filter === 'LOAN') return rec.tipo === 'EMPRESTIMO' || rec.tipo === 'OPCAO_COMPRA';
      return true;
    });
  }, [records, filter]);

  if (!open) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="market-feed-sheet-title"
      className="fixed inset-0 z-[60] flex items-end md:items-center justify-center"
    >
      <div
        className="fixed inset-0 bg-black/75 backdrop-blur-[2px]"
        onClick={onClose}
        aria-hidden="true"
      />

      <div className="relative z-10 w-full md:max-w-xl bg-[#0E131E] border-t md:border border-slate-700/90 rounded-t-3xl md:rounded-2xl max-h-[88dvh] flex flex-col overflow-hidden shadow-2xl">
        <div className="md:hidden flex justify-center pt-2.5 pb-1 shrink-0" aria-hidden="true">
          <div className="w-10 h-1 rounded-full bg-slate-700" />
        </div>

        <div className="px-4 pt-1.5 md:pt-3.5 pb-3 border-b border-slate-800 flex items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-2 min-w-0">
            <ArrowLeftRight className="w-4 h-4 text-emerald-400 shrink-0" aria-hidden="true" />
            <h3
              id="market-feed-sheet-title"
              className="text-sm font-bold text-slate-100 leading-snug truncate"
            >
              {isWindowOpen ? 'Movimentações da janela' : 'Movimentações da última janela'}
            </h3>
            <span className="font-mono text-[11px] text-slate-400">({filtered.length})</span>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar movimentações"
            className="min-w-[44px] min-h-[44px] rounded-xl flex items-center justify-center text-slate-300 hover:text-white hover:bg-slate-800 shrink-0 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="px-4 py-2.5 border-b border-slate-800/80 flex flex-wrap gap-1.5 shrink-0">
          {(
            [
              { id: 'ALL', label: 'Todas' },
              { id: 'USER', label: 'Meu clube' },
              { id: 'AI', label: 'Clubes da IA' },
              { id: 'LOAN', label: 'Empréstimos' },
            ] as const
          ).map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setFilter(item.id)}
              className={`min-h-[36px] px-3 py-1 rounded-lg text-xs font-medium transition-colors cursor-pointer ${
                filter === item.id
                  ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40 font-semibold'
                  : 'bg-[#0B0F17] text-slate-400 border border-slate-800 hover:text-slate-200'
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>

        <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain p-3.5 pb-[calc(2rem+env(safe-area-inset-bottom))] flex flex-col gap-2">
          {filtered.length === 0 ? (
            <p className="text-xs text-slate-400 text-center py-8">
              Nenhuma movimentação registrada neste filtro.
            </p>
          ) : (
            filtered.map((rec) => {
              const typeLabel =
                rec.tipo === 'COMPRA'
                  ? 'Compra'
                  : rec.tipo === 'TROCA'
                    ? 'Troca'
                    : rec.tipo === 'EMPRESTIMO'
                      ? 'Empréstimo'
                      : rec.tipo === 'OPCAO_COMPRA'
                        ? 'Opção exercida'
                        : rec.tipo === 'FIM_CONTRATO'
                          ? 'Fim de contrato'
                          : 'Livre';
              const typeColor =
                rec.tipo === 'EMPRESTIMO'
                  ? 'text-sky-300'
                  : rec.tipo === 'TROCA'
                    ? 'text-violet-300'
                    : rec.tipo === 'FIM_CONTRATO'
                      ? 'text-amber-300'
                      : rec.tipo === 'LIVRE'
                        ? 'text-emerald-300'
                        : 'text-slate-200';
              return (
                <div
                  key={rec.id}
                  className={`rounded-xl border border-slate-800/90 px-3 py-2.5 flex items-start justify-between gap-3 text-xs ${
                    rec.envolveUsuario ? 'bg-emerald-950/20 border-emerald-500/30' : 'bg-[#121824]'
                  }`}
                >
                  <div className="min-w-0 flex-1 flex flex-col gap-0.5">
                    <div className="flex flex-wrap items-center gap-1.5 leading-snug">
                      <span className="font-mono text-[10.5px] text-slate-500 tabular-nums">
                        {rec.data.split('-').reverse().slice(0, 2).join('/')}
                      </span>
                      <span className={`font-semibold ${typeColor}`}>{typeLabel}</span>
                      <span className="font-bold text-slate-100">{rec.playerNome}</span>
                      <span className={`font-mono font-bold ${getPositionTextColor(rec.posicao)}`}>
                        {rec.posicao}
                      </span>
                      <span className="font-mono text-slate-400">{rec.overall}</span>
                    </div>
                    <div className="text-[11px] text-slate-400 leading-snug">
                      {rec.fromClubNome} → <strong className="text-slate-200">{rec.toClubNome}</strong>
                    </div>
                  </div>
                  <div className="font-mono font-semibold text-emerald-400 tabular-nums shrink-0 text-right">
                    {rec.valorBRL > 0 ? formatCurrencyBRL(rec.valorBRL, true) : 'Livre'}
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
};
