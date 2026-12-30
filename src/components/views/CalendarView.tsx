import { Fragment, useMemo, useState } from 'react';
import { CalendarDays, ChevronDown, ChevronLeft, ChevronRight, ChevronUp, MapPin } from 'lucide-react';
import { CareerSave, Club, Competition, Fixture } from '../../types';
import { buildAllClubsMap } from '../../engine/clubResolver';
import { formatDateBR, formatDateShortBR } from '../../engine/formatters';
import { ClubBadge } from '../ClubBadge';
import { CompetitionBadge, CompetitionTrophyIcon } from '../CompetitionBadge';
import { ScrollableTabs } from '../ScrollableTabs';

interface CalendarViewProps {
  career: CareerSave;
  userClub: Club;
}

function diffDaysISO(fromIso: string, toIso: string): number {
  const [fy, fm, fd] = fromIso.split('-').map(Number);
  const [ty, tm, td] = toIso.split('-').map(Number);
  const fromUtc = Date.UTC(fy, fm - 1, fd);
  const toUtc = Date.UTC(ty, tm - 1, td);
  return Math.round((toUtc - fromUtc) / 86400000);
}

function formatFixtureStageLabel(fixture: Fixture, comp?: Competition): string {
  if (fixture.fase && fixture.fase !== '1º Turno' && fixture.fase !== '2º Turno') {
    const leg = fixture.perna === 1 ? ' · Ida' : fixture.perna === 2 ? ' · Volta' : '';
    const grp = fixture.grupo ? ` · ${fixture.grupo}` : '';
    return `${fixture.fase}${grp}${leg}`;
  }
  return `${comp?.nomeCurto ?? ''} · R${fixture.rodada}`;
}

