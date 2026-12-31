import React, { useMemo, useState } from 'react';
import { AlertTriangle, Check, Edit3, Plus, Search, Trash2, X } from 'lucide-react';
import { PlayerPosition } from '../../../types';
import {
  EditablePlayerRecord,
  editableClubToRuntimeClub,
  estimateMarketValueBRL,
  findDuplicateShirtNumbers,
  SeasonDataPack,
} from '../../../engine/dataPackEngine';
import { FREE_AGENT_CLUB_ID } from '../../../engine/squadGenerator';
import { calculateBaseMonthlySalary } from '../../../engine/salaryEngine';
import { formatCurrencyBRL, getOverallTextColor, getPositionTextColor } from '../../../engine/formatters';
import { PlayerJersey } from '../../PlayerJersey';

interface PlayersEditorTabProps {
  pack: SeasonDataPack;
  onSavePlayer: (player: EditablePlayerRecord) => void;
  onDeletePlayer: (playerId: string) => void;
}

const POSITIONS: PlayerPosition[] = ['GOL', 'ZAG', 'LAT', 'MEI', 'ATA'];
const PAGE_SIZE = 30;

function createEmptyPlayerDraft(seasonYear: number, defaultClubId: string): EditablePlayerRecord {
  const overall = 72;
  const idade = 23;
  const potencial = 78;
  return {
    id: `pl-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
    nome: '',
    posicao: 'MEI',
    numeroCamisa: 0,
    idade,
    nacionalidade: 'Brasil',
    pePreferido: 'Direito',
    overall,
    potencial,
    clubId: defaultClubId,
    salarioMensal: calculateBaseMonthlySalary('MEI', overall, idade, 72, {
      potencial,
      divisao: 'B',
    }),
    contratoAteAno: seasonYear + 3,
    valorMercado: estimateMarketValueBRL(overall, idade, potencial),
  };
}

export function PlayersEditorTab({ pack, onSavePlayer, onDeletePlayer }: PlayersEditorTabProps) {
  const [search, setSearch] = useState('');
  const [clubFilter, setClubFilter] = useState<string>('ALL');
  const [posFilter, setPosFilter] = useState<'ALL' | PlayerPosition>('ALL');
  const [minOvr, setMinOvr] = useState<number>(40);
  const [maxOvr, setMaxOvr] = useState<number>(99);
  const [page, setPage] = useState(1);

  const [editingPlayer, setEditingPlayer] = useState<EditablePlayerRecord | null>(null);
  const [isCreating, setIsCreating] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [confirmDeletePlayer, setConfirmDeletePlayer] = useState<EditablePlayerRecord | null>(null);

  const runtimeClubMap = useMemo(() => {
    const map = new Map<string, ReturnType<typeof editableClubToRuntimeClub>>();
    for (const c of pack.clubs) {
      map.set(c.id, editableClubToRuntimeClub(c));
    }
    return map;
  }, [pack.clubs]);

  const sortedClubs = useMemo(
    () => [...pack.clubs].sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR')),
    [pack.clubs]
  );

  const duplicateWarnings = useMemo(
    () => findDuplicateShirtNumbers(pack.players, pack.clubs),
    [pack.players, pack.clubs]
  );

  const filteredPlayers = useMemo(() => {
    const q = search.trim().toLowerCase();
    return pack.players
      .filter((p) => {
        if (clubFilter !== 'ALL' && p.clubId !== clubFilter) return false;
        if (posFilter !== 'ALL' && p.posicao !== posFilter) return false;
        if (p.overall < minOvr || p.overall > maxOvr) return false;
        if (q) {
          const clubName = runtimeClubMap.get(p.clubId)?.nome.toLowerCase() ?? 'agente livre';
          return (
            p.nome.toLowerCase().includes(q) ||
            clubName.includes(q) ||
            String(p.numeroCamisa) === q
          );
        }
        return true;
      })
      .sort((a, b) => b.overall - a.overall || a.nome.localeCompare(b.nome, 'pt-BR'));
  }, [pack.players, search, clubFilter, posFilter, minOvr, maxOvr, runtimeClubMap]);

  const totalPages = Math.max(1, Math.ceil(filteredPlayers.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const pagePlayers = filteredPlayers.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE);

  const openCreateModal = () => {
    const initialClub =
      clubFilter !== 'ALL' ? clubFilter : pack.clubs[0]?.id ?? FREE_AGENT_CLUB_ID;
    setEditingPlayer(createEmptyPlayerDraft(pack.seasonYear, initialClub));
    setIsCreating(true);
    setFormError(null);
  };

  const openEditModal = (player: EditablePlayerRecord) => {
    setEditingPlayer({ ...player });
    setIsCreating(false);
    setFormError(null);
  };

  const handleRecalcSalaryAndValue = () => {
    if (!editingPlayer) return;
    const club = pack.clubs.find((c) => c.id === editingPlayer.clubId);
    const salarioMensal = calculateBaseMonthlySalary(
      editingPlayer.posicao,
      editingPlayer.overall,
      editingPlayer.idade,
      club?.reputacao ?? 65,
      {
        potencial: editingPlayer.potencial,
        divisao: club?.divisao ?? 'B',
      }
    );
    const valorMercado = estimateMarketValueBRL(
      editingPlayer.overall,
      editingPlayer.idade,
      editingPlayer.potencial
    );
    setEditingPlayer({ ...editingPlayer, salarioMensal, valorMercado });
  };

  const handleSaveModal = (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingPlayer) return;
    setFormError(null);

    const nome = editingPlayer.nome.trim();
    if (!nome) {
      setFormError('Informe o nome do jogador.');
      return;
    }
    const overall = Math.max(40, Math.min(99, Math.round(Number(editingPlayer.overall) || 70)));
    const potencial = Math.max(
      overall,
      Math.min(99, Math.round(Number(editingPlayer.potencial) || overall))
    );
    const idade = Math.max(15, Math.min(45, Math.round(Number(editingPlayer.idade) || 23)));
    const numeroCamisa = Math.max(0, Math.min(99, Math.round(Number(editingPlayer.numeroCamisa) || 0)));

    onSavePlayer({
      ...editingPlayer,
      nome,
      overall,
      potencial,
      idade,
      numeroCamisa,
      salarioMensal: Math.max(10_000, Math.round(Number(editingPlayer.salarioMensal) || 50_000)),
      valorMercado: Math.max(100_000, Math.round(Number(editingPlayer.valorMercado) || 500_000)),
      contratoAteAno: Math.max(
        pack.seasonYear,
        Math.round(Number(editingPlayer.contratoAteAno) || pack.seasonYear + 2)
      ),
    });
    setEditingPlayer(null);
  };

  const editingClubObj = editingPlayer
    ? runtimeClubMap.get(editingPlayer.clubId) ?? null
    : null;

  return (
    <div className="space-y-4">
      {/* Duplicate Shirt Warning Banner */}
      {duplicateWarnings.length > 0 && (
        <div className="bg-amber-950/35 border border-amber-700/60 rounded-xl p-3.5 flex items-start gap-3">
          <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" aria-hidden="true" />
          <div className="text-xs text-amber-200 space-y-1">
            <div className="font-semibold">
              {duplicateWarnings.length} aviso(s) de número de camisa duplicado no mesmo clube:
            </div>
            <div className="text-amber-300/90">
              {duplicateWarnings
                .slice(0, 4)
                .map((d) => `${d.clubName} #${d.shirtNumber} (${d.playerNames.join(', ')})`)
                .join(' · ')}
              {duplicateWarnings.length > 4 ? ` e mais ${duplicateWarnings.length - 4}...` : ''}
            </div>
          </div>
        </div>
      )}

      {/* Filter Toolbar */}
      <div className="bg-[#121824] border border-slate-800 rounded-xl p-3.5 flex flex-col lg:flex-row gap-3 items-stretch lg:items-center justify-between">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:flex items-center gap-2.5 flex-1">
          <div className="relative flex-1 min-w-[200px]">
            <Search
              className="w-4 h-4 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
              aria-hidden="true"
            />
            <input
              type="text"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(1);
              }}
              placeholder="Buscar jogador por nome, clube ou nº..."
              className="w-full min-h-[38px] bg-[#0B0F17] border border-slate-800 rounded-lg pl-9 pr-3 py-1.5 text-xs text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-emerald-500/70"
            />
          </div>

          <select
            value={clubFilter}
            onChange={(e) => {
              setClubFilter(e.target.value);
              setPage(1);
            }}
            aria-label="Filtrar por clube"
            className="min-h-[38px] bg-[#0B0F17] border border-slate-800 rounded-lg px-2.5 py-1.5 text-xs text-slate-100"
          >
            <option value="ALL">Todos os Clubes ({pack.players.length})</option>
            <option value={FREE_AGENT_CLUB_ID}>Agentes Livres</option>
            {sortedClubs.map((c) => (
              <option key={c.id} value={c.id}>
                {c.nome} ({c.sigla})
              </option>
            ))}
          </select>

          <select
            value={posFilter}
            onChange={(e) => {
              setPosFilter(e.target.value as 'ALL' | PlayerPosition);
              setPage(1);
            }}
            aria-label="Filtrar por posição"
            className="min-h-[38px] bg-[#0B0F17] border border-slate-800 rounded-lg px-2.5 py-1.5 text-xs text-slate-100"
          >
            <option value="ALL">Todas Posições</option>
            {POSITIONS.map((pos) => (
              <option key={pos} value={pos}>
                {pos}
              </option>
            ))}
          </select>

          <div className="flex items-center gap-1.5 text-xs text-slate-400">
            <span>OVR</span>
            <input
              type="number"
              min={40}
              max={99}
              value={minOvr}
              onChange={(e) => {
                setMinOvr(Number(e.target.value) || 40);
                setPage(1);
              }}
              className="w-14 min-h-[38px] bg-[#0B0F17] border border-slate-800 rounded-lg px-2 text-center font-mono text-xs text-slate-100 tabular-nums"
            />
            <span>–</span>
            <input
              type="number"
              min={40}
              max={99}
              value={maxOvr}
              onChange={(e) => {
                setMaxOvr(Number(e.target.value) || 99);
                setPage(1);
              }}
              className="w-14 min-h-[38px] bg-[#0B0F17] border border-slate-800 rounded-lg px-2 text-center font-mono text-xs text-slate-100 tabular-nums"
            />
          </div>
        </div>

        <button
          type="button"
          onClick={openCreateModal}
          className="min-h-[38px] inline-flex items-center justify-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold text-xs whitespace-nowrap cursor-pointer"
        >
          <Plus className="w-3.5 h-3.5" aria-hidden="true" />
          Novo Jogador
        </button>
      </div>

      {/* Players Table */}
      <div className="bg-[#121824] border border-slate-800 rounded-xl overflow-hidden">
        <table className="w-full table-fixed text-left border-collapse">
          <thead>
            <tr className="border-b border-slate-800 bg-[#0E131E] text-[11px] font-semibold uppercase tracking-wider text-slate-400">
              <th className="pl-3 sm:pl-3.5 pr-1.5 py-2.5">Jogador</th>
              <th className="w-11 sm:w-12 px-1.5 py-2.5">Pos</th>
              <th className="hidden sm:table-cell w-32 lg:w-40 px-2 py-2.5">Clube</th>
              <th className="hidden md:table-cell w-11 px-1.5 py-2.5 text-center">Nº</th>
              <th className="hidden md:table-cell w-12 px-1.5 py-2.5 text-center">Idade</th>
              <th className="w-16 sm:w-20 px-1.5 py-2.5 text-center">OVR/POT</th>
              <th className="hidden lg:table-cell w-24 px-2 py-2.5 text-right">Salário/mês</th>
              <th className="hidden lg:table-cell w-16 px-2 py-2.5 text-center">Contr.</th>
              <th className="w-[68px] sm:w-20 pl-1 pr-2.5 sm:pr-3.5 py-2.5 text-right">Ações</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-800/70 text-xs">
            {pagePlayers.map((player) => {
              const club = runtimeClubMap.get(player.clubId) ?? null;
              return (
                <tr key={player.id} className="hover:bg-slate-800/35">
                  <td className="pl-3 sm:pl-3.5 pr-1.5 py-2 min-w-0">
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="shrink-0">
                        <PlayerJersey
                          club={club}
                          shirtNumber={player.numeroCamisa}
                          position={player.posicao}
                          playerName={player.nome}
                          isFreeAgent={player.clubId === FREE_AGENT_CLUB_ID}
                          size="xs"
                        />
                      </span>
                      <div className="min-w-0 flex-1">
                        <div className="font-semibold text-slate-100 truncate">{player.nome}</div>
                        <div className="text-[10px] sm:text-[11px] text-slate-500 truncate">
                          <span className="sm:hidden">{club ? club.sigla : 'Livre'} · {player.idade}a · </span>
                          {player.nacionalidade}
                        </div>
                      </div>
                    </div>
                  </td>
                  <td className={`px-1.5 py-2 font-mono font-bold ${getPositionTextColor(player.posicao)}`}>
                    {player.posicao}
                  </td>
                  <td className="hidden sm:table-cell px-2 py-2 text-slate-300 truncate">
                    {club ? club.nome : 'Agente Livre'}
                  </td>
                  <td className="hidden md:table-cell px-1.5 py-2 text-center font-mono text-slate-300 tabular-nums">
                    {player.numeroCamisa > 0 ? `#${player.numeroCamisa}` : '—'}
                  </td>
                  <td className="hidden md:table-cell px-1.5 py-2 text-center font-mono text-slate-300 tabular-nums">
                    {player.idade}
                  </td>
                  <td className="px-1.5 py-2 text-center font-mono tabular-nums whitespace-nowrap">
                    <span className={`font-bold ${getOverallTextColor(player.overall)}`}>
                      {player.overall}
                    </span>
                    <span className="text-slate-500">/{player.potencial}</span>
                  </td>
                  <td className="hidden lg:table-cell px-2 py-2 text-right font-mono text-slate-200 tabular-nums whitespace-nowrap">
                    {formatCurrencyBRL(player.salarioMensal, true)}
                  </td>
                  <td className="hidden lg:table-cell px-2 py-2 text-center font-mono text-slate-400 tabular-nums">
                    {player.contratoAteAno}
                  </td>
                  <td className="pl-1 pr-2.5 sm:pr-3.5 py-2 text-right">
                    <div className="inline-flex items-center gap-0.5 sm:gap-1">
                      <button
                        type="button"
                        onClick={() => openEditModal(player)}
                        aria-label={`Editar ${player.nome}`}
                        className="p-1.5 rounded-md text-slate-300 hover:text-emerald-300 hover:bg-slate-800 cursor-pointer"
                      >
                        <Edit3 className="w-3.5 h-3.5" aria-hidden="true" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmDeletePlayer(player)}
                        aria-label={`Excluir ${player.nome}`}
                        className="p-1.5 rounded-md text-slate-400 hover:text-rose-400 hover:bg-slate-800 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                      </button>
                    </div>
                  </td>
                </tr>
              );
            })}
            {pagePlayers.length === 0 && (
              <tr>
                <td colSpan={9} className="px-4 py-10 text-center text-slate-400">
                  Nenhum jogador encontrado com esses filtros.
                </td>
              </tr>
            )}
          </tbody>
        </table>

        {/* Pagination */}
        <div className="px-4 py-3 border-t border-slate-800 flex items-center justify-between text-xs text-slate-400 tabular-nums">
          <span>
            Exibindo {filteredPlayers.length === 0 ? 0 : (safePage - 1) * PAGE_SIZE + 1}–
            {Math.min(safePage * PAGE_SIZE, filteredPlayers.length)} de {filteredPlayers.length} jogadores
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={safePage <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              className="px-2.5 py-1 rounded bg-slate-800 hover:bg-slate-700 disabled:opacity-40 text-slate-200 cursor-pointer"
            >
              Anterior
            </button>
            <span className="font-mono text-slate-300">
              {safePage} / {totalPages}
            </span>
            <button
              type="button"
              disabled={safePage >= totalPages}
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              className="px-2.5 py-1 rounded bg-slate-800 hover:bg-slate-700 disabled:opacity-40 text-slate-200 cursor-pointer"
            >
              Próxima
            </button>
          </div>
        </div>
      </div>

      {/* Create / Edit Player Modal (STRICTLY NO photo field!) */}
      {editingPlayer && (
        <div
          className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
        >
          <form
            onSubmit={handleSaveModal}
            className="bg-[#121824] border border-slate-700 rounded-xl max-w-xl w-full p-5 space-y-4 max-h-[90vh] overflow-y-auto"
          >
            <div className="flex items-center justify-between gap-3 pb-3 border-b border-slate-800">
              <div className="flex items-center gap-3">
                <PlayerJersey
                  club={editingClubObj}
                  shirtNumber={editingPlayer.numeroCamisa}
                  position={editingPlayer.posicao}
                  playerName={editingPlayer.nome || 'Jogador'}
                  isFreeAgent={editingPlayer.clubId === FREE_AGENT_CLUB_ID}
                  size="lg"
                />
                <div>
                  <h3 className="text-sm font-bold text-slate-100">
                    {isCreating ? 'Novo Jogador' : `Editar ${editingPlayer.nome}`}
                  </h3>
                  <p className="text-[11px] text-slate-400">
                    A camiseta muda automaticamente conforme o clube atual e posição (goleiro usa cor contrastante).
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setEditingPlayer(null)}
                className="text-slate-400 hover:text-slate-200 cursor-pointer"
              >
                <X className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>

            {formError && (
              <div className="px-3 py-2 rounded-lg bg-rose-950/40 border border-rose-800/70 text-xs text-rose-200">
                {formError}
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="sm:col-span-2">
                <label className="block text-xs font-medium text-slate-300 mb-1">Nome</label>
                <input
                  type="text"
                  value={editingPlayer.nome}
                  onChange={(e) => setEditingPlayer({ ...editingPlayer, nome: e.target.value })}
                  placeholder="Ex: Gabriel Barbosa"
                  className="w-full min-h-[38px] bg-[#0B0F17] border border-slate-700/90 rounded-lg px-3 py-1.5 text-xs text-slate-100"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1">Clube Atual</label>
                <select
                  value={editingPlayer.clubId}
                  onChange={(e) => setEditingPlayer({ ...editingPlayer, clubId: e.target.value })}
                  className="w-full min-h-[38px] bg-[#0B0F17] border border-slate-700/90 rounded-lg px-2.5 py-1.5 text-xs text-slate-100"
                >
                  <option value={FREE_AGENT_CLUB_ID}>Agente Livre</option>
                  {sortedClubs.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.nome} ({c.sigla})
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">Posição</label>
                  <select
                    value={editingPlayer.posicao}
                    onChange={(e) =>
                      setEditingPlayer({
                        ...editingPlayer,
                        posicao: e.target.value as PlayerPosition,
                      })
                    }
                    className="w-full min-h-[38px] bg-[#0B0F17] border border-slate-700/90 rounded-lg px-2.5 py-1.5 text-xs text-slate-100"
                  >
                    {POSITIONS.map((pos) => (
                      <option key={pos} value={pos}>
                        {pos}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">
                    Camisa (0 = iniciais)
                  </label>
                  <input
                    type="number"
                    min={0}
                    max={99}
                    value={editingPlayer.numeroCamisa}
                    onChange={(e) =>
                      setEditingPlayer({
                        ...editingPlayer,
                        numeroCamisa: Number(e.target.value),
                      })
                    }
                    className="w-full min-h-[38px] bg-[#0B0F17] border border-slate-700/90 rounded-lg px-2.5 py-1.5 text-xs font-mono tabular-nums text-slate-100"
                  />
                </div>
              </div>

              <div className="grid grid-cols-3 gap-2 sm:col-span-2">
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">Idade</label>
                  <input
                    type="number"
                    min={15}
                    max={45}
                    value={editingPlayer.idade}
                    onChange={(e) =>
                      setEditingPlayer({ ...editingPlayer, idade: Number(e.target.value) })
                    }
                    className="w-full min-h-[38px] bg-[#0B0F17] border border-slate-700/90 rounded-lg px-2.5 py-1.5 text-xs font-mono tabular-nums text-slate-100"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">OVR</label>
                  <input
                    type="number"
                    min={40}
                    max={99}
                    value={editingPlayer.overall}
                    onChange={(e) =>
                      setEditingPlayer({ ...editingPlayer, overall: Number(e.target.value) })
                    }
                    className="w-full min-h-[38px] bg-[#0B0F17] border border-slate-700/90 rounded-lg px-2.5 py-1.5 text-xs font-mono tabular-nums text-slate-100"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">Potencial</label>
                  <input
                    type="number"
                    min={40}
                    max={99}
                    value={editingPlayer.potencial}
                    onChange={(e) =>
                      setEditingPlayer({ ...editingPlayer, potencial: Number(e.target.value) })
                    }
                    className="w-full min-h-[38px] bg-[#0B0F17] border border-slate-700/90 rounded-lg px-2.5 py-1.5 text-xs font-mono tabular-nums text-slate-100"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1">Nacionalidade</label>
                <input
                  type="text"
                  value={editingPlayer.nacionalidade}
                  onChange={(e) =>
                    setEditingPlayer({ ...editingPlayer, nacionalidade: e.target.value })
                  }
                  className="w-full min-h-[38px] bg-[#0B0F17] border border-slate-700/90 rounded-lg px-3 py-1.5 text-xs text-slate-100"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1">
                  Contrato até (ano)
                </label>
                <input
                  type="number"
                  min={pack.seasonYear}
                  max={pack.seasonYear + 10}
                  value={editingPlayer.contratoAteAno}
                  onChange={(e) =>
                    setEditingPlayer({
                      ...editingPlayer,
                      contratoAteAno: Number(e.target.value),
                    })
                  }
                  className="w-full min-h-[38px] bg-[#0B0F17] border border-slate-700/90 rounded-lg px-3 py-1.5 text-xs font-mono tabular-nums text-slate-100"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1">
                  Salário Mensal ({formatCurrencyBRL(editingPlayer.salarioMensal, true)})
                </label>
                <input
                  type="number"
                  min={10000}
                  step={10000}
                  value={editingPlayer.salarioMensal}
                  onChange={(e) =>
                    setEditingPlayer({
                      ...editingPlayer,
                      salarioMensal: Number(e.target.value),
                    })
                  }
                  className="w-full min-h-[38px] bg-[#0B0F17] border border-slate-700/90 rounded-lg px-3 py-1.5 text-xs font-mono tabular-nums text-slate-100"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1">
                  Valor de Mercado ({formatCurrencyBRL(editingPlayer.valorMercado, true)})
                </label>
                <input
                  type="number"
                  min={100000}
                  step={250000}
                  value={editingPlayer.valorMercado}
                  onChange={(e) =>
                    setEditingPlayer({
                      ...editingPlayer,
                      valorMercado: Number(e.target.value),
                    })
                  }
                  className="w-full min-h-[38px] bg-[#0B0F17] border border-slate-700/90 rounded-lg px-3 py-1.5 text-xs font-mono tabular-nums text-slate-100"
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-slate-800">
              <button
                type="button"
                onClick={handleRecalcSalaryAndValue}
                className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs text-slate-200 cursor-pointer"
              >
                Recalcular Salário / Valor pela Escala
              </button>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setEditingPlayer(null)}
                  className="px-3 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-medium text-slate-200 cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold text-xs cursor-pointer"
                >
                  <Check className="w-3.5 h-3.5" aria-hidden="true" />
                  Salvar Jogador
                </button>
              </div>
            </div>
          </form>
        </div>
      )}

      {/* Delete Player Confirmation */}
      {confirmDeletePlayer && (
        <div
          className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="bg-[#121824] border border-slate-700 rounded-xl max-w-sm w-full p-5 space-y-4">
            <h3 className="text-sm font-bold text-slate-100">
              Excluir {confirmDeletePlayer.nome}?
            </h3>
            <p className="text-xs text-slate-300">
              O jogador será removido deste pacote de temporada. Você poderá desfazer esta ação pelo botão Desfazer no topo.
            </p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setConfirmDeletePlayer(null)}
                className="px-3 py-2 rounded-lg bg-slate-800 text-xs text-slate-200 cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={() => {
                  onDeletePlayer(confirmDeletePlayer.id);
                  setConfirmDeletePlayer(null);
                }}
                className="px-3.5 py-2 rounded-lg bg-rose-600 hover:bg-rose-500 text-xs font-semibold text-white cursor-pointer"
              >
                Confirmar Exclusão
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
