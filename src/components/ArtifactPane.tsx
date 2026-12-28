import { useState } from 'react';
import { Check, Code2, Copy, Download, Eye, PenLine, X } from 'lucide-react';
import type { StudioArtifact } from '../types';
import { MarkdownMessage } from './MarkdownMessage';

interface ArtifactPaneProps {
  artifact: StudioArtifact;
  onClose: () => void;
  onSendToAutomate?: (content: string) => void;
}

const EXT_MAP: Record<string, string> = {
  html: 'html',
  htm: 'html',
  svg: 'svg',
  json: 'json',
  markdown: 'md',
  md: 'md',
  python: 'py',
  py: 'py',
  javascript: 'js',
  js: 'js',
  typescript: 'ts',
  ts: 'ts',
  tsx: 'tsx',
  css: 'css',
  sql: 'sql',
  csv: 'csv',
};

export function ArtifactPane({ artifact, onClose, onSendToAutomate }: ArtifactPaneProps) {
  const isHtml = artifact.language === 'html' || artifact.language === 'htm';
  const isSvg = artifact.language === 'svg';
  const isMarkdown = artifact.language === 'markdown' || artifact.language === 'md';
  const canRenderPreview = isHtml || isSvg || isMarkdown;

  const [viewMode, setViewMode] = useState<'preview' | 'code'>(
    canRenderPreview ? 'preview' : 'code'
  );
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(artifact.content);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      // ignore
    }
  };

  const handleDownload = () => {
    const ext = EXT_MAP[artifact.language] || 'txt';
    const blob = new Blob([artifact.content], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${artifact.title.toLowerCase().replace(/[^a-z0-9]+/g, '-')}.${ext}`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const svgDoc = `<!doctype html><html><head><meta charset="utf-8"><style>body{margin:0;display:flex;align-items:center;justify-content:center;min-height:100vh;background:#f8fafc;}</style></head><body>${artifact.content}</body></html>`;

  return (
    <div className="flex flex-col h-full bg-white border border-slate-200 rounded-xl overflow-hidden">
      <div className="flex items-center justify-between gap-3 px-4 py-3 border-b border-slate-200 bg-slate-50">
        <div className="min-w-0">
          <h3 className="text-sm font-semibold text-[#0F172A] truncate">{artifact.title}</h3>
          <p className="text-[11px] font-mono text-[#64748B] lowercase">
            {artifact.language} · {artifact.content.split('\n').length} lines
          </p>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {canRenderPreview && (
            <div className="flex items-center gap-0.5 p-0.5 bg-slate-200/80 rounded-lg">
              <button
                type="button"
                onClick={() => setViewMode('preview')}
                className={`inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium rounded-md cursor-pointer ${
                  viewMode === 'preview' ? 'bg-white text-[#0F172A] shadow-xs' : 'text-[#475569]'
                }`}
              >
                <Eye className="w-3 h-3" />
                Preview
              </button>
              <button
                type="button"
                onClick={() => setViewMode('code')}
                className={`inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium rounded-md cursor-pointer ${
                  viewMode === 'code' ? 'bg-white text-[#0F172A] shadow-xs' : 'text-[#475569]'
                }`}
              >
                <Code2 className="w-3 h-3" />
                Code
              </button>
            </div>
          )}

          <button
            type="button"
            onClick={() => void handleCopy()}
            aria-label="Copy artifact"
            className="min-h-[32px] min-w-[32px] inline-flex items-center justify-center rounded-lg border border-slate-300 bg-white text-[#334155] hover:border-[#1D4ED8] hover:text-[#1D4ED8] cursor-pointer"
          >
            {copied ? <Check className="w-3.5 h-3.5 text-[#16A34A]" /> : <Copy className="w-3.5 h-3.5" />}
          </button>
          <button
            type="button"
            onClick={handleDownload}
            aria-label="Download artifact"
            className="min-h-[32px] min-w-[32px] inline-flex items-center justify-center rounded-lg border border-slate-300 bg-white text-[#334155] hover:border-[#1D4ED8] hover:text-[#1D4ED8] cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Canvas"
            className="min-h-[32px] min-w-[32px] inline-flex items-center justify-center rounded-lg border border-slate-300 bg-white text-[#334155] hover:text-[#0F172A] cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      <div className="flex-1 min-h-[360px] overflow-auto bg-[#F8FAFC]">
        {viewMode === 'preview' && isHtml ? (
          <iframe
            title={artifact.title}
            sandbox="allow-scripts"
            srcDoc={artifact.content}
            className="w-full h-full min-h-[420px] bg-white border-0"
          />
        ) : viewMode === 'preview' && isSvg ? (
          <iframe
            title={artifact.title}
            sandbox=""
            srcDoc={svgDoc}
            className="w-full h-full min-h-[360px] bg-white border-0"
          />
        ) : viewMode === 'preview' && isMarkdown ? (
          <div className="p-5 bg-white min-h-full">
            <MarkdownMessage text={artifact.content} />
          </div>
        ) : (
          <pre className="p-4 text-[12.5px] leading-relaxed font-mono bg-[#0F172A] text-slate-100 min-h-full overflow-x-auto">
            <code>{artifact.content}</code>
          </pre>
        )}
      </div>

      {onSendToAutomate && (
        <div className="px-4 py-2.5 border-t border-slate-200 bg-white flex items-center justify-between gap-3">
          <span className="text-[11px] text-[#64748B]">
            Turn this output into a quiz or worksheet
          </span>
          <button
            type="button"
            onClick={() => onSendToAutomate(artifact.content)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#1D4ED8] bg-[#EFF6FF] border border-[#1D4ED8]/25 rounded-lg hover:bg-[#DBEAFE] whitespace-nowrap cursor-pointer"
          >
            <PenLine className="w-3.5 h-3.5" />
            Send to Automate
          </button>
        </div>
      )}
    </div>
  );
}
