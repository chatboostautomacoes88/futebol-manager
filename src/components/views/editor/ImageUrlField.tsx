import React, { useEffect, useState } from 'react';
import { AlertTriangle, CheckCircle2, Globe, Loader2, ShieldAlert, X, XCircle } from 'lucide-react';
import { validateImageUrl } from '../../../engine/formatters';
import { ImageLinkProbeResult, probeImageUrl } from '../../../engine/imageResolver';

interface ImageUrlFieldProps {
  id?: string;
  label: string;
  value: string;
  onChange: (nextUrl: string) => void;
  placeholder?: string;
  helperText?: string;
  /** Preview visual no tamanho real do jogo (escudo, logo ou troféu) */
  renderPreview?: (normalizedUrl: string | undefined) => React.ReactNode;
}

export function ImageUrlField({
  id,
  label,
  value,
  onChange,
  placeholder = 'https://exemplo.com/imagem.png',
  helperText,
  renderPreview,
}: ImageUrlFieldProps) {
  const [testing, setTesting] = useState(false);
  const [probeResult, setProbeResult] = useState<ImageLinkProbeResult | null>(null);

  const validation = validateImageUrl(value);
  const trimmed = value.trim();

  // Reseta o status do teste quando o link muda
  useEffect(() => {
    setProbeResult(null);
  }, [trimmed]);

  const handleTest = async () => {
    if (!trimmed) {
      setProbeResult(null);
      return;
    }
    if (!validation.valid) {
      setProbeResult({
        url: trimmed,
        status: 'invalid',
        reason: validation.error ?? 'Link inválido.',
        checkedAt: new Date().toISOString(),
      });
      return;
    }
    setTesting(true);
    try {
      const result = await probeImageUrl(validation.normalizedUrl);
      setProbeResult(result);
    } finally {
      setTesting(false);
    }
  };

  const previewUrl = validation.valid && validation.normalizedUrl ? validation.normalizedUrl : undefined;

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between gap-2">
        <label htmlFor={id} className="text-xs font-medium text-slate-300">
          {label}
        </label>
        <span className="text-[11px] text-slate-500">
          Somente link externo (HTTPS) · sem upload
        </span>
      </div>

      <div className="flex items-start gap-3">
        {renderPreview && (
          <div className="shrink-0 w-14 h-14 rounded-lg bg-[#0B0F17] border border-slate-800 flex items-center justify-center overflow-hidden">
            {renderPreview(previewUrl)}
          </div>
        )}

        <div className="flex-1 min-w-0 space-y-1.5">
          <div className="flex items-center gap-1.5">
            <div className="relative flex-1 min-w-0">
              <Globe
                className="w-3.5 h-3.5 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                aria-hidden="true"
              />
              <input
                id={id}
                type="url"
                value={value}
                onChange={(e) => onChange(e.target.value)}
                placeholder={placeholder}
                className={`w-full min-h-[40px] bg-[#0B0F17] border rounded-lg pl-8 pr-8 py-2 text-xs text-slate-100 placeholder:text-slate-500 focus:outline-none ${
                  trimmed && !validation.valid
                    ? 'border-rose-500/80 focus:border-rose-400'
                    : validation.isMixedContent
                      ? 'border-amber-500/70 focus:border-amber-400'
                      : 'border-slate-700/90 focus:border-emerald-500/80'
                }`}
              />
              {trimmed && (
                <button
                  type="button"
                  onClick={() => onChange('')}
                  aria-label="Limpar link"
                  className="absolute right-2 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-200 cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" aria-hidden="true" />
                </button>
              )}
            </div>

            <button
              type="button"
              onClick={handleTest}
              disabled={!trimmed || testing}
              className="min-h-[40px] px-3 rounded-lg bg-slate-800 hover:bg-slate-700 disabled:opacity-40 disabled:cursor-not-allowed border border-slate-700 text-xs font-medium text-slate-100 transition-colors whitespace-nowrap shrink-0 cursor-pointer inline-flex items-center gap-1.5"
            >
              {testing ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin text-emerald-400" aria-hidden="true" />
              ) : null}
              Testar
            </button>
          </div>

          {helperText && !trimmed && (
            <p className="text-[11px] text-slate-500">{helperText}</p>
          )}

          {trimmed && !validation.valid && (
            <div className="flex items-start gap-1.5 text-[11px] text-rose-300 bg-rose-950/40 border border-rose-800/60 rounded-md px-2.5 py-1.5">
              <XCircle className="w-3.5 h-3.5 shrink-0 mt-0.5 text-rose-400" aria-hidden="true" />
              <span>{validation.error}</span>
            </div>
          )}

          {trimmed && validation.valid && validation.isMixedContent && (
            <div className="flex items-start gap-1.5 text-[11px] text-amber-200 bg-amber-950/40 border border-amber-700/60 rounded-md px-2.5 py-1.5">
              <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5 text-amber-400" aria-hidden="true" />
              <span>
                {validation.warning ??
                  'Link HTTP (não seguro): alguns navegadores podem bloquear em conteúdo misto. Prefira HTTPS.'}
              </span>
            </div>
          )}

          {probeResult && (
            <div
              className={`flex items-start gap-1.5 text-[11px] rounded-md px-2.5 py-1.5 border ${
                probeResult.status === 'ok'
                  ? 'bg-emerald-950/35 border-emerald-700/60 text-emerald-200'
                  : probeResult.status === 'mixed_http'
                    ? 'bg-amber-950/35 border-amber-700/60 text-amber-200'
                    : probeResult.status === 'hotlink_blocked'
                      ? 'bg-orange-950/35 border-orange-700/60 text-orange-200'
                      : 'bg-rose-950/40 border-rose-800/60 text-rose-200'
              }`}
            >
              {probeResult.status === 'ok' ? (
                <CheckCircle2 className="w-3.5 h-3.5 shrink-0 mt-0.5 text-emerald-400" aria-hidden="true" />
              ) : probeResult.status === 'hotlink_blocked' ? (
                <ShieldAlert className="w-3.5 h-3.5 shrink-0 mt-0.5 text-orange-400" aria-hidden="true" />
              ) : probeResult.status === 'mixed_http' ? (
                <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5 text-amber-400" aria-hidden="true" />
              ) : (
                <XCircle className="w-3.5 h-3.5 shrink-0 mt-0.5 text-rose-400" aria-hidden="true" />
              )}
              <div className="min-w-0">
                <span className="font-semibold">
                  {probeResult.status === 'ok'
                    ? 'Carregou normalmente'
                    : probeResult.status === 'mixed_http'
                      ? 'Carregou com aviso HTTP misto'
                      : probeResult.status === 'hotlink_blocked'
                        ? 'Bloqueou hotlink'
                        : probeResult.status === 'invalid'
                          ? 'Link inválido'
                          : 'Link quebrado'}
                  {probeResult.httpStatus ? ` (HTTP ${probeResult.httpStatus})` : ''}:{' '}
                </span>
                <span>{probeResult.reason}</span>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