export function CalendarView({ career, userClub }: CalendarViewProps) {
  const [mode, setMode] = useState<'club' | 'round'>('club');
  const [venueFilter, setVenueFilter] = useState<'ALL' | 'HOME' | 'AWAY'>('ALL');
  const [compFilter, setCompFilter] = useState<string>('ALL');
  const [expandedFixtureId, setExpandedFixtureId] = useState<string | null>(null);

  const userLeagueComp = useMemo(
    () =>
      career.temporada.competicoes.find(
        (c) => c.tipo === 'LEAGUE' && c.divisao === userClub.divisao
      ) ?? career.temporada.competicoes[0],
    [career.temporada.competicoes, userClub.divisao]
  );

  const [selectedCompId, setSelectedCompId] = useState<string>(userLeagueComp.id);
  const [selectedRound, setSelectedRound] = useState<number>(1);

  const clubMap = useMemo(
    () => buildAllClubsMap(career.clubes, career.clubesAuxiliares),
    [career.clubes, career.clubesAuxiliares]
  );

  const compMap = useMemo(
    () => new Map(career.temporada.competicoes.map((c) => [c.id, c])),
    [career.temporada.competicoes]
  );

  const userComps = useMemo(() => {
    const ids = new Set<string>();
    for (const f of career.temporada.partidas) {
      if (f.homeClubId === userClub.id || f.awayClubId === userClub.id) {
        ids.add(f.competitionId);
      }
    }
    return career.temporada.competicoes.filter((c) => ids.has(c.id));
  }, [career.temporada.partidas, career.temporada.competicoes, userClub.id]);

  const allClubFixtures = useMemo(() => {
    return career.temporada.partidas
      .filter((f) => f.homeClubId === userClub.id || f.awayClubId === userClub.id)
      .sort((a, b) => a.data.localeCompare(b.data) || a.horario.localeCompare(b.horario));
  }, [career.temporada.partidas, userClub.id]);

  const upcomingTimeline = useMemo(() => {
    return allClubFixtures.filter((f) => f.status === 'AGENDADO').slice(0, 8);
  }, [allClubFixtures]);

  const clubFixtures = useMemo(() => {
    return allClubFixtures.filter((f) => {
      if (compFilter !== 'ALL' && f.competitionId !== compFilter) return false;
      if (venueFilter === 'HOME') return f.homeClubId === userClub.id;
      if (venueFilter === 'AWAY') return f.awayClubId === userClub.id;
      return true;
    });
  }, [allClubFixtures, compFilter, venueFilter, userClub.id]);

  const selectedComp = compMap.get(selectedCompId) ?? userLeagueComp;

  const availableRoundsForSelectedComp = useMemo(() => {
    const set = new Set<number>();
    for (const f of career.temporada.partidas) {
      if (f.competitionId === selectedComp.id) set.add(f.rodada);
    }
    return Array.from(set).sort((a, b) => a - b);
  }, [career.temporada.partidas, selectedComp.id]);

  const effectiveRound = availableRoundsForSelectedComp.includes(selectedRound)
    ? selectedRound
    : availableRoundsForSelectedComp[0] ?? 1;

  const roundFixtures = useMemo(() => {
    return career.temporada.partidas
      .filter((f) => f.competitionId === selectedComp.id && f.rodada === effectiveRound)
      .sort((a, b) => a.data.localeCompare(b.data) || a.horario.localeCompare(b.horario));
  }, [career.temporada.partidas, selectedComp.id, effectiveRound]);

  const nextScheduledId = upcomingTimeline[0]?.id;

  return (
    <div className="space-y-6">
      {/* Visual Timeline of Upcoming Matches */}
      {upcomingTimeline.length > 0 && (
        <section className="bg-[#121824] border border-slate-800 rounded-xl p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-sm font-semibold text-slate-100 inline-flex items-center gap-2">
              <CalendarDays className="w-4 h-4 text-emerald-400" />
              Linha do Tempo — Próximas Partidas do {userClub.nome}
            </h2>
            <span className="text-xs text-slate-400 font-mono tabular-nums">
              {upcomingTimeline.length} compromissos à frente · Sem choques de data
            </span>
          </div>

          <ScrollableTabs fadeBgClass="from-[#121824]" scrollClassName="pb-1" ariaLabel="Linha do tempo de jogos">
            <div className="flex items-stretch gap-3 min-w-max">
              {upcomingTimeline.map((fixture, idx) => {
                const isHome = fixture.homeClubId === userClub.id;
                const opponent = clubMap.get(isHome ? fixture.awayClubId : fixture.homeClubId);
                const comp = compMap.get(fixture.competitionId);
                if (!opponent) return null;

                const daysAway = diffDaysISO(career.temporada.dataAtual, fixture.data);
                const relativeLabel =
                  daysAway <= 0 ? 'Hoje' : daysAway === 1 ? 'Amanhã' : `Em ${daysAway}d`;
                const isNext = idx === 0;

                return (
                  <div
                    key={fixture.id}
                    className={`w-56 shrink-0 rounded-xl border p-3.5 flex flex-col justify-between gap-3 transition-colors ${
                      isNext
                        ? 'bg-emerald-500/10 border-emerald-500/40'
                        : 'bg-[#0B0F17] border-slate-800 hover:border-slate-700'
                    }`}
                  >
                    {/* Header: Competition Emblem + Relative Date */}
                    <div className="flex items-center justify-between gap-2">
                      <CompetitionBadge competition={comp} size="xs" />
                      <span
                        className={`font-mono text-[10px] font-semibold tabular-nums ${
                          isNext ? 'text-emerald-400' : 'text-slate-400'
                        }`}
                      >
                        {relativeLabel}
                      </span>
                    </div>

                    {/* Opponent */}
                    <div className="flex items-center gap-2.5 min-w-0">
                      <ClubBadge club={opponent} size="sm" />
                      <div className="min-w-0">
                        <div className="text-xs font-semibold text-slate-100 truncate">
                          {opponent.nome}
                        </div>
                        <div className="text-[11px] text-slate-400 truncate">
                          <span className={isHome ? 'text-emerald-400 font-mono' : 'text-slate-400 font-mono'}>
                            {isHome ? 'CASA' : 'FORA'}
                          </span>
                          {' · '}
                          {formatFixtureStageLabel(fixture, comp)}
                        </div>
                      </div>
                    </div>

                    {/* Date + Venue Footer */}
                    <div className="pt-2 border-t border-slate-800/80 flex items-center justify-between text-[11px] text-slate-400 font-mono tabular-nums">
                      <span>
                        {formatDateShortBR(fixture.data)} {fixture.horario}
                      </span>
                      <span className="truncate max-w-[96px] text-slate-500 font-sans">
                        {fixture.estadio}
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          </ScrollableTabs>
        </section>
      )}

      {/* Mode & Filter Bar */}
      <section className="bg-[#121824] border border-slate-800 rounded-xl p-3.5 sm:p-4 flex flex-col sm:flex-row sm:flex-wrap sm:items-center justify-between gap-3">
        <ScrollableTabs
          fadeBgClass="from-[#0B0F17]"
          className="bg-[#0B0F17] rounded-lg border border-slate-800/80 p-1 w-full sm:w-auto"
          ariaLabel="Modo do calendário"
        >
          <div className="flex items-center gap-1 min-w-max">
            <button
              type="button"
              onClick={() => setMode('club')}
              className={`px-3 sm:px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                mode === 'club' ? 'bg-slate-800 text-slate-100' : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              Calendário do {userClub.nome} ({clubFixtures.length})
            </button>
            <button
              type="button"
              onClick={() => setMode('round')}
              className={`px-3 sm:px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                mode === 'round' ? 'bg-slate-800 text-slate-100' : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              Todas as Competições
            </button>
          </div>
        </ScrollableTabs>

        {mode === 'club' ? (
          <div className="flex flex-wrap items-center gap-2.5">
            <div className="inline-flex items-center gap-2">
              {compFilter !== 'ALL' && (
                <CompetitionTrophyIcon
                  competition={userComps.find((c) => c.id === compFilter)}
                  size="sm"
                />
              )}
              <select
                value={compFilter}
                onChange={(e) => setCompFilter(e.target.value)}
                aria-label="Filtrar por competição"
                className="bg-[#0B0F17] border border-slate-700 rounded-lg px-3 py-1.5 text-xs text-slate-100 focus:outline-none focus:border-emerald-500 cursor-pointer"
              >
                <option value="ALL">Todas as Competições ({allClubFixtures.length})</option>
                {userComps.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.nomeCurto}
                  </option>
                ))}
              </select>
            </div>

            <div className="flex items-center gap-1 p-1 bg-[#0B0F17] rounded-lg border border-slate-800/80">
              {(
                [
                  { id: 'ALL', label: 'Todos' },
                  { id: 'HOME', label: 'Em Casa' },
                  { id: 'AWAY', label: 'Fora' },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setVenueFilter(opt.id)}
                  className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                    venueFilter === opt.id
                      ? 'bg-slate-800 text-slate-100'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>
        ) : (
          <div className="flex flex-wrap items-center gap-3">
            <div className="inline-flex items-center gap-2">
              <CompetitionTrophyIcon competition={selectedComp} size="sm" />
              <select
                value={selectedComp.id}
                onChange={(e) => {
                  setSelectedCompId(e.target.value);
                  setSelectedRound(1);
                }}
                aria-label="Selecionar competição"
                className="bg-[#0B0F17] border border-slate-700 rounded-lg px-3 py-1.5 text-xs text-slate-100 focus:outline-none focus:border-emerald-500 cursor-pointer"
              >
                {career.temporada.competicoes.map((comp) => (
                  <option key={comp.id} value={comp.id}>
                    {comp.nome}
                  </option>
                ))}
              </select>
            </div>

            {availableRoundsForSelectedComp.length > 0 && (
              <div className="flex items-center gap-1 bg-[#0B0F17] border border-slate-800 rounded-lg p-1">
                <button
                  type="button"
                  disabled={availableRoundsForSelectedComp.indexOf(effectiveRound) <= 0}
                  onClick={() => {
                    const idx = availableRoundsForSelectedComp.indexOf(effectiveRound);
                    if (idx > 0) setSelectedRound(availableRoundsForSelectedComp[idx - 1]);
                  }}
                  aria-label="Rodada anterior"
                  className="p-1 text-slate-400 hover:text-slate-100 disabled:opacity-30 cursor-pointer"
                >
                  <ChevronLeft className="w-4 h-4" />
                </button>
                <span className="px-2 font-mono text-xs text-slate-200 tabular-nums whitespace-nowrap">
                  Rodada {effectiveRound} / {availableRoundsForSelectedComp[availableRoundsForSelectedComp.length - 1]}
                </span>
                <button
                  type="button"
                  disabled={
                    availableRoundsForSelectedComp.indexOf(effectiveRound) >=
                    availableRoundsForSelectedComp.length - 1
                  }
                  onClick={() => {
                    const idx = availableRoundsForSelectedComp.indexOf(effectiveRound);
                    if (idx < availableRoundsForSelectedComp.length - 1) {
                      setSelectedRound(availableRoundsForSelectedComp[idx + 1]);
                    }
                  }}
                  aria-label="Próxima rodada"
                  className="p-1 text-slate-400 hover:text-slate-100 disabled:opacity-30 cursor-pointer"
                >
                  <ChevronRight className="w-4 h-4" />
                </button>
              </div>
            )}
          </div>
        )}
      </section>

      {/* Fixture List */}
      <section className="bg-[#121824] border border-slate-800 rounded-xl overflow-hidden">
        {mode === 'club' ? (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs sm:text-sm">
              <thead>
                <tr className="border-b border-slate-800/80 text-xs text-slate-400">
                  <th className="py-3 pl-3.5 sm:pl-5 pr-2 font-medium">Data</th>
                  <th className="py-3 px-2 font-medium hidden sm:table-cell">Competição / Fase</th>
                  <th className="py-3 px-2 font-medium hidden sm:table-cell">Mando</th>
                  <th className="py-3 px-2 font-medium">Adversário</th>
                  <th className="py-3 px-2 font-medium hidden md:table-cell">Estádio</th>
                  <th className="py-3 pl-2 pr-3.5 sm:pr-5 font-medium text-right">Placar</th>
                  <th className="py-3 pr-3 md:hidden w-7">
                    <span className="sr-only">Detalhes</span>
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/60">
                {clubFixtures.map((fixture) => {
                  const isHome = fixture.homeClubId === userClub.id;
                  const opponent = clubMap.get(isHome ? fixture.awayClubId : fixture.homeClubId);
                  const comp = compMap.get(fixture.competitionId);
                  if (!opponent) return null;
                  const isNext = fixture.id === nextScheduledId;
                  const isExp = expandedFixtureId === fixture.id;

                  const hasPenalties =
                    fixture.penaltisHome !== null &&
                    fixture.penaltisHome !== undefined &&
                    fixture.penaltisAway !== null &&
                    fixture.penaltisAway !== undefined;

                  return (
                    <Fragment key={fixture.id}>
                      <tr
                        onClick={() => {
                          if (window.innerWidth < 768) {
                            setExpandedFixtureId(isExp ? null : fixture.id);
                          }
                        }}
                        className={`${isNext ? 'bg-emerald-500/8' : 'hover:bg-slate-800/30 transition-colors'} md:cursor-default cursor-pointer`}
                      >
                        <td className="py-3 pl-3.5 sm:pl-5 pr-2 font-mono text-xs text-slate-300 tabular-nums whitespace-nowrap">
                          <div>
                            {formatDateShortBR(fixture.data)}{' '}
                            <span className="text-slate-500 hidden sm:inline">{fixture.horario}</span>
                          </div>
                          <div className="sm:hidden text-[10px] mt-0.5">
                            <span className={isHome ? 'text-emerald-400 font-semibold' : 'text-slate-400'}>
                              {isHome ? 'CASA' : 'FORA'}
                            </span>
                            <span className="text-slate-500"> · {fixture.horario}</span>
                          </div>
                        </td>
                        <td className="py-3 px-2 whitespace-nowrap hidden sm:table-cell">
                          <div className="flex items-center gap-2">
                            <CompetitionBadge competition={comp} size="xs" />
                            <span className="text-xs text-slate-400">
                              {formatFixtureStageLabel(fixture, comp)}
                            </span>
                          </div>
                        </td>
                        <td className="py-3 px-2 text-xs font-mono whitespace-nowrap hidden sm:table-cell">
                          <span className={isHome ? 'text-emerald-400' : 'text-slate-400'}>
                            {isHome ? 'CASA' : 'FORA'}
                          </span>
                        </td>
                        <td className="py-3 px-2 max-w-[155px] sm:max-w-none">
                          <div className="flex items-center gap-2 sm:gap-2.5 min-w-0">
                            <ClubBadge club={opponent} size="xs" />
                            <div className="min-w-0">
                              <div className="font-medium text-slate-100 truncate sm:whitespace-nowrap">
                                {opponent.nome}
                                <span className="text-xs text-slate-500 hidden sm:inline ml-1.5">
                                  ({opponent.estado})
                                </span>
                              </div>
                              <div className="sm:hidden text-[10px] text-slate-400 truncate mt-0.5">
                                {formatFixtureStageLabel(fixture, comp)}
                              </div>
                            </div>
                          </div>
                        </td>
                        <td className="py-3 px-2 text-xs text-slate-400 hidden md:table-cell">
                          <span className="inline-flex items-center gap-1.5">
                            <MapPin className="w-3 h-3 text-slate-600 shrink-0" />
                            {fixture.estadio}
                          </span>
                        </td>
                        <td className="py-3 pl-2 pr-3.5 sm:pr-5 text-right font-mono text-xs tabular-nums whitespace-nowrap">
                          {fixture.status === 'FINALIZADO' ? (
                            <span className="font-bold text-slate-100">
                              {fixture.homeGols} - {fixture.awayGols}
                              {hasPenalties && (
                                <span className="text-amber-400 ml-1 block sm:inline text-[10px] sm:text-xs">
                                  ({fixture.penaltisHome}x{fixture.penaltisAway} pên.)
                                </span>
                              )}
                            </span>
                          ) : isNext ? (
                            <span className="text-emerald-400 font-medium">Próximo</span>
                          ) : (
                            <span className="text-slate-500">Agend.</span>
                          )}
                        </td>
                        <td className="py-3 pr-3 md:hidden text-right text-slate-500">
                          {isExp ? (
                            <ChevronUp className="w-4 h-4 inline" />
                          ) : (
                            <ChevronDown className="w-4 h-4 inline" />
                          )}
                        </td>
                      </tr>
                      {isExp && (
                        <tr className="md:hidden bg-[#0E1420]">
                          <td colSpan={4} className="px-3.5 py-2.5 text-[11px] text-slate-300 space-y-1.5">
                            <div className="flex items-center gap-2">
                              <CompetitionBadge competition={comp} size="xs" />
                              <span className="text-slate-200 font-medium">
                                {comp?.nome ?? ''} · {formatFixtureStageLabel(fixture, comp)}
                              </span>
                            </div>
                            <div className="flex flex-wrap items-center justify-between gap-2 text-slate-400">
                              <span className="inline-flex items-center gap-1">
                                <MapPin className="w-3 h-3 text-slate-500" />
                                {fixture.estadio}
                              </span>
                              <span className="font-mono">
                                {formatDateBR(fixture.data)} · {fixture.horario}
                              </span>
                            </div>
                          </td>
                        </tr>
                      )}
                    </Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="divide-y divide-slate-800/60">
            <div className="px-5 py-3 bg-[#151D2B] flex items-center justify-between text-xs text-slate-400">
              <span className="inline-flex items-center gap-2">
                <CompetitionBadge competition={selectedComp} size="xs" />
                <span>
                  {selectedComp.nome}
                  {roundFixtures[0]?.fase ? ` — ${roundFixtures[0].fase}` : ` — Rodada ${effectiveRound}`}
                </span>
              </span>
              <span className="font-mono tabular-nums">
                {roundFixtures[0] ? formatDateBR(roundFixtures[0].data) : 'Aguardando definição'}
              </span>
            </div>
            {roundFixtures.length === 0 ? (
              <div className="p-8 text-center text-xs text-slate-500">
                Confrontos desta competição ainda serão sorteados / definidos conforme o andamento da temporada.
              </div>
            ) : (
              roundFixtures.map((fixture) => {
                const home = clubMap.get(fixture.homeClubId);
                const away = clubMap.get(fixture.awayClubId);
                if (!home || !away) return null;
                const involvesUser = home.id === userClub.id || away.id === userClub.id;
                const hasPenalties =
                  fixture.penaltisHome !== null &&
                  fixture.penaltisHome !== undefined &&
                  fixture.penaltisAway !== null &&
                  fixture.penaltisAway !== undefined;

                return (
                  <div
                    key={fixture.id}
                    className={`px-5 py-3.5 grid grid-cols-12 items-center gap-3 ${
                      involvesUser ? 'bg-emerald-500/8' : 'hover:bg-slate-800/25'
                    }`}
                  >
                    <div className="col-span-3 sm:col-span-2 font-mono text-xs text-slate-500 tabular-nums">
                      {formatDateShortBR(fixture.data)} · {fixture.horario}
                      {fixture.grupo && (
                        <div className="text-[10px] text-slate-500 font-sans">{fixture.grupo}</div>
                      )}
                    </div>
                    <div className="col-span-4 flex items-center justify-end gap-2.5 min-w-0">
                      <span
                        className={`text-xs sm:text-sm truncate ${
                          home.id === userClub.id ? 'font-bold text-emerald-300' : 'font-medium text-slate-100'
                        }`}
                      >
                        {home.nome}
                      </span>
                      <ClubBadge club={home} size="sm" />
                    </div>
                    <div className="col-span-2 text-center font-mono text-sm font-bold text-slate-200 tabular-nums">
                      {fixture.status === 'FINALIZADO' ? (
                        <div>
                          {fixture.homeGols} - {fixture.awayGols}
                          {hasPenalties && (
                            <div className="text-[10px] text-amber-400 font-semibold">
                              ({fixture.penaltisHome}x{fixture.penaltisAway} pên.)
                            </div>
                          )}
                        </div>
                      ) : (
                        <span className="text-slate-500">vs</span>
                      )}
                    </div>
                    <div className="col-span-3 sm:col-span-4 flex items-center gap-2.5 min-w-0">
                      <ClubBadge club={away} size="sm" />
                      <span
                        className={`text-xs sm:text-sm truncate ${
                          away.id === userClub.id ? 'font-bold text-emerald-300' : 'font-medium text-slate-100'
                        }`}
                      >
                        {away.nome}
                      </span>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        )}
      </section>
    </div>
  );
}
