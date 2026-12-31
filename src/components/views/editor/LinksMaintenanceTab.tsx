import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  Globe,
  Loader2,
  RefreshCw,
  Replace,
  ShieldAlert,
  XCircle,
} from 'lucide-react';
import {
  applyBulkDomainReplace,
  collectPackImageLinks,
  exportBrokenLinksCsv,
  LinkCheckRecord,
  previewBulkDomainReplace,
  scanPackImageLinks,
  SeasonDataPack,
} from '../../../engine/dataPackEngine';
import { formatDateTimeBR } from '../../../engine/formatters';

interface LinksMaintenanceTabProps {
  pack: SeasonDataPack;
  author: string;
  onUpdatePack: (nextPack: SeasonDataPack) => void;
}

function downloadTextFile(filename: string, content: string, mime = 'text/csv;charset=utf-8') {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

export function LinksMaintenanceTab({
  pack,
  author,
  onUpdatePack,
}: LinksMaintenanceTabProps) {
  const [scanning, setScanning] = useState(false);
  const [progress, setProgress] = useState<{ completed: number; total: number }>({
    completed: 0,
    total: 0,
  });
  const [statusFilter, setStatusFilter] = useState<
    'ALL' | 'BROKEN_ONLY' | 'ok' | 'mixed_http' | 'hotlink_blocked' | 'broken'
  >('ALL');

  const [findPattern, setFindPattern] = useState('');
  const [replacePattern, setReplacePattern] = useState('');
  const [replaceFeedback, setReplaceFeedback] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);

  const allLinks = useMemo(() => collectPackImageLinks(pack), [pack]);

  const rows = useMemo(() => {
    return allLinks.map((item) => {
      const check: LinkCheckRecord | undefined = pack.linkChecks?.[item.key];
      return {
        ...item,
        check,
      };
    });
  }, [allLinks, pack.linkChecks]);

  const stats = useMemo(() => {
    let ok = 0;
    let mixed = 0;
    let hotlink = 0;
    let broken = 0;
    let unchecked = 0;
    for (const r of rows) {
      if (!r.check) unchecked++;
      else if (r.check.status === 'ok') ok++;
      else if (r.check.status === 'mixed_http') mixed++;
      else if (r.check.status === 'hotlink_blocked') hotlink++;
      else broken++;
    }
    return { total: rows.length, ok, mixed, hotlink, broken, unchecked };
  }, [rows]);

  const filteredRows = useMemo(() => {
    return rows.filter((r) => {
      if (statusFilter === 'ALL') return true;
      if (statusFilter === 'BROKEN_ONLY') {
        return r.check && r.check.status !== 'ok';
      }
      if (!r.check) return false;
      if (statusFilter === 'broken') {
        return r.check.status === 'broken' || r.check.status === 'invalid';
      }
      return r.check.status === statusFilter;
    });
  }, [rows, statusFilter]);

  const replacePreviewResult = useMemo(() => {
    if (!findPattern.trim()) return { changes: [], invalidAfterCount: 0 };
    return previewBulkDomainReplace(pack, findPattern, replacePattern);
  }, [pack, findPattern, replacePattern]);
  const replacePreview = replacePreviewResult.changes;

  const handleScanAll = async () => {
    if (scanning) return;
    setScanning(true);
    setProgress({ completed: 0, total: allLinks.length });
    try {
      const { pack: updatedPack } = await scanPackImageLinks(pack, {
        concurrency: 5,
        author,
        onProgress: (completed, total) => {
          setProgress({ completed, total });
        },
      });
      onUpdatePack(updatedPack);
    } finally {
      setScanning(false);
    }
  };

  const handleExportBrokenCsv = () => {
    const csv = exportBrokenLinksCsv(pack);
    const safeName = pack.name.toLowerCase().replace(/[^a-z0-9]+/g, '-');
    downloadTextFile(`links-quebrados-${safeName}.csv`, csv);
  };

  const handleApplyBulkReplace = () => {
    setReplaceFeedback(null);
    const res = applyBulkDomainReplace(pack, findPattern, replacePattern, author);
    if (res.error) {
      setReplaceFeedback({ type: 'error', text: res.error });
      return;
    }
    if (res.changedCount === 0) {
      setReplaceFeedback({ type: 'error', text: 'Nenhum link correspondente encontrado.' });
      return;
    }
    onUpdatePack(res.pack);
    setReplaceFeedback({
      type: 'success',
      text: `${res.changedCount} link(s) substituído(s) com sucesso.`,
    });
    setFindPattern('');
    setReplacePattern('');
  };

  const brokenCountTotal = stats.mixed + stats.hotlink + stats.broken;

  return (
    <div className="space-y-5">
      {/* Top Action Bar & Counters */}
      <div className="bg-[#121824] border border-slate-800 rounded-xl p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-bold text-slate-100">
              Verificação e Manutenção de Links Externos
            </h2>
            <p className="text-xs text-slate-400 mt-0.5">
              Testa escudos de clubes, logos de competições e fotos de troféus (máx. 5 requisições simultâneas) e registra a data da última checagem.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleScanAll}
              disabled={scanning || allLinks.length === 0}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-emerald-500 hover:bg-emerald-400 disabled:opacity-50 text-slate-950 font-semibold text-xs cursor-pointer"
            >
              {scanning ? (
                <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
              ) : (
                <RefreshCw className="w-4 h-4" aria-hidden="true" />
              )}
              {scanning
                ? `Testando ${progress.completed}/${progress.total}...`
                : `Testar Links (${allLinks.length})`}
            </button>

            <button
              type="button"
              onClick={handleExportBrokenCsv}
              disabled={brokenCountTotal === 0}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 disabled:opacity-40 border border-slate-700 text-xs font-medium text-slate-100 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5 text-amber-400" aria-hidden="true" />
              Exportar Quebrados (CSV)
            </button>
          </div>
        </div>

        {scanning && progress.total > 0 && (
          <div className="space-y-1">
            <div className="w-full h-2 rounded-full bg-slate-800 overflow-hidden">
              <div
                className="h-full bg-emerald-500 transition-all"
                style={{ width: `${Math.round((progress.completed / progress.total) * 100)}%` }}
              />
            </div>
            <div className="text-[11px] font-mono text-slate-400 tabular-nums">
              {progress.completed} de {progress.total} links verificados
            </div>
          </div>
        )}

        <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 tabular-nums">
          <div className="bg-[#0B0F17] border border-slate-800 rounded-lg p-3">
            <div className="text-[11px] text-slate-400">Total Cadastrados</div>
            <div className="font-mono text-lg font-bold text-slate-100 mt-0.5">{stats.total}</div>
          </div>
          <div className="bg-[#0B0F17] border border-slate-800 rounded-lg p-3">
            <div className="text-[11px] text-emerald-400">OK (HTTPS)</div>
            <div className="font-mono text-lg font-bold text-emerald-300 mt-0.5">{stats.ok}</div>
          </div>
          <div className="bg-[#0B0F17] border border-slate-800 rounded-lg p-3">
            <div className="text-[11px] text-amber-400">HTTP Misto</div>
            <div className="font-mono text-lg font-bold text-amber-300 mt-0.5">{stats.mixed}</div>
          </div>
          <div className="bg-[#0B0F17] border border-slate-800 rounded-lg p-3">
            <div className="text-[11px] text-orange-400">Hotlink Bloqueado</div>
            <div className="font-mono text-lg font-bold text-orange-300 mt-0.5">{stats.hotlink}</div>
          </div>
          <div className="bg-[#0B0F17] border border-slate-800 rounded-lg p-3">
            <div className="text-[11px] text-rose-400">Quebrados / Inválidos</div>
            <div className="font-mono text-lg font-bold text-rose-300 mt-0.5">{stats.broken}</div>
          </div>
        </div>
      </div>

      {/* Bulk Domain / Path Replacement */}
      <div className="bg-[#121824] border border-slate-800 rounded-xl p-5 space-y-4">
        <div className="flex items-center gap-2">
          <Replace className="w-4 h-4 text-sky-400" aria-hidden="true" />
          <h3 className="text-sm font-bold text-slate-100">
            Substituição em Massa de Domínio ou Caminho
          </h3>
        </div>
        <p className="text-xs text-slate-400">
          Ideal se um servidor ou repositório de escudos/troféus mudar de endereço. Visualize a prévia exata antes de aplicar.
        </p>

        {replaceFeedback && (
          <div
            className={`px-3.5 py-2.5 rounded-lg border text-xs ${
              replaceFeedback.type === 'error'
                ? 'bg-rose-950/40 border-rose-800/70 text-rose-200'
                : 'bg-emerald-950/40 border-emerald-700/60 text-emerald-200'
            }`}
          >
            {replaceFeedback.text}
          </div>
        )}

        <div className="grid grid-cols-1 md:grid-cols-12 gap-3 items-end">
          <div className="md:col-span-5">
            <label className="block text-xs font-medium text-slate-300 mb-1">
              Procurar trecho / domínio antigo
            </label>
            <input
              type="text"
              value={findPattern}
              onChange={(e) => setFindPattern(e.target.value)}
              placeholder="Ex: https://cdn-antigo.com/escudos/"
              className="w-full min-h-[38px] bg-[#0B0F17] border border-slate-700/90 rounded-lg px-3 py-1.5 text-xs text-slate-100"
            />
          </div>
          <div className="md:col-span-5">
            <label className="block text-xs font-medium text-slate-300 mb-1">
              Substituir por novo trecho / domínio
            </label>
            <input
              type="text"
              value={replacePattern}
              onChange={(e) => setReplacePattern(e.target.value)}
              placeholder="Ex: https://cdn-novo.com/img/"
              className="w-full min-h-[38px] bg-[#0B0F17] border border-slate-700/90 rounded-lg px-3 py-1.5 text-xs text-slate-100"
            />
          </div>
          <div className="md:col-span-2">
            <button
              type="button"
              disabled={replacePreview.length === 0 || replacePreviewResult.invalidAfterCount > 0}
              onClick={handleApplyBulkReplace}
              className="w-full min-h-[38px] px-3 py-1.5 rounded-lg bg-sky-500 hover:bg-sky-400 disabled:opacity-40 text-slate-950 font-semibold text-xs cursor-pointer"
            >
              Aplicar ({replacePreview.length})
            </button>
          </div>
        </div>

        {replacePreview.length > 0 && (
          <div className="bg-[#0B0F17] border border-slate-800 rounded-lg overflow-hidden">
            <div className="px-3 py-2 border-b border-slate-800 text-[11px] font-semibold flex items-center justify-between gap-2">
              <span className="text-sky-300">
                Prévia: {replacePreview.length} link(s) serão alterados
              </span>
              {replacePreviewResult.invalidAfterCount > 0 && (
                <span className="text-rose-400">
                  {replacePreviewResult.invalidAfterCount} ficaria(m) inválido(s) — bloqueado
                </span>
              )}
            </div>
            <div className="max-h-44 overflow-y-auto divide-y divide-slate-800/70 text-[11px]">
              {replacePreview.slice(0, 25).map((item, idx) => (
                <div key={idx} className="px-3 py-2 space-y-0.5">
                  <div className="font-semibold text-slate-200">
                    {item.entityName} ({item.field})
                  </div>
                  <div className="font-mono text-rose-300/90 truncate">− {item.beforeUrl}</div>
                  <div className="font-mono text-emerald-300 truncate">+ {item.afterUrl}</div>
                </div>
              ))}
              {replacePreview.length > 25 && (
                <div className="px-3 py-2 text-slate-400">
                  ... e mais {replacePreview.length - 25} alteração(ões).
                </div>
              )}
            </div>
          </div>
        )}
      </div>

      {/* Audited Links Table */}
      <div className="bg-[#121824] border border-slate-800 rounded-xl overflow-hidden">
        <div className="p-3.5 border-b border-slate-800 flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1.5">
            {(
              [
                { id: 'ALL', label: `Todos (${rows.length})` },
                { id: 'BROKEN_ONLY', label: `Com Problemas (${brokenCountTotal})` },
                { id: 'ok', label: `OK (${stats.ok})` },
                { id: 'hotlink_blocked', label: `Hotlink (${stats.hotlink})` },
                { id: 'broken', label: `Quebrados (${stats.broken})` },
              ] as const
            ).map((f) => (
              <button
                key={f.id}
                type="button"
                onClick={() => setStatusFilter(f.id)}
                className={`px-2.5 py-1 rounded-md text-[11px] font-medium cursor-pointer ${
                  statusFilter === f.id
                    ? 'bg-slate-800 text-emerald-300 border border-emerald-500/35'
                    : 'bg-[#0B0F17] text-slate-400 border border-slate-800 hover:text-slate-200'
                }`}
              >
                {f.label}
              </button>
            ))}
          </div>
        </div>

        <div className="max-h-[460px] overflow-y-auto">
          <table className="w-full table-fixed text-left border-collapse text-xs">
            <thead className="sticky top-0 bg-[#0E131E] border-b border-slate-800 text-[11px] uppercase tracking-wider text-slate-400">
              <tr>
                <th className="w-28 sm:w-36 md:w-44 pl-3 sm:pl-3.5 pr-1.5 py-2.5">Entidade</th>
                <th className="hidden sm:table-cell w-24 px-2 py-2.5">Campo</th>
                <th className="px-1.5 sm:px-2 py-2.5">URL</th>
                <th className="w-24 sm:w-28 px-1.5 sm:px-2 py-2.5">Status</th>
                <th className="hidden md:table-cell w-32 pl-2 pr-3.5 py-2.5 text-right">Último Teste</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/70">
              {filteredRows.map((row) => {
                const st = row.check?.status;
                return (
                  <tr key={row.key} className="hover:bg-slate-800/30">
                    <td className="pl-3 sm:pl-3.5 pr-1.5 py-2.5 font-medium text-slate-100 min-w-0">
                      <div className="truncate">{row.entityName}</div>
                      <div className="sm:hidden font-mono text-[10px] text-slate-500 truncate">{row.field}</div>
                    </td>
                    <td className="hidden sm:table-cell px-2 py-2.5 font-mono text-[11px] text-slate-400 truncate">
                      {row.field}
                    </td>
                    <td className="px-1.5 sm:px-2 py-2.5 min-w-0">
                      <div className="font-mono text-[11px] text-slate-300 truncate" title={row.url}>
                        {row.url}
                      </div>
                      {row.check?.reason && (
                        <div className="text-[10px] text-slate-500 truncate">{row.check.reason}</div>
                      )}
                    </td>
                    <td className="px-1.5 sm:px-2 py-2.5 whitespace-nowrap">
                      {!st ? (
                        <span className="inline-flex items-center gap-1 text-[11px] text-slate-500">
                          <Globe className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                          <span>Pendente</span>
                        </span>
                      ) : st === 'ok' ? (
                        <span className="inline-flex items-center gap-1 text-[11px] text-emerald-400 font-medium">
                          <CheckCircle2 className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                          OK
                        </span>
                      ) : st === 'mixed_http' ? (
                        <span className="inline-flex items-center gap-1 text-[11px] text-amber-300 font-medium">
                          <AlertTriangle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                          HTTP
                        </span>
                      ) : st === 'hotlink_blocked' ? (
                        <span className="inline-flex items-center gap-1 text-[11px] text-orange-300 font-medium">
                          <ShieldAlert className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                          Hotlink
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 text-[11px] text-rose-400 font-medium">
                          <XCircle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                          Quebrado
                        </span>
                      )}
                    </td>
                    <td className="hidden md:table-cell pl-2 pr-3.5 py-2.5 text-right font-mono text-[11px] text-slate-400 whitespace-nowrap tabular-nums">
                      {row.check?.checkedAt ? formatDateTimeBR(row.check.checkedAt) : '—'}
                    </td>
                  </tr>
                );
              })}
              {filteredRows.length === 0 && (
                <tr>
                  <td colSpan={5} className="px-4 py-10 text-center text-slate-400">
                    Nenhum link nesta categoria.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
