# Changelog

All notable changes to **Nextcloud Deck Kanban Applet** are documented in this file.
This project adheres to [Semantic Versioning](https://semver.org/).

## [0.8.7] - 2026-12-01

### Changed
- Removed full-column amber highlighting when a column's WIP limit is exceeded so active cards within the WIP limit remain cleanly styled.
- Split every column with a WIP limit right at the WIP boundary into an upper active WIP zone and a lower, amber-highlighted **Zu klären** (**To Clarify**) section.

### Added
- Drag-and-drop and right-click context menu support for moving cards directly into and out of **Zu klären**, persisted locally in SQLite (`card_clarify_flags`) alongside Nextcloud Deck card ordering.

## [0.8.6] - 2026-12-01

### Fixed
- Fixed GTK3 search suggestion popover visibility by explicitly displaying the inner popover container and scrolled list before popup, and switched suggestion entries to non-focus-stealing buttons so typing remains uninterrupted.

### Added
- Live cross-board search suggestion list that opens as soon as **2 characters** are entered and progressively narrows as additional characters or keywords are typed, ranked by match precision with a live suggestion counter.
- Full keyboard navigation (`ArrowDown`, `ArrowUp`, `Enter`, `Escape`) plus reliable single-click navigation directly to the target board and expanded card.

## [0.8.5] - 2026-12-01

### Added
- **Dual-Mode Card Description Editor**: Primary **Rendered (WebView)** WYSIWYG editor powered by hardened WebKit2GTK (`gir1.2-webkit2-4.1`) with live Mint-Y light/dark styling, paired with a synchronized **Markdown Code** tab.
- **Strict Nextcloud Deck Markdown Syntax Engine**: Bidirectional DOM renderer and serializer supporting exclusively Nextcloud Deck Markdown (headings `#`–`######`, `**bold**`, `*italic*`, `~~strikethrough~~`, inline/fenced code, bullet/numbered lists, interactive `- [ ]` / `- [x]` checklists, blockquotes, safe `http(s)/mailto` links, and `---` rules) with zero raw HTML leakage.
- Hardened WebKit2GTK security controls (strict CSP blocking all network calls, navigation/new-window blocking, safe DOM node creation without `innerHTML`, plain-text paste sanitization, and URL scheme allowlisting) plus automatic WebKit2GTK installation in `install.sh`.

### Changed
- Upgraded `MarkdownPangoPlugin` so headings, italic, strikethrough, checklists (`☐`/`☑`), blockquotes, horizontal rules, and links render cleanly on expanded cards.

## [0.8.4] - 2026-11-29

### Changed
- Matched Kanban card `border-radius` (6px outer / 5px header) to Kanban columns and made inner card strips transparent so bottom rounded corners render cleanly in GTK3.
- Standardized borders to **1px** across all cards (default, hover, and active/expanded) and every board button in the left sidebar.
- Removed the Move-to-Board arrow button from card headers and replaced it with a native right-click context menu on cards (**Move to Board**, **Move to Column**, and **Edit Deck Card**).
- Increased top and bottom card padding by **+3px** across collapsed and expanded card states.

## [0.8.3] - 2026-11-25

### Changed
- Docked the right-hand Kanban grouping column flush to the right window edge and prevented GTK3 `hexpand` propagation so its empty state never stretches beyond a maximum width of **400px**.
- Removed the column title header and counter from the grouping column so parked columns align cleanly at the same top baseline as the main Kanban columns.

## [0.8.2] - 2026-11-25

### Changed
- Removed the start date display from Kanban cards so only assigned tags and the due date appear below the card title.

### Added
- Full **Nextcloud Deck Tag / Label System** synchronized directly with Nextcloud Deck via `POST /boards/{boardId}/labels`, `PUT .../assignLabel`, and `PUT .../removeLabel`.
- Colored Nextcloud Deck tags rendered directly above the due date on every card in the Kanban view (with automatic high-contrast foreground text and tag search support).
- Inline tag selection and custom tag creation (with Nextcloud Deck color palette and custom color picker) inside `CardEditorDialogGtk3`, automatically creating new tags on Nextcloud Deck and assigning them to cards.

## [0.8.1] - 2026-11-25

### Changed
- Rendered the column dropdown button icon as three strictly vertical dots (`.deck-vdot`) instead of relying on icon themes where `view-more-symbolic` renders horizontally.
- Changed the right-hand **Column Group** panel to arrange parked columns side-by-side horizontally (with horizontal scrolling and full Kanban columns) instead of vertically stacked, and collapsed the grouping panel by default on startup.

### Added
- Live visible Drag-and-Drop **Column-Gap** slots inside both the main Kanban area and the horizontal right **Column Group** panel.
- Live visible Drag-and-Drop **Row-Gap** slots between card rows when dragging cards inside or across columns, and between board rows when reordering boards in the left sidebar.

## [0.8.0] - 2026-11-25

### Added
- Collapsible right-hand **Column Group** sidebar integrated into the Kanban workspace: drag and drop columns you do not need immediately into the right sidebar to park them, expand parked columns to inspect or edit cards in place, drop cards directly onto parked columns, or drag parked columns back out into any main Kanban drop slot (persisted per board in SQLite WAL).
- Consolidated vertical three-dots (`view-more-symbolic`) column dropdown menu grouping **New Card**, **Edit Stack**, **Park in Column Group / Restore to Board**, and **Delete Stack**.

### Changed
- Removed the window `Gtk.HeaderBar` board title and sync subtitle and centered the cross-board card search bar directly in the HeaderBar title slot.
- Moved the GNOME Online Accounts sync status label directly below `Deck Kanban v0.8.0` at the bottom of the left **My Boards** sidebar.
- Removed the duplicate inline collapse button from the **My Boards** sidebar title row so collapsing is controlled cleanly via the window HeaderBar toggle.

## [0.7.3] - 2026-11-25

### Added
- Global cross-board card search across all boards (backed by SQLite WAL cache + background `If-Modified-Since` prefetch) displaying `Board - Stack - Match` results in a dropdown popover; clicking any result jumps directly to that board and expands/scrolls to the card.
- Board background color picker (Nextcloud Deck preset palette, custom `Gtk.ColorButton`, and live contrast button preview) when creating or editing a board.

### Changed
- Improved the collapsible **My Boards** sidebar with an inline collapse button inside the sidebar header and guaranteed zero-width hiding across window show/hide cycles.
- Widened the card search bar by `150px` for clearer search input visibility.
- Replaced the small colored board rectangles with full board-colored buttons using automatic contrast text/icons and exact `5px` left and right margins.

## [0.7.2] - 2026-11-25

### Changed
- Capped each Kanban column to a maximum width of `600px` and centered the column group horizontally from the middle of the Kanban viewport (a single column stays max `600px` wide and centered; smaller windows still share available space evenly without horizontal scrollbars).
- Added a live visible drop gap between neighboring columns while dragging a stack so the exact placement slot opens clearly before release.

## [0.7.1] - 2026-11-25

### Fixed
- Fixed **Ctrl+Alt+Shift+N** segment number overlay not appearing by replacing the Cairo `Gtk.DrawingArea` layer with a zero-dependency pure-GTK3 `Gtk.Fixed` widget overlay and binding both `Gtk.AccelGroup` and hardware-keycode `key-press-event` detection (working across German/English layouts and Left/Right Alt).
- Removed GTK3 dotted focus rings on clicked/active cards and list rows, replacing them with crisp solid borders using the active Mint-Y button accent color (`@theme_selected_bg_color`).
- Made `Gtk.ScrolledWindow`, `Gtk.Viewport`, and `Gtk.ListBox` inside Kanban columns fully transparent so column padding and the card list area share a single unified background color.

### Changed
- Kept card **Start** and **Due** dates & times always visible directly under the card title header; collapsing a card now hides only its description text.
- Redesigned the card **Start** and **Due** date/time inputs into a modern popover picker with one-click presets (`Today`, `Tomorrow`, `+1 Week`), single-click calendar selection, quick time chips, `-15m` / `HH:MM` / `+15m` controls, and one-click clear.

## [0.7.0] - 2026-11-25

### Added
- Card **Start Date / Time** and **Due Date / Time** pickers in the GTK3 card editor (native `Gtk.Calendar` popover + 24-hour spinbuttons), persisting `duedate` directly to Nextcloud Deck and `startdate` in SQLite WAL, with local-timezone schedule display on expanded cards.
- Internal sequential segment numbering for every UI segment (HeaderBar, sidebar header/list/footer, boards, columns, and cards) with a toggleable **Ctrl+Alt+Shift+N** click-through `Gtk.Overlay` showing dashed borders and live `#N` number badges.

### Changed
- Removed rounded corners from cards and card headers (`border-radius: 0px`) for crisp rectangular card styling.

## [0.6.1] - 2026-11-25

### Fixed
- Fixed slow and eventually unresponsive GTK3 card expansion by replacing `Gtk.Revealer` animations inside `Gtk.ListBoxRow` and the 240 ms click delay timer with instant zero-lag accordion visibility switching.
- Fixed card clicks locking up permanently after drag-and-drop or double-click edit dialogs by removing stale `_suppress_next_release` state and resetting drag/press tracking on every fresh button press, `drag-failed`, `drag-end`, and board re-render.
- Disabled `Gtk.ListBoxRow` built-in activation/selection interception so card header clicks route deterministically.

## [0.6.0] - 2026-11-25

### Changed
- Kept card action buttons (**Move to Board** and **Edit**) directly inside the always-visible card header so they remain accessible even when a card is collapsed.
- Switched card expansion to a strict accordion mechanism: clicking a card opens its description and automatically closes any previously opened card.
- Centered column header titles horizontally and appended the card/WIP count directly to the title (e.g., `In Progress (2/3)`).
- Replaced the share-style `send-to-symbolic` icon with `go-jump-symbolic` (with `folder-move-symbolic` / `mail-forward-symbolic` fallbacks) for moving cards to another board.

## [0.5.0] - 2026-11-25

### Added
- Intra-column card sorting via Drag-and-Drop with live before/after drop indicators synchronized to Nextcloud Deck.
- Collapsed-by-default cards with single-click expansion (revealing the full Markdown/Pango description) and double-click opening the card editor directly.
- Dynamic window-frame color mirroring from the live GTK3 `HeaderBar` onto both column headers (title + action icons) and card title headers.

### Changed
- Moved column titles onto their own full-width wrapped row above the column action bar so long stack names remain legible.
- Removed left/right arrow buttons from card rows.
- Replaced 3-dot grip icons on boards and column headers with semantic board (`view-grid-symbolic`) and column (`view-column-symbolic`) icons.

## [0.4.0] - 2026-11-25

### Added
- Per-stack Work-In-Progress (WIP) limits configurable when creating or editing any column (`0` = unlimited), persisted locally in SQLite WAL with visual warnings when exceeded.
- Manual Drag-and-Drop board reordering inside the left **My Boards** sidebar with persistent local ordering.

### Changed
- Columns now share all available horizontal window space evenly (`Gtk.Box` with `homogeneous=True`), removing horizontal scrollbars completely.
- Removed the left/right reorder arrow buttons from column headers in favor of native Drag-and-Drop.

### Fixed
- Fixed GTK3 column Drag-and-Drop by adding pointer event masks and `set_above_child(True)` to column drag handles, registering headers and handles as drop targets, and explicitly invoking `Gdk.drag_status()` during `drag-motion`.

## [0.3.0] - 2026-11-25

### Added
- Drag-and-drop column reordering via stack header handles with race-free sequential Nextcloud Deck stack persistence.
- Cross-board card migration via dragging cards onto **My Boards** sidebar entries or via the **Move to Board** target board/stack picker.

### Changed
- Removed the redundant header **New Card** button (cards continue to be added directly in each column).
- Relocated **+ Add Stack** to the bottom edge of the left **My Boards** sidebar.
- Replaced the duplicate inline preview below the card description editor with dedicated **Description** and **Preview** tabs.

### Fixed
- Fixed Cinnamon panel icon clicks failing to bring the GTK3 window to the foreground under Muffin focus-stealing prevention by passing Cinnamon's X11 user timestamp over D-Bus and enforcing foreground activation.

## [0.2.0] - 2026-11-25

### Added
- Collapsible left sidebar titled **My Boards** (**Meine Boards** in German) powered by `Gtk.Revealer` and `Gtk.ListBox`, replacing the header board dropdown.
- Unified semantic versioning (`0.2.0`) across Python package metadata, `deck-kanban --version`, Cinnamon `metadata.json`, gettext catalogs, and archive filenames.
- Non-blocking GTK3 warning `InfoBar` for surfacing Nextcloud Deck HTTP API errors directly in the window.

### Fixed
- Fixed cross-stack card moves jumping back on Nextcloud Deck instances affected by issue #6830 by validating server stack relocation and falling back from source-stack `/reorder` to target-stack `/reorder` and full card `PUT /cards/{cardId}`.

## [0.1.1] - 2026-11-25

### Added
- Boards & Stacks CRUD (`POST/PUT/DELETE /boards`, `POST /boards/{id}/undo_delete`, `POST/PUT/DELETE /boards/{id}/stacks`).
- Quick move left/right and edit action buttons on every GTK3 card row.
- Automatic D-Bus service shutdown inside `install.sh` on upgrades.

### Fixed
- Fixed board selection resetting to index 0 on periodic sync.
- Switched GTK3 drag-and-drop payload to `text/plain` with empty-column drop support.

## [0.1.0] - 2026-11-25

### Added
- Initial Linux Mint >= 22.3 Cinnamon panel applet and Python 3 / GTK3 + optional GTK4 desktop application.
- GNOME Online Accounts (`Goa 1.0`) credential discovery and GLib/GIO + Libsoup 3.0 async synchronization with SQLite WAL caching.
- Live Mint-Y Light/Dark theme monitor, DE/EN GNU gettext localization, and modular plugin engine.
