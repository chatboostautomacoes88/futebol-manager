import React, { useMemo, useState } from 'react';
import { AlertTriangle, Check, Plus, Search, Trophy, X } from 'lucide-react';
import {
  EditableCompetitionRecord,
  editableClubToRuntimeClub,
  SeasonDataPack,
  SeasonTransitionConfig,
} from '../../../engine/dataPackEngine';
import { validateImageUrl } from '../../../engine/formatters';
import { ClubBadge } from '../../ClubBadge';
import { CompetitionLogo, CompetitionTrophyIcon } from '../../CompetitionBadge';
import { ImageUrlField } from './ImageUrlField';

interface CompetitionsSeasonTabProps {
  pack: SeasonDataPack;
  onSaveCompetition: (comp: EditableCompetitionRecord) => void;
  onApplySeasonTransitions: (config: SeasonTransitionConfig) => void;
}

export function CompetitionsSeasonTab({
  pack,
  onSaveCompetition,
  onApplySeasonTransitions,
}: CompetitionsSeasonTabProps) {
  const [subMode, setSubMode] = useState<'competitions' | 'season'>('competitions');
  const [selectedCompKey, setSelectedCompKey] = useState<string>(
    () => pack.competitions[0]?.key ?? ''
  );
  const [draft, setDraft] = useState<EditableCompetitionRecord | null>(() =>
    pack.competitions[0] ? { ...pack.competitions[0], clubIds: [...pack.competitions[0].clubIds] } : null
  );
  const [clubPickerSearch, setClubPickerSearch] = useState('');
  const [compNotice, setCompNotice] = useState<string | null>(null);
  const [compError, setCompError] = useState<string | null>(null);

  const [seasonDraft, setSeasonDraft] = useState<SeasonTransitionConfig>(() => ({
    promovidosSerieBIds: [...pack.seasonConfig.promovidosSerieBIds],
    rebaixadosSerieAIds: [...pack.seasonConfig.rebaixadosSerieAIds],
    libertadoresBrIds: [...pack.seasonConfig.libertadoresBrIds],
    sulAmericanaBrIds: [...pack.seasonConfig.sulAmericanaBrIds],
    supercopaIds: [...pack.seasonConfig.supercopaIds],
    recopaIds: [...pack.seasonConfig.recopaIds],
  }));
  const [seasonNotice, setSeasonNotice] = useState<string | null>(null);

  const clubMap = useMemo(() => {
    const map = new Map<string, ReturnType<typeof editableClubToRuntimeClub>>();
    for (const c of pack.clubs) {
      map.set(c.id, editableClubToRuntimeClub(c));
    }
    return map;
  }, [pack.clubs]);

  const serieAClubs = useMemo(
    () => pack.clubs.filter((c) => !c.ehClubeAuxiliar && c.divisao === 'A').sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR')),
    [pack.clubs]
  );
  const serieBClubs = useMemo(
    () => pack.clubs.filter((c) => !c.ehClubeAuxiliar && c.divisao === 'B').sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR')),
    [pack.clubs]
  );
  const allPlayableClubs = useMemo(
    () => pack.clubs.filter((c) => !c.ehClubeAuxiliar).sort((a, b) => b.reputacao - a.reputacao),
    [pack.clubs]
  );
  const conmebolEligibleClubs = useMemo(
    () =>
      pack.clubs
        .filter((c) => !c.ehClubeAuxiliar || c.grupoPool === 'CONMEBOL')
        .sort((a, b) => b.reputacao - a.reputacao),
    [pack.clubs]
  );

  const handleSelectComp = (comp: EditableCompetitionRecord) => {
    setSelectedCompKey(comp.key);
    setDraft({
      ...comp,
      logoUrl: comp.logoUrl ?? '',
      trofeuUrl: comp.trofeuUrl ?? '',
      clubIds: [...comp.clubIds],
    });
    setCompNotice(null);
    setCompError(null);
  };

  const availableClubsToAdd = useMemo(() => {
    if (!draft) return [];
    const currentSet = new Set(draft.clubIds);
    const q = clubPickerSearch.trim().toLowerCase();
    return pack.clubs
      .filter((c) => {
        if (currentSet.has(c.id)) return false;
        if (!q) return true;
        return (
          c.nome.toLowerCase().includes(q) ||
          c.sigla.toLowerCase().includes(q) ||
          c.estado.toLowerCase().includes(q) ||
          c.pais.toLowerCase().includes(q)
        );
      })
      .sort((a, b) => b.reputacao - a.reputacao)
      .slice(0, 40);
  }, [draft, pack.clubs, clubPickerSearch]);

  const handleAddParticipant = (clubId: string) => {
    if (!draft || draft.clubIds.includes(clubId)) return;
    setDraft({ ...draft, clubIds: [...draft.clubIds, clubId] });
  };

  const handleRemoveParticipant = (clubId: string) => {
    if (!draft) return;
    setDraft({ ...draft, clubIds: draft.clubIds.filter((id) => id !== clubId) });
  };

  const handleSaveComp = (e: React.FormEvent) => {
    e.preventDefault();
    if (!draft) return;
    setCompError(null);
    setCompNotice(null);

    if (!draft.nome.trim()) {
      setCompError('Informe o nome da competição.');
      return;
    }

    const logoCheck = validateImageUrl(draft.logoUrl ?? '');
    if (!logoCheck.valid) {
      setCompError(`Logo da competição: ${logoCheck.error}`);
      return;
    }
    const trophyCheck = validateImageUrl(draft.trofeuUrl ?? '');
    if (!trophyCheck.valid) {
      setCompError(`Foto do troféu: ${trophyCheck.error}`);
      return;
    }

    const uniqueClubIds = Array.from(new Set(draft.clubIds));
    const saved: EditableCompetitionRecord = {
      ...draft,
      nome: draft.nome.trim(),
      nomeCurto: draft.nomeCurto.trim() || draft.nome.trim(),
      formato: draft.formato.trim() || 'Mata-mata',
      numeroParticipantes: Math.max(2, Math.round(Number(draft.numeroParticipantes) || uniqueClubIds.length)),
      logoUrl: logoCheck.normalizedUrl || undefined,
      trofeuUrl: trophyCheck.normalizedUrl || undefined,
      clubIds: uniqueClubIds,
    };
    onSaveCompetition(saved);
    setDraft({
      ...saved,
      logoUrl: saved.logoUrl ?? '',
      trofeuUrl: saved.trofeuUrl ?? '',
    });
    setCompNotice(`Competição "${saved.nome}" salva no pacote.`);
  };

  const toggleSeasonId = (
    field: keyof SeasonTransitionConfig,
    clubId: string,
    maxCount: number
  ) => {
    setSeasonNotice(null);
    setSeasonDraft((prev) => {
      const current = prev[field];
      if (current.includes(clubId)) {
        return { ...prev, [field]: current.filter((id) => id !== clubId) };
      }
      if (current.length >= maxCount) {
        return prev;
      }
      return { ...prev, [field]: [...current, clubId] };
    });
  };

  const handleApplySeason = () => {
    onApplySeasonTransitions(seasonDraft);
    setSeasonNotice(
      'Configuração de temporada aplicada: divisões, vagas continentais, Supercopa e Recopa atualizadas sem recriar clubes.'
    );
  };

  return (
    <div className="space-y-4">
      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={() => setSubMode('competitions')}
          className={`px-3.5 py-2 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
            subMode === 'competitions'
              ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/40'
              : 'bg-[#121824] text-slate-300 border border-slate-800 hover:text-white'
          }`}
        >
          Competições, Logos, Troféus e Participantes ({pack.competitions.length})
        </button>
        <button
          type="button"
          onClick={() => setSubMode('season')}
          className={`px-3.5 py-2 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
            subMode === 'season'
              ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/40'
              : 'bg-[#121824] text-slate-300 border border-slate-800 hover:text-white'
          }`}
        >
          Configurar Temporada (Acesso, Descenso e Vagas)
        </button>
      </div>

      {subMode === 'competitions' ? (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          {/* Competition list */}
          <div className="lg:col-span-4 bg-[#121824] border border-slate-800 rounded-xl overflow-hidden divide-y divide-slate-800/70 max-h-[680px] overflow-y-auto">
            {pack.competitions.map((comp) => {
              const active = comp.key === selectedCompKey;
              const mismatch = comp.clubIds.length !== comp.numeroParticipantes;
              return (
                <button
                  key={comp.key}
                  type="button"
                  onClick={() => handleSelectComp(comp)}
                  className={`w-full text-left px-3.5 py-3 flex items-center gap-3 transition-colors cursor-pointer ${
                    active ? 'bg-emerald-500/10' : 'hover:bg-slate-800/40'
                  }`}
                >
                  <CompetitionLogo
                    competition={{
                      id: comp.key,
                      nome: comp.nome,
                      nomeCurto: comp.nomeCurto,
                      sigla: comp.sigla,
                      categoria: comp.categoria,
                      divisao: comp.divisao,
                      corDestaque: comp.corDestaque,
                      logoUrl: comp.logoUrl,
                    }}
                    size="sm"
                  />
                  <div className="min-w-0 flex-1">
                    <div className="text-xs font-semibold text-slate-100 truncate">
                      {comp.nome}
                    </div>
                    <div className="flex items-center justify-between gap-2 text-[11px] mt-0.5">
                      <span className="text-slate-400 truncate">{comp.formato}</span>
                      <span
                        className={`font-mono tabular-nums shrink-0 ${
                          mismatch ? 'text-amber-400 font-semibold' : 'text-slate-400'
                        }`}
                      >
                        {comp.clubIds.length}/{comp.numeroParticipantes}
                      </span>
                    </div>
                  </div>
                </button>
              );
            })}
          </div>

          {/* Competition editor */}
          {draft && (
            <form
              onSubmit={handleSaveComp}
              className="lg:col-span-8 bg-[#121824] border border-slate-800 rounded-xl p-5 space-y-5"
            >
              <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-slate-800">
                <div className="flex items-center gap-3">
                  <CompetitionLogo
                    competition={{
                      id: draft.key,
                      nome: draft.nome,
                      nomeCurto: draft.nomeCurto,
                      sigla: draft.sigla,
                      categoria: draft.categoria,
                      divisao: draft.divisao,
                      corDestaque: draft.corDestaque,
                      logoUrl: draft.logoUrl || undefined,
                    }}
                    size="lg"
                  />
                  <div>
                    <h3 className="text-base font-bold text-slate-100">{draft.nome}</h3>
                    <p className="text-xs text-slate-400">
                      Chave: <span className="font-mono text-slate-300">{draft.key}</span> ·{' '}
                      {draft.categoria}
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-2 bg-[#0B0F17] border border-slate-800 rounded-lg px-3 py-2">
                  <CompetitionTrophyIcon
                    competition={{
                      id: draft.key,
                      nome: draft.nome,
                      nomeCurto: draft.nomeCurto || draft.nome,
                      sigla: draft.sigla,
                      categoria: draft.categoria,
                      divisao: draft.divisao,
                      corDestaque: draft.corDestaque,
                      trofeuUrl: draft.trofeuUrl || undefined,
                    }}
                    size="lg"
                    showFallbackLabel
                  />
                </div>
              </div>

              {compError && (
                <div className="px-3.5 py-2.5 rounded-lg bg-rose-950/40 border border-rose-800/70 text-xs text-rose-200">
                  {compError}
                </div>
              )}
              {compNotice && (
                <div className="px-3.5 py-2.5 rounded-lg bg-emerald-950/40 border border-emerald-700/60 text-xs text-emerald-200 flex items-center gap-2">
                  <Check className="w-4 h-4 text-emerald-400 shrink-0" aria-hidden="true" />
                  <span>{compNotice}</span>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">
                    Nome da Competição
                  </label>
                  <input
                    type="text"
                    value={draft.nome}
                    onChange={(e) => setDraft({ ...draft, nome: e.target.value })}
                    className="w-full min-h-[38px] bg-[#0B0F17] border border-slate-700/90 rounded-lg px-3 py-1.5 text-xs text-slate-100"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">
                    Nome Curto
                  </label>
                  <input
                    type="text"
                    value={draft.nomeCurto}
                    onChange={(e) => setDraft({ ...draft, nomeCurto: e.target.value })}
                    className="w-full min-h-[38px] bg-[#0B0F17] border border-slate-700/90 rounded-lg px-3 py-1.5 text-xs text-slate-100"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">Formato</label>
                  <input
                    type="text"
                    value={draft.formato}
                    onChange={(e) => setDraft({ ...draft, formato: e.target.value })}
                    className="w-full min-h-[38px] bg-[#0B0F17] border border-slate-700/90 rounded-lg px-3 py-1.5 text-xs text-slate-100"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">
                    Número de Participantes
                  </label>
                  <input
                    type="number"
                    min={2}
                    max={64}
                    value={draft.numeroParticipantes}
                    onChange={(e) =>
                      setDraft({ ...draft, numeroParticipantes: Number(e.target.value) })
                    }
                    className="w-full min-h-[38px] bg-[#0B0F17] border border-slate-700/90 rounded-lg px-3 py-1.5 text-xs font-mono tabular-nums text-slate-100"
                  />
                </div>
              </div>

              <div className="space-y-4 pt-2 border-t border-slate-800/80">
                <ImageUrlField
                  id="comp-logo-url"
                  label="URL do Logo da Competição"
                  value={draft.logoUrl ?? ''}
                  onChange={(url) => setDraft({ ...draft, logoUrl: url })}
                  placeholder="https://exemplo.com/logo-competicao.png"
                  helperText="Em caso de erro ou campo vazio, exibe um selo SVG com a sigla da competição."
                  renderPreview={(normalizedUrl) => (
                    <CompetitionLogo
                      competition={{
                        id: draft.key,
                        nome: draft.nome,
                        nomeCurto: draft.nomeCurto,
                        sigla: draft.sigla,
                        categoria: draft.categoria,
                        divisao: draft.divisao,
                        corDestaque: draft.corDestaque,
                        logoUrl: normalizedUrl,
                      }}
                      size="md"
                    />
                  )}
                />

                <ImageUrlField
                  id="comp-trophy-url"
                  label="URL da Foto do Troféu"
                  value={draft.trofeuUrl ?? ''}
                  onChange={(url) => setDraft({ ...draft, trofeuUrl: url })}
                  placeholder="https://exemplo.com/trofeu.png"
                  helperText="Exibido na tela da competição, na conquista de título e na sala de troféus."
                  renderPreview={(normalizedUrl) => (
                    <CompetitionTrophyIcon
                      competition={{
                        id: draft.key,
                        nome: draft.nome,
                        nomeCurto: draft.nomeCurto || draft.nome,
                        sigla: draft.sigla,
                        categoria: draft.categoria,
                        divisao: draft.divisao,
                        corDestaque: draft.corDestaque,
                        trofeuUrl: normalizedUrl,
                      }}
                      size="md"
                    />
                  )}
                />
              </div>

              {/* Participant Picker */}
              <div className="pt-3 border-t border-slate-800/80 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h4 className="text-xs font-semibold text-slate-200">
                    Clubes Participantes ({draft.clubIds.length} / {draft.numeroParticipantes})
                  </h4>
                  {draft.clubIds.length !== draft.numeroParticipantes && (
                    <span className="inline-flex items-center gap-1 text-[11px] text-amber-300">
                      <AlertTriangle className="w-3.5 h-3.5" aria-hidden="true" />
                      Contagem diferente do esperado ({draft.numeroParticipantes})
                    </span>
                  )}
                </div>

                {/* Selected Clubs Grid */}
                <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-2 max-h-56 overflow-y-auto p-2 bg-[#0B0F17] border border-slate-800 rounded-lg">
                  {draft.clubIds.map((id) => {
                    const club = clubMap.get(id);
                    return (
                      <div
                        key={id}
                        className="flex items-center justify-between gap-2 px-2 py-1.5 rounded-md bg-[#121824] border border-slate-800 text-xs"
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          {club && <ClubBadge club={club} size="xs" />}
                          <span className="text-slate-200 truncate">
                            {club ? club.nome : id}
                          </span>
                        </div>
                        <button
                          type="button"
                          onClick={() => handleRemoveParticipant(id)}
                          aria-label={`Remover ${club?.nome ?? id}`}
                          className="text-slate-400 hover:text-rose-400 shrink-0 cursor-pointer"
                        >
                          <X className="w-3.5 h-3.5" aria-hidden="true" />
                        </button>
                      </div>
                    );
                  })}
                </div>

                {/* Add Club Picker */}
                <div className="space-y-2">
                  <div className="relative">
                    <Search
                      className="w-3.5 h-3.5 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                      aria-hidden="true"
                    />
                    <input
                      type="text"
                      value={clubPickerSearch}
                      onChange={(e) => setClubPickerSearch(e.target.value)}
                      placeholder="Adicionar clube à competição (busque por nome, estado ou país)..."
                      className="w-full min-h-[36px] bg-[#0B0F17] border border-slate-800 rounded-lg pl-8 pr-3 py-1.5 text-xs text-slate-100 placeholder:text-slate-500"
                    />
                  </div>
                  <div className="flex flex-wrap gap-1.5 max-h-28 overflow-y-auto">
                    {availableClubsToAdd.map((c) => (
                      <button
                        key={c.id}
                        type="button"
                        onClick={() => handleAddParticipant(c.id)}
                        className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-slate-800/80 hover:bg-emerald-500/20 border border-slate-700 hover:border-emerald-500/50 text-[11px] text-slate-200 transition-colors cursor-pointer"
                      >
                        <Plus className="w-3 h-3 text-emerald-400" aria-hidden="true" />
                        <span>{c.nome}</span>
                        <span className="text-slate-500 font-mono">({c.estado || c.pais.slice(0, 3)})</span>
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              <div className="flex justify-end pt-3 border-t border-slate-800">
                <button
                  type="submit"
                  className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold text-xs cursor-pointer"
                >
                  <Check className="w-4 h-4" aria-hidden="true" />
                  Salvar Competição
                </button>
              </div>
            </form>
          )}
        </div>
      ) : (
        /* Season Transition Panel */
        <div className="bg-[#121824] border border-slate-800 rounded-xl p-5 space-y-6">
          <div>
            <h3 className="text-base font-bold text-slate-100 flex items-center gap-2">
              <Trophy className="w-4 h-4 text-emerald-400" aria-hidden="true" />
              Configuração de Temporada ({pack.name})
            </h3>
            <p className="text-xs text-slate-400 mt-1">
              Ajuste quem subiu da Série B, quem caiu da Série A e os classificados brasileiros para Libertadores, Sul-Americana, Supercopa e Recopa sem recriar clubes.
            </p>
          </div>

          {seasonNotice && (
            <div className="px-3.5 py-2.5 rounded-lg bg-emerald-950/40 border border-emerald-700/60 text-xs text-emerald-200 flex items-center gap-2">
              <Check className="w-4 h-4 text-emerald-400 shrink-0" aria-hidden="true" />
              <span>{seasonNotice}</span>
            </div>
          )}

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            {/* Rebaixados da Série A */}
            <div className="bg-[#0B0F17] border border-slate-800 rounded-xl p-4 space-y-2.5">
              <div className="flex items-center justify-between">
                <h4 className="text-xs font-semibold text-rose-300">
                  Caem para Série B ({seasonDraft.rebaixadosSerieAIds.length}/4)
                </h4>
                <span className="text-[11px] text-slate-500">Clubes atualmente na Série A</span>
              </div>
              <div className="flex flex-wrap gap-1.5 max-h-44 overflow-y-auto">
                {serieAClubs.map((c) => {
                  const selected = seasonDraft.rebaixadosSerieAIds.includes(c.id);
                  return (
                    <button
                      key={c.id}
                      type="button"
                      onClick={() => toggleSeasonId('rebaixadosSerieAIds', c.id, 4)}
                      className={`px-2.5 py-1 rounded-md text-xs border transition-colors cursor-pointer ${
                        selected
                          ? 'bg-rose-500/20 border-rose-500 text-rose-200 font-semibold'
                          : 'bg-[#121824] border-slate-800 text-slate-300 hover:border-slate-700'
                      }`}
                    >
                      {c.nome}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Promovidos da Série B */}
            <div className="bg-[#0B0F17] border border-slate-800 rounded-xl p-4 space-y-2.5">
              <div className="flex items-center justify-between">
                <h4 className="text-xs font-semibold text-emerald-300">
                  Sobem para Série A ({seasonDraft.promovidosSerieBIds.length}/4)
                </h4>
                <span className="text-[11px] text-slate-500">Clubes atualmente na Série B</span>
              </div>
              <div className="flex flex-wrap gap-1.5 max-h-44 overflow-y-auto">
                {serieBClubs.map((c) => {
                  const selected = seasonDraft.promovidosSerieBIds.includes(c.id);
                  return (
                    <button
                      key={c.id}
                      type="button"
                      onClick={() => toggleSeasonId('promovidosSerieBIds', c.id, 4)}
                      className={`px-2.5 py-1 rounded-md text-xs border transition-colors cursor-pointer ${
                        selected
                          ? 'bg-emerald-500/20 border-emerald-500 text-emerald-200 font-semibold'
                          : 'bg-[#121824] border-slate-800 text-slate-300 hover:border-slate-700'
                      }`}
                    >
                      {c.nome}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Classificados Brasileiros Libertadores */}
            <div className="bg-[#0B0F17] border border-slate-800 rounded-xl p-4 space-y-2.5">
              <div className="flex items-center justify-between">
                <h4 className="text-xs font-semibold text-amber-300">
                  Brasileiros na Libertadores ({seasonDraft.libertadoresBrIds.length}/8)
                </h4>
                <span className="text-[11px] text-slate-500">Substitui vagas BR da Libertadores</span>
              </div>
              <div className="flex flex-wrap gap-1.5 max-h-44 overflow-y-auto">
                {allPlayableClubs.map((c) => {
                  const selected = seasonDraft.libertadoresBrIds.includes(c.id);
                  return (
                    <button
                      key={c.id}
                      type="button"
                      onClick={() => toggleSeasonId('libertadoresBrIds', c.id, 8)}
                      className={`px-2.5 py-1 rounded-md text-xs border transition-colors cursor-pointer ${
                        selected
                          ? 'bg-amber-500/20 border-amber-500 text-amber-200 font-semibold'
                          : 'bg-[#121824] border-slate-800 text-slate-300 hover:border-slate-700'
                      }`}
                    >
                      {c.nome}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Classificados Brasileiros Sul-Americana */}
            <div className="bg-[#0B0F17] border border-slate-800 rounded-xl p-4 space-y-2.5">
              <div className="flex items-center justify-between">
                <h4 className="text-xs font-semibold text-sky-300">
                  Brasileiros na Sul-Americana ({seasonDraft.sulAmericanaBrIds.length}/8)
                </h4>
                <span className="text-[11px] text-slate-500">Substitui vagas BR da Sul-Americana</span>
              </div>
              <div className="flex flex-wrap gap-1.5 max-h-44 overflow-y-auto">
                {allPlayableClubs.map((c) => {
                  const selected = seasonDraft.sulAmericanaBrIds.includes(c.id);
                  return (
                    <button
                      key={c.id}
                      type="button"
                      onClick={() => toggleSeasonId('sulAmericanaBrIds', c.id, 8)}
                      className={`px-2.5 py-1 rounded-md text-xs border transition-colors cursor-pointer ${
                        selected
                          ? 'bg-sky-500/20 border-sky-500 text-sky-200 font-semibold'
                          : 'bg-[#121824] border-slate-800 text-slate-300 hover:border-slate-700'
                      }`}
                    >
                      {c.nome}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Supercopa */}
            <div className="bg-[#0B0F17] border border-slate-800 rounded-xl p-4 space-y-2.5">
              <h4 className="text-xs font-semibold text-amber-200">
                Supercopa do Brasil ({seasonDraft.supercopaIds.length}/2)
              </h4>
              <div className="flex flex-wrap gap-1.5 max-h-36 overflow-y-auto">
                {allPlayableClubs.slice(0, 24).map((c) => {
                  const selected = seasonDraft.supercopaIds.includes(c.id);
                  return (
                    <button
                      key={c.id}
                      type="button"
                      onClick={() => toggleSeasonId('supercopaIds', c.id, 2)}
                      className={`px-2.5 py-1 rounded-md text-xs border transition-colors cursor-pointer ${
                        selected
                          ? 'bg-amber-500/20 border-amber-400 text-amber-200 font-semibold'
                          : 'bg-[#121824] border-slate-800 text-slate-300 hover:border-slate-700'
                      }`}
                    >
                      {c.nome}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Recopa */}
            <div className="bg-[#0B0F17] border border-slate-800 rounded-xl p-4 space-y-2.5">
              <h4 className="text-xs font-semibold text-sky-200">
                Recopa Sul-Americana ({seasonDraft.recopaIds.length}/2)
              </h4>
              <div className="flex flex-wrap gap-1.5 max-h-36 overflow-y-auto">
                {conmebolEligibleClubs.slice(0, 32).map((c) => {
                  const selected = seasonDraft.recopaIds.includes(c.id);
                  return (
                    <button
                      key={c.id}
                      type="button"
                      onClick={() => toggleSeasonId('recopaIds', c.id, 2)}
                      className={`px-2.5 py-1 rounded-md text-xs border transition-colors cursor-pointer ${
                        selected
                          ? 'bg-sky-500/20 border-sky-400 text-sky-200 font-semibold'
                          : 'bg-[#121824] border-slate-800 text-slate-300 hover:border-slate-700'
                      }`}
                    >
                      {c.nome}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-4 border-t border-slate-800">
            <span className="text-xs text-slate-400">
              Para trocar divisões sem desequilibrar 20/20, selecione a mesma quantidade em Sobem e Caem.
            </span>
            <button
              type="button"
              onClick={handleApplySeason}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold text-xs cursor-pointer"
            >
              <Check className="w-4 h-4" aria-hidden="true" />
              Aplicar Configuração da Temporada
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
