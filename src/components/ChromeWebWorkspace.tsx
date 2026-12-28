import { useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  BookOpen,
  ExternalLink,
  Globe,
  Loader2,
  MessageSquare,
  Plus,
  RefreshCw,
  Wand2,
  X,
} from 'lucide-react';
import type { StudioModelId } from '../types';

export interface BrowserTabItem {
  id: string;
  title: string;
  url: string;
  history: string[];
  historyIdx: number;
  viewMode: 'embed' | 'reader';
  readerData?: ReadablePageData | null;
}

export interface ReadablePageData {
  url: string;
  title: string;
  description: string;
  content: string;
  wordCount: number;
  readingMinutes: number;
  links: Array<{ title: string; url: string }>;
}

export interface GeneratedTopicPayload {
  id: string;
  tabLabel: string;
  title: string;
  passage: string;
  mcqs: Array<{ id: string; prompt: string; options: string[] }>;
  shortAnswers: Array<{ id: string; prompt: string }>;
}

interface ChromeWebWorkspaceProps {
  modelId: StudioModelId;
  fastMode: boolean;
  customPlatforms: Array<{ id: string; name: string; url: string }>;
  onOpenExtensionTab: () => void;
  onSendContextToChat: (context: string, label: string) => void;
  onLoadGeneratedTopics: (topics: GeneratedTopicPayload[], sourceTitle: string) => void;
}

const DEFAULT_BOOKMARKS = [
  { name: 'Wikipedia: Photosynthesis', url: 'https://en.wikipedia.org/wiki/Photosynthesis' },
  { name: 'Wikipedia: Industrial Rev.', url: 'https://en.wikipedia.org/wiki/Industrial_Revolution' },
  { name: 'Wikipedia: Supply & Demand', url: 'https://en.wikipedia.org/wiki/Supply_and_demand' },
  { name: 'MIT OpenCourseWare', url: 'https://ocw.mit.edu' },
  { name: 'Khan Academy', url: 'https://www.khanacademy.org' },
];

