import {
  ClubTactics,
  FormationId,
  Mentality,
  PassingStyle,
  Player,
  PressingStyle,
  SavedTacticSlot,
} from '../../types';
import { FORMATION_SLOTS } from '../../engine/squadGenerator';
import { isPlayerSuspendedForCompetition } from '../../engine/playerCondition';

export type StylePresetId =
  | 'posse'
  | 'contra_ataque'
  | 'pressao_total'
  | 'retranca_longa'
  | 'personalizado';

export interface TacticStylePreset {
  id: Exclude<StylePresetId, 'personalizado'>;
  label: string;
  shortDesc: string;
  mentalidade: Mentality;
  estiloPasse: PassingStyle;
  marcacao: PressingStyle;
}

export const TACTIC_STYLE_PRESETS: TacticStylePreset[] = [
  {
    id: 'posse',
    label: 'Posse de bola',
    shortDesc: 'Toque curto e controle do meio',
    mentalidade: 'Equilibrado',
    estiloPasse: 'Curto',
    marcacao: 'Normal',
  },
  {
    id: 'contra_ataque',
    label: 'Contra-ataque',
    shortDesc: 'Bloco compacto e saída rápida',
    mentalidade: 'Retranca',
    estiloPasse: 'Misto',
    marcacao: 'Normal',
  },
  {
    id: 'pressao_total',
    label: 'Pressão total',
    shortDesc: 'Linha alta e ataque constante',
    mentalidade: 'Ofensivo',
    estiloPasse: 'Curto',
    marcacao: 'Pressão Alta',
  },
  {
    id: 'retranca_longa',
    label: 'Retranca e bola longa',
    shortDesc: 'Defesa fechada e ligação direta',
    mentalidade: 'Retranca',
    estiloPasse: 'Longo',
    marcacao: 'Leve',
  },
];

export const DEFAULT_TACTIC_SLOTS_META: Array<{ id: string; defaultName: string }> = [
  { id: 'slot_1', defaultName: 'Casa' },
  { id: 'slot_2', defaultName: 'Fora' },
  { id: 'slot_3', defaultName: 'Mata-mata' },
];

export function detectStylePreset(
  mentalidade: Mentality,
  estiloPasse: PassingStyle,
  marcacao: PressingStyle
): StylePresetId {
  const matched = TACTIC_STYLE_PRESETS.find(
    (p) =>
      p.mentalidade === mentalidade &&
      p.estiloPasse === estiloPasse &&
      p.marcacao === marcacao
  );
  return matched ? matched.id : 'personalizado';
}

