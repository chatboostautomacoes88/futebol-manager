import { PlayerPosition } from '../types';
import {
  FREE_AGENT_CLUB_ID,
  detectClubFromSquadJson,
  parseExternalSquadJson,
} from './squadGenerator';
import { calculateBaseMonthlySalary } from './salaryEngine';
import { validateImageUrl } from './formatters';
import {
  DuplicateShirtWarning,
  EditablePlayerRecord,
  SeasonDataPack,
  editableClubToRuntimeClub,
  estimateMarketValueBRL,
  findDuplicateShirtNumbers,
  sanitizeSeasonDataPack,
  validateSeasonPack,
} from './dataPackEngine';

// =========================================================================
// RFC 4180 CSV PARSER / WRITER (auto-detecta "," ou ";", lida com aspas)
// =========================================================================

function escapeCsvCell(value: unknown): string {
  const str = String(value ?? '');
  if (/[",\r\n;]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

function detectCsvDelimiter(firstLine: string): ',' | ';' {
  let commas = 0;
  let semis = 0;
  let inQuotes = false;
  for (let i = 0; i < firstLine.length; i++) {
    const ch = firstLine[i];
    if (ch === '"') inQuotes = !inQuotes;
    else if (!inQuotes) {
      if (ch === ',') commas++;
      else if (ch === ';') semis++;
    }
  }
  return semis > commas ? ';' : ',';
}

export function parseCsvMatrix(rawCsv: string): string[][] {
  const cleaned = rawCsv.replace(/^\uFEFF/, '');
  const firstNewline = cleaned.search(/\r?\n/);
  const headerLine = firstNewline >= 0 ? cleaned.slice(0, firstNewline) : cleaned;
  const delim = detectCsvDelimiter(headerLine);

  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let inQuotes = false;

  for (let i = 0; i < cleaned.length; i++) {
    const ch = cleaned[i];
    const next = cleaned[i + 1];

    if (inQuotes) {
      if (ch === '"' && next === '"') {
        cell += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        cell += ch;
      }
      continue;
    }

    if (ch === '"') {
      inQuotes = true;
    } else if (ch === delim) {
      row.push(cell);
      cell = '';
    } else if (ch === '\r' && next === '\n') {
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
      i++;
    } else if (ch === '\n' || ch === '\r') {
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
    } else {
      cell += ch;
    }
  }

  if (cell.length > 0 || row.length > 0) {
    row.push(cell);
    rows.push(row);
  }

  return rows.filter((r) => r.some((c) => c.trim().length > 0));
}

// =========================================================================
// EXPORTADORES (JSON COMPLETO + ELENCOS CSV SEM FOTO + LINKS CSV)
// =========================================================================

export function exportSeasonPackJson(pack: SeasonDataPack): string {
  const clean = sanitizeSeasonDataPack(pack) ?? pack;
  return JSON.stringify(clean, null, 2);
}

/**
 * Exporta todos os elencos (e agentes livres) em CSV editável em planilha.
 * DECISÃO 1: NÃO possui coluna foto_url / photoUrl.
 */
export function exportSquadsCsv(pack: SeasonDataPack): string {
  const clubNameMap = new Map(pack.clubs.map((c) => [c.id, c.nome]));
  const headers = [
    'id',
    'nome',
    'clube_id',
    'clube_nome',
    'posicao',
    'numero_camisa',
    'idade',
    'data_nascimento',
    'ovr',
    'potencial',
    'salario_mensal',
    'contrato_ate',
    'agente_livre',
  ];

  const rows = pack.players.map((p) => {
    const isFree = !p.clubId || p.clubId === FREE_AGENT_CLUB_ID;
    return [
      p.id,
      p.nome,
      isFree ? FREE_AGENT_CLUB_ID : p.clubId,
      isFree ? 'Agente Livre' : clubNameMap.get(p.clubId) ?? p.clubId,
      p.posicao,
      p.numeroCamisa,
      p.idade,
      p.dataNascimento ?? '',
      p.overall,
      p.potencial,
      p.salarioMensal,
      p.contratoAteAno,
      isFree ? 'SIM' : 'NAO',
    ]
      .map(escapeCsvCell)
      .join(',');
  });

  return `\uFEFF${[headers.join(','), ...rows].join('\n')}`;
}

export function exportLinksCsv(pack: SeasonDataPack): string {
  const headers = ['tipo', 'entidade_id', 'entidade_nome', 'campo', 'url', 'status_ultimo_teste', 'verificado_em'];
  const rows: string[] = [];

  for (const club of pack.clubs) {
    const check = pack.linkChecks?.[`CLUB:${club.id}:escudoUrl`];
    rows.push(
      [
        'CLUBE',
        club.id,
        club.nome,
        'escudo_url',
        club.escudoUrl ?? '',
        check?.status ?? '',
        check?.checkedAt ?? '',
      ]
        .map(escapeCsvCell)
        .join(',')
    );
  }

  for (const comp of pack.competitions) {
    const checkLogo = pack.linkChecks?.[`COMPETITION:${comp.key}:logoUrl`];
    const checkTrophy = pack.linkChecks?.[`COMPETITION:${comp.key}:trofeuUrl`];
    rows.push(
      [
        'COMPETICAO',
        comp.key,
        comp.nome,
        'logo_url',
        comp.logoUrl ?? '',
        checkLogo?.status ?? '',
        checkLogo?.checkedAt ?? '',
      ]
        .map(escapeCsvCell)
        .join(',')
    );
    rows.push(
      [
        'COMPETICAO',
        comp.key,
        comp.nome,
        'trofeu_url',
        comp.trofeuUrl ?? '',
        checkTrophy?.status ?? '',
        checkTrophy?.checkedAt ?? '',
      ]
        .map(escapeCsvCell)
        .join(',')
    );
  }

  return `\uFEFF${[headers.join(','), ...rows].join('\n')}`;
}

// =========================================================================
// IMPORTAÇÃO DE ELENCOS CSV COM PRÉVIA DE DIFF + TUDO-OU-NADA
// =========================================================================

export interface ImportRowError {
  line: number;
  field: string;
  message: string;
}

export interface PlayerFieldDiff {
  field: string;
  before: string;
  after: string;
}

export interface SquadCsvImportPreview {
  totalRows: number;
  created: EditablePlayerRecord[];
  updated: Array<{
    before: EditablePlayerRecord;
    after: EditablePlayerRecord;
    changes: PlayerFieldDiff[];
  }>;
  removed: EditablePlayerRecord[];
  unchangedCount: number;
  duplicateShirtWarnings: DuplicateShirtWarning[];
  warnings: string[];
  errors: ImportRowError[];
  nextPlayers: EditablePlayerRecord[];
}

const VALID_POSITIONS = new Set<PlayerPosition>(['GOL', 'ZAG', 'LAT', 'MEI', 'ATA']);

function normalizePos(raw: string): PlayerPosition | null {
  const up = raw.trim().toUpperCase();
  if (VALID_POSITIONS.has(up as PlayerPosition)) return up as PlayerPosition;
  if (up === 'GK' || up === 'GOLEIRO') return 'GOL';
  if (up === 'CB' || up === 'ZAGUEIRO' || up === 'DEF') return 'ZAG';
  if (up === 'LB' || up === 'RB' || up === 'LD' || up === 'LE' || up === 'LATERAL') return 'LAT';
  if (up === 'CM' || up === 'CDM' || up === 'CAM' || up === 'VOL' || up === 'MEIA') return 'MEI';
  if (up === 'ST' || up === 'CF' || up === 'LW' || up === 'RW' || up === 'PONTA' || up === 'ATACANTE') return 'ATA';
  return null;
}

function parseTruthyFlag(raw: string): boolean {
  const v = raw.trim().toLowerCase();
  return v === 'sim' || v === 'true' || v === '1' || v === 'yes' || v === 's';
}

export function previewSquadsCsvImport(
  csvText: string,
  pack: SeasonDataPack,
  options?: { removeMissingPlayers?: boolean }
): SquadCsvImportPreview {
  const matrix = parseCsvMatrix(csvText);
  const errors: ImportRowError[] = [];
  const warnings: string[] = [];

  if (matrix.length < 2) {
    return {
      totalRows: 0,
      created: [],
      updated: [],
      removed: [],
      unchangedCount: pack.players.length,
      duplicateShirtWarnings: [],
      warnings: [],
      errors: [{ line: 1, field: 'arquivo', message: 'CSV vazio ou sem linhas de dados.' }],
      nextPlayers: pack.players,
    };
  }

  const headerNorm = matrix[0].map((h) =>
    h
      .trim()
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
  );

  const colIdx = (aliases: string[]): number => {
    for (const alias of aliases) {
      const idx = headerNorm.indexOf(alias);
      if (idx >= 0) return idx;
    }
    return -1;
  };

  // Avisa caso alguém tenha incluído uma coluna foto_url / photoUrl (será ignorada; proibido guardar)
  const forbiddenPhotoCol = colIdx(['foto_url', 'photourl', 'foto', 'imagem']);
  if (forbiddenPhotoCol >= 0) {
    warnings.push(
      'Coluna de foto de jogador detectada no CSV e ignorada automaticamente (jogadores usam apenas camiseta vetorial do clube).'
    );
  }

  const idxId = colIdx(['id', 'player_id']);
  const idxNome = colIdx(['nome', 'name', 'jogador']);
  const idxClubId = colIdx(['clube_id', 'clubid', 'club_id']);
  const idxPos = colIdx(['posicao', 'position', 'pos']);
  const idxNum = colIdx(['numero_camisa', 'camisa', 'shirtnumber', 'numero']);
  const idxIdade = colIdx(['idade', 'age']);
  const idxNasc = colIdx(['data_nascimento', 'birthdate', 'nascimento']);
  const idxOvr = colIdx(['ovr', 'overall']);
  const idxPot = colIdx(['potencial', 'potential', 'pot']);
  const idxSal = colIdx(['salario_mensal', 'salario', 'salary']);
  const idxContrato = colIdx(['contrato_ate', 'contractuntil', 'contrato']);
  const idxFree = colIdx(['agente_livre', 'free_agent', 'livre']);

  if (idxNome < 0 || idxPos < 0 || idxOvr < 0) {
    return {
      totalRows: matrix.length - 1,
      created: [],
      updated: [],
      removed: [],
      unchangedCount: pack.players.length,
      duplicateShirtWarnings: [],
      warnings,
      errors: [
        {
          line: 1,
          field: 'cabeçalho',
          message: 'Colunas obrigatórias ausentes. O CSV precisa conter ao menos: nome, posicao, ovr (e id/clube_id).',
        },
      ],
      nextPlayers: pack.players,
    };
  }

  const clubMap = new Map(pack.clubs.map((c) => [c.id, c]));
  const existingMap = new Map(pack.players.map((p) => [p.id, p]));
  const seenIds = new Set<string>();
  const importedById = new Map<string, EditablePlayerRecord>();

  const created: EditablePlayerRecord[] = [];
  const updated: SquadCsvImportPreview['updated'] = [];
  let unchangedCount = 0;

  for (let r = 1; r < matrix.length; r++) {
    const lineNum = r + 1;
    const row = matrix[r];
    const getCell = (idx: number) => (idx >= 0 ? (row[idx] ?? '').trim() : '');

    // Bloqueia qualquer base64 colado em qualquer célula do CSV
    if (row.some((c) => /data:image|;base64,/i.test(c))) {
      errors.push({
        line: lineNum,
        field: 'linha',
        message: 'Conteúdo base64/data:image detectado e bloqueado.',
      });
      continue;
    }

    const nome = getCell(idxNome);
    if (!nome) {
      errors.push({ line: lineNum, field: 'nome', message: 'Nome do jogador é obrigatório.' });
      continue;
    }

    const rawPos = getCell(idxPos);
    const posicao = normalizePos(rawPos);
    if (!posicao) {
      errors.push({
        line: lineNum,
        field: 'posicao',
        message: `Posição inválida "${rawPos}". Use GOL, ZAG, LAT, MEI ou ATA.`,
      });
      continue;
    }

    const rawOvr = Number(getCell(idxOvr));
    if (!Number.isFinite(rawOvr) || rawOvr < 40 || rawOvr > 99) {
      errors.push({
        line: lineNum,
        field: 'ovr',
        message: `OVR inválido "${getCell(idxOvr)}" (deve ser número entre 40 e 99).`,
      });
      continue;
    }
    const overall = Math.round(rawOvr);

    const rawFree = idxFree >= 0 ? parseTruthyFlag(getCell(idxFree)) : false;
    const rawClubId = getCell(idxClubId);
    const isFree =
      rawFree ||
      rawClubId.toUpperCase() === FREE_AGENT_CLUB_ID ||
      rawClubId.toLowerCase() === 'agente livre';

    let resolvedClubId = FREE_AGENT_CLUB_ID;
    if (!isFree) {
      if (!rawClubId) {
        errors.push({
          line: lineNum,
          field: 'clube_id',
          message: `Jogador "${nome}" está sem clube_id. Informe um clube válido ou marque agente_livre=SIM.`,
        });
        continue;
      }
      if (!clubMap.has(rawClubId)) {
        errors.push({
          line: lineNum,
          field: 'clube_id',
          message: `Clube "${rawClubId}" não existe neste pacote de temporada.`,
        });
        continue;
      }
      resolvedClubId = rawClubId;
    }

    const rawId = getCell(idxId) || `csv-${resolvedClubId}-${r}`;
    if (seenIds.has(rawId)) {
      errors.push({
        line: lineNum,
        field: 'id',
        message: `ID de jogador duplicado no CSV: "${rawId}".`,
      });
      continue;
    }
    seenIds.add(rawId);

    const existing = existingMap.get(rawId);

    const idadeRaw = getCell(idxIdade) ? Number(getCell(idxIdade)) : existing?.idade ?? 23;
    if (!Number.isFinite(idadeRaw) || idadeRaw < 15 || idadeRaw > 48) {
      errors.push({
        line: lineNum,
        field: 'idade',
        message: `Idade inválida "${getCell(idxIdade)}" (deve estar entre 15 e 48).`,
      });
      continue;
    }
    const idade = Math.round(idadeRaw);

    const potRaw = getCell(idxPot) ? Number(getCell(idxPot)) : existing?.potencial ?? Math.min(99, overall + 4);
    if (!Number.isFinite(potRaw) || potRaw < 40 || potRaw > 99) {
      errors.push({
        line: lineNum,
        field: 'potencial',
        message: `Potencial inválido "${getCell(idxPot)}" (deve estar entre 40 e 99).`,
      });
      continue;
    }
    const potencial = Math.max(overall, Math.round(potRaw));

    const numRaw = getCell(idxNum) ? Number(getCell(idxNum)) : existing?.numeroCamisa ?? 0;
    if (!Number.isFinite(numRaw) || numRaw < 0 || numRaw > 99) {
      errors.push({
        line: lineNum,
        field: 'numero_camisa',
        message: `Número da camisa inválido "${getCell(idxNum)}" (0 a 99).`,
      });
      continue;
    }
    const numeroCamisa = Math.round(numRaw);

    const clubObj = clubMap.get(resolvedClubId);
    const salRaw = getCell(idxSal)
      ? Number(getCell(idxSal).replace(/[^\d.-]/g, ''))
      : existing?.salarioMensal ??
        calculateBaseMonthlySalary(posicao, overall, idade, clubObj?.reputacao ?? 70, {
          potencial,
          divisao: clubObj?.divisao ?? 'B',
        });
    if (!Number.isFinite(salRaw) || salRaw < 5_000) {
      errors.push({
        line: lineNum,
        field: 'salario_mensal',
        message: `Salário mensal inválido "${getCell(idxSal)}".`,
      });
      continue;
    }
    const salarioMensal = Math.round(salRaw);

    const contratoRaw = getCell(idxContrato)
      ? Number(getCell(idxContrato))
      : existing?.contratoAteAno ?? pack.seasonYear + 2;
    if (!Number.isFinite(contratoRaw) || contratoRaw < 2024 || contratoRaw > 2060) {
      errors.push({
        line: lineNum,
        field: 'contrato_ate',
        message: `Ano de contrato inválido "${getCell(idxContrato)}".`,
      });
      continue;
    }
    const contratoAteAno = Math.round(contratoRaw);
    const dataNascimento = getCell(idxNasc) || existing?.dataNascimento;

    const candidate: EditablePlayerRecord = {
      id: rawId,
      nome,
      posicao,
      posicaoDetalhada: existing?.posicaoDetalhada,
      numeroCamisa,
      idade,
      ...(dataNascimento ? { dataNascimento } : {}),
      nacionalidade: existing?.nacionalidade ?? 'Brasil',
      pePreferido: existing?.pePreferido ?? 'Direito',
      overall,
      potencial,
      clubId: resolvedClubId,
      salarioMensal,
      contratoAteAno,
      valorMercado: existing?.valorMercado ?? estimateMarketValueBRL(overall, idade, potencial),
      ehBaseOuCoringa: existing?.ehBaseOuCoringa ?? idade <= 20,
      atributos: existing?.atributos,
    };

    importedById.set(candidate.id, candidate);

    if (!existing) {
      created.push(candidate);
    } else {
      const diffs: PlayerFieldDiff[] = [];
      const checkField = (label: string, a: unknown, b: unknown) => {
        if (String(a ?? '') !== String(b ?? '')) {
          diffs.push({ field: label, before: String(a ?? ''), after: String(b ?? '') });
        }
      };
      checkField('nome', existing.nome, candidate.nome);
      checkField('clube_id', existing.clubId, candidate.clubId);
      checkField('posicao', existing.posicao, candidate.posicao);
      checkField('numero_camisa', existing.numeroCamisa, candidate.numeroCamisa);
      checkField('idade', existing.idade, candidate.idade);
      checkField('ovr', existing.overall, candidate.overall);
      checkField('potencial', existing.potencial, candidate.potencial);
      checkField('salario_mensal', existing.salarioMensal, candidate.salarioMensal);
      checkField('contrato_ate', existing.contratoAteAno, candidate.contratoAteAno);

      if (diffs.length > 0) {
        updated.push({ before: existing, after: candidate, changes: diffs });
      } else {
        unchangedCount++;
      }
    }
  }

  const removed: EditablePlayerRecord[] = [];
  let nextPlayers: EditablePlayerRecord[];

  if (options?.removeMissingPlayers) {
    for (const oldP of pack.players) {
      if (!importedById.has(oldP.id)) {
        removed.push(oldP);
      }
    }
    nextPlayers = Array.from(importedById.values());
  } else {
    const mergedMap = new Map(pack.players.map((p) => [p.id, p]));
    for (const [id, rec] of importedById.entries()) {
      mergedMap.set(id, rec);
    }
    nextPlayers = Array.from(mergedMap.values());
  }

  const duplicateShirtWarnings = findDuplicateShirtNumbers(nextPlayers, pack.clubs);

  return {
    totalRows: matrix.length - 1,
    created,
    updated,
    removed,
    unchangedCount,
    duplicateShirtWarnings,
    warnings,
    errors,
    nextPlayers,
  };
}

/**
 * Aplica a prévia de CSV de elencos de forma ESTRITAMENTE ATÔMICA (tudo-ou-nada).
 * Se houver qualquer erro de linha, recusa e mantém o pacote intacto.
 */
export function applySquadsCsvPreview(
  pack: SeasonDataPack,
  preview: SquadCsvImportPreview,
  author = 'Editor'
): { ok: boolean; pack: SeasonDataPack; error?: string } {
  if (preview.errors.length > 0) {
    return {
      ok: false,
      pack,
      error: `Importação bloqueada: existem ${preview.errors.length} erro(s) no CSV. Corrija todos os erros antes de aplicar (importação tudo-ou-nada).`,
    };
  }

  const now = new Date().toISOString();
  const nextPack: SeasonDataPack = {
    ...pack,
    updatedAt: now,
    players: preview.nextPlayers,
    auditLog: [
      {
        id: `aud-csv-${Date.now()}`,
        at: now,
        author,
        action: 'SQUADS_CSV_IMPORTED',
        targetType: 'IMPORT' as const,
        targetLabel: pack.name,
        summary: `CSV de elencos importado: ${preview.created.length} criado(s), ${preview.updated.length} alterado(s), ${preview.removed.length} removido(s).`,
      },
      ...(pack.auditLog ?? []),
    ].slice(0, 250),
  };

  return { ok: true, pack: nextPack };
}

// =========================================================================
// IMPORTAÇÃO DE LINKS CSV COM PRÉVIA + VALIDAÇÃO ESTRITA + TUDO-OU-NADA
// =========================================================================

export interface LinksCsvImportPreview {
  totalRows: number;
  changes: Array<{
    entityType: 'CLUB' | 'COMPETITION';
    entityId: string;
    entityName: string;
    field: 'escudoUrl' | 'logoUrl' | 'trofeuUrl';
    beforeUrl: string;
    afterUrl: string;
    isMixedContent: boolean;
  }>;
  warnings: string[];
  errors: ImportRowError[];
}

export function previewLinksCsvImport(
  csvText: string,
  pack: SeasonDataPack
): LinksCsvImportPreview {
  const matrix = parseCsvMatrix(csvText);
  const errors: ImportRowError[] = [];
  const warnings: string[] = [];
  const changes: LinksCsvImportPreview['changes'] = [];

  if (matrix.length < 2) {
    return {
      totalRows: 0,
      changes: [],
      warnings: [],
      errors: [{ line: 1, field: 'arquivo', message: 'CSV de links vazio.' }],
    };
  }

  const headers = matrix[0].map((h) => h.trim().toLowerCase());
  const idxTipo = headers.indexOf('tipo');
  const idxId = headers.indexOf('entidade_id');
  const idxCampo = headers.indexOf('campo');
  const idxUrl = headers.indexOf('url');

  if (idxId < 0 || idxCampo < 0 || idxUrl < 0) {
    return {
      totalRows: matrix.length - 1,
      changes: [],
      warnings: [],
      errors: [
        {
          line: 1,
          field: 'cabeçalho',
          message: 'Colunas obrigatórias ausentes: tipo, entidade_id, campo, url.',
        },
      ],
    };
  }

  const clubMap = new Map(pack.clubs.map((c) => [c.id, c]));
  const compMap = new Map(pack.competitions.map((c) => [c.key, c]));

  for (let r = 1; r < matrix.length; r++) {
    const lineNum = r + 1;
    const row = matrix[r];
    const rawTipo = (idxTipo >= 0 ? row[idxTipo] : '').trim().toUpperCase();
    const entityId = (row[idxId] ?? '').trim();
    const rawCampo = (row[idxCampo] ?? '').trim().toLowerCase();
    const rawUrl = (row[idxUrl] ?? '').trim();

    const check = validateImageUrl(rawUrl);
    if (!check.valid) {
      errors.push({
        line: lineNum,
        field: 'url',
        message: check.error ?? 'URL inválida.',
      });
      continue;
    }
    if (check.isMixedContent) {
      warnings.push(`Linha ${lineNum} (${entityId}): link HTTP inseguro (conteúdo misto).`);
    }

    const isClub = rawTipo === 'CLUBE' || rawCampo === 'escudo_url' || rawCampo === 'escudourl';
    if (isClub) {
      const club = clubMap.get(entityId);
      if (!club) {
        errors.push({ line: lineNum, field: 'entidade_id', message: `Clube "${entityId}" não encontrado.` });
        continue;
      }
      const beforeUrl = club.escudoUrl ?? '';
      if (beforeUrl !== check.normalizedUrl) {
        changes.push({
          entityType: 'CLUB',
          entityId: club.id,
          entityName: club.nome,
          field: 'escudoUrl',
          beforeUrl,
          afterUrl: check.normalizedUrl,
          isMixedContent: check.isMixedContent,
        });
      }
    } else {
      const comp = compMap.get(entityId);
      if (!comp) {
        errors.push({ line: lineNum, field: 'entidade_id', message: `Competição "${entityId}" não encontrada.` });
        continue;
      }
      const field: 'logoUrl' | 'trofeuUrl' =
        rawCampo === 'logo_url' || rawCampo === 'logourl' ? 'logoUrl' : 'trofeuUrl';
      const beforeUrl = comp[field] ?? '';
      if (beforeUrl !== check.normalizedUrl) {
        changes.push({
          entityType: 'COMPETITION',
          entityId: comp.key,
          entityName: comp.nome,
          field,
          beforeUrl,
          afterUrl: check.normalizedUrl,
          isMixedContent: check.isMixedContent,
        });
      }
    }
  }

  return { totalRows: matrix.length - 1, changes, warnings, errors };
}

export function applyLinksCsvPreview(
  pack: SeasonDataPack,
  preview: LinksCsvImportPreview,
  author = 'Editor'
): { ok: boolean; pack: SeasonDataPack; error?: string } {
  if (preview.errors.length > 0) {
    return {
      ok: false,
      pack,
      error: `Importação de links bloqueada: ${preview.errors.length} erro(s) encontrado(s).`,
    };
  }

  const map = new Map(
    preview.changes.map((c) => [`${c.entityType}:${c.entityId}:${c.field}`, c.afterUrl])
  );

  const nextClubs = pack.clubs.map((c) => {
    const u = map.get(`CLUB:${c.id}:escudoUrl`);
    return u !== undefined ? { ...c, escudoUrl: u || undefined } : c;
  });

  const nextComps = pack.competitions.map((comp) => {
    const logo = map.get(`COMPETITION:${comp.key}:logoUrl`);
    const trophy = map.get(`COMPETITION:${comp.key}:trofeuUrl`);
    if (logo === undefined && trophy === undefined) return comp;
    return {
      ...comp,
      ...(logo !== undefined ? { logoUrl: logo || undefined } : {}),
      ...(trophy !== undefined ? { trofeuUrl: trophy || undefined } : {}),
    };
  });

  const now = new Date().toISOString();
  return {
    ok: true,
    pack: {
      ...pack,
      updatedAt: now,
      clubs: nextClubs,
      competitions: nextComps,
      auditLog: [
        {
          id: `aud-links-csv-${Date.now()}`,
          at: now,
          author,
          action: 'LINKS_CSV_IMPORTED',
          targetType: 'IMPORT' as const,
          targetLabel: pack.name,
          summary: `${preview.changes.length} link(s) atualizado(s) via CSV.`,
        },
        ...(pack.auditLog ?? []),
      ].slice(0, 250),
    },
  };
}

// =========================================================================
// IMPORTAÇÃO DE PACOTE JSON COMPLETO COM PRÉVIA DE DIFF + TUDO-OU-NADA
// =========================================================================

export interface JsonPackImportPreview {
  candidatePack: SeasonDataPack | null;
  clubsCreated: number;
  clubsUpdated: number;
  clubsRemoved: number;
  playersCreated: number;
  playersUpdated: number;
  playersRemoved: number;
  competitionsUpdated: number;
  warnings: string[];
  errors: ImportRowError[];
}

export function previewSeasonPackJsonImport(
  jsonText: string,
  currentPack: SeasonDataPack
): JsonPackImportPreview {
  const errors: ImportRowError[] = [];
  const warnings: string[] = [];

  if (/data:image|;base64,/i.test(jsonText)) {
    return {
      candidatePack: null,
      clubsCreated: 0,
      clubsUpdated: 0,
      clubsRemoved: 0,
      playersCreated: 0,
      playersUpdated: 0,
      playersRemoved: 0,
      competitionsUpdated: 0,
      warnings: [],
      errors: [
        {
          line: 1,
          field: 'json',
          message: 'JSON contém dados base64/data:image proibidos. Apenas URLs externas são permitidas.',
        },
      ],
    };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(jsonText);
  } catch {
    return {
      candidatePack: null,
      clubsCreated: 0,
      clubsUpdated: 0,
      clubsRemoved: 0,
      playersCreated: 0,
      playersUpdated: 0,
      playersRemoved: 0,
      competitionsUpdated: 0,
      warnings: [],
      errors: [{ line: 1, field: 'json', message: 'JSON malformado. Verifique chaves, aspas e vírgulas.' }],
    };
  }

  let candidate = sanitizeSeasonDataPack(parsed);
  if (!candidate && parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
    const obj = parsed as Record<string, unknown>;
    const looksLikeSingleClub =
      !Array.isArray(obj.clubs) &&
      (Array.isArray(obj.players) || Array.isArray(obj.jogadores));

    if (looksLikeSingleClub) {
      const runtimeClubs = currentPack.clubs.map((c) => editableClubToRuntimeClub(c));
      const matchedRuntime = detectClubFromSquadJson(jsonText, runtimeClubs);
      if (!matchedRuntime) {
        const label = String(obj.name ?? obj.id ?? obj.shortName ?? 'clube');
        return {
          candidatePack: null,
          clubsCreated: 0,
          clubsUpdated: 0,
          clubsRemoved: 0,
          playersCreated: 0,
          playersUpdated: 0,
          playersRemoved: 0,
          competitionsUpdated: 0,
          warnings: [],
          errors: [
            {
              line: 1,
              field: 'id',
              message: `Clube "${label}" não encontrado neste pacote de temporada. Verifique o "id" ou "shortName".`,
            },
          ],
        };
      }

      try {
        const parsedSquad = parseExternalSquadJson(
          jsonText,
          matchedRuntime,
          currentPack.seasonYear
        );
        warnings.push(...parsedSquad.warnings);

        const nextPlayersForClub: EditablePlayerRecord[] = parsedSquad.players.map((p) => ({
          id: p.id,
          nome: p.nome,
          posicao: p.posicao,
          posicaoDetalhada: p.posicaoDetalhada,
          numeroCamisa: p.numeroCamisa,
          idade: p.idade,
          dataNascimento: p.dataNascimento,
          nacionalidade: p.nacionalidade,
          pePreferido: p.pePreferido,
          overall: p.overall,
          potencial: p.potencial,
          clubId: matchedRuntime.id,
          salarioMensal: p.salarioMensal,
          contratoAteAno: p.contratoAteAno,
          valorMercado: p.valorMercado,
          ehBaseOuCoringa: p.ehBaseOuCoringa,
          atributos: p.atributos,
        }));

        candidate = {
          ...currentPack,
          clubs: currentPack.clubs.map((c) =>
            c.id === matchedRuntime.id
              ? {
                  ...c,
                  ...(parsedSquad.clubPatch?.nomeCompleto
                    ? { nomeCompleto: parsedSquad.clubPatch.nomeCompleto }
                    : {}),
                  ...(parsedSquad.clubPatch?.estadio
                    ? { estadio: parsedSquad.clubPatch.estadio }
                    : {}),
                  ...(parsedSquad.clubPatch?.capacidade
                    ? { capacidade: parsedSquad.clubPatch.capacidade }
                    : {}),
                  ...(parsedSquad.clubPatch?.reputacao
                    ? { reputacao: parsedSquad.clubPatch.reputacao }
                    : {}),
                  ...(parsedSquad.clubPatch?.logoUrl
                    ? { escudoUrl: parsedSquad.clubPatch.logoUrl }
                    : {}),
                }
              : c
          ),
          players: [
            ...currentPack.players.filter((p) => p.clubId !== matchedRuntime.id),
            ...nextPlayersForClub,
          ],
        };
      } catch (err) {
        return {
          candidatePack: null,
          clubsCreated: 0,
          clubsUpdated: 0,
          clubsRemoved: 0,
          playersCreated: 0,
          playersUpdated: 0,
          playersRemoved: 0,
          competitionsUpdated: 0,
          warnings: [],
          errors: [
            {
              line: 1,
              field: 'players',
              message: err instanceof Error ? err.message : 'Erro ao validar elenco do clube.',
            },
          ],
        };
      }
    }
  }

  if (!candidate) {
    return {
      candidatePack: null,
      clubsCreated: 0,
      clubsUpdated: 0,
      clubsRemoved: 0,
      playersCreated: 0,
      playersUpdated: 0,
      playersRemoved: 0,
      competitionsUpdated: 0,
      warnings: [],
      errors: [
        {
          line: 1,
          field: 'estrutura',
          message: 'O JSON não corresponde a um Pacote de Temporada válido (faltam id, name, clubs ou players) nem a um clube único com "players".',
        },
      ],
    };
  }

  const validation = validateSeasonPack(candidate);
  validation.forEach((issue, idx) => {
    if (issue.severity === 'error') {
      errors.push({ line: idx + 1, field: issue.code, message: issue.message });
    } else {
      warnings.push(issue.message);
    }
  });

  const curClubMap = new Map(currentPack.clubs.map((c) => [c.id, c]));
  const nextClubMap = new Map(candidate.clubs.map((c) => [c.id, c]));
  let clubsCreated = 0;
  let clubsUpdated = 0;
  let clubsRemoved = 0;
  for (const [id, c] of nextClubMap.entries()) {
    const prev = curClubMap.get(id);
    if (!prev) clubsCreated++;
    else if (JSON.stringify(prev) !== JSON.stringify(c)) clubsUpdated++;
  }
  for (const id of curClubMap.keys()) {
    if (!nextClubMap.has(id)) clubsRemoved++;
  }

  const curPlayerMap = new Map(currentPack.players.map((p) => [p.id, p]));
  const nextPlayerMap = new Map(candidate.players.map((p) => [p.id, p]));
  let playersCreated = 0;
  let playersUpdated = 0;
  let playersRemoved = 0;
  for (const [id, p] of nextPlayerMap.entries()) {
    const prev = curPlayerMap.get(id);
    if (!prev) playersCreated++;
    else if (JSON.stringify(prev) !== JSON.stringify(p)) playersUpdated++;
  }
  for (const id of curPlayerMap.keys()) {
    if (!nextPlayerMap.has(id)) playersRemoved++;
  }

  const curCompMap = new Map(currentPack.competitions.map((c) => [c.key, c]));
  let competitionsUpdated = 0;
  for (const c of candidate.competitions) {
    const prev = curCompMap.get(c.key);
    if (!prev || JSON.stringify(prev) !== JSON.stringify(c)) competitionsUpdated++;
  }

  return {
    candidatePack: candidate,
    clubsCreated,
    clubsUpdated,
    clubsRemoved,
    playersCreated,
    playersUpdated,
    playersRemoved,
    competitionsUpdated,
    warnings,
    errors,
  };
}

export function applySeasonPackJsonPreview(
  currentPack: SeasonDataPack,
  preview: JsonPackImportPreview,
  author = 'Editor'
): { ok: boolean; pack: SeasonDataPack; error?: string } {
  if (!preview.candidatePack || preview.errors.length > 0) {
    return {
      ok: false,
      pack: currentPack,
      error: `Importação de JSON bloqueada: ${preview.errors.length} erro(s) encontrado(s).`,
    };
  }

  const now = new Date().toISOString();
  return {
    ok: true,
    pack: {
      ...preview.candidatePack,
      id: currentPack.id,
      updatedAt: now,
      auditLog: [
        {
          id: `aud-json-${Date.now()}`,
          at: now,
          author,
          action: 'PACK_JSON_IMPORTED',
          targetType: 'IMPORT' as const,
          targetLabel: currentPack.name,
          summary: `JSON completo importado: +${preview.clubsCreated}/~${preview.clubsUpdated} clubes, +${preview.playersCreated}/~${preview.playersUpdated} jogadores, ${preview.competitionsUpdated} competições alteradas.`,
        },
        ...(currentPack.auditLog ?? []),
      ].slice(0, 250),
    },
  };
}
