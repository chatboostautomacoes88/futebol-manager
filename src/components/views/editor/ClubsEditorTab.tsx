import React, { useMemo, useState } from 'react';
import { AlertTriangle, Check, Plus, Search, Trash2, X } from 'lucide-react';
import { CrestPattern, Division, JerseyPattern } from '../../../types';
import {
  analyzeClubDeleteImpact,
  ClubPoolGroup,
  DeleteImpactReport,
  EditableClubRecord,
  editableClubToRuntimeClub,
  SeasonDataPack,
} from '../../../engine/dataPackEngine';
import { formatCurrencyBRL, formatNumberBR, validateImageUrl } from '../../../engine/formatters';
import { ClubBadge } from '../../ClubBadge';
import { PlayerJersey } from '../../PlayerJersey';
import { ImageUrlField } from './ImageUrlField';

interface ClubsEditorTabProps {
  pack: SeasonDataPack;
  onSaveClub: (club: EditableClubRecord) => void;
  onDeleteClub: (clubId: string) => void;
}

const POOL_FILTERS: Array<{ id: 'ALL' | ClubPoolGroup; label: string }> = [
  { id: 'ALL', label: 'Todos' },
  { id: 'SERIE_A', label: 'Série A' },
  { id: 'SERIE_B', label: 'Série B' },
  { id: 'ESTADUAL', label: 'Estaduais / Copa BR' },
  { id: 'CONMEBOL', label: 'CONMEBOL' },
  { id: 'MUNDIAL', label: 'Mundial' },
];

const JERSEY_PATTERNS: Array<{ id: JerseyPattern; label: string }> = [
  { id: 'lisa', label: 'Lisa' },
  { id: 'listrada-vertical', label: 'Listrada Vertical' },
  { id: 'listrada-horizontal', label: 'Listrada Horizontal' },
  { id: 'faixa-diagonal', label: 'Faixa Diagonal' },
  { id: 'faixa-horizontal', label: 'Faixa Horizontal' },
];

const CREST_PATTERNS: Array<{ id: CrestPattern; label: string }> = [
  { id: 'vertical-stripes', label: 'Listras Verticais' },
  { id: 'horizontal-hoops', label: 'Listras Horizontais' },
  { id: 'diagonal-sash', label: 'Faixa Diagonal' },
  { id: 'halves', label: 'Meio a Meio' },
  { id: 'solid-border', label: 'Sólido com Borda' },
  { id: 'tricolor', label: 'Tricolor' },
];

function createEmptyClubDraft(): EditableClubRecord {
  const suffix = Math.random().toString(36).slice(2, 6);
  return {
    id: `clube-${suffix}`,
    nome: '',
    nomeCurto: '',
    nomeCompleto: '',
    sigla: 'CLB',
    escudoUrl: '',
    corPrimaria: '#10B981',
    corSecundaria: '#FFFFFF',
    corTerciaria: '#0F172A',
    padraoCamisa: 'lisa',
    padraoEscudo: 'solid-border',
    cidade: 'São Paulo',
    estado: 'SP',
    pais: 'Brasil',
    estadio: 'Arena Municipal',
    capacidade: 25000,
    reputacao: 68,
    orcamentoInicial: 15_000_000,
    divisao: 'B',
    ehClubeAuxiliar: true,
    grupoPool: 'ESTADUAL',
    expectativaDiretoria: 'Fazer campanha competitiva na temporada',
  };
}