function createTab(url: string, title = 'New Tab', viewMode: 'embed' | 'reader' = 'embed'): BrowserTabItem {
  return {
    id: `tab-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    title,
    url,
    history: [url],
    historyIdx: 0,
    viewMode,
    readerData: null,
  };
}

function getHostnameLabel(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return url.slice(0, 22);
  }
}

export function ChromeWebWorkspace({
  modelId,
  fastMode,
  customPlatforms,
  onOpenExtensionTab,
  onSendContextToChat,
  onLoadGeneratedTopics,
}: ChromeWebWorkspaceProps) {
  const [tabs, setTabs] = useState<BrowserTabItem[]>([
    createTab('https://en.wikipedia.org/wiki/Photosynthesis', 'Photosynthesis', 'embed'),
  ]);
  const [activeTabId, setActiveTabId] = useState<string>(() => tabs[0].id);
  const [urlInput, setUrlInput] = useState('https://en.wikipedia.org/wiki/Photosynthesis');
  const [reloadNonce, setReloadNonce] = useState(0);
  const [loadingReader, setLoadingReader] = useState(false);
  const [extractingTopics, setExtractingTopics] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const activeTab = tabs.find((t) => t.id === activeTabId) || tabs[0];

  const updateTab = (id: string, patch: Partial<BrowserTabItem>) => {
    setTabs((prev) => prev.map((t) => (t.id === id ? { ...t, ...patch } : t)));
  };

  const selectTab = (tab: BrowserTabItem) => {
    setActiveTabId(tab.id);
    setUrlInput(tab.url);
    setErrorMsg(null);
  };

  const addNewTab = (url = 'https://en.wikipedia.org/wiki/Cell_(biology)', viewMode: 'embed' | 'reader' = 'reader') => {
    const next = createTab(url, getHostnameLabel(url), viewMode);
    setTabs((prev) => [...prev, next]);
    setActiveTabId(next.id);
    setUrlInput(url);
    setErrorMsg(null);
    if (viewMode === 'reader') {
      void fetchPageIntoTab(next.id, url);
    }
  };

  const closeTab = (id: string) => {
    if (tabs.length <= 1) return;
    const idx = tabs.findIndex((t) => t.id === id);
    const nextTabs = tabs.filter((t) => t.id !== id);
    setTabs(nextTabs);
    if (activeTabId === id) {
      const fallback = nextTabs[Math.max(0, idx - 1)] || nextTabs[0];
      setActiveTabId(fallback.id);
      setUrlInput(fallback.url);
    }
  };

  const fetchPageIntoTab = async (tabId: string, rawUrl: string) => {
    let url = rawUrl.trim();
    if (!url) return;
    if (!/^https?:\/\//i.test(url)) url = `https://${url}`;
    setLoadingReader(true);
    setErrorMsg(null);
    try {
      const res = await fetch('/api/fetch-page', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error || 'Could not extract readable text from this page.');
      const page = data as ReadablePageData;
      updateTab(tabId, {
        url: page.url,
        title: page.title.slice(0, 26),
        viewMode: 'reader',
        readerData: page,
      });
      setUrlInput(page.url);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not load reader view.');
    } finally {
      setLoadingReader(false);
    }
  };

  const navigateTo = (rawUrl: string, forceMode?: 'embed' | 'reader') => {
    let url = rawUrl.trim();
    if (!url) return;
    if (!/^https?:\/\//i.test(url)) url = `https://${url}`;
    setErrorMsg(null);
    setUrlInput(url);

    const nextHistory = activeTab.history.slice(0, activeTab.historyIdx + 1);
    nextHistory.push(url);
    const nextMode = forceMode ?? activeTab.viewMode;

    updateTab(activeTab.id, {
      url,
      title: getHostnameLabel(url),
      history: nextHistory,
      historyIdx: nextHistory.length - 1,
      viewMode: nextMode,
    });

    if (nextMode === 'reader') {
      void fetchPageIntoTab(activeTab.id, url);
    } else {
      setReloadNonce((n) => n + 1);
    }
  };

  const goBack = () => {
    if (activeTab.historyIdx <= 0) return;
    const nextIdx = activeTab.historyIdx - 1;
    const targetUrl = activeTab.history[nextIdx];
    updateTab(activeTab.id, { url: targetUrl, historyIdx: nextIdx, title: getHostnameLabel(targetUrl) });
    setUrlInput(targetUrl);
    if (activeTab.viewMode === 'reader') {
      void fetchPageIntoTab(activeTab.id, targetUrl);
    }
  };

  const goForward = () => {
    if (activeTab.historyIdx >= activeTab.history.length - 1) return;
    const nextIdx = activeTab.historyIdx + 1;
    const targetUrl = activeTab.history[nextIdx];
    updateTab(activeTab.id, { url: targetUrl, historyIdx: nextIdx, title: getHostnameLabel(targetUrl) });
    setUrlInput(targetUrl);
    if (activeTab.viewMode === 'reader') {
      void fetchPageIntoTab(activeTab.id, targetUrl);
    }
  };

  const handleTurnIntoTopics = async () => {
    if (extractingTopics) return;
    setExtractingTopics(true);
    setErrorMsg(null);
    try {
      const payload = activeTab.readerData?.content
        ? {
            sourceText: `Title: ${activeTab.readerData.title}\n\n${activeTab.readerData.content}`,
            topicCount: 3,
            modelId,
            fastMode,
          }
        : {
            url: activeTab.url,
            topicCount: 3,
            modelId,
            fastMode,
          };
      const res = await fetch('/api/url-to-topics', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error || 'Could not generate quiz topics from this page.');
      onLoadGeneratedTopics(data.topics, data.pageTitle || activeTab.title);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Topic extraction failed.');
    } finally {
      setExtractingTopics(false);
    }
  };

  const handleSendToChat = async () => {
    let page = activeTab.readerData;
    if (!page) {
      await fetchPageIntoTab(activeTab.id, activeTab.url);
      return;
    }
    onSendContextToChat(
      `Webpage Title: ${page.title}\nURL: ${page.url}\n\n${page.content.slice(0, 5000)}`,
      page.title
    );
  };

  return (
    <div className="flex-1 min-h-0 flex flex-col bg-[#F8FAFC] overflow-hidden">
      {/* Multi-Tab Strip */}
      <div className="shrink-0 bg-slate-200/75 border-b border-slate-300 px-2 pt-1.5 flex items-center gap-1 overflow-x-auto">
        {tabs.map((tab) => {
          const isActive = tab.id === activeTab.id;
          return (
            <div
              key={tab.id}
              className={`group flex items-center gap-1.5 max-w-[180px] px-2.5 py-1.5 text-[11px] font-medium rounded-t-md border-x border-t cursor-pointer shrink-0 transition-colors ${
                isActive
                  ? 'bg-white border-slate-300 text-[#0F172A]'
                  : 'bg-slate-100/70 border-transparent text-[#475569] hover:bg-white/70'
              }`}
              onClick={() => selectTab(tab)}
            >
              {tab.viewMode === 'reader' ? (
                <BookOpen className="w-3 h-3 text-[#1D4ED8] shrink-0" />
              ) : (
                <Globe className="w-3 h-3 text-[#64748B] shrink-0" />
              )}
              <span className="truncate">{tab.title}</span>
              {tabs.length > 1 && (
                <button
                  type="button"
                  aria-label={`Close ${tab.title}`}
                  onClick={(e) => {
                    e.stopPropagation();
                    closeTab(tab.id);
                  }}
                  className="p-0.5 rounded hover:bg-slate-200 text-[#64748B] hover:text-[#0F172A] cursor-pointer"
                >
                  <X className="w-3 h-3" />
                </button>
              )}
            </div>
          );
        })}
        <button
          type="button"
          onClick={() => addNewTab()}
          aria-label="New browser tab"
          className="p-1.5 text-[#475569] hover:text-[#0F172A] hover:bg-white/70 rounded cursor-pointer shrink-0"
          title="Open new browser tab"
        >
          <Plus className="w-3.5 h-3.5" />
        </button>
      </div>

      {/* Browser Address & Actions Toolbar */}
      <div className="shrink-0 bg-white border-b border-slate-200 px-3 py-2 flex flex-wrap items-center gap-2 text-xs">
        <div className="flex items-center gap-0.5 shrink-0">
          <button
            type="button"
            disabled={activeTab.historyIdx <= 0}
            onClick={goBack}
            aria-label="Back"
            className="p-1.5 rounded hover:bg-slate-100 text-[#475569] disabled:opacity-35 cursor-pointer"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            disabled={activeTab.historyIdx >= activeTab.history.length - 1}
            onClick={goForward}
            aria-label="Forward"
            className="p-1.5 rounded hover:bg-slate-100 text-[#475569] disabled:opacity-35 cursor-pointer"
          >
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => {
              if (activeTab.viewMode === 'reader') {
                void fetchPageIntoTab(activeTab.id, activeTab.url);
              } else {
                setReloadNonce((n) => n + 1);
              }
            }}
            aria-label="Reload page"
            className="p-1.5 rounded hover:bg-slate-100 text-[#475569] cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loadingReader ? 'animate-spin text-[#1D4ED8]' : ''}`} />
          </button>
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            navigateTo(urlInput);
          }}
          className="flex-1 min-w-[200px] flex items-center gap-1.5"
        >
          <input
            type="text"
            value={urlInput}
            onChange={(e) => setUrlInput(e.target.value)}
            placeholder="Enter any URL (e.g. wikipedia.org, docs, article)..."
            className="flex-1 min-w-0 px-3 py-1.5 bg-[#F8FAFC] border border-slate-300 rounded-full text-xs text-[#0F172A] focus:outline-none focus:bg-white focus:border-[#1D4ED8]"
          />
          <button
            type="submit"
            className="px-3 py-1.5 rounded-md bg-[#0F172A] text-white font-medium hover:bg-[#1E293B] whitespace-nowrap cursor-pointer"
          >
            Go
          </button>
        </form>

        {/* Embed vs Reader Toggle */}
        <div className="flex items-center p-0.5 bg-slate-100 rounded-md shrink-0">
          <button
            type="button"
            onClick={() => updateTab(activeTab.id, { viewMode: 'embed' })}
            className={`px-2.5 py-1 text-[11px] font-medium rounded cursor-pointer whitespace-nowrap ${
              activeTab.viewMode === 'embed' ? 'bg-white text-[#0F172A] shadow-xs' : 'text-[#475569]'
            }`}
          >
            Live Frame
          </button>
          <button
            type="button"
            onClick={() => {
              if (!activeTab.readerData || activeTab.readerData.url !== activeTab.url) {
                void fetchPageIntoTab(activeTab.id, activeTab.url);
              } else {
                updateTab(activeTab.id, { viewMode: 'reader' });
              }
            }}
            className={`px-2.5 py-1 text-[11px] font-medium rounded cursor-pointer whitespace-nowrap ${
              activeTab.viewMode === 'reader' ? 'bg-white text-[#1D4ED8] shadow-xs' : 'text-[#475569]'
            }`}
          >
            Reader Mode
          </button>
        </div>

        {/* AI Actions on Active Page */}
        <button
          type="button"
          disabled={extractingTopics}
          onClick={() => void handleTurnIntoTopics()}
          className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md bg-[#1D4ED8] text-white font-medium hover:bg-[#1E40AF] disabled:opacity-60 whitespace-nowrap cursor-pointer"
          title="Extract this webpage into an interactive Auto-Pilot topic queue"
        >
          {extractingTopics ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Wand2 className="w-3.5 h-3.5" />}
          Turn into Quiz
        </button>

        <a
          href={activeTab.url}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md border border-slate-300 text-[#334155] hover:border-[#1D4ED8] hover:text-[#1D4ED8] whitespace-nowrap"
        >
          Open Tab
          <ExternalLink className="w-3 h-3" />
        </a>
      </div>

      {/* Quick Bookmarks Strip */}
      <div className="shrink-0 bg-[#F8FAFC] border-b border-slate-200 px-3 py-1.5 flex items-center gap-2 overflow-x-auto text-[11px]">
        <span className="text-[#64748B] shrink-0">Bookmarks:</span>
        {DEFAULT_BOOKMARKS.map((bm) => (
          <button
            key={bm.url}
            type="button"
            onClick={() => navigateTo(bm.url, 'reader')}
            className="text-[#334155] hover:text-[#1D4ED8] font-medium whitespace-nowrap cursor-pointer"
          >
            {bm.name}
          </button>
        ))}
        {customPlatforms.slice(0, 4).map((p) => (
          <a
            key={p.id}
            href={p.url}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 text-[#1D4ED8] hover:underline whitespace-nowrap"
          >
            {p.name}
            <ExternalLink className="w-2.5 h-2.5" />
          </a>
        ))}
      </div>

      {errorMsg && (
        <div
          role="alert"
          className="mx-3 mt-2 p-2.5 rounded-lg bg-[#FEF2F2] border border-[#DC2626]/30 text-xs text-[#991B1B] flex items-start gap-2 shrink-0"
        >
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-[#DC2626]" />
          <span className="flex-1">{errorMsg}</span>
          <button
            type="button"
            onClick={() => setErrorMsg(null)}
            className="text-[#991B1B] hover:underline text-[11px] cursor-pointer"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Main Viewport Body */}
      {activeTab.viewMode === 'reader' ? (
        <div className="flex-1 min-h-0 overflow-y-auto bg-white">
          {loadingReader ? (
            <div className="h-full flex flex-col items-center justify-center gap-3 text-sm text-[#475569] p-8">
              <Loader2 className="w-6 h-6 animate-spin text-[#1D4ED8]" />
              <p>Extracting clean readable text from {getHostnameLabel(activeTab.url)}...</p>
            </div>
          ) : activeTab.readerData ? (
            <article className="max-w-3xl mx-auto px-6 py-8 space-y-6">
              <div className="border-b border-slate-200 pb-5 space-y-2">
                <p className="text-xs text-[#64748B] tabular-nums">
                  {getHostnameLabel(activeTab.readerData.url)} · {activeTab.readerData.wordCount.toLocaleString()} words · {activeTab.readerData.readingMinutes} min read
                </p>
                <h1 className="font-display text-2xl sm:text-3xl font-semibold text-[#0F172A] leading-tight">
                  {activeTab.readerData.title}
                </h1>
                {activeTab.readerData.description && (
                  <p className="text-sm text-[#475569] leading-relaxed">
                    {activeTab.readerData.description}
                  </p>
                )}
                <div className="pt-2 flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={extractingTopics}
                    onClick={() => void handleTurnIntoTopics()}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium bg-[#1D4ED8] text-white rounded-lg hover:bg-[#1E40AF] disabled:opacity-60 cursor-pointer"
                  >
                    {extractingTopics ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Wand2 className="w-3.5 h-3.5" />}
                    Convert to Auto-Pilot Quiz
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleSendToChat()}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-[#0F172A] bg-white border border-slate-300 rounded-lg hover:border-[#1D4ED8] hover:text-[#1D4ED8] cursor-pointer"
                  >
                    <MessageSquare className="w-3.5 h-3.5" />
                    Ask QuillMark Chat
                  </button>
                </div>
              </div>

              <div className="space-y-4 text-[15px] leading-relaxed text-[#1E293B]">
                {activeTab.readerData.content.split('\n\n').map((para, i) => (
                  <p key={i}>{para}</p>
                ))}
              </div>

              {activeTab.readerData.links.length > 0 && (
                <div className="pt-6 border-t border-slate-200 space-y-2">
                  <h2 className="text-xs font-semibold text-[#0F172A]">
                    Detected Links on Page
                  </h2>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                    {activeTab.readerData.links.map((lk) => (
                      <button
                        key={lk.url}
                        type="button"
                        onClick={() => navigateTo(lk.url, 'reader')}
                        className="text-left px-3 py-2 text-xs text-[#1D4ED8] bg-[#F8FAFC] hover:bg-[#EFF6FF] rounded-lg truncate cursor-pointer"
                        title={lk.url}
                      >
                        {lk.title}
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </article>
          ) : (
            <div className="h-full flex flex-col items-center justify-center gap-3 text-center p-8">
              <BookOpen className="w-8 h-8 text-slate-300" />
              <p className="text-sm font-medium text-[#0F172A]">Reader Mode bypasses iframe blocks</p>
              <p className="text-xs text-[#64748B] max-w-sm">
                Load any article, wiki, or public study page to read it cleanly inside the 75% Chrome view and turn it straight into an Auto-Pilot quiz queue.
              </p>
              <button
                type="button"
                onClick={() => void fetchPageIntoTab(activeTab.id, activeTab.url)}
                className="px-4 py-2 text-xs font-medium text-white bg-[#1D4ED8] rounded-lg hover:bg-[#1E40AF] cursor-pointer"
              >
                Load Reader View
              </button>
            </div>
          )}
        </div>
      ) : (
        <div className="flex-1 min-h-0 flex flex-col bg-[#F8FAFC]">
          <div className="px-4 py-1.5 bg-[#EFF6FF] border-b border-slate-200 text-[11px] text-[#1E40AF] flex flex-wrap items-center justify-between gap-2 shrink-0">
            <span>
              Blocked by frame headers? Switch to <strong>Reader Mode</strong> to extract text here, or install the <strong>v1.4 Side Panel</strong> for live LMS control.
            </span>
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={() => void fetchPageIntoTab(activeTab.id, activeTab.url)}
                className="font-semibold underline cursor-pointer whitespace-nowrap"
              >
                Open Reader Mode
              </button>
              <button
                type="button"
                onClick={onOpenExtensionTab}
                className="font-semibold underline cursor-pointer whitespace-nowrap"
              >
                Get v1.4 Side Panel
              </button>
            </div>
          </div>
          <iframe
            key={`${activeTab.url}-${reloadNonce}`}
            src={activeTab.url}
            title="Chrome Web View"
            sandbox="allow-scripts allow-same-origin allow-forms allow-popups"
            className="flex-1 w-full min-h-0 bg-white border-0"
          />
        </div>
      )}
    </div>
  );
}
