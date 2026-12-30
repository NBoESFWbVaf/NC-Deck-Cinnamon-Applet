import { useMemo, useState } from 'react';
import { Check, Copy, Download, FileCode2, FolderTree, Search } from 'lucide-react';
import type { TranslationCatalog } from '../i18n/translations';
import type { AppletSourceFile, SourceCategory } from '../types/applet';
import { triggerBlobDownload } from '../utils/tarExport';

interface SourceExplorerViewProps {
  files: AppletSourceFile[];
  selectedPath: string;
  onSelectPath: (path: string) => void;
  onExportBundle: () => void;
  t: TranslationCatalog;
}

const CATEGORY_ORDER: Array<SourceCategory | 'all'> = [
  'all',
  'cinnamon',
  'core',
  'ui',
  'plugins',
  'i18n',
  'packaging',
];

/**
 * Interactive source browser inspecting every Python, GTK3/GTK4, GLib/GIO,
 * GOA, Cinnamon GJS, gettext, and packaging file in the applet repository.
 */
export function SourceExplorerView({
  files,
  selectedPath,
  onSelectPath,
  onExportBundle,
  t,
}: SourceExplorerViewProps) {
  const [categoryFilter, setCategoryFilter] = useState<SourceCategory | 'all'>('all');
  const [query, setQuery] = useState('');
  const [copiedPath, setCopiedPath] = useState<string | null>(null);

  const filteredFiles = useMemo(() => {
    const q = query.trim().toLowerCase();
    return files.filter((file) => {
      if (categoryFilter !== 'all' && file.category !== categoryFilter) {
        return false;
      }
      if (!q) return true;
      return (
        file.path.toLowerCase().includes(q) ||
        file.description.toLowerCase().includes(q)
      );
    });
  }, [files, categoryFilter, query]);

  const activeFile = useMemo(
    () => files.find((f) => f.path === selectedPath) ?? filteredFiles[0] ?? files[0],
    [files, filteredFiles, selectedPath]
  );

  const activeLines = useMemo(() => activeFile.content.split('\n'), [activeFile.content]);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(activeFile.content);
      setCopiedPath(activeFile.path);
      setTimeout(() => setCopiedPath(null), 1800);
    } catch {
      // Clipboard API may be unavailable in restricted contexts
    }
  };

  const handleDownloadSingle = () => {
    const name = activeFile.path.split('/').pop() ?? 'file.txt';
    const blob = new Blob([activeFile.content], { type: 'text/plain;charset=utf-8' });
    triggerBlobDownload(blob, name);
  };

  return (
    <div className="max-w-[1440px] mx-auto px-6 py-6 space-y-5">
      {/* Header Row */}
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 border-b border-[#D9DDE2] dark:border-[#3E4249] pb-5">
        <div className="space-y-1 max-w-2xl">
          <h1 className="text-2xl font-bold tracking-tight text-[#232629] dark:text-[#F0F2F5]">
            {t.source.heading}
          </h1>
          <p className="text-sm text-[#5C636B] dark:text-[#A0A6AF]">
            {t.source.subtitle}
          </p>
        </div>

        <button
          type="button"
          onClick={onExportBundle}
          className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-[#35A854] hover:bg-[#2B8A44] rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          <Download className="w-3.5 h-3.5" aria-hidden="true" />
          <span>{t.source.downloadBundle}</span>
        </button>
      </div>

      {/* Category filter bar + Search */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1 p-1 bg-[#ECEEF0] dark:bg-[#25272B] border border-[#D9DDE2] dark:border-[#3E4249] rounded-md">
          {CATEGORY_ORDER.map((cat) => (
            <button
              key={cat}
              type="button"
              onClick={() => setCategoryFilter(cat)}
              className={`px-2.5 py-1 text-xs font-medium rounded-sm transition-colors capitalize whitespace-nowrap cursor-pointer ${
                categoryFilter === cat
                  ? 'bg-white dark:bg-[#383B42] text-[#232629] dark:text-[#F0F2F5]'
                  : 'text-[#5C636B] dark:text-[#A0A6AF] hover:text-[#232629] dark:hover:text-[#F0F2F5]'
              }`}
            >
              {cat === 'all' ? t.source.allCategories : cat}
            </button>
          ))}
        </div>

        <div className="relative w-full sm:w-64">
          <Search
            className="w-3.5 h-3.5 text-[#7D8590] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
            aria-hidden="true"
          />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={t.source.filterPlaceholder}
            className="w-full pl-8 pr-3 py-1.5 text-xs bg-white dark:bg-[#2B2D30] border border-[#D9DDE2] dark:border-[#3E4249] rounded-md text-[#232629] dark:text-[#F0F2F5] focus:outline-none focus:border-[#35A854]"
          />
        </div>
      </div>

      {/* Split Pane: File Tree + Code Viewer */}
      <div className="grid grid-cols-1 lg:grid-cols-[310px_1fr] bg-white dark:bg-[#2B2D30] border border-[#D9DDE2] dark:border-[#3E4249] rounded-lg overflow-hidden min-h-[620px]">
        {/* File List Sidebar */}
        <aside className="border-b lg:border-b-0 lg:border-r border-[#D9DDE2] dark:border-[#3E4249] flex flex-col max-h-[680px]">
          <div className="px-4 py-2.5 border-b border-[#ECEEF0] dark:border-[#383B42] flex items-center justify-between text-xs text-[#5C636B] dark:text-[#A0A6AF]">
            <span className="inline-flex items-center gap-1.5 font-semibold">
              <FolderTree className="w-3.5 h-3.5" aria-hidden="true" />
              <span>mint-deck-kanban-applet/</span>
            </span>
            <span className="font-mono tabular-nums">
              {filteredFiles.length} {t.source.filesCount}
            </span>
          </div>

          <div className="flex-1 overflow-y-auto divide-y divide-[#F0F2F5] dark:divide-[#35383E]">
            {filteredFiles.map((file) => {
              const isSelected = file.path === activeFile.path;
              const lineCount = file.content.split('\n').length;
              return (
                <button
                  key={file.path}
                  type="button"
                  onClick={() => onSelectPath(file.path)}
                  className={`w-full text-left px-3.5 py-2.5 transition-colors cursor-pointer ${
                    isSelected
                      ? 'bg-[#35A854]/12 text-[#1D6B32] dark:text-[#6CE08A]'
                      : 'hover:bg-[#F5F6F7] dark:hover:bg-[#32353A] text-[#232629] dark:text-[#E5E8EC]'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-mono font-medium truncate">
                      {file.path}
                    </span>
                    <span className="text-[11px] font-mono tabular-nums text-[#7D8590] dark:text-[#848B96] shrink-0">
                      {lineCount}L
                    </span>
                  </div>
                  <p className="text-[11px] text-[#5C636B] dark:text-[#A0A6AF] mt-0.5 line-clamp-1">
                    {file.description}
                  </p>
                </button>
              );
            })}
          </div>
        </aside>

        {/* Code Display Pane */}
        <section className="flex flex-col min-w-0 max-h-[680px]">
          <div className="px-4 py-2.5 border-b border-[#D9DDE2] dark:border-[#3E4249] bg-[#F5F6F7] dark:bg-[#24262A] flex flex-wrap items-center justify-between gap-3">
            <div className="min-w-0">
              <div className="flex items-center gap-2 text-xs font-mono font-semibold text-[#232629] dark:text-[#F0F2F5]">
                <FileCode2 className="w-3.5 h-3.5 text-[#35A854] shrink-0" aria-hidden="true" />
                <span className="truncate">{activeFile.path}</span>
              </div>
              <p className="text-[11px] text-[#5C636B] dark:text-[#A0A6AF] mt-0.5 font-mono tabular-nums">
                {activeFile.language} · {activeLines.length} {t.source.lines}
                {activeFile.executable ? ` · ${t.source.executableFlag}` : ''}
              </p>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={handleCopy}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium bg-white dark:bg-[#2B2D30] hover:bg-[#ECEEF0] dark:hover:bg-[#383B42] border border-[#D9DDE2] dark:border-[#3E4249] rounded-md text-[#232629] dark:text-[#F0F2F5] transition-colors cursor-pointer"
              >
                {copiedPath === activeFile.path ? (
                  <Check className="w-3.5 h-3.5 text-[#35A854]" aria-hidden="true" />
                ) : (
                  <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                )}
                <span>{copiedPath === activeFile.path ? t.source.copied : t.source.copyCode}</span>
              </button>

              <button
                type="button"
                onClick={handleDownloadSingle}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium bg-white dark:bg-[#2B2D30] hover:bg-[#ECEEF0] dark:hover:bg-[#383B42] border border-[#D9DDE2] dark:border-[#3E4249] rounded-md text-[#232629] dark:text-[#F0F2F5] transition-colors cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" aria-hidden="true" />
                <span>{t.source.downloadFile}</span>
              </button>
            </div>
          </div>

          <div className="flex-1 overflow-auto bg-[#FAFAFB] dark:bg-[#1B1D20] p-4">
            <pre className="text-xs leading-[1.6] font-mono text-[#232629] dark:text-[#E5E8EC]">
              <code>
                {activeLines.map((line, index) => (
                  <div key={index} className="table-row hover:bg-[#ECEEF0]/60 dark:hover:bg-[#2A2D33]">
                    <span className="table-cell pr-4 text-right select-none text-[#9AA1AC] dark:text-[#636A75] tabular-nums w-10">
                      {index + 1}
                    </span>
                    <span className="table-cell whitespace-pre">{line || ' '}</span>
                  </div>
                ))}
              </code>
            </pre>
          </div>
        </section>
      </div>
    </div>
  );
}
