# Deck Kanban — Linux Mint Applet Studio

**Version `0.8.7`**

A native **Nextcloud Deck Kanban** panel applet (`deck-kanban@mint`) for **Linux Mint >= 22.3 (Cinnamon)** paired with an interactive React/Vite web workbench for live previewing, inspecting the generated Python/GTK3/Cinnamon source tree, and exporting an installable `.tar.gz` package (`mint-deck-kanban-applet-v0.8.7.tar.gz`).

---

## Features

### Native Linux Mint & Nextcloud Deck Integration
- **GNOME Online Accounts (`Goa 1.0`)**: Discovers configured Nextcloud accounts and retrieves credentials securely from the system keyring without storing plaintext passwords.
- **Async Sync & Offline Cache**: Uses `GLib`/`GIO` + `Libsoup 3.0` with `If-Modified-Since` caching and local **SQLite WAL** persistence.
- **Mint-Y Live Theme & Bilingual UI**: Dynamically adapts to Mint-Y Light/Dark window-frame and accent colors, with full German and English `gettext` translations.
- **Modular Plugin Engine**: Includes built-in plugins for WIP limits, Markdown preview, and due-date notifications, plus a documented plugin API (`docs/PLUGIN_API.md` in the exported bundle).

### Kanban Workspace
- **Collapsible Board Sidebar**: Full board-colored buttons matching Nextcloud Deck colors, board color picker on creation/editing, and drag-and-drop board ordering.
- **WIP Threshold Split (`Zu klären` / `To Clarify`)**: Columns with a configured WIP limit split right at the WIP threshold into an upper active WIP zone and a color-highlighted lower **"Zu klären"** (*"To Clarify"*) zone. Cards overflow automatically past the limit and can also be dragged or moved via the right-click context menu directly into or out of **"Zu klären"**.
- **Collapsible Right-Hand Grouping Column**: Docked flush to the right window edge (collapsed by default) for parking entire columns side-by-side via drag-and-drop with live column-gap and row-gap drop indicators.
- **Nextcloud Deck Tags & Card Details**: Full two-way synchronization of Nextcloud Deck labels/tags (including creating custom tags), accordion card expansion, modern date/time pickers, and right-click card context menus.
- **Dual-Mode Nextcloud Markdown Editor**: Primary live-editable **Rendered WebView** (sandboxed `WebKit2GTK 4.1` in GTK3 with graceful fallback) synchronized with a raw **Markdown Code** tab restricted strictly to Nextcloud Deck CommonMark syntax.
- **Cross-Board Live Search**: Centered header search bar showing live narrowing suggestions from 2 characters onward with keyboard navigation (`Up`/`Down`/`Enter`/`Escape`) and one-click jump directly to the target board and expanded card.

---

## Repository Structure

```text
.
├── index.html                        # Web workbench entry point
├── package.json                      # Frontend scripts & dependencies
├── vite.config.ts                    # Vite + Tailwind CSS v4 configuration
├── tsconfig.json                     # TypeScript configuration
└── src/
    ├── App.tsx                       # Main workbench state & routing
    ├── version.ts                    # Semantic version & release changelog
    ├── components/
    │   ├── BoardWorkspace.tsx        # Interactive Kanban preview
    │   ├── BoardModal.tsx            # Board create/edit & color picker modal
    │   ├── CardModal.tsx             # Card editor with tags & due date picker
    │   ├── NextcloudDescriptionEditor.tsx  # Dual-mode Rendered / Markdown editor
    │   ├── PluginManagerView.tsx     # Plugin configuration UI
    │   ├── SourceExplorerView.tsx    # Applet source browser & .tar.gz exporter
    │   ├── DocsView.tsx              # Architecture & installation docs view
    │   └── TopBar.tsx                # Workbench navigation & language/theme toggles
    ├── data/
    │   ├── initialBoard.ts           # Sample Nextcloud Deck boards, stacks & cards
    │   └── appletSources/            # Source templates for the Linux Mint applet bundle
    │       ├── coreFiles.ts          # Python core: Goa, Libsoup 3, SQLite WAL, SyncEngine
    │       ├── uiAndPluginFiles.ts   # GTK3/GTK4 UI, board view, card dialog & plugins
    │       ├── cinnamonAndDocsFiles.ts  # Cinnamon applet.js, metadata, .po catalogs, install.sh
    │       └── index.ts              # Aggregated 28-file applet bundle manifest
    ├── i18n/                         # Bilingual DE/EN workbench translations
    ├── types/                        # Shared TypeScript interfaces
    └── utils/                        # POSIX USTAR .tar.gz generator & Markdown helpers
```

---

## Getting Started (Web Workbench)

### Prerequisites
- **Node.js** 20+ and **npm** (or **bun**)

### Local Development
```bash
npm install
npm run dev
```
The workbench runs on `http://localhost:3000`.

### Build & Type Check
```bash
npm run lint     # TypeScript check (tsc --noEmit)
npm run build    # Production bundle in dist/
npm run preview  # Preview the production build
```

---

## Installing the Cinnamon Applet on Linux Mint >= 22.3

1. Open the web workbench and navigate to **Source & Export** to download `mint-deck-kanban-applet-v0.8.7.tar.gz`.
2. Extract and run the installer on Linux Mint:
   ```bash
   tar -xzf mint-deck-kanban-applet-v0.8.7.tar.gz
   cd mint-deck-kanban-applet-v0.8.7
   chmod +x install.sh
   ./install.sh
   ```
3. Right-click the Cinnamon panel -> **Applets** -> add **Nextcloud Deck Kanban (`deck-kanban@mint`)**.
4. Configure your Nextcloud account under **System Settings -> Online Accounts** (GNOME Online Accounts).

### Linux Mint Runtime Dependencies
The included `install.sh` checks and configures the required system packages:
- Python 3
- `gir1.2-gtk-3.0` (GTK 3)
- `gir1.2-goa-1.0` (GNOME Online Accounts)
- `gir1.2-soup-3.0` (Libsoup 3.0)
- `gir1.2-webkit2-4.1` (optional — enables the live Rendered WebView description editor; falls back cleanly to standard GTK3 editing if unavailable)

---

## Keyboard Shortcuts

- **`Ctrl + Alt + Shift + N`**: Toggle the internal UI segment numbering overlay.
- **Search bar (`Up` / `Down` / `Enter` / `Escape`)**: Navigate live cross-board search suggestions and jump directly to a card.

---

## Recent Highlights

- **`0.8.7`**: Split WIP-limited columns at the WIP threshold into an upper active WIP zone and a color-highlighted **"Zu klären"** / **"To Clarify"** drop section with drag-and-drop and right-click context menu support.
- **`0.8.6`**: Cross-board live search suggestion list starting at 2 characters with progressive narrowing and direct jump-to-card.
- **`0.8.5`**: Dual-mode card description editor (Rendered WebView primary + raw Nextcloud Deck Markdown code).
- **`0.8.4`**: Unified 1px borders, column-matched card border radius, right-click card move context menu, and increased vertical card padding.