export interface TacticalImpactEstimate {
  mediaXI: number;
  ataque: number;
  meio: number;
  defesa: number;
  staminaDrainPct: number; // 100 = baseline (Normal + Equilibrado)
  staminaLabel: 'Baixo' | 'Moderado' | 'Alto' | 'Muito Alto';
  staminaTone: 'emerald' | 'sky' | 'amber' | 'rose';
  warnings: string[];
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

/**
 * Estima o impacto real da combinação tática + XI usando os mesmos multiplicadores
 * aplicados pelo motor de partida em src/engine/matchEngine.ts.
 */
export function estimateTacticalImpact(
  players: Player[],
  tactics: Pick<ClubTactics, 'formacao' | 'mentalidade' | 'estiloPasse' | 'marcacao' | 'titularesIds'>,
  nextCompetitionId?: string
): TacticalImpactEstimate {
  const playerMap = new Map(players.map((p) => [p.id, p]));
  const starters = tactics.titularesIds
    .map((id) => playerMap.get(id))
    .filter((p): p is Player => Boolean(p));

  const slots = FORMATION_SLOTS[tactics.formacao] ?? FORMATION_SLOTS['4-3-3'];
  const used = new Set<string>();

  let attackSum = 0;
  let attackWeight = 0;
  let midSum = 0;
  let midWeight = 0;
  let defSum = 0;
  let defWeight = 0;

  for (const slot of slots) {
    const natural = starters.find((p) => !used.has(p.id) && p.posicao === slot.pos);
    const secondary = !natural
      ? starters.find((p) => !used.has(p.id) && p.posicoesSecundarias.includes(slot.pos))
      : undefined;
    const fallback =
      !natural && !secondary ? starters.find((p) => !used.has(p.id)) : undefined;
    const player = natural ?? secondary ?? fallback;
    if (!player) continue;
    used.add(player.id);

    const posFit =
      player.posicao === slot.pos
        ? 1.0
        : player.posicoesSecundarias.includes(slot.pos)
          ? 0.94
          : slot.pos === 'GOL' || player.posicao === 'GOL'
            ? 0.52
            : 0.84;
    const energyFactor = 0.72 + (clamp(player.atributos.energia, 25, 100) / 100) * 0.28;
    const unavailableFactor =
      player.lesionadoRodadas > 0 || isPlayerSuspendedForCompetition(player, nextCompetitionId)
        ? 0.65
        : 1.0;
    const eff = posFit * energyFactor * unavailableFactor;

    if (slot.pos === 'GOL') {
      defSum += player.atributos.goleiro * eff * 0.75;
      defWeight += 0.75;
    } else if (slot.pos === 'ZAG') {
      defSum += (player.atributos.defesa * 0.75 + player.atributos.fisico * 0.25) * eff * 1.4;
      defWeight += 1.4;
      midSum += player.atributos.passe * eff * 0.35;
      midWeight += 0.35;
    } else if (slot.pos === 'LAT') {
      defSum += (player.atributos.defesa * 0.65 + player.atributos.fisico * 0.35) * eff * 1.1;
      defWeight += 1.1;
      midSum += (player.atributos.passe * 0.6 + player.atributos.fisico * 0.4) * eff * 0.7;
      midWeight += 0.7;
      attackSum += (player.atributos.ataque * 0.5 + player.atributos.passe * 0.5) * eff * 0.45;
      attackWeight += 0.45;
    } else if (slot.pos === 'MEI') {
      midSum +=
        (player.atributos.passe * 0.55 +
          player.atributos.fisico * 0.25 +
          player.atributos.ataque * 0.2) *
        eff *
        1.4;
      midWeight += 1.4;
      attackSum += (player.atributos.ataque * 0.55 + player.atributos.passe * 0.45) * eff * 0.85;
      attackWeight += 0.85;
      defSum += (player.atributos.defesa * 0.6 + player.atributos.fisico * 0.4) * eff * 0.75;
      defWeight += 0.75;
    } else {
      attackSum +=
        (player.atributos.ataque * 0.7 +
          player.atributos.fisico * 0.2 +
          player.atributos.passe * 0.1) *
        eff *
        1.5;
      attackWeight += 1.5;
      midSum += player.atributos.passe * eff * 0.35;
      midWeight += 0.35;
    }
  }

  let attack = attackWeight > 0 ? attackSum / attackWeight : 55;
  let midfield = midWeight > 0 ? midSum / midWeight : 55;
  let defense = defWeight > 0 ? defSum / defWeight : 55;

  // Modificadores de Formação (idênticos ao matchEngine.ts)
  if (tactics.formacao === '5-3-2') {
    defense *= 1.055;
    attack *= 0.96;
  } else if (tactics.formacao === '4-3-3') {
    attack *= 1.045;
    defense *= 0.975;
  } else if (tactics.formacao === '3-5-2') {
    midfield *= 1.055;
    defense *= 0.975;
  } else if (tactics.formacao === '4-2-3-1') {
    midfield *= 1.03;
    attack *= 1.02;
  } else if (tactics.formacao === '4-4-2') {
    attack *= 1.025;
    defense *= 1.02;
  }

  // Modificadores de Mentalidade
  if (tactics.mentalidade === 'Retranca') {
    defense *= 1.13;
    attack *= 0.86;
    midfield *= 0.94;
  } else if (tactics.mentalidade === 'Ofensivo') {
    attack *= 1.13;
    defense *= 0.89;
    midfield *= 1.04;
  }

  // Modificadores de Passe
  const passStyle = tactics.estiloPasse ?? 'Misto';
  if (passStyle === 'Curto') {
    midfield *= 1.06;
  } else if (passStyle === 'Longo') {
    attack *= 1.04;
    midfield *= 0.95;
  }

  // Modificadores de Marcação e Gasto de Energia
  const pressStyle = tactics.marcacao ?? 'Normal';
  let staminaDrainFactor = 1.0;
  if (pressStyle === 'Leve') {
    defense *= 0.95;
    staminaDrainFactor = 0.82;
  } else if (pressStyle === 'Pressão Alta') {
    attack *= 1.05;
    midfield *= 1.05;
    defense *= 1.03;
    staminaDrainFactor = 1.32;
  }

  if (tactics.mentalidade === 'Ofensivo') {
    staminaDrainFactor += 0.06;
  } else if (tactics.mentalidade === 'Retranca') {
    staminaDrainFactor -= 0.04;
  }

  const staminaDrainPct = Math.round(staminaDrainFactor * 100);
  const staminaLabel: TacticalImpactEstimate['staminaLabel'] =
    staminaDrainPct >= 130
      ? 'Muito Alto'
      : staminaDrainPct >= 106
        ? 'Alto'
        : staminaDrainPct <= 85
          ? 'Baixo'
          : 'Moderado';
  const staminaTone: TacticalImpactEstimate['staminaTone'] =
    staminaDrainPct >= 130
      ? 'rose'
      : staminaDrainPct >= 106
        ? 'amber'
        : staminaDrainPct <= 85
          ? 'emerald'
          : 'sky';

  const mediaXI =
    starters.length > 0
      ? starters.reduce((sum, p) => sum + p.overall, 0) / starters.length
      : 0;

  // Avisos contextuais curtos quando a combinação é arriscada para o estado atual do elenco
  const warnings: string[] = [];
  const tiredStarters = starters.filter((p) => p.atributos.energia < 70).length;
  const criticalStarters = starters.filter((p) => p.atributos.energia < 55).length;
  const injuredSquadCount = players.filter((p) => p.lesionadoRodadas > 0).length;

  if (staminaDrainPct >= 130 && (tiredStarters >= 2 || criticalStarters >= 1)) {
    warnings.push(
      `Pressão Alta + ${tactics.mentalidade} exige desgaste alto, mas ${tiredStarters} titular(es) já estão abaixo de 70% de energia.`
    );
  } else if (staminaDrainPct >= 130 && injuredSquadCount >= 2) {
    warnings.push(
      `Ritmo muito intenso com ${injuredSquadCount} atletas no DM aumenta o risco de novas lesões.`
    );
  }

  if (tactics.mentalidade === 'Ofensivo' && defense < 68 && starters.length >= 11) {
    warnings.push(
      'Postura Ofensiva expõe a linha defensiva — considere marcação Normal ou 5-3-2 contra rivais fortes.'
    );
  }

  if (tactics.mentalidade === 'Retranca' && passStyle === 'Curto') {
    warnings.push(
      'Retranca com passe Curto dificulta a saída em velocidade; Misto ou Longo gera mais contra-ataques.'
    );
  }

  return {
    mediaXI: Number(mediaXI.toFixed(1)),
    ataque: Math.round(clamp(attack, 35, 99)),
    meio: Math.round(clamp(midfield, 35, 99)),
    defesa: Math.round(clamp(defense, 35, 99)),
    staminaDrainPct,
    staminaLabel,
    staminaTone,
    warnings: warnings.slice(0, 2),
  };
}

/**
 * Encontra o melhor substituto disponível no banco ou elenco para um titular lesionado, suspenso ou exausto.
 */
export function findBestReplacementForStarter(
  starter: Player,
  players: Player[],
  titularesIds: string[],
  reservasIds: string[],
  nextCompetitionId?: string
): Player | null {
  const starterSet = new Set(titularesIds);
  const benchSet = new Set(reservasIds);
  const candidates = players.filter(
    (p) =>
      p.id !== starter.id &&
      !starterSet.has(p.id) &&
      p.lesionadoRodadas === 0 &&
      !isPlayerSuspendedForCompetition(p, nextCompetitionId)
  );
  if (candidates.length === 0) return null;

  const score = (p: Player) => {
    const posBonus =
      p.posicao === starter.posicao
        ? 50
        : p.posicoesSecundarias.includes(starter.posicao)
          ? 28
          : starter.posicao === 'GOL' || p.posicao === 'GOL'
            ? -120
            : 0;
    const benchBonus = benchSet.has(p.id) ? 8 : 0;
    return posBonus + benchBonus + p.overall * 0.72 + p.atributos.energia * 0.35;
  };

  const best = [...candidates].sort((a, b) => score(b) - score(a))[0];
  if (!best) return null;
  if (starter.posicao === 'GOL' && best.posicao !== 'GOL') return null;
  return best;
}

export function normalizeSavedTacticSlots(
  saved?: SavedTacticSlot[]
): Array<SavedTacticSlot | { id: string; nome: string; empty: true }> {
  const byId = new Map((saved ?? []).map((s) => [s.id, s]));
  return DEFAULT_TACTIC_SLOTS_META.map((meta) => {
    const existing = byId.get(meta.id);
    if (existing) return existing;
    return { id: meta.id, nome: meta.defaultName, empty: true as const };
  });
}
