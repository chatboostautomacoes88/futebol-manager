import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ChevronDown,
  ChevronUp,
  SlidersHorizontal,
} from 'lucide-react';
import {
  Club,
  ClubTactics,
  FormationId,
  Mentality,
  PassingStyle,
  Player,
  PressingStyle,
} from '../../types';
import {
  MAX_BENCH_SIZE,
  selectBestBench,
  selectBestStartingXI,
} from '../../engine/squadGenerator';
import {
  TACTIC_STYLE_PRESETS,
  detectStylePreset,
  estimateTacticalImpact,
} from './tacticsImpact';

const FORMATIONS: FormationId[] = ['4-4-2', '4-3-3', '3-5-2', '4-2-3-1', '5-3-2'];
const MENTALITIES: Mentality[] = ['Retranca', 'Equilibrado', 'Ofensivo'];
const PASSING_STYLES: PassingStyle[] = ['Curto', 'Misto', 'Longo'];
const PRESSING_STYLES: PressingStyle[] = ['Leve', 'Normal', 'Pressão Alta'];

interface TacticsControlPanelProps {
  club: Club;
  players: Player[];
  nextCompetitionId?: string;
  onUpdateTactics: (tactics: ClubTactics) => void;
  onClearSwapSource?: () => void;
}

export const TacticsControlPanel: React.FC<TacticsControlPanelProps> = ({
  club,
  players,
  nextCompetitionId,
  onUpdateTactics,
  onClearSwapSource,
}) => {
  const activeStylePreset = useMemo(
    () =>
      detectStylePreset(
        club.tatica.mentalidade,
        club.tatica.estiloPasse ?? 'Misto',
        club.tatica.marcacao ?? 'Normal'
      ),
    [club.tatica.mentalidade, club.tatica.estiloPasse, club.tatica.marcacao]
  );

  const [customizeOpen, setCustomizeOpen] = useState(false);

  const impact = useMemo(
    () => estimateTacticalImpact(players, club.tatica, nextCompetitionId),
    [players, club.tatica, nextCompetitionId]
  );

  const handleSelectFormation = (formacao: FormationId) => {
    if (formacao === club.tatica.formacao) return;
    const bestStarters = selectBestStartingXI(players, formacao);
    const bestReserves = selectBestBench(players, bestStarters, MAX_BENCH_SIZE);
    onUpdateTactics({
      ...club.tatica,
      formacao,
      titularesIds: bestStarters,
      reservasIds: bestReserves,
    });
    onClearSwapSource?.();
  };

  const handleSelectPreset = (
    mentalidade: Mentality,
    estiloPasse: PassingStyle,
    marcacao: PressingStyle
  ) => {
    onUpdateTactics({
      ...club.tatica,
      mentalidade,
      estiloPasse,
      marcacao,
    });
    setCustomizeOpen(false);
  };

  const staminaColor =
    impact.staminaTone === 'rose'
      ? 'text-rose-400'
      : impact.staminaTone === 'amber'
        ? 'text-amber-300'
        : impact.staminaTone === 'emerald'
          ? 'text-emerald-400'
          : 'text-sky-300';

  const staminaShortLabel =
    impact.staminaLabel === 'Muito Alto'
      ? 'muito alta'
      : impact.staminaLabel === 'Alto'
        ? 'alta'
        : impact.staminaLabel === 'Baixo'
          ? 'baixa'
          : 'moderada';

  const activePresetLabel =
    activeStylePreset === 'personalizado'
      ? 'Personalizado'
      : TACTIC_STYLE_PRESETS.find((p) => p.id === activeStylePreset)?.label ?? 'Personalizado';

  return (
    <section
      aria-label="Configuração tática"
      className="bg-[#121824] border border-slate-800 rounded-2xl p-3.5 sm:p-4 flex flex-col gap-4"
    >
      {/* 1. Formação — todas visíveis sem rolagem lateral ou sobreposições */}
      <div className="flex flex-col gap-2">
        <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1">
          <span className="text-xs font-semibold text-slate-200 leading-snug">Formação</span>
          <span className="font-mono text-xs font-bold text-emerald-400 leading-snug">
            {club.tatica.formacao}
          </span>
        </div>

        <div
          role="radiogroup"
          aria-label="Escolher formação tática"
          className="flex flex-wrap gap-1.5"
        >
          {FORMATIONS.map((f) => {
            const isSelected = club.tatica.formacao === f;
            return (
              <button
                key={f}
                type="button"
                role="radio"
                aria-checked={isSelected}
                onClick={() => handleSelectFormation(f)}
                className={`h-auto min-h-[44px] min-w-[76px] flex-1 px-2.5 py-2 rounded-xl font-mono text-xs leading-tight transition-colors whitespace-nowrap cursor-pointer focus-visible:outline-2 focus-visible:outline-emerald-400 ${
                  isSelected
                    ? 'bg-emerald-500 text-slate-950 font-bold shadow-sm'
                    : 'bg-[#0B0F17] text-slate-300 hover:text-white hover:bg-slate-800/80 border border-slate-800 font-semibold'
                }`}
              >
                {f}
              </button>
            );
          })}
        </div>
      </div>

      {/* 2. Estilo de Jogo — grade 2x2 com quebra natural de texto */}
      <div className="flex flex-col gap-2">
        <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1">
          <span className="text-xs font-semibold text-slate-200 leading-snug">Estilo de Jogo</span>
          <span
            className={`text-[11px] font-semibold leading-snug ${
              activeStylePreset === 'personalizado' ? 'text-amber-300' : 'text-emerald-400'
            }`}
          >
            {activePresetLabel}
          </span>
        </div>

        <div className="grid grid-cols-2 gap-2">
          {TACTIC_STYLE_PRESETS.map((preset) => {
            const isSelected = activeStylePreset === preset.id;
            return (
              <button
                key={preset.id}
                type="button"
                aria-pressed={isSelected}
                onClick={() =>
                  handleSelectPreset(preset.mentalidade, preset.estiloPasse, preset.marcacao)
                }
                className={`h-auto min-h-[58px] px-3 py-2.5 rounded-xl border text-left flex flex-col justify-start gap-1 transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-emerald-400 ${
                  isSelected
                    ? 'bg-emerald-500 border-emerald-400 text-slate-950'
                    : 'bg-[#0B0F17] border-slate-800 text-slate-200 hover:bg-slate-800/80'
                }`}
              >
                <span className="text-xs font-bold leading-snug whitespace-normal break-words">
                  {preset.label}
                </span>
                <span
                  className={`text-[11px] leading-snug whitespace-normal break-words ${
                    isSelected ? 'text-slate-900/90 font-medium' : 'text-slate-400'
                  }`}
                >
                  {preset.shortDesc}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {/* 3. Personalizar (recolhível — layout em duas linhas para zero corte ou sobreposição) */}
      <div className="border-t border-slate-800/80 pt-3 flex flex-col gap-3">
        <button
          type="button"
          onClick={() => setCustomizeOpen((v) => !v)}
          aria-expanded={customizeOpen}
          className="h-auto min-h-[48px] w-full flex items-center justify-between gap-3 px-3 py-2.5 rounded-xl bg-[#0B0F17] hover:bg-slate-800/70 border border-slate-800 text-left transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-emerald-400"
        >
          <div className="flex flex-col gap-0.5 min-w-0 flex-1">
            <span className="inline-flex items-center gap-2 text-xs font-semibold text-slate-200 leading-snug">
              <SlidersHorizontal
                className="w-3.5 h-3.5 text-emerald-400 shrink-0"
                aria-hidden="true"
              />
              <span>Personalizar</span>
            </span>
            <span className="text-[11px] font-normal text-slate-400 leading-snug whitespace-normal break-words">
              {club.tatica.mentalidade} · {club.tatica.estiloPasse ?? 'Misto'} ·{' '}
              {club.tatica.marcacao ?? 'Normal'}
            </span>
          </div>
          {customizeOpen ? (
            <ChevronUp className="w-4 h-4 text-slate-400 shrink-0" aria-hidden="true" />
          ) : (
            <ChevronDown className="w-4 h-4 text-slate-400 shrink-0" aria-hidden="true" />
          )}
        </button>

        {customizeOpen && (
          <div className="flex flex-col gap-3">
            <div className="flex flex-col gap-1.5">
              <span className="text-[11px] font-medium text-slate-400 leading-snug">
                Mentalidade
              </span>
              <div
                role="radiogroup"
                aria-label="Mentalidade da equipe"
                className="grid grid-cols-3 gap-1 p-1 bg-[#0B0F17] rounded-xl border border-slate-800"
              >
                {MENTALITIES.map((m) => {
                  const active = club.tatica.mentalidade === m;
                  return (
                    <button
                      key={m}
                      type="button"
                      role="radio"
                      aria-checked={active}
                      onClick={() => onUpdateTactics({ ...club.tatica, mentalidade: m })}
                      className={`h-auto min-h-[44px] py-2 px-1.5 rounded-lg text-xs leading-tight flex items-center justify-center text-center whitespace-normal break-words transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-emerald-400 ${
                        active
                          ? 'bg-emerald-500 text-slate-950 font-bold'
                          : 'text-slate-300 hover:text-white hover:bg-slate-800/70 font-medium'
                      }`}
                    >
                      {m}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="flex flex-col gap-1.5">
              <span className="text-[11px] font-medium text-slate-400 leading-snug">
                Estilo de Passe
              </span>
              <div
                role="radiogroup"
                aria-label="Estilo de passe"
                className="grid grid-cols-3 gap-1 p-1 bg-[#0B0F17] rounded-xl border border-slate-800"
              >
                {PASSING_STYLES.map((style) => {
                  const active = (club.tatica.estiloPasse ?? 'Misto') === style;
                  return (
                    <button
                      key={style}
                      type="button"
                      role="radio"
                      aria-checked={active}
                      onClick={() => onUpdateTactics({ ...club.tatica, estiloPasse: style })}
                      className={`h-auto min-h-[44px] py-2 px-1.5 rounded-lg text-xs leading-tight flex items-center justify-center text-center whitespace-normal break-words transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-emerald-400 ${
                        active
                          ? 'bg-emerald-500 text-slate-950 font-bold'
                          : 'text-slate-300 hover:text-white hover:bg-slate-800/70 font-medium'
                      }`}
                    >
                      {style}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="flex flex-col gap-1.5">
              <span className="text-[11px] font-medium text-slate-400 leading-snug">Marcação</span>
              <div
                role="radiogroup"
                aria-label="Intensidade da marcação"
                className="grid grid-cols-3 gap-1 p-1 bg-[#0B0F17] rounded-xl border border-slate-800"
              >
                {PRESSING_STYLES.map((press) => {
                  const active = (club.tatica.marcacao ?? 'Normal') === press;
                  return (
                    <button
                      key={press}
                      type="button"
                      role="radio"
                      aria-checked={active}
                      onClick={() => onUpdateTactics({ ...club.tatica, marcacao: press })}
                      className={`h-auto min-h-[44px] py-2 px-1.5 rounded-lg text-xs leading-tight flex items-center justify-center text-center whitespace-normal break-words transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-emerald-400 ${
                        active
                          ? 'bg-emerald-500 text-slate-950 font-bold'
                          : 'text-slate-300 hover:text-white hover:bg-slate-800/70 font-medium'
                      }`}
                    >
                      {press}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        )}
      </div>

      {/* 4. Projeção tática compacta e aviso de risco sem cortes */}
      <div className="pt-3 border-t border-slate-800/80 flex flex-col gap-2">
        <div
          aria-label="Projeção tática da equipe"
          className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5 px-3 py-2.5 rounded-xl bg-[#0B0F17] border border-slate-800/90 text-xs tabular-nums leading-snug"
        >
          <div className="flex items-center gap-x-2 gap-y-1 flex-wrap">
            <span>
              <span className="text-slate-400">Ataque </span>
              <strong className="font-mono text-slate-100">{impact.ataque}</strong>
            </span>
            <span className="text-slate-700" aria-hidden="true">
              ·
            </span>
            <span>
              <span className="text-slate-400">Meio </span>
              <strong className="font-mono text-slate-100">{impact.meio}</strong>
            </span>
            <span className="text-slate-700" aria-hidden="true">
              ·
            </span>
            <span>
              <span className="text-slate-400">Defesa </span>
              <strong className="font-mono text-slate-100">{impact.defesa}</strong>
            </span>
          </div>
          <div className="text-[11px] font-semibold leading-snug">
            <span className="text-slate-400 font-normal">Energia: </span>
            <span className={staminaColor}>{staminaShortLabel}</span>
          </div>
        </div>

        {impact.warnings.length > 0 && (
          <div className="flex items-start gap-2 px-3 py-2 rounded-xl bg-amber-950/25 border border-amber-500/30 text-[11px] text-amber-200 leading-snug">
            <AlertTriangle
              className="w-3.5 h-3.5 text-amber-400 shrink-0 mt-0.5"
              aria-hidden="true"
            />
            <span className="whitespace-normal break-words">{impact.warnings[0]}</span>
          </div>
        )}
      </div>
    </section>
  );
};
