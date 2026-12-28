import { type ReactNode, useState } from 'react';
import { Check, Copy, PanelRight } from 'lucide-react';
import type { StudioArtifact } from '../types';

interface MarkdownMessageProps {
  text: string;
  onOpenArtifact?: (artifact: StudioArtifact) => void;
}

function renderInline(line: string, keyPrefix: string): ReactNode[] {
  const nodes: ReactNode[] = [];
  // Match bold (**...**), inline code (`...`), links ([text](url)), italic (*...*)
  const pattern = /(\*\*[^*]+\*\*|`[^`]+`|\[[^\]]+\]\(https?:\/\/[^)\s]+\)|\*[^*\n]+\*)/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  let part = 0;

  while ((match = pattern.exec(line)) !== null) {
    if (match.index > lastIndex) {
      nodes.push(line.slice(lastIndex, match.index));
    }
    const token = match[0];
    const key = `${keyPrefix}-${part++}`;

    if (token.startsWith('**') && token.endsWith('**')) {
      nodes.push(
        <strong key={key} className="font-semibold text-[#0F172A]">
          {token.slice(2, -2)}
        </strong>
      );
    } else if (token.startsWith('`') && token.endsWith('`')) {
      nodes.push(
        <code
          key={key}
          className="px-1.5 py-0.5 text-[12px] font-mono bg-slate-100 text-[#0F172A] rounded"
        >
          {token.slice(1, -1)}
        </code>
      );
    } else if (token.startsWith('[')) {
      const m = token.match(/^\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)$/);
      if (m) {
        nodes.push(
          <a
            key={key}
            href={m[2]}
            target="_blank"
            rel="noopener noreferrer"
            className="text-[#1D4ED8] underline underline-offset-2 hover:text-[#1E40AF]"
          >
            {m[1]}
          </a>
        );
      } else {
        nodes.push(token);
      }
    } else if (token.startsWith('*') && token.endsWith('*')) {
      nodes.push(
        <em key={key} className="italic">
          {token.slice(1, -1)}
        </em>
      );
    } else {
      nodes.push(token);
    }

    lastIndex = pattern.lastIndex;
  }

  if (lastIndex < line.length) {
    nodes.push(line.slice(lastIndex));
  }
  return nodes;
}

function CodeBlock({
  language,
  code,
  onOpenArtifact,
}: {
  language: string;
  code: string;
  onOpenArtifact?: (artifact: StudioArtifact) => void;
}) {
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      setTimeout(() => setCopied(false), 1400);
    } catch {
      // ignore
    }
  };

  const langLabel = language || 'text';
  const canPreview =
    ['html', 'htm', 'svg', 'xml', 'json', 'markdown', 'md', 'javascript', 'js', 'typescript', 'ts', 'tsx', 'python', 'py', 'css', 'sql', 'csv'].includes(
      langLabel.toLowerCase()
    ) || code.split('\n').length >= 4;

  return (
    <div className="my-3 rounded-lg border border-slate-200 bg-[#0F172A] text-slate-100 overflow-hidden">
      <div className="flex items-center justify-between gap-2 px-3 py-1.5 bg-[#1E293B] border-b border-slate-700 text-[11px]">
        <span className="font-mono text-slate-300 lowercase">{langLabel}</span>
        <div className="flex items-center gap-2">
          {onOpenArtifact && canPreview && (
            <button
              type="button"
              onClick={() =>
                onOpenArtifact({
                  id: `art-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
                  title:
                    langLabel === 'html' || langLabel === 'htm'
                      ? 'Web Preview'
                      : langLabel === 'svg'
                        ? 'SVG Graphic'
                        : langLabel === 'json'
                          ? 'Structured JSON'
                          : langLabel === 'markdown' || langLabel === 'md'
                            ? 'Markdown Document'
                            : `${langLabel.toUpperCase()} Snippet`,
                  language: langLabel.toLowerCase(),
                  content: code,
                })
              }
              className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-white/10 hover:bg-white/20 text-slate-100 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <PanelRight className="w-3 h-3" />
              Open in Canvas
            </button>
          )}
          <button
            type="button"
            onClick={() => void handleCopy()}
            className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-white/10 hover:bg-white/20 text-slate-100 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            {copied ? <Check className="w-3 h-3 text-[#34D399]" /> : <Copy className="w-3 h-3" />}
            {copied ? 'Copied' : 'Copy'}
          </button>
        </div>
      </div>
      <pre className="p-3.5 overflow-x-auto text-[12.5px] leading-relaxed font-mono">
        <code>{code}</code>
      </pre>
    </div>
  );
}

