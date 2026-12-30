# Deck Kanban — Linux Mint Applet Studio

**Version `0.8.7`**

A native **Nextcloud Deck Kanban** panel applet (`deck-kanban@mint`) for **Linux Mint >= 22.3 (Cinnamon)** paired with an interactive React/Vite web workbench for previewing, inspecting, and packaging the applet.

The complete, ready-to-install Linux Mint applet is included directly in the [`applet/`](./applet) directory and is also packaged automatically as `mint-deck-kanban-applet-v0.8.7.tar.gz` via GitHub Actions Releases.

---

## Install the Finished Applet from GitHub (Linux Mint >= 22.3)

### Option 1: Direct Installation via `git clone` (No Node.js required)
```bash
git clone https://github.com/<owner>/<repo>.git
cd <repo>/applet
chmod +x install.sh
./install.sh
```

### Option 2: Download Release Archive from GitHub Releases
1. Open the repository's **Releases** page on GitHub and download `mint-deck-kanban-applet-v0.8.7.tar.gz` (and optionally `SHA256SUMS.txt`).
2. Extract and run the installer:
   ```bash
   sha256sum -c SHA256SUMS.txt   # optional checksum check
   tar -xzf mint-deck-kanban-applet-v0.8.7.tar.gz
   cd mint-deck-kanban-applet-v0.8.7
   chmod +x install.sh
   ./install.sh
   ```

### Enable the Applet in Cinnamon
1. Right-click the Cinnamon panel -> **Applets** -> add **Nextcloud Deck Kanban (`deck-kanban@mint`)**.
2. Configure your Nextcloud account under **System Settings -> Online Accounts** (GNOME Online Accounts).

### Linux Mint Runtime Dependencies
The included `applet/install.sh` automatically checks and installs required APT packages:
- Python 3 (`python3-gi`)
- `gir1.2-gtk-3.0` (GTK 3)
- `gir1.2-goa-1.0` + `gnome-online-accounts` (GNOME Online Accounts)
- `gir1.2-soup-3.0` (Libsoup 3.0)
- `gettext` (DE/EN translation compiler)
- `gir1.2-webkit2-4.1` (optional — enables the live Rendered WebView description editor; falls back cleanly to standard GTK3 editing if unavailable)

---

## Features

### Native Linux Mint & Nextcloud Deck Integration
- **GNOME Online Accounts (`Goa 1.0`)**: Discovers configured Nextcloud accounts and retrieves credentials securely from the system keyring without storing plaintext passwords.
- **Async Sync & Offline Cache**: Uses `GLib`/`GIO` + `Libsoup 3.0` with `If-Modified-Since` caching and local **SQLite WAL** persistence.
- **Mint-Y Live Theme & Bilingual UI**: Dynamically adapts to Mint-Y Light/Dark window-frame and accent colors, with full German and English `gettext` translations.
- **Modular Plugin Engine**: Includes built-in plugins for WIP limits, Markdown preview, and due-date notifications, plus a documented plugin API ([`applet/docs/PLUGIN_API.md`](./applet/docs/PLUGIN_API.md)).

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
├── .github/workflows/
│   └── release-applet.yml            # CI validation + automated GitHub Release .tar.gz builder
├── applet/                           # Ready-to-install Linux Mint Cinnamon/GTK3/Python applet
│   ├── install.sh                    # Automated Linux Mint >= 22.3 installer
│   ├── pyproject.toml                # Python package metadata
│   ├── cinnamon-applet/              # Cinnamon panel applet (deck-kanban@mint)
│   ├── deck_kanban/                  # Python core (Goa, Libsoup 3, SQLite WAL, GTK3/GTK4 UI, plugins)
│   ├── locale/                       # DE & EN GNU gettext translation catalogs
│   └── docs/PLUGIN_API.md            # Plugin architecture documentation
├── scripts/
│   └── build-applet.ts               # Syncs ./applet/ and builds release .tar.gz + SHA256SUMS.txt
├── src/                              # Interactive React/Vite Web Workbench & source templates
│   ├── App.tsx
│   ├── version.ts
│   ├── components/
│   ├── data/appletSources/
│   ├── i18n/
│   ├── types/
│   └── utils/
├── index.html
├── package.json
├── tsconfig.json
└── vite.config.ts
```

---

## Development & Publishing Releases

### Web Workbench & Applet Packaging Scripts
Requires **Node.js 20+** and **npm**:

```bash
npm install
npm run dev              # Start web workbench on http://localhost:3000
npm run lint             # TypeScript check (tsc --noEmit)
npm run build            # Build web workbench into dist/
npm run sync:applet      # Regenerate ./applet/ from src/data/appletSources
npm run verify:applet    # Verify ./applet/ matches src/data/appletSources
npm run package:applet   # Build dist-applet/mint-deck-kanban-applet-v0.8.7.tar.gz + SHA256SUMS.txt
```

### Publishing a GitHub Release
The workflow in `.github/workflows/release-applet.yml` validates Python syntax, `install.sh`, TypeScript, and builds the `.tar.gz` archive on every push. To publish an official GitHub Release with downloadable `.tar.gz` and `SHA256SUMS.txt` assets:
- Push a version tag matching `v*`:
  ```bash
  git tag v0.8.7
  git push origin v0.8.7
  ```
- **Or** trigger **Actions -> Build & Release Linux Mint Applet -> Run workflow** directly on GitHub with `publish_release` enabled.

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