export function ClubsEditorTab({ pack, onSaveClub, onDeleteClub }: ClubsEditorTabProps) {
  const [poolFilter, setPoolFilter] = useState<'ALL' | ClubPoolGroup>('ALL');
  const [search, setSearch] = useState('');
  const [selectedClubId, setSelectedClubId] = useState<string>(() => pack.clubs[0]?.id ?? '');
  const [isCreating, setIsCreating] = useState(false);
  const [draft, setDraft] = useState<EditableClubRecord>(() =>
    pack.clubs[0] ? { ...pack.clubs[0] } : createEmptyClubDraft()
  );
  const [formError, setFormError] = useState<string | null>(null);
  const [savedNotice, setSavedNotice] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<{
    club: EditableClubRecord;
    impact: DeleteImpactReport;
  } | null>(null);

  const playerCountByClub = useMemo(() => {
    const counts = new Map<string, number>();
    for (const p of pack.players) {
      counts.set(p.clubId, (counts.get(p.clubId) ?? 0) + 1);
    }
    return counts;
  }, [pack.players]);

  const filteredClubs = useMemo(() => {
    const q = search.trim().toLowerCase();
    return pack.clubs
      .filter((c) => {
        if (poolFilter !== 'ALL' && c.grupoPool !== poolFilter) return false;
        if (!q) return true;
        return (
          c.nome.toLowerCase().includes(q) ||
          c.nomeCurto.toLowerCase().includes(q) ||
          c.sigla.toLowerCase().includes(q) ||
          c.cidade.toLowerCase().includes(q) ||
          c.estado.toLowerCase().includes(q) ||
          c.pais.toLowerCase().includes(q)
        );
      })
      .sort((a, b) => b.reputacao - a.reputacao);
  }, [pack.clubs, poolFilter, search]);

  const handleSelectClub = (club: EditableClubRecord) => {
    setIsCreating(false);
    setSelectedClubId(club.id);
    setDraft({ ...club, escudoUrl: club.escudoUrl ?? '' });
    setFormError(null);
    setSavedNotice(null);
  };

  const handleStartNew = () => {
    setIsCreating(true);
    setSelectedClubId('');
    setDraft(createEmptyClubDraft());
    setFormError(null);
    setSavedNotice(null);
  };

  const previewRuntimeClub = useMemo(() => editableClubToRuntimeClub(draft), [draft]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    setSavedNotice(null);

    const nome = draft.nome.trim();
    const sigla = draft.sigla.trim().toUpperCase().slice(0, 4);
    const id = draft.id
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9-_]/g, '-');

    if (!nome) {
      setFormError('Informe o nome do clube.');
      return;
    }
    if (sigla.length < 2) {
      setFormError('Informe uma sigla de 2 a 4 letras.');
      return;
    }
    if (!id) {
      setFormError('Informe um identificador válido para o clube.');
      return;
    }
    if (isCreating && pack.clubs.some((c) => c.id === id)) {
      setFormError(`Já existe um clube com ID "${id}". Escolha outro identificador.`);
      return;
    }

    const urlCheck = validateImageUrl(draft.escudoUrl ?? '');
    if (!urlCheck.valid) {
      setFormError(urlCheck.error ?? 'Link de escudo inválido.');
      return;
    }

    const ehClubeAuxiliar =
      draft.grupoPool !== 'SERIE_A' && draft.grupoPool !== 'SERIE_B';
    const divisao: Division =
      draft.grupoPool === 'SERIE_A' ? 'A' : draft.grupoPool === 'SERIE_B' ? 'B' : draft.divisao;

    const record: EditableClubRecord = {
      ...draft,
      id,
      nome,
      nomeCurto: draft.nomeCurto.trim() || nome,
      nomeCompleto: draft.nomeCompleto.trim() || nome,
      sigla,
      escudoUrl: urlCheck.normalizedUrl || undefined,
      capacidade: Math.max(1000, Math.round(Number(draft.capacidade) || 10000)),
      reputacao: Math.max(30, Math.min(99, Math.round(Number(draft.reputacao) || 65))),
      orcamentoInicial: Math.max(250_000, Math.round(Number(draft.orcamentoInicial) || 5_000_000)),
      divisao,
      ehClubeAuxiliar,
    };

    onSaveClub(record);
    setIsCreating(false);
    setSelectedClubId(record.id);
    setDraft({ ...record, escudoUrl: record.escudoUrl ?? '' });
    setSavedNotice(`Clube "${record.nome}" salvo no pacote.`);
  };

  const handleRequestDelete = (club: EditableClubRecord) => {
    const impact = analyzeClubDeleteImpact(pack, club.id);
    setDeleteTarget({ club, impact });
  };

  const handleConfirmDelete = () => {
    if (!deleteTarget) return;
    const deletedId = deleteTarget.club.id;
    onDeleteClub(deletedId);
    setDeleteTarget(null);
    const remaining = pack.clubs.filter((c) => c.id !== deletedId);
    if (remaining[0]) {
      handleSelectClub(remaining[0]);
    } else {
      handleStartNew();
    }
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
      {/* Left: Club Directory */}
      <div className="lg:col-span-5 bg-[#121824] border border-slate-800 rounded-xl overflow-hidden flex flex-col">
        <div className="p-3.5 border-b border-slate-800 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-sm font-semibold text-slate-100">
              Clubes do Pacote ({filteredClubs.length})
            </h2>
            <button
              type="button"
              onClick={handleStartNew}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold text-xs transition-colors cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" aria-hidden="true" />
              Novo Clube
            </button>
          </div>

          <div className="relative">
            <Search
              className="w-4 h-4 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
              aria-hidden="true"
            />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Buscar nome, sigla, cidade, estado ou país..."
              className="w-full min-h-[38px] bg-[#0B0F17] border border-slate-800 rounded-lg pl-9 pr-3 py-1.5 text-xs text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-emerald-500/70"
            />
          </div>

          <div className="flex flex-wrap gap-1">
            {POOL_FILTERS.map((f) => (
              <button
                key={f.id}
                type="button"
                onClick={() => setPoolFilter(f.id)}
                className={`px-2 py-1 rounded-md text-[11px] font-medium transition-colors cursor-pointer ${
                  poolFilter === f.id
                    ? 'bg-slate-800 text-emerald-300 border border-emerald-500/35'
                    : 'bg-[#0B0F17] text-slate-400 border border-slate-800 hover:text-slate-200'
                }`}
              >
                {f.label}
              </button>
            ))}
          </div>
        </div>

        <div className="divide-y divide-slate-800/70 max-h-[640px] overflow-y-auto">
          {filteredClubs.map((club) => {
            const active = !isCreating && club.id === selectedClubId;
            const rt = editableClubToRuntimeClub(club);
            const playersCount = playerCountByClub.get(club.id) ?? 0;
            return (
              <button
                key={club.id}
                type="button"
                onClick={() => handleSelectClub(club)}
                className={`w-full text-left px-3.5 py-2.5 flex items-center gap-3 transition-colors cursor-pointer ${
                  active ? 'bg-emerald-500/10' : 'hover:bg-slate-800/40'
                }`}
              >
                <ClubBadge club={rt} size="sm" />
                <div className="min-w-0 flex-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-slate-100 truncate">
                      {club.nome}
                    </span>
                    <span className="font-mono text-[11px] text-slate-400 tabular-nums shrink-0">
                      Rep {club.reputacao}
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-2 text-[11px] text-slate-400 mt-0.5">
                    <span className="truncate">
                      {club.sigla} · {club.cidade}/{club.estado} · {club.grupoPool.replace('_', ' ')}
                    </span>
                    {playersCount > 0 && (
                      <span className="font-mono text-slate-500 tabular-nums shrink-0">
                        {playersCount} jog.
                      </span>
                    )}
                  </div>
                </div>
              </button>
            );
          })}
          {filteredClubs.length === 0 && (
            <div className="p-8 text-center text-xs text-slate-400">
              Nenhum clube encontrado para esse filtro.
            </div>
          )}
        </div>
      </div>

      {/* Right: Club Edit Form + Live Jersey/Crest Preview */}
      <form
        onSubmit={handleSubmit}
        className="lg:col-span-7 bg-[#121824] border border-slate-800 rounded-xl p-5 space-y-5"
      >
        <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-slate-800">
          <div className="flex items-center gap-3.5 min-w-0">
            <ClubBadge club={previewRuntimeClub} size="lg" />
            <div className="min-w-0">
              <h3 className="text-base font-bold text-slate-100 truncate">
                {isCreating ? 'Criar Novo Clube' : draft.nome || 'Editar Clube'}
              </h3>
              <p className="text-xs text-slate-400 truncate">
                ID: <span className="font-mono text-slate-300">{draft.id}</span> ·{' '}
                {draft.ehClubeAuxiliar ? 'Clube de Copa / Estadual / Internacional' : `Série ${draft.divisao}`}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-3 bg-[#0B0F17] border border-slate-800 rounded-lg px-3 py-2">
            <div className="text-center">
              <PlayerJersey
                club={previewRuntimeClub}
                shirtNumber={10}
                position="ATA"
                playerName={draft.nome || 'Clube'}
                size="md"
              />
              <span className="block text-[10px] text-slate-400 mt-0.5">Linha #10</span>
            </div>
            <div className="text-center">
              <PlayerJersey
                club={previewRuntimeClub}
                shirtNumber={1}
                position="GOL"
                playerName="Goleiro"
                size="md"
              />
              <span className="block text-[10px] text-slate-400 mt-0.5">Goleiro #1</span>
            </div>
          </div>
        </div>

        {formError && (
          <div className="px-3.5 py-2.5 rounded-lg bg-rose-950/40 border border-rose-800/70 text-xs text-rose-200">
            {formError}
          </div>
        )}

        {savedNotice && (
          <div className="px-3.5 py-2.5 rounded-lg bg-emerald-950/40 border border-emerald-700/60 text-xs text-emerald-200 flex items-center gap-2">
            <Check className="w-4 h-4 text-emerald-400 shrink-0" aria-hidden="true" />
            <span>{savedNotice}</span>
          </div>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
          <div>
            <label className="block text-xs font-medium text-slate-300 mb-1">Nome do Clube</label>
            <input
              type="text"
              value={draft.nome}
              onChange={(e) => setDraft({ ...draft, nome: e.target.value })}
              placeholder="Ex: Flamengo"
              className="w-full min-h-[38px] bg-[#0B0F17] border border-slate-700/90 rounded-lg px-3 py-1.5 text-xs text-slate-100 focus:outline-none focus:border-emerald-500"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-300 mb-1">Nome Curto</label>
            <input
              type="text"
              value={draft.nomeCurto}
              onChange={(e) => setDraft({ ...draft, nomeCurto: e.target.value })}
              placeholder="Ex: Flamengo"
              className="w-full min-h-[38px] bg-[#0B0F17] border border-slate-700/90 rounded-lg px-3 py-1.5 text-xs text-slate-100 focus:outline-none focus:border-emerald-500"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-300 mb-1">Nome Completo</label>
            <input
              type="text"
              value={draft.nomeCompleto}
              onChange={(e) => setDraft({ ...draft, nomeCompleto: e.target.value })}
              placeholder="Ex: Clube de Regatas do Flamengo"
              className="w-full min-h-[38px] bg-[#0B0F17] border border-slate-700/90 rounded-lg px-3 py-1.5 text-xs text-slate-100 focus:outline-none focus:border-emerald-500"
            />
          </div>
          <div className="grid grid-cols-2 gap-2.5">
            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1">Sigla</label>
              <input
                type="text"
                maxLength={4}
                value={draft.sigla}
                onChange={(e) => setDraft({ ...draft, sigla: e.target.value.toUpperCase() })}
                className="w-full min-h-[38px] bg-[#0B0F17] border border-slate-700/90 rounded-lg px-3 py-1.5 text-xs font-mono uppercase text-slate-100 focus:outline-none focus:border-emerald-500"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1">ID Único</label>
              <input
                type="text"
                value={draft.id}
                disabled={!isCreating}
                onChange={(e) => setDraft({ ...draft, id: e.target.value })}
                className="w-full min-h-[38px] bg-[#0B0F17] border border-slate-800 disabled:opacity-60 rounded-lg px-3 py-1.5 text-xs font-mono text-slate-200 focus:outline-none focus:border-emerald-500"
              />
            </div>
          </div>
        </div>

        <ImageUrlField
          id="club-escudo-url"
          label="URL do Escudo do Clube"
          value={draft.escudoUrl ?? ''}
          onChange={(nextUrl) => setDraft({ ...draft, escudoUrl: nextUrl })}
          placeholder="https://upload.wikimedia.org/.../escudo.png"
          helperText="Deixe em branco para usar o escudo SVG desenhado com as cores e sigla do clube."
          renderPreview={(normalizedUrl) => (
            <ClubBadge
              club={{ ...previewRuntimeClub, escudoUrl: normalizedUrl, logoUrl: normalizedUrl }}
              size="md"
            />
          )}
        />

        {/* Cores + Padrão de Camisa/Escudo */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5 pt-2 border-t border-slate-800/80">
          <div>
            <label className="block text-xs font-medium text-slate-300 mb-1">Cor Primária</label>
            <div className="flex items-center gap-2">
              <input
                type="color"
                value={draft.corPrimaria}
                onChange={(e) => setDraft({ ...draft, corPrimaria: e.target.value })}
                className="w-9 h-9 rounded border border-slate-700 bg-transparent cursor-pointer"
              />
              <input
                type="text"
                value={draft.corPrimaria}
                onChange={(e) => setDraft({ ...draft, corPrimaria: e.target.value })}
                className="flex-1 min-h-[36px] bg-[#0B0F17] border border-slate-700/90 rounded-lg px-2.5 text-xs font-mono text-slate-100"
              />
            </div>
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-300 mb-1">Cor Secundária</label>
            <div className="flex items-center gap-2">
              <input
                type="color"
                value={draft.corSecundaria}
                onChange={(e) => setDraft({ ...draft, corSecundaria: e.target.value })}
                className="w-9 h-9 rounded border border-slate-700 bg-transparent cursor-pointer"
              />
              <input
                type="text"
                value={draft.corSecundaria}
                onChange={(e) => setDraft({ ...draft, corSecundaria: e.target.value })}
                className="flex-1 min-h-[36px] bg-[#0B0F17] border border-slate-700/90 rounded-lg px-2.5 text-xs font-mono text-slate-100"
              />
            </div>
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-300 mb-1">Cor Terciária</label>
            <div className="flex items-center gap-2">
              <input
                type="color"
                value={draft.corTerciaria || '#0F172A'}
                onChange={(e) => setDraft({ ...draft, corTerciaria: e.target.value })}
                className="w-9 h-9 rounded border border-slate-700 bg-transparent cursor-pointer"
              />
              <input
                type="text"
                value={draft.corTerciaria ?? ''}
                onChange={(e) => setDraft({ ...draft, corTerciaria: e.target.value })}
                className="flex-1 min-h-[36px] bg-[#0B0F17] border border-slate-700/90 rounded-lg px-2.5 text-xs font-mono text-slate-100"
              />
            </div>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
          <div>
            <label className="block text-xs font-medium text-slate-300 mb-1">Padrão da Camiseta</label>
            <select
              value={draft.padraoCamisa}
              onChange={(e) => setDraft({ ...draft, padraoCamisa: e.target.value as JerseyPattern })}
              className="w-full min-h-[38px] bg-[#0B0F17] border border-slate-700/90 rounded-lg px-3 py-1.5 text-xs text-slate-100"
            >
              {JERSEY_PATTERNS.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.label}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-300 mb-1">Padrão do Escudo Fallback</label>
            <select
              value={draft.padraoEscudo}
              onChange={(e) => setDraft({ ...draft, padraoEscudo: e.target.value as CrestPattern })}
              className="w-full min-h-[38px] bg-[#0B0F17] border border-slate-700/90 rounded-lg px-3 py-1.5 text-xs text-slate-100"
            >
              {CREST_PATTERNS.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.label}
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* Localização, Estádio, Divisão, Reputação e Orçamento */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5 pt-2 border-t border-slate-800/80">
          <div>
            <label className="block text-xs font-medium text-slate-300 mb-1">Cidade</label>
            <input
              type="text"
              value={draft.cidade}
              onChange={(e) => setDraft({ ...draft, cidade: e.target.value })}
              className="w-full min-h-[38px] bg-[#0B0F17] border border-slate-700/90 rounded-lg px-3 py-1.5 text-xs text-slate-100"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-300 mb-1">Estado / UF</label>
            <input
              type="text"
              maxLength={4}
              value={draft.estado}
              onChange={(e) => setDraft({ ...draft, estado: e.target.value.toUpperCase() })}
              className="w-full min-h-[38px] bg-[#0B0F17] border border-slate-700/90 rounded-lg px-3 py-1.5 text-xs font-mono uppercase text-slate-100"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-300 mb-1">País</label>
            <input
              type="text"
              value={draft.pais}
              onChange={(e) => setDraft({ ...draft, pais: e.target.value })}
              className="w-full min-h-[38px] bg-[#0B0F17] border border-slate-700/90 rounded-lg px-3 py-1.5 text-xs text-slate-100"
            />
          </div>
          <div className="sm:col-span-2">
            <label className="block text-xs font-medium text-slate-300 mb-1">Estádio</label>
            <input
              type="text"
              value={draft.estadio}
              onChange={(e) => setDraft({ ...draft, estadio: e.target.value })}
              className="w-full min-h-[38px] bg-[#0B0F17] border border-slate-700/90 rounded-lg px-3 py-1.5 text-xs text-slate-100"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-300 mb-1">
              Capacidade ({formatNumberBR(draft.capacidade)})
            </label>
            <input
              type="number"
              min={1000}
              max={120000}
              step={500}
              value={draft.capacidade}
              onChange={(e) => setDraft({ ...draft, capacidade: Number(e.target.value) })}
              className="w-full min-h-[38px] bg-[#0B0F17] border border-slate-700/90 rounded-lg px-3 py-1.5 text-xs font-mono tabular-nums text-slate-100"
            />
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
          <div>
            <label className="block text-xs font-medium text-slate-300 mb-1">Grupo / Divisão</label>
            <select
              value={draft.grupoPool}
              onChange={(e) => {
                const nextPool = e.target.value as ClubPoolGroup;
                setDraft({
                  ...draft,
                  grupoPool: nextPool,
                  divisao: nextPool === 'SERIE_A' ? 'A' : 'B',
                  ehClubeAuxiliar: nextPool !== 'SERIE_A' && nextPool !== 'SERIE_B',
                });
              }}
              className="w-full min-h-[38px] bg-[#0B0F17] border border-slate-700/90 rounded-lg px-3 py-1.5 text-xs text-slate-100"
            >
              <option value="SERIE_A">Série A (Jogável)</option>
              <option value="SERIE_B">Série B (Jogável)</option>
              <option value="ESTADUAL">Estadual / Copa do Brasil</option>
              <option value="CONMEBOL">CONMEBOL (Lib / Sula)</option>
              <option value="MUNDIAL">Mundial de Clubes</option>
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-300 mb-1">
              Reputação ({draft.reputacao}/99)
            </label>
            <input
              type="number"
              min={30}
              max={99}
              value={draft.reputacao}
              onChange={(e) => setDraft({ ...draft, reputacao: Number(e.target.value) })}
              className="w-full min-h-[38px] bg-[#0B0F17] border border-slate-700/90 rounded-lg px-3 py-1.5 text-xs font-mono tabular-nums text-slate-100"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-300 mb-1">
              Orçamento ({formatCurrencyBRL(draft.orcamentoInicial, true)})
            </label>
            <input
              type="number"
              min={250000}
              step={500000}
              value={draft.orcamentoInicial}
              onChange={(e) => setDraft({ ...draft, orcamentoInicial: Number(e.target.value) })}
              className="w-full min-h-[38px] bg-[#0B0F17] border border-slate-700/90 rounded-lg px-3 py-1.5 text-xs font-mono tabular-nums text-slate-100"
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 pt-4 border-t border-slate-800">
          {!isCreating ? (
            <button
              type="button"
              onClick={() => handleRequestDelete(draft)}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-rose-950/50 hover:bg-rose-900/60 border border-rose-800/70 text-xs font-medium text-rose-200 transition-colors cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
              Excluir Clube
            </button>
          ) : (
            <span className="text-xs text-slate-400">
              Clube será adicionado ao pacote atual.
            </span>
          )}

          <button
            type="submit"
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold text-xs transition-colors cursor-pointer"
          >
            <Check className="w-4 h-4" aria-hidden="true" />
            {isCreating ? 'Criar Clube' : 'Salvar Alterações'}
          </button>
        </div>
      </form>

      {/* Safe Delete Impact Modal */}
      {deleteTarget && (
        <div
          className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="bg-[#121824] border border-slate-700 rounded-xl max-w-md w-full p-5 space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <AlertTriangle className="w-5 h-5 text-amber-400 shrink-0" aria-hidden="true" />
                <h3 className="text-sm font-bold text-slate-100">
                  Confirmar Exclusão de {deleteTarget.club.nome}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setDeleteTarget(null)}
                className="text-slate-400 hover:text-slate-200 cursor-pointer"
              >
                <X className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>

            <div className="space-y-2 text-xs text-slate-300">
              <p>
                Jogadores afetados (serão movidos para Agente Livre):{' '}
                <strong className="font-mono text-slate-100">
                  {deleteTarget.impact.affectedPlayersCount}
                </strong>
              </p>
              {deleteTarget.impact.affectedCompetitionNames.length > 0 && (
                <p>
                  Competições onde o clube está inscrito:{' '}
                  <strong className="text-amber-300">
                    {deleteTarget.impact.affectedCompetitionNames.join(', ')}
                  </strong>
                </p>
              )}
              {deleteTarget.impact.warnings.map((w, idx) => (
                <div
                  key={idx}
                  className="px-2.5 py-2 rounded-md bg-amber-950/40 border border-amber-700/60 text-amber-200"
                >
                  {w}
                </div>
              ))}
            </div>

            <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-800">
              <button
                type="button"
                onClick={() => setDeleteTarget(null)}
                className="px-3 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-medium text-slate-200 cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={handleConfirmDelete}
                className="px-3.5 py-2 rounded-lg bg-rose-600 hover:bg-rose-500 text-xs font-semibold text-white cursor-pointer"
              >
                Excluir e Mover Jogadores
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
