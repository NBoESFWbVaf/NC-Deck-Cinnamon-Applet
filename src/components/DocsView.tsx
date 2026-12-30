import { useState } from 'react';
import { Check, Copy, Download, Terminal } from 'lucide-react';
import { APP_VERSION, ARCHIVE_BASENAME, CHANGELOG_ENTRIES } from '../version';

interface DocsViewProps {
  onOpenSourceFile: (path: string) => void;
  onExportBundle: () => void;
}

const INSTALL_SNIPPET = `tar -xzf ${ARCHIVE_BASENAME}.tar.gz
cd ${ARCHIVE_BASENAME}
chmod +x install.sh
./install.sh`;

const APT_SNIPPET = `sudo apt-get update && sudo apt-get install -y \\
  python3-gi \\
  gir1.2-gtk-3.0 \\
  gir1.2-goa-1.0 \\
  gir1.2-soup-3.0 \\
  gnome-online-accounts \\
  gettext`;

const PERFORMANCE_ROWS = [
  {
    layer: 'Cinnamon Panel Applet (applet.js)',
    mechanism: 'Thin GJS D-Bus proxy calling org.mint.DeckKanban',
    footprint: '< 2 MB in Cinnamon shell',
    cpu: '0.0% idle',
  },
  {
    layer: 'GTK3 Primary UI (deck_kanban/ui/gtk3)',
    mechanism: 'Native Mint-Y CSS tokens + hidden-on-close single instance',
    footprint: '22–34 MB RSS',
    cpu: '0.0% hidden',
  },
  {
    layer: 'GLib/GIO Async Networking (deck_api.py)',
    mechanism: 'Libsoup 3.0 HTTP/2 + If-Modified-Since (HTTP 304 skip)',
    footprint: 'Zero thread pool',
    cpu: 'Event-driven',
  },
  {
    layer: 'Local Persistence (cache.py)',
    mechanism: 'SQLite WAL mode + memory temp store + offline write queue',
    footprint: '< 1 MB disk',
    cpu: 'Instant cold start',
  },
  {
    layer: 'Theme Adaptation (theme_monitor.py)',
    mechanism: 'Gio.Settings (org.cinnamon.desktop.interface) + XDG Portal signal',
    footprint: 'Zero polling',
    cpu: 'Signal-driven',
  },
];

/**
 * Technical architecture, installation, and plugin SDK documentation.
 * Written strictly in English in accordance with project documentation policy.
 */