function renderProseBlock(block: string, blockIdx: number): ReactNode[] {
  const lines = block.split('\n');
  const elements: ReactNode[] = [];
  let i = 0;

  while (i < lines.length) {
    const raw = lines[i];
    const trimmed = raw.trim();

    if (!trimmed) {
      i++;
      continue;
    }

    // Markdown table detection
    if (
      trimmed.includes('|') &&
      i + 1 < lines.length &&
      /^\|?[\s:|-]+\|[\s:|-]+\|?$/.test(lines[i + 1].trim())
    ) {
      const parseRow = (r: string) =>
        r
          .trim()
          .replace(/^\|/, '')
          .replace(/\|$/, '')
          .split('|')
          .map((c) => c.trim());
      const headers = parseRow(raw);
      i += 2;
      const rows: string[][] = [];
      while (i < lines.length && lines[i].trim().includes('|')) {
        rows.push(parseRow(lines[i]));
        i++;
      }
      elements.push(
        <div key={`tbl-${blockIdx}-${i}`} className="my-3 overflow-x-auto rounded-lg border border-slate-200">
          <table className="w-full text-left text-[13px] border-collapse">
            <thead className="bg-slate-50 border-b border-slate-200">
              <tr>
                {headers.map((h, hi) => (
                  <th key={hi} className="px-3 py-2 font-semibold text-[#0F172A] whitespace-nowrap">
                    {renderInline(h, `th-${blockIdx}-${hi}`)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 bg-white">
              {rows.map((row, ri) => (
                <tr key={ri}>
                  {row.map((cell, ci) => (
                    <td key={ci} className="px-3 py-2 text-[#334155]">
                      {renderInline(cell, `td-${blockIdx}-${ri}-${ci}`)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      );
      continue;
    }

    // Headings
    const hMatch = trimmed.match(/^(#{1,3})\s+(.+)$/);
    if (hMatch) {
      const level = hMatch[1].length;
      const content = renderInline(hMatch[2], `h-${blockIdx}-${i}`);
      if (level === 1) {
        elements.push(
          <h2 key={`h1-${blockIdx}-${i}`} className="font-display text-xl font-semibold text-[#0F172A] mt-4 mb-2">
            {content}
          </h2>
        );
      } else if (level === 2) {
        elements.push(
          <h3 key={`h2-${blockIdx}-${i}`} className="font-display text-lg font-semibold text-[#0F172A] mt-3.5 mb-1.5">
            {content}
          </h3>
        );
      } else {
        elements.push(
          <h4 key={`h3-${blockIdx}-${i}`} className="text-[15px] font-semibold text-[#0F172A] mt-3 mb-1">
            {content}
          </h4>
        );
      }
      i++;
      continue;
    }

    // Horizontal rule
    if (/^---+$/.test(trimmed)) {
      elements.push(<hr key={`hr-${blockIdx}-${i}`} className="my-3 border-slate-200" />);
      i++;
      continue;
    }

    // Blockquote
    if (trimmed.startsWith('>')) {
      const quoteLines: string[] = [];
      while (i < lines.length && lines[i].trim().startsWith('>')) {
        quoteLines.push(lines[i].trim().replace(/^>\s?/, ''));
        i++;
      }
      elements.push(
        <blockquote
          key={`bq-${blockIdx}-${i}`}
          className="my-2.5 px-3.5 py-2.5 rounded-lg bg-slate-50 border border-slate-200 text-[#334155] text-[13.5px] italic"
        >
          {renderInline(quoteLines.join(' '), `bqt-${blockIdx}-${i}`)}
        </blockquote>
      );
      continue;
    }

    // Unordered list
    if (/^[-*•]\s+/.test(trimmed)) {
      const items: string[] = [];
      while (i < lines.length && /^[-*•]\s+/.test(lines[i].trim())) {
        items.push(lines[i].trim().replace(/^[-*•]\s+/, ''));
        i++;
      }
      elements.push(
        <ul key={`ul-${blockIdx}-${i}`} className="my-2 pl-5 list-disc space-y-1 text-[#1E293B]">
          {items.map((item, li) => (
            <li key={li}>{renderInline(item, `uli-${blockIdx}-${i}-${li}`)}</li>
          ))}
        </ul>
      );
      continue;
    }

    // Ordered list
    if (/^\d+[.)]\s+/.test(trimmed)) {
      const items: string[] = [];
      while (i < lines.length && /^\d+[.)]\s+/.test(lines[i].trim())) {
        items.push(lines[i].trim().replace(/^\d+[.)]\s+/, ''));
        i++;
      }
      elements.push(
        <ol key={`ol-${blockIdx}-${i}`} className="my-2 pl-5 list-decimal space-y-1 text-[#1E293B]">
          {items.map((item, li) => (
            <li key={li}>{renderInline(item, `oli-${blockIdx}-${i}-${li}`)}</li>
          ))}
        </ol>
      );
      continue;
    }

    // Paragraph (collect consecutive plain lines)
    const pLines: string[] = [];
    while (
      i < lines.length &&
      lines[i].trim() !== '' &&
      !/^(#{1,3}\s|[-*•]\s|\d+[.)]\s|>\s?|---+$)/.test(lines[i].trim())
    ) {
      pLines.push(lines[i]);
      i++;
    }
    elements.push(
      <p key={`p-${blockIdx}-${i}`} className="my-2 leading-relaxed text-[#1E293B] whitespace-pre-wrap">
        {renderInline(pLines.join('\n'), `pt-${blockIdx}-${i}`)}
      </p>
    );
  }

  return elements;
}

export function extractArtifactsFromText(text: string): StudioArtifact[] {
  const artifacts: StudioArtifact[] = [];
  const regex = /```([a-zA-Z0-9_-]*)\n([\s\S]*?)```/g;
  let match: RegExpExecArray | null;
  let idx = 0;
  while ((match = regex.exec(text)) !== null) {
    const language = (match[1] || 'text').toLowerCase();
    const content = match[2].trim();
    if (!content) continue;
    if (
      ['html', 'htm', 'svg', 'json', 'markdown', 'md', 'python', 'py', 'javascript', 'js', 'typescript', 'ts', 'tsx', 'css', 'sql', 'csv'].includes(
        language
      ) ||
      content.split('\n').length >= 6
    ) {
      idx++;
      artifacts.push({
        id: `ext-${idx}-${language}`,
        title:
          language === 'html' || language === 'htm'
            ? `Web Preview ${idx}`
            : language === 'svg'
              ? `SVG Graphic ${idx}`
              : language === 'json'
                ? `JSON Output ${idx}`
                : language === 'markdown' || language === 'md'
                  ? `Document ${idx}`
                  : `${language.toUpperCase()} Artifact ${idx}`,
        language,
        content,
      });
    }
  }
  return artifacts;
}

export function MarkdownMessage({ text, onOpenArtifact }: MarkdownMessageProps) {
  const parts: Array<{ type: 'text' | 'code'; content: string; language?: string }> = [];
  const codeRegex = /```([a-zA-Z0-9_-]*)\n([\s\S]*?)```/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null;

  while ((match = codeRegex.exec(text)) !== null) {
    if (match.index > lastIndex) {
      parts.push({ type: 'text', content: text.slice(lastIndex, match.index) });
    }
    parts.push({
      type: 'code',
      language: match[1] || 'text',
      content: match[2].replace(/\n$/, ''),
    });
    lastIndex = codeRegex.lastIndex;
  }
  if (lastIndex < text.length) {
    parts.push({ type: 'text', content: text.slice(lastIndex) });
  }

  return (
    <div className="text-[14px] sm:text-[14.5px] leading-relaxed break-words">
      {parts.map((part, idx) =>
        part.type === 'code' ? (
          <CodeBlock
            key={`cb-${idx}`}
            language={part.language || 'text'}
            code={part.content}
            onOpenArtifact={onOpenArtifact}
          />
        ) : (
          <div key={`tx-${idx}`}>{renderProseBlock(part.content, idx)}</div>
        )
      )}
    </div>
  );
}
