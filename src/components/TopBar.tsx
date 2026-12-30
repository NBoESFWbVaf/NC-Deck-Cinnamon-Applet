import { Download } from 'lucide-react';
import type { TranslationCatalog } from '../i18n/translations';
import type { AppView } from '../types/applet';

interface TopBarProps {
  activeView: AppView;
  onSelectView: (view: AppView) => void;
  onExportArchive: () => void;
  isExporting: boolean;
  t: TranslationCatalog;
}

/**
 * Three-zone top navigation bar adhering to the strict single-row layout contract:
 * Brand wordmark — 4 concise single-line links — 1 primary download action.
 */
export function TopBar({
  activeView,
  onSelectView,
  onExportArchive,
  isExporting,
  t,
}: TopBarProps) {
  const navItems: { id: AppView; label: string }[] = [
    { id: 'board', label: t.nav.board },
    { id: 'plugins', label: t.nav.plugins },
    { id: 'source', label: t.nav.source },
    { id: 'docs', label: t.nav.docs },
  ];

  return (
    <header className="sticky top-0 z-30 h-14 bg-white dark:bg-[#2B2D30] border-b border-[#D9DDE2] dark:border-[#3E4249]">
      <div className="h-full max-w-[1600px] mx-auto px-6 flex items-center justify-between gap-8">
        {/* Zone 1: Single-element brand wordmark */}
        <button
          type="button"
          onClick={() => onSelectView('board')}
          className="text-base font-bold tracking-tight text-[#232629] dark:text-[#F0F2F5] whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#35A854]"
        >
          Deck Kanban
        </button>

        {/* Zone 2: Clean single-line typography navigation */}
        <nav className="flex items-center gap-6 overflow-x-auto" aria-label="Primary">
          {navItems.map((item) => {
            const isActive = activeView === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onSelectView(item.id)}
                className={`relative h-14 inline-flex items-center text-sm font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-[-4px] focus-visible:outline-[#35A854] ${
                  isActive
                    ? 'text-[#232629] dark:text-[#F0F2F5]'
                    : 'text-[#5C636B] dark:text-[#A0A6AF] hover:text-[#232629] dark:hover:text-[#F0F2F5]'
                }`}
              >
                {item.label}
                {isActive && (
                  <span className="absolute bottom-0 left-0 right-0 h-0.5 bg-[#35A854] dark:bg-[#44B863]" />
                )}
              </button>
            );
          })}
        </nav>

        {/* Zone 3: Single primary CTA */}
        <div className="shrink-0">
          <button
            type="button"
            onClick={onExportArchive}
            disabled={isExporting}
            className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-[#35A854] hover:bg-[#2B8A44] disabled:opacity-60 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#35A854]"
          >
            <Download className="w-3.5 h-3.5" aria-hidden="true" />
            <span>{t.nav.exportTar}</span>
          </button>
        </div>
      </div>
    </header>
  );
}
