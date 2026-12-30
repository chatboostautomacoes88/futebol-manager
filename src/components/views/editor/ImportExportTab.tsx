import React, { useRef, useState } from 'react';
import {
  AlertTriangle,
  Check,
  Download,
  FileJson,
  FileSpreadsheet,
  Link2,
  Upload,
  XCircle,
} from 'lucide-react';
import { SeasonDataPack } from '../../../engine/dataPackEngine';
import {
  applyLinksCsvPreview,
  applySeasonPackJsonPreview,
  applySquadsCsvPreview,
  exportLinksCsv,
  exportSeasonPackJson,
  exportSquadsCsv,
  JsonPackImportPreview,
  LinksCsvImportPreview,
  previewLinksCsvImport,
  previewSeasonPackJsonImport,
  previewSquadsCsvImport,
  SquadCsvImportPreview,
} from '../../../engine/dataPackImportExport';

interface ImportExportTabProps {
  pack: SeasonDataPack;
  author: string;
  onApplyImportedPack: (nextPack: SeasonDataPack) => void;
}

type ImportKind = 'squads-csv' | 'links-csv' | 'pack-json';

function downloadText(filename: string, content: string, mime: string) {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

export function ImportExportTab({
  pack,
  author,
  onApplyImportedPack,
}: ImportExportTabProps) {
  const [importKind, setImportKind] = useState<ImportKind>('squads-csv');
  const [rawInput, setRawInput] = useState('');
  const [removeMissingPlayers, setRemoveMissingPlayers] = useState(false);

  const [squadPreview, setSquadPreview] = useState<SquadCsvImportPreview | null>(null);
  const [linksPreview, setLinksPreview] = useState<LinksCsvImportPreview | null>(null);
  const [jsonPreview, setJsonPreview] = useState<JsonPackImportPreview | null>(null);
  const [statusMessage, setStatusMessage] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const slug = pack.name.toLowerCase().replace(/[^a-z0-9]+/g, '-');

  const clearPreviews = () => {
    setSquadPreview(null);
    setLinksPreview(null);
    setJsonPreview(null);
    setStatusMessage(null);
  };

  const handleAnalyze = (textOverride?: string, kindOverride?: ImportKind) => {
    const text = (textOverride ?? rawInput).trim();
    const kind = kindOverride ?? importKind;
    clearPreviews();
    if (!text) {
      setStatusMessage({ type: 'error', text: 'Cole o conteúdo ou selecione um arquivo primeiro.' });
      return;
    }

    if (kind === 'squads-csv') {
      setSquadPreview(previewSquadsCsvImport(text, pack, { removeMissingPlayers }));
    } else if (kind === 'links-csv') {
      setLinksPreview(previewLinksCsvImport(text, pack));
    } else {
      setJsonPreview(previewSeasonPackJsonImport(text, pack));
    }
  };

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const content = typeof reader.result === 'string' ? reader.result : '';
      const inferredKind: ImportKind = file.name.toLowerCase().endsWith('.json')
        ? 'pack-json'
        : importKind === 'pack-json'
          ? 'squads-csv'
          : importKind;
      setImportKind(inferredKind);
      setRawInput(content);
      handleAnalyze(content, inferredKind);
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  const handleConfirmApply = () => {
    setStatusMessage(null);
    if (squadPreview) {
      const res = applySquadsCsvPreview(pack, squadPreview, author);
      if (!res.ok) {
        setStatusMessage({ type: 'error', text: res.error ?? 'Importação bloqueada por erros.' });
        return;
      }
      onApplyImportedPack(res.pack);
      clearPreviews();
      setRawInput('');
      setStatusMessage({
        type: 'success',
        text: `Elencos aplicados: ${squadPreview.created.length} criados, ${squadPreview.updated.length} alterados, ${squadPreview.removed.length} removidos.`,
      });
      return;
    }

    if (linksPreview) {
      const res = applyLinksCsvPreview(pack, linksPreview, author);
      if (!res.ok) {
        setStatusMessage({ type: 'error', text: res.error ?? 'Importação de links bloqueada.' });
        return;
      }
      onApplyImportedPack(res.pack);
      clearPreviews();
      setRawInput('');
      setStatusMessage({
        type: 'success',
        text: `${linksPreview.changes.length} link(s) atualizado(s) com sucesso.`,
      });
      return;
    }

    if (jsonPreview) {
      const res = applySeasonPackJsonPreview(pack, jsonPreview, author);
      if (!res.ok) {
        setStatusMessage({ type: 'error', text: res.error ?? 'Importação de JSON bloqueada.' });
        return;
      }
      onApplyImportedPack(res.pack);
      clearPreviews();
      setRawInput('');
      setStatusMessage({
        type: 'success',
        text: `Pacote JSON aplicado com sucesso (${jsonPreview.clubsUpdated} clubes atualizados, ${jsonPreview.playersUpdated} jogadores atualizados).`,
      });
    }
  };

  const activeErrors =
    squadPreview?.errors ?? linksPreview?.errors ?? jsonPreview?.errors ?? [];
  const activeWarnings =
    squadPreview?.warnings ?? linksPreview?.warnings ?? jsonPreview?.warnings ?? [];
  const hasPreview = Boolean(squadPreview || linksPreview || jsonPreview);

  return (
    <div className="space-y-6">
      {/* Export Section */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <div className="bg-[#121824] border border-slate-800 rounded-xl p-4 flex flex-col justify-between gap-4">
          <div className="space-y-1.5">
            <div className="flex items-center gap-2 text-emerald-400">
              <FileJson className="w-4 h-4" aria-hidden="true" />
              <h3 className="text-sm font-bold text-slate-100">Pacote Completo (JSON)</h3>
            </div>
            <p className="text-xs text-slate-400 leading-relaxed">
              Exporta todos os clubes, elencos, competições, configurações de temporada e links externos (zero base64, zero fotos de jogadores).
            </p>
          </div>
          <button
            type="button"
            onClick={() =>
              downloadText(
                `brazuka-pacote-${slug}-v${pack.version}.json`,
                exportSeasonPackJson(pack),
                'application/json;charset=utf-8'
              )
            }
            className="w-full min-h-[38px] inline-flex items-center justify-center gap-2 px-3 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-xs font-semibold text-slate-100 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5 text-emerald-400" aria-hidden="true" />
            Exportar Pacote JSON
          </button>
        </div>

        <div className="bg-[#121824] border border-slate-800 rounded-xl p-4 flex flex-col justify-between gap-4">
          <div className="space-y-1.5">
            <div className="flex items-center gap-2 text-sky-400">
              <FileSpreadsheet className="w-4 h-4" aria-hidden="true" />
              <h3 className="text-sm font-bold text-slate-100">Elencos (CSV para Planilha)</h3>
            </div>
            <p className="text-xs text-slate-400 leading-relaxed">
              Planilha com clube, jogador, posição, número, idade, OVR, potencial, salário e contrato — sem coluna de foto. Edite no Excel/Sheets e reimporte.
            </p>
          </div>
          <button
            type="button"
            onClick={() =>
              downloadText(
                `brazuka-elencos-${slug}.csv`,
                exportSquadsCsv(pack),
                'text/csv;charset=utf-8'
              )
            }
            className="w-full min-h-[38px] inline-flex items-center justify-center gap-2 px-3 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-xs font-semibold text-slate-100 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5 text-sky-400" aria-hidden="true" />
            Exportar Elencos CSV
          </button>
        </div>

        <div className="bg-[#121824] border border-slate-800 rounded-xl p-4 flex flex-col justify-between gap-4">
          <div className="space-y-1.5">
            <div className="flex items-center gap-2 text-amber-400">
              <Link2 className="w-4 h-4" aria-hidden="true" />
              <h3 className="text-sm font-bold text-slate-100">Links de Imagens (CSV)</h3>
            </div>
            <p className="text-xs text-slate-400 leading-relaxed">
              Tabela enxuta com todos os links de escudos de clubes, logos de competições e fotos de troféus para atualização rápida em lote.
            </p>
          </div>
          <button
            type="button"
            onClick={() =>
              downloadText(
                `brazuka-links-${slug}.csv`,
                exportLinksCsv(pack),
                'text/csv;charset=utf-8'
              )
            }
            className="w-full min-h-[38px] inline-flex items-center justify-center gap-2 px-3 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-xs font-semibold text-slate-100 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5 text-amber-400" aria-hidden="true" />
            Exportar Links CSV
          </button>
        </div>
      </div>

      {/* Import Workflow with Mandatory Diff Preview */}
      <div className="bg-[#121824] border border-slate-800 rounded-xl p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-base font-bold text-slate-100">
              Importar com Prévia de Alterações (Tudo-ou-Nada)
            </h3>
            <p className="text-xs text-slate-400 mt-0.5">
              Nenhum dado é alterado antes da conferência. Se houver qualquer erro de validação, a aplicação é bloqueada por inteiro.
            </p>
          </div>

          <div className="flex items-center gap-1 p-1 bg-[#0B0F17] border border-slate-800 rounded-lg">
            {(
              [
                { id: 'squads-csv', label: 'Elencos (CSV)' },
                { id: 'links-csv', label: 'Links (CSV)' },
                { id: 'pack-json', label: 'Pacote (JSON)' },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => {
                  setImportKind(opt.id);
                  clearPreviews();
                }}
                className={`px-3 py-1.5 rounded-md text-xs font-medium cursor-pointer ${
                  importKind === opt.id
                    ? 'bg-slate-800 text-emerald-300'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        {statusMessage && (
          <div
            className={`px-3.5 py-2.5 rounded-lg border text-xs ${
              statusMessage.type === 'error'
                ? 'bg-rose-950/40 border-rose-800/70 text-rose-200'
                : 'bg-emerald-950/40 border-emerald-700/60 text-emerald-200'
            }`}
          >
            {statusMessage.text}
          </div>
        )}

        <div className="space-y-3">
          <div className="flex flex-wrap items-center gap-3">
            <input
              ref={fileInputRef}
              type="file"
              accept={importKind === 'pack-json' ? '.json,application/json' : '.csv,text/csv,text/plain'}
              onChange={handleFileUpload}
              className="hidden"
            />
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-xs font-medium text-slate-100 cursor-pointer"
            >
              <Upload className="w-3.5 h-3.5 text-emerald-400" aria-hidden="true" />
              Carregar Arquivo ({importKind === 'pack-json' ? '.json' : '.csv'})
            </button>

            {importKind === 'squads-csv' && (
              <label className="inline-flex items-center gap-2 text-xs text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={removeMissingPlayers}
                  onChange={(e) => setRemoveMissingPlayers(e.target.checked)}
                  className="rounded border-slate-700 bg-[#0B0F17]"
                />
                Remover jogadores ausentes no CSV
              </label>
            )}
          </div>

          <textarea
            rows={7}
            value={rawInput}
            onChange={(e) => setRawInput(e.target.value)}
            placeholder={
              importKind === 'pack-json'
                ? 'Cole o JSON completo do pacote de temporada...'
                : importKind === 'links-csv'
                  ? 'tipo,entidade_id,entidade_nome,campo,url\nCLUBE,flamengo,Flamengo,escudo_url,https://...'
                  : 'id,clube_id,clube_nome,nome,posicao,numero_camisa,idade,overall,potencial,nacionalidade,pe_preferido,salario_mensal,contrato_ate,valor_mercado'
            }
            className="w-full bg-[#0B0F17] border border-slate-800 rounded-lg p-3 font-mono text-xs text-slate-200 placeholder:text-slate-600 focus:outline-none focus:border-emerald-500/70"
          />

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => handleAnalyze()}
              className="px-4 py-2 rounded-lg bg-sky-500 hover:bg-sky-400 text-slate-950 font-semibold text-xs cursor-pointer"
            >
              Gerar Prévia das Alterações
            </button>
            {hasPreview && (
              <button
                type="button"
                onClick={clearPreviews}
                className="px-3 py-2 rounded-lg bg-slate-800 text-xs text-slate-300 cursor-pointer"
              >
                Limpar Prévia
              </button>
            )}
          </div>
        </div>

        {/* Mandatory Diff Preview Box */}
        {hasPreview && (
          <div className="bg-[#0B0F17] border border-slate-700 rounded-xl p-4 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h4 className="text-sm font-bold text-slate-100">
                Prévia de Importação — Conferência Obrigatória
              </h4>
              <span
                className={`text-xs font-semibold ${
                  activeErrors.length > 0 ? 'text-rose-400' : 'text-emerald-400'
                }`}
              >
                {activeErrors.length > 0
                  ? `${activeErrors.length} erro(s) — aplicação bloqueada`
                  : 'Validação aprovada — pronto para aplicar'}
              </span>
            </div>

            {/* Summary counts */}
            {squadPreview && (
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-xs tabular-nums">
                <div className="bg-[#121824] border border-slate-800 rounded-lg p-2.5">
                  <div className="text-slate-400">Criados</div>
                  <div className="font-mono text-base font-bold text-emerald-400">
                    +{squadPreview.created.length}
                  </div>
                </div>
                <div className="bg-[#121824] border border-slate-800 rounded-lg p-2.5">
                  <div className="text-slate-400">Alterados</div>
                  <div className="font-mono text-base font-bold text-sky-400">
                    {squadPreview.updated.length}
                  </div>
                </div>
                <div className="bg-[#121824] border border-slate-800 rounded-lg p-2.5">
                  <div className="text-slate-400">Removidos</div>
                  <div className="font-mono text-base font-bold text-rose-400">
                    -{squadPreview.removed.length}
                  </div>
                </div>
                <div className="bg-[#121824] border border-slate-800 rounded-lg p-2.5">
                  <div className="text-slate-400">Sem alteração</div>
                  <div className="font-mono text-base font-bold text-slate-300">
                    {squadPreview.unchangedCount}
                  </div>
                </div>
              </div>
            )}

            {linksPreview && (
              <div className="text-xs text-slate-300">
                Linhas analisadas: <strong className="font-mono">{linksPreview.totalRows}</strong> ·
                Links com alteração:{' '}
                <strong className="font-mono text-sky-300">{linksPreview.changes.length}</strong>
              </div>
            )}

            {jsonPreview && (
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-xs tabular-nums">
                <div className="bg-[#121824] border border-slate-800 rounded-lg p-2.5">
                  <div className="text-slate-400">Clubes (C/A/R)</div>
                  <div className="font-mono text-sm font-bold text-slate-100">
                    +{jsonPreview.clubsCreated} / {jsonPreview.clubsUpdated} / -{jsonPreview.clubsRemoved}
                  </div>
                </div>
                <div className="bg-[#121824] border border-slate-800 rounded-lg p-2.5">
                  <div className="text-slate-400">Jogadores (C/A/R)</div>
                  <div className="font-mono text-sm font-bold text-slate-100">
                    +{jsonPreview.playersCreated} / {jsonPreview.playersUpdated} / -{jsonPreview.playersRemoved}
                  </div>
                </div>
                <div className="bg-[#121824] border border-slate-800 rounded-lg p-2.5">
                  <div className="text-slate-400">Competições Alt.</div>
                  <div className="font-mono text-sm font-bold text-sky-400">
                    {jsonPreview.competitionsUpdated}
                  </div>
                </div>
                <div className="bg-[#121824] border border-slate-800 rounded-lg p-2.5">
                  <div className="text-slate-400">Erros</div>
                  <div className="font-mono text-sm font-bold text-rose-400">
                    {jsonPreview.errors.length}
                  </div>
                </div>
              </div>
            )}

            {/* Errors list */}
            {activeErrors.length > 0 && (
              <div className="bg-rose-950/35 border border-rose-800/70 rounded-lg p-3 space-y-1.5 max-h-48 overflow-y-auto">
                <div className="text-xs font-semibold text-rose-300 flex items-center gap-1.5">
                  <XCircle className="w-4 h-4 shrink-0" aria-hidden="true" />
                  Erros encontrados (nenhum dado será gravado até corrigir):
                </div>
                {activeErrors.map((err, idx) => (
                  <div key={idx} className="text-[11px] font-mono text-rose-200">
                    Linha {err.line} [{err.field}]: {err.message}
                  </div>
                ))}
              </div>
            )}

            {/* Warnings list */}
            {activeWarnings.length > 0 && (
              <div className="bg-amber-950/35 border border-amber-700/60 rounded-lg p-3 space-y-1 max-h-36 overflow-y-auto">
                <div className="text-xs font-semibold text-amber-300 flex items-center gap-1.5">
                  <AlertTriangle className="w-4 h-4 shrink-0" aria-hidden="true" />
                  Avisos ({activeWarnings.length}):
                </div>
                {activeWarnings.slice(0, 12).map((w, idx) => (
                  <div key={idx} className="text-[11px] text-amber-200">
                    {w}
                  </div>
                ))}
              </div>
            )}

            {/* Detailed diff list for Squads CSV */}
            {squadPreview && (squadPreview.updated.length > 0 || squadPreview.created.length > 0) && (
              <div className="max-h-56 overflow-y-auto border border-slate-800 rounded-lg divide-y divide-slate-800/70 text-[11px]">
                {squadPreview.created.slice(0, 20).map((p) => (
                  <div key={`new-${p.id}`} className="px-3 py-2 bg-emerald-950/20">
                    <span className="font-semibold text-emerald-300">+ NOVO: {p.nome}</span>{' '}
                    <span className="text-slate-400">
                      ({p.posicao} · #{p.numeroCamisa} · OVR {p.overall} · {p.clubId})
                    </span>
                  </div>
                ))}
                {squadPreview.updated.slice(0, 30).map((u) => (
                  <div key={`upd-${u.after.id}`} className="px-3 py-2 space-y-0.5">
                    <div className="font-semibold text-slate-200">{u.after.nome}</div>
                    <div className="flex flex-wrap gap-x-3 gap-y-0.5 font-mono text-[10px] text-slate-400">
                      {u.changes.map((ch, idx) => (
                        <span key={idx}>
                          {ch.field}: <span className="text-rose-300">{ch.before}</span> →{' '}
                          <span className="text-emerald-300">{ch.after}</span>
                        </span>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            )}

            {/* Detailed diff list for Links CSV */}
            {linksPreview && linksPreview.changes.length > 0 && (
              <div className="max-h-52 overflow-y-auto border border-slate-800 rounded-lg divide-y divide-slate-800/70 text-[11px]">
                {linksPreview.changes.slice(0, 30).map((ch, idx) => (
                  <div key={idx} className="px-3 py-2 space-y-0.5">
                    <div className="font-semibold text-slate-200">
                      {ch.entityName} ({ch.field})
                    </div>
                    <div className="font-mono text-rose-300/80 truncate">
                      − {ch.beforeUrl || '(vazio)'}
                    </div>
                    <div className="font-mono text-emerald-300 truncate">
                      + {ch.afterUrl || '(vazio)'}
                    </div>
                  </div>
                ))}
              </div>
            )}

            <div className="flex justify-end gap-2 pt-2 border-t border-slate-800">
              <button
                type="button"
                onClick={clearPreviews}
                className="px-3 py-2 rounded-lg bg-slate-800 text-xs text-slate-200 cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={activeErrors.length > 0}
                onClick={handleConfirmApply}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-emerald-500 hover:bg-emerald-400 disabled:opacity-40 disabled:cursor-not-allowed text-slate-950 font-semibold text-xs cursor-pointer"
              >
                <Check className="w-4 h-4" aria-hidden="true" />
                Confirmar e Aplicar Alterações
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