export function DocsView({ onOpenSourceFile, onExportBundle }: DocsViewProps) {
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const copyText = async (key: string, value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey(null), 1800);
    } catch {
      // Ignore clipboard failures in restricted frames
    }
  };

  return (
    <div className="max-w-[1040px] mx-auto px-6 py-8 space-y-10">
      <header className="border-b border-[#D9DDE2] dark:border-[#3E4249] pb-6 flex flex-col md:flex-row md:items-end justify-between gap-4">
        <div className="space-y-2 max-w-2xl">
          <h1 className="text-2xl font-bold tracking-tight text-[#232629] dark:text-[#F0F2F5]">
            Architecture &amp; Deployment Documentation
          </h1>
          <p className="text-sm leading-relaxed text-[#5C636B] dark:text-[#A0A6AF]">
            Complete engineering reference for installing, configuring, and extending the Nextcloud
            Deck Kanban applet on Linux Mint 22.3 or newer (Cinnamon desktop). All source comments
            and documentation are authored strictly in English.
          </p>
        </div>

        <button
          type="button"
          onClick={onExportBundle}
          className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-[#35A854] hover:bg-[#2B8A44] rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          <Download className="w-3.5 h-3.5" aria-hidden="true" />
          <span>Download .tar.gz Package</span>
        </button>
      </header>

      {/* 01. Installation */}
      <section className="space-y-4">
        <h2 className="text-lg font-semibold text-[#232629] dark:text-[#F0F2F5]">
          01. Linux Mint 22.3+ Installation
        </h2>
        <p className="text-sm leading-relaxed text-[#464C54] dark:text-[#C5CAD1] max-w-3xl">
          Download the packaged archive from the top bar, extract it on your Linux Mint 22.3+
          machine, and execute <code className="font-mono text-xs">install.sh</code>. The installer
          verifies system GObject Introspection bindings, compiles German and English GNU gettext
          catalogs, installs the Python package into your user prefix, and registers both the D-Bus
          service and Cinnamon panel applet.
        </p>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="bg-white dark:bg-[#2B2D30] border border-[#D9DDE2] dark:border-[#3E4249] rounded-lg overflow-hidden">
            <div className="px-4 py-2.5 border-b border-[#ECEEF0] dark:border-[#383B42] flex items-center justify-between text-xs">
              <span className="font-semibold text-[#232629] dark:text-[#F0F2F5] inline-flex items-center gap-1.5">
                <Terminal className="w-3.5 h-3.5 text-[#35A854]" aria-hidden="true" />
                <span>Quick Install</span>
              </span>
              <button
                type="button"
                onClick={() => copyText('install', INSTALL_SNIPPET)}
                className="inline-flex items-center gap-1 text-[#5C636B] dark:text-[#A0A6AF] hover:text-[#232629] dark:hover:text-[#F0F2F5] cursor-pointer"
              >
                {copiedKey === 'install' ? (
                  <Check className="w-3.5 h-3.5 text-[#35A854]" />
                ) : (
                  <Copy className="w-3.5 h-3.5" />
                )}
                <span>{copiedKey === 'install' ? 'Copied' : 'Copy'}</span>
              </button>
            </div>
            <pre className="p-4 text-xs font-mono leading-relaxed text-[#232629] dark:text-[#E5E8EC] overflow-x-auto bg-[#FAFAFB] dark:bg-[#1B1D20]">
              <code>{INSTALL_SNIPPET}</code>
            </pre>
          </div>

          <div className="bg-white dark:bg-[#2B2D30] border border-[#D9DDE2] dark:border-[#3E4249] rounded-lg overflow-hidden">
            <div className="px-4 py-2.5 border-b border-[#ECEEF0] dark:border-[#383B42] flex items-center justify-between text-xs">
              <span className="font-semibold text-[#232629] dark:text-[#F0F2F5] inline-flex items-center gap-1.5">
                <Terminal className="w-3.5 h-3.5 text-[#35A854]" aria-hidden="true" />
                <span>System APT Dependencies</span>
              </span>
              <button
                type="button"
                onClick={() => copyText('apt', APT_SNIPPET)}
                className="inline-flex items-center gap-1 text-[#5C636B] dark:text-[#A0A6AF] hover:text-[#232629] dark:hover:text-[#F0F2F5] cursor-pointer"
              >
                {copiedKey === 'apt' ? (
                  <Check className="w-3.5 h-3.5 text-[#35A854]" />
                ) : (
                  <Copy className="w-3.5 h-3.5" />
                )}
                <span>{copiedKey === 'apt' ? 'Copied' : 'Copy'}</span>
              </button>
            </div>
            <pre className="p-4 text-xs font-mono leading-relaxed text-[#232629] dark:text-[#E5E8EC] overflow-x-auto bg-[#FAFAFB] dark:bg-[#1B1D20]">
              <code>{APT_SNIPPET}</code>
            </pre>
          </div>
        </div>
      </section>

      {/* 02. System Architecture */}
      <section className="space-y-4">
        <h2 className="text-lg font-semibold text-[#232629] dark:text-[#F0F2F5]">
          02. GOA Authentication &amp; GLib/GIO Async Pipeline
        </h2>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <div className="bg-white dark:bg-[#2B2D30] border border-[#D9DDE2] dark:border-[#3E4249] rounded-lg p-5 space-y-2">
            <h3 className="text-sm font-semibold text-[#232629] dark:text-[#F0F2F5]">
              GNOME Online Accounts
            </h3>
            <p className="text-xs leading-relaxed text-[#5C636B] dark:text-[#A0A6AF]">
              <code className="font-mono">GoaNextcloudClient</code> binds asynchronously to{' '}
              <code className="font-mono">Goa.Client.new()</code>, discovers Nextcloud/ownCloud
              accounts, derives the base HTTPS endpoint from the Files WebDAV URI, and reads app
              passwords via <code className="font-mono">call_get_password()</code> without writing
              secrets to disk.
            </p>
            <button
              type="button"
              onClick={() => onOpenSourceFile('deck_kanban/core/goa_client.py')}
              className="text-xs font-mono text-[#35A854] dark:text-[#44B863] hover:underline cursor-pointer"
            >
              deck_kanban/core/goa_client.py
            </button>
          </div>

          <div className="bg-white dark:bg-[#2B2D30] border border-[#D9DDE2] dark:border-[#3E4249] rounded-lg p-5 space-y-2">
            <h3 className="text-sm font-semibold text-[#232629] dark:text-[#F0F2F5]">
              GLib/GIO + Libsoup 3.0
            </h3>
            <p className="text-xs leading-relaxed text-[#5C636B] dark:text-[#A0A6AF]">
              Every Nextcloud Deck v1.0/v1.1 request runs inside the GLib main loop using{' '}
              <code className="font-mono">send_and_read_async</code> and{' '}
              <code className="font-mono">Gio.Cancellable</code>. Conditional{' '}
              <code className="font-mono">If-Modified-Since</code> headers let unchanged boards
              return HTTP 304 and skip JSON parsing entirely.
            </p>
            <button
              type="button"
              onClick={() => onOpenSourceFile('deck_kanban/core/deck_api.py')}
              className="text-xs font-mono text-[#35A854] dark:text-[#44B863] hover:underline cursor-pointer"
            >
              deck_kanban/core/deck_api.py
            </button>
          </div>

          <div className="bg-white dark:bg-[#2B2D30] border border-[#D9DDE2] dark:border-[#3E4249] rounded-lg p-5 space-y-2">
            <h3 className="text-sm font-semibold text-[#232629] dark:text-[#F0F2F5]">
              GTK3 Priority &amp; GTK4 Adapter
            </h3>
            <p className="text-xs leading-relaxed text-[#5C636B] dark:text-[#A0A6AF]">
              GTK3 is the default frontend so the window inherits Linux Mint&apos;s Mint-Y
              light/dark styling natively. A shared <code className="font-mono">BaseMainWindow</code>{' '}
              contract also allows launching the GTK4 adapter via{' '}
              <code className="font-mono">deck-kanban --toolkit=gtk4</code>.
            </p>
            <button
              type="button"
              onClick={() => onOpenSourceFile('deck_kanban/ui/gtk3/window.py')}
              className="text-xs font-mono text-[#35A854] dark:text-[#44B863] hover:underline cursor-pointer"
            >
              deck_kanban/ui/gtk3/window.py
            </button>
          </div>
        </div>
      </section>

      {/* 03. Resource Budget */}
      <section className="space-y-4">
        <h2 className="text-lg font-semibold text-[#232629] dark:text-[#F0F2F5]">
          03. Performance &amp; Resource Efficiency Matrix
        </h2>

        <div className="bg-white dark:bg-[#2B2D30] border border-[#D9DDE2] dark:border-[#3E4249] rounded-lg overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-[#D9DDE2] dark:border-[#3E4249] bg-[#F5F6F7] dark:bg-[#24262A] text-[#5C636B] dark:text-[#A0A6AF]">
                  <th className="py-2.5 px-4 font-semibold">Subsystem</th>
                  <th className="py-2.5 px-4 font-semibold">Optimization Mechanism</th>
                  <th className="py-2.5 px-4 font-semibold text-right">Target Memory</th>
                  <th className="py-2.5 px-4 font-semibold text-right">CPU Profile</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#ECEEF0] dark:divide-[#383B42]">
                {PERFORMANCE_ROWS.map((row) => (
                  <tr key={row.layer} className="hover:bg-[#F5F6F7] dark:hover:bg-[#32353A]">
                    <td className="py-2.5 px-4 font-medium text-[#232629] dark:text-[#F0F2F5]">
                      {row.layer}
                    </td>
                    <td className="py-2.5 px-4 text-[#464C54] dark:text-[#C5CAD1]">
                      {row.mechanism}
                    </td>
                    <td className="py-2.5 px-4 font-mono tabular-nums text-right text-[#232629] dark:text-[#E5E8EC] whitespace-nowrap">
                      {row.footprint}
                    </td>
                    <td className="py-2.5 px-4 font-mono tabular-nums text-right text-[#16A34A] dark:text-[#4ADE80] whitespace-nowrap">
                      {row.cpu}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </section>

      {/* 04. Release History & Semantic Versioning */}
      <section className="space-y-4 border-t border-[#D9DDE2] dark:border-[#3E4249] pt-6">
        <div className="flex items-center justify-between gap-4">
          <h2 className="text-lg font-semibold text-[#232629] dark:text-[#F0F2F5]">
            04. Semantic Versioning &amp; Release History
          </h2>
          <span className="text-xs font-mono tabular-nums text-[#5C636B] dark:text-[#A0A6AF]">
            Current Release: v{APP_VERSION}
          </span>
        </div>

        <div className="space-y-3">
          {CHANGELOG_ENTRIES.map((release) => (
            <article
              key={release.version}
              className="bg-white dark:bg-[#2B2D30] border border-[#D9DDE2] dark:border-[#3E4249] rounded-lg p-4 space-y-2"
            >
              <div className="flex items-baseline justify-between gap-3">
                <h3 className="text-sm font-semibold text-[#232629] dark:text-[#F0F2F5] font-mono tabular-nums">
                  v{release.version}
                </h3>
                <span className="text-xs font-mono tabular-nums text-[#7D8590] dark:text-[#848B96]">
                  {release.date}
                </span>
              </div>
              <p className="text-xs text-[#464C54] dark:text-[#C5CAD1]">{release.summary}</p>
              <ul className="space-y-1 text-xs text-[#5C636B] dark:text-[#A0A6AF] list-disc pl-4">
                {release.changes.map((line, idx) => (
                  <li key={idx}>{line}</li>
                ))}
              </ul>
            </article>
          ))}
        </div>
      </section>

      {/* 05. Multilingual & Plugin SDK Links */}
      <section className="space-y-3 border-t border-[#D9DDE2] dark:border-[#3E4249] pt-6">
        <h2 className="text-lg font-semibold text-[#232629] dark:text-[#F0F2F5]">
          05. Localization &amp; Plugin Authoring
        </h2>
        <p className="text-sm leading-relaxed text-[#464C54] dark:text-[#C5CAD1] max-w-3xl">
          Runtime localization uses standard GNU <code className="font-mono text-xs">gettext</code>{' '}
          catalogs for German and English. Third-party plugins are dropped into{' '}
          <code className="font-mono text-xs">~/.local/share/deck-kanban/plugins/</code> and
          discovered automatically on startup.
        </p>
        <div className="flex flex-wrap gap-4 pt-1 text-xs font-mono">
          <button
            type="button"
            onClick={() => onOpenSourceFile('CHANGELOG.md')}
            className="text-[#35A854] dark:text-[#44B863] hover:underline cursor-pointer"
          >
            CHANGELOG.md
          </button>
          <button
            type="button"
            onClick={() => onOpenSourceFile('docs/PLUGIN_API.md')}
            className="text-[#35A854] dark:text-[#44B863] hover:underline cursor-pointer"
          >
            docs/PLUGIN_API.md
          </button>
          <button
            type="button"
            onClick={() => onOpenSourceFile('locale/de/LC_MESSAGES/deck-kanban.po')}
            className="text-[#35A854] dark:text-[#44B863] hover:underline cursor-pointer"
          >
            locale/de/LC_MESSAGES/deck-kanban.po
          </button>
          <button
            type="button"
            onClick={() => onOpenSourceFile('locale/en/LC_MESSAGES/deck-kanban.po')}
            className="text-[#35A854] dark:text-[#44B863] hover:underline cursor-pointer"
          >
            locale/en/LC_MESSAGES/deck-kanban.po
          </button>
          <button
            type="button"
            onClick={() => onOpenSourceFile('README.md')}
            className="text-[#35A854] dark:text-[#44B863] hover:underline cursor-pointer"
          >
            README.md
          </button>
        </div>
      </section>
    </div>
  );
}
