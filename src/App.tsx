import { useCallback, useEffect, useState } from 'react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import {
  BookMarked,
  Check,
  ClipboardCheck,
  MousePointer2,
  PenLine,
  SlidersHorizontal,
} from 'lucide-react';
import { ErrorBoundary } from './components/ErrorBoundary';
import { AutomateWorkbench } from './components/AutomateWorkbench';
import { AIStudioView } from './components/AIStudioView';
import { AutoPilotView } from './components/AutoPilotView';
import { LibraryView } from './components/LibraryView';
import { QuizRunnerView } from './components/QuizRunnerView';
import { PricingView } from './components/PricingView';
import { OfflineIndicator, PWAInstallButton } from './components/PWAControls';
import { CommandPalette } from './components/CommandPalette';
import {
  auth,
  listMyAssignments,
  saveAssignment,
  signInWithGoogle,
  signOutUser,
  testConnection,
  toggleShareAssignment,
  updateAssignmentContent,
} from './lib/firebase';
import type { AssignmentDraft, AssignmentRecord, NavTab } from './types';

function QuillMarkApp() {
  const [activeTab, setActiveTab] = useState<NavTab>('automate');
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);

  const [currentDraft, setCurrentDraft] = useState<AssignmentDraft | null>(null);
  const [savedDraftId, setSavedDraftId] = useState<string | null>(null);
  const [isSavingDraft, setIsSavingDraft] = useState(false);

  const [myAssignments, setMyAssignments] = useState<AssignmentRecord[]>([]);
  const [loadingLibrary, setLoadingLibrary] = useState(false);
  const [practiceDraft, setPracticeDraft] = useState<AssignmentDraft | null>(null);
  const [pendingTopicText, setPendingTopicText] = useState<string>('');

  const [toastMsg, setToastMsg] = useState<string | null>(null);
  const [cmdOpen, setCmdOpen] = useState(false);

  const showToast = useCallback((msg: string) => {
    setToastMsg(msg);
    setTimeout(() => setToastMsg((prev) => (prev === msg ? null : prev)), 2800);
  }, []);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setCmdOpen((open) => !open);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  useEffect(() => {
    void testConnection();
    const unsub = onAuthStateChanged(auth, (nextUser) => {
      setUser(nextUser);
      setAuthReady(true);
    });
    return unsub;
  }, []);

  const refreshLibrary = useCallback(async () => {
    if (!user) {
      setMyAssignments([]);
      return;
    }
    setLoadingLibrary(true);
    try {
      const items = await listMyAssignments(user.uid);
      setMyAssignments(items);
    } catch {
      showToast('Could not refresh saved assignments.');
    } finally {
      setLoadingLibrary(false);
    }
  }, [user, showToast]);

  useEffect(() => {
    if (authReady && user) {
      void refreshLibrary();
    } else if (authReady && !user) {
      setMyAssignments([]);
    }
  }, [authReady, user, refreshLibrary]);

  const handleSignIn = async () => {
    try {
      await signInWithGoogle();
      showToast('Signed in to QuillMark');
    } catch {
      showToast('Sign-in was cancelled or blocked.');
    }
  };

  const handleSignOut = async () => {
    await signOutUser();
    setMyAssignments([]);
    setSavedDraftId(null);
    showToast('Signed out');
  };

  const handleSaveCurrentDraft = async (shareImmediately = false) => {
    if (!currentDraft || !user) return;
    setIsSavingDraft(true);
    try {
      if (savedDraftId) {
        const existingRec = myAssignments.find((a) => a.id === savedDraftId);
        if (existingRec) {
          await updateAssignmentContent(existingRec, {
            title: currentDraft.title,
            subject: currentDraft.subject,
            gradeLevel: currentDraft.gradeLevel,
            sourceSummary: currentDraft.sourceSummary,
            mcqs: currentDraft.mcqs,
            shortAnswers: currentDraft.shortAnswers,
          });
          if (shareImmediately && !existingRec.isShared) {
            const code = await toggleShareAssignment(existingRec, user, true);
            setCurrentDraft({ ...currentDraft, isShared: true, shareCode: code });
            showToast(`Saved & shared · Code ${code}`);
          } else {
            showToast('Changes saved to Library');
          }
          await refreshLibrary();
          return;
        }
      }

      const { assignmentId, shareCode } = await saveAssignment(
        currentDraft,
        user,
        shareImmediately
      );
      setSavedDraftId(assignmentId);
      setCurrentDraft({
        ...currentDraft,
        id: assignmentId,
        isShared: shareImmediately,
        shareCode,
      });
      await refreshLibrary();
      showToast(
        shareImmediately
          ? `Saved & shared · Code ${shareCode}`
          : 'Assignment saved to Library'
      );
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Save failed.');
    } finally {
      setIsSavingDraft(false);
    }
  };

  const handleToggleDraftShare = async (enable: boolean) => {
    if (!user || !savedDraftId) return;
    const rec = myAssignments.find((a) => a.id === savedDraftId);
    if (!rec) return;
    setIsSavingDraft(true);
    try {
      const code = await toggleShareAssignment(rec, user, enable);
      setCurrentDraft((prev) =>
        prev ? { ...prev, isShared: enable, shareCode: code } : prev
      );
      await refreshLibrary();
      showToast(enable ? `Share Code active: ${code}` : 'Share code disabled');
    } catch {
      showToast('Could not update share status.');
    } finally {
      setIsSavingDraft(false);
    }
  };

  const navItems: Array<{
    id: NavTab;
    label: string;
    mobileLabel: string;
    icon: typeof PenLine;
  }> = [
    { id: 'automate', label: 'Automate', mobileLabel: 'Automate', icon: PenLine },
    { id: 'studio', label: 'AI Studio', mobileLabel: 'Studio', icon: SlidersHorizontal },
    { id: 'autopilot', label: 'Auto-Pilot', mobileLabel: 'Pilot', icon: MousePointer2 },
    { id: 'library', label: 'Library', mobileLabel: 'Library', icon: BookMarked },
    { id: 'quiz', label: 'Take Quiz', mobileLabel: 'Quiz', icon: ClipboardCheck },
  ];

  const switchTab = (tab: NavTab) => {
    setActiveTab(tab);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  return (
    <div className="min-h-screen flex flex-col bg-[#F8FAFC] text-[#0F172A]">
      {/* Strict 3-Zone Top Bar */}
      <header className="sticky top-0 z-40 bg-white/95 backdrop-blur-sm border-b border-slate-200">
        <div className="max-w-[1200px] mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-8">
          <a
            href="#top"
            onClick={(e) => {
              e.preventDefault();
              switchTab('automate');
            }}
            className="font-display text-xl font-semibold tracking-tight text-[#0F172A] whitespace-nowrap shrink-0"
          >
            QuillMark
          </a>

          <nav className="hidden md:flex items-center gap-7 text-sm font-medium">
            {navItems.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => switchTab(item.id)}
                className={`py-1 border-b-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  activeTab === item.id
                    ? 'text-[#0F172A] border-[#1D4ED8]'
                    : 'text-[#475569] border-transparent hover:text-[#0F172A]'
                }`}
              >
                {item.label}
              </button>
            ))}
          </nav>

          <div className="shrink-0">
            {user ? (
              <button
                type="button"
                onClick={() => void handleSignOut()}
                className="px-4 py-2 text-xs font-medium text-[#0F172A] bg-white border border-slate-300 rounded-lg hover:border-slate-400 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                title={user.email || 'Sign out'}
              >
                Sign Out
              </button>
            ) : (
              <button
                type="button"
                onClick={() => void handleSignIn()}
                className="px-4 py-2 text-xs font-medium text-white bg-[#1D4ED8] rounded-lg hover:bg-[#1E40AF] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                Sign In
              </button>
            )}
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main
        className={`flex-1 w-full mx-auto ${
          activeTab === 'autopilot'
            ? 'max-w-none p-0 h-[calc(100dvh-4rem)] pb-16 md:pb-0 overflow-hidden'
            : activeTab === 'studio'
              ? 'max-w-[1440px] px-4 sm:px-6 pt-6 sm:pt-8 pb-24 md:pb-16'
              : 'max-w-[1200px] px-4 sm:px-6 pt-6 sm:pt-8 pb-24 md:pb-16'
        }`}
      >
        {activeTab === 'automate' && (
          <AutomateWorkbench
            currentDraft={currentDraft}
            savedDraftId={savedDraftId}
            isSaving={isSavingDraft}
            isSignedIn={Boolean(user)}
            initialTopicText={pendingTopicText || undefined}
            onClearInitialTopic={() => setPendingTopicText('')}
            onRequireSignIn={() => void handleSignIn()}
            onDraftChange={(draft) => {
              setCurrentDraft(draft);
              if (draft && !draft.id) setSavedDraftId(null);
            }}
            onSaveDraft={handleSaveCurrentDraft}
            onToggleShare={savedDraftId ? handleToggleDraftShare : undefined}
            onStartPractice={() => {
              if (currentDraft) {
                setPracticeDraft(currentDraft);
                switchTab('quiz');
              }
            }}
            onNavigatePricing={() => switchTab('pricing')}
            onOpenStudio={() => switchTab('studio')}
          />
        )}

        {activeTab === 'studio' && (
          <AIStudioView
            onSendToAutomate={(topicText) => {
              setPendingTopicText(topicText);
              switchTab('automate');
            }}
            onNavigatePricing={() => switchTab('pricing')}
          />
        )}

        {activeTab === 'autopilot' && (
          <AutoPilotView
            currentDraft={currentDraft}
            myAssignments={myAssignments}
            onNavigate={(tab) => switchTab(tab)}
            onOpenCommandPalette={() => setCmdOpen(true)}
          />
        )}

        {activeTab === 'library' && (
          <LibraryView
            user={user}
            assignments={myAssignments}
            isLoading={loadingLibrary}
            onRefresh={refreshLibrary}
            onSignIn={handleSignIn}
            onStartNew={() => switchTab('automate')}
            onTakeAssignment={(rec) => {
              setPracticeDraft(rec);
              switchTab('quiz');
            }}
          />
        )}

        {activeTab === 'quiz' && (
          <QuizRunnerView
            user={user}
            practiceDraft={practiceDraft}
            myAssignments={myAssignments}
            onSignIn={handleSignIn}
            onSelectPractice={(rec) => setPracticeDraft(rec)}
            onClearPractice={() => setPracticeDraft(null)}
          />
        )}

        {activeTab === 'pricing' && (
          <PricingView onStartUsing={() => switchTab('automate')} />
        )}
      </main>

      {/* Quiet Editorial Footer (hidden in full-screen 75/25 Split App) */}
      {activeTab !== 'autopilot' && (
      <footer className="no-print border-t border-slate-200 bg-white hidden md:block">
        <div className="max-w-[1200px] mx-auto px-6 py-8 flex flex-wrap items-center justify-between gap-4 text-xs text-[#64748B]">
          <p>© {new Date().getFullYear()} QuillMark · Practical assignment automation for PC and mobile</p>
          <div className="flex items-center gap-6">
            <PWAInstallButton compact />
            <button
              type="button"
              onClick={() => setCmdOpen(true)}
              className="hover:text-[#0F172A] font-mono text-[11px] cursor-pointer"
            >
              Commands (⌘K)
            </button>
            <button
              type="button"
              onClick={() => switchTab('automate')}
              className="hover:text-[#0F172A] cursor-pointer"
            >
              Workbench
            </button>
            <button
              type="button"
              onClick={() => switchTab('quiz')}
              className="hover:text-[#0F172A] cursor-pointer"
            >
              Take Quiz
            </button>
            <button
              type="button"
              onClick={() => switchTab('pricing')}
              className="hover:text-[#0F172A] cursor-pointer"
            >
              Pricing
            </button>
          </div>
        </div>
      </footer>
      )}

      {/* Mobile Native-Style Bottom Tab Bar (under 15% height cap with header) */}
      <nav
        aria-label="Mobile navigation"
        className="no-print md:hidden fixed bottom-0 left-0 right-0 z-40 bg-white/95 backdrop-blur-sm border-t border-slate-200"
      >
        <div className="grid grid-cols-5 h-16">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => switchTab(item.id)}
                className={`flex flex-col items-center justify-center gap-1 min-h-[48px] text-[10px] font-medium transition-colors cursor-pointer ${
                  active ? 'text-[#1D4ED8]' : 'text-[#64748B]'
                }`}
              >
                <Icon className="w-5 h-5" strokeWidth={active ? 2.2 : 1.75} />
                <span className="whitespace-nowrap">{item.mobileLabel}</span>
              </button>
            );
          })}
        </div>
      </nav>

      {/* Non-intrusive Action Toast */}
      {toastMsg && (
        <div
          role="status"
          aria-live="polite"
          className="no-print fixed bottom-20 md:bottom-6 right-4 md:right-6 z-50 flex items-center gap-2 px-4 py-2.5 rounded-lg bg-[#0F172A] text-white text-xs font-medium shadow-lg"
        >
          <Check className="w-4 h-4 text-[#34D399] shrink-0" />
          <span>{toastMsg}</span>
        </div>
      )}

      <CommandPalette
        open={cmdOpen}
        onClose={() => setCmdOpen(false)}
        onNavigate={(tab) => switchTab(tab)}
      />

      <OfflineIndicator />
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <QuillMarkApp />
    </ErrorBoundary>
  );
}
