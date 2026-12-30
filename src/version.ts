/**
 * Centralized semantic versioning metadata for the Linux Mint Nextcloud Deck
 * Kanban Applet and its downloadable package archives.
 */

export const APP_VERSION = '0.8.7';
export const ARCHIVE_BASENAME = `mint-deck-kanban-applet-v${APP_VERSION}`;

export interface ChangelogEntry {
  version: string;
  date: string;
  summary: string;
  changes: string[];
}

export const CHANGELOG_ENTRIES: ChangelogEntry[] = [
  {
    version: '0.8.7',
    date: '2026-12-01',
    summary: 'Split WIP-limited columns at the WIP threshold into a color-highlighted "Zu klären" clarification section instead of coloring the entire column.',
    changes: [
      'Removed full-column amber highlighting when a WIP limit is exceeded so active cards within the WIP limit keep clean neutral column styling.',
      'Split every column with a WIP limit right at the WIP position into an upper active WIP zone and a lower, amber-highlighted "Zu klären" ("To Clarify") section.',
      'Enabled drag-and-drop and right-click context menu moves directly into and out of "Zu klären" with persistent local SQLite / browser state and automatic Nextcloud Deck card ordering.',
    ],
  },
  {
    version: '0.8.6',
    date: '2026-12-01',
    summary: 'Live cross-board search suggestion list triggered from 2 characters with progressive narrowing, keyboard navigation, and direct board/card jump.',
    changes: [
      'Fixed GTK3 search suggestion popover visibility (explicitly showing inner container and scroll children) and switched to non-focus-stealing suggestion buttons so typing stays uninterrupted.',
      'Triggered the live suggestion list starting at 2 characters and implemented multi-token precision filtering with relevance ranking so suggestions narrow immediately with every character or keyword typed.',
      'Added a live suggestion counter header, Up/Down/Enter/Escape keyboard navigation, and reliable single-click jump directly to the target board and expanded card (auto-opening parked columns and scrolling smoothly into view).',
    ],
  },
  {
    version: '0.8.5',
    date: '2026-12-01',
    summary: 'Dual-mode card description editor (Rendered WebView primary + raw Markdown Code) restricted strictly to Nextcloud Deck Markdown syntax.',
    changes: [
      'Replaced the edit/preview tabs with a dual-mode description editor defaulting to a live editable Rendered WebView (WebKit2GTK in the Linux Mint applet, rich contentEditable canvas in the web workbench) plus a synchronized raw Markdown Code tab.',
      'Enforced strict Nextcloud Deck Markdown syntax (CommonMark headings, **bold**, *italic*, ~~strikethrough~~, inline & fenced code, bullet/numbered lists, interactive - [ ] / - [x] checklists, blockquotes, safe links, and --- rules) with zero raw HTML leakage.',
      'Added hardened WebKit2GTK sandboxing (strict CSP, navigation blocking, safe DOM node rendering, URL scheme allowlisting, and Mint-Y light/dark styling) plus automatic gir1.2-webkit2-4.1 setup in install.sh and graceful fallback if WebKitGTK is absent.',
      'Upgraded the built-in Pango Markdown renderer so Nextcloud headings, italic, strikethrough, checklists, blockquotes, and links render cleanly on expanded cards.',
    ],
  },
  {
    version: '0.8.4',
    date: '2026-11-29',
    summary: 'Column-matched card border-radius, unified 1px borders on cards and board buttons, right-click card move context menu, and +3px vertical card padding.',
    changes: [
      'Matched Kanban card border-radius (and header top-corner radius) to the Kanban column border-radius.',
      'Standardized border widths to a crisp 1px on all cards (default, hover, and active/expanded) and on every board button in the left sidebar.',
      'Removed the Move-to-Board arrow icon from card headers and replaced it with a native right-click context menu on cards to move cards to another board or column (and edit cards).',
      'Increased top and bottom padding on cards by +3px across collapsed and expanded states.',
    ],
  },
  {
    version: '0.8.3',
    date: '2026-11-25',
    summary: 'Right-docked Kanban grouping column with max 400px empty width and header/counter removed.',
    changes: [
      'Docked the right-hand Kanban grouping column flush to the right window edge and stopped GTK3 hexpand propagation so its empty state never stretches beyond a maximum width of 400px.',
      'Removed the column header title and counter from the grouping column so parked columns align cleanly at the same top baseline as the main Kanban columns.',
    ],
  },
  {
    version: '0.8.2',
    date: '2026-11-25',
    summary: 'Removed start dates from Kanban cards and integrated Nextcloud Deck synchronized card tags displayed above the due date.',
    changes: [
      'Removed the start date display from Kanban cards so only assigned tags and the due date appear below the card title.',
      'Added full Nextcloud Deck label/tag synchronization via POST /boards/{boardId}/labels, PUT .../assignLabel, and PUT .../removeLabel so board tags and custom user-defined tags stay fully synchronized with Nextcloud Deck.',
      'Displayed one or more colored Nextcloud Deck tags directly above the due date on every card and added inline tag selection + custom tag creation inside the card editor.',
    ],
  },
  {
    version: '0.8.1',
    date: '2026-11-25',
    summary: 'Guaranteed vertical three-dots column menu icon, horizontal side-by-side columns in the right grouping panel (collapsed by default), and live Column-Gap & Row-Gap Drag-and-Drop indicators.',
    changes: [
      'Replaced the theme-dependent column menu icon with a theme-independent strictly vertical three-dots indicator so it never renders horizontally on Mint-Y.',
      'Changed the right-hand Kanban grouping column to render parked columns side-by-side horizontally (with full card lists and horizontal scrolling) instead of stacked vertically, and collapsed it by default on startup.',
      'Added live visible Drag-and-Drop Column-Gaps in both the main Kanban and the right grouping panel, plus live visible Row-Gaps when dragging cards between rows in a column or boards in the sidebar.',
    ],
  },
  {
    version: '0.8.0',
    date: '2026-11-25',
    summary: 'Column actions consolidated into a vertical-dots dropdown, centered HeaderBar search bar, sidebar footer sync status, simplified boards header, and collapsible right Kanban grouping column with Drag-and-Drop.',
    changes: [
      'Consolidated each column\'s Edit, Add Card, and Delete buttons into a single vertical three-dots dropdown menu.',
      'Removed the window HeaderBar board title and connection subtitle, placing the cross-board card search bar directly in the centered header slot.',
      'Moved the GNOME Online Accounts connection status directly below the app name and version at the bottom of the left "My Boards" sidebar.',
      'Removed the duplicate collapse button from the "My Boards" sidebar header so collapsing is controlled cleanly from the window bar.',
      'Added a collapsible right-hand Kanban grouping column where columns can be dragged and dropped to park them out of the main view, inspected or edited in place, and dragged back into any main board slot with SQLite WAL persistence.',
    ],
  },
  {
    version: '0.7.3',
    date: '2026-11-25',
    summary: 'Collapsible boards sidebar refinements, +150px wider cross-board card search with direct jump-to-card, full board-colored buttons with 5px side margins, and board color picker on creation.',
    changes: [
      'Improved the collapsible "My Boards" sidebar with an inline collapse button inside the sidebar header and guaranteed zero-width hiding across window show/hide cycles.',
      'Widened the card search bar by 150px and upgraded search to scan across all boards with live "Board - Stack - Match" results that jump directly to the target board and expand/scroll to the selected card.',
      'Removed the small colored board rectangles and styled each board button background directly in its Nextcloud board color with automatic high-contrast text/icons and exact 5px left and right margins.',
      'Added a board background color selector (Nextcloud Deck palette presets, custom color picker, and live button preview) when creating or editing a board.',
    ],
  },
  {
    version: '0.7.2',
    date: '2026-11-25',
    summary: 'Centered Kanban columns with 600px maximum width and visible inter-column drop gaps while dragging stacks.',
    changes: [
      'Capped individual Kanban column width at 600px and distributed columns symmetrically from the center of the Kanban viewport (a single column is max 600px wide and centered; narrow windows still share width evenly without horizontal scrollbars).',
      'Added a live visible drop gap between neighboring columns while dragging a stack so you can see the exact placement slot before releasing.',
    ],
  },
  {
    version: '0.7.1',
    date: '2026-11-25',
    summary: 'Reliable pure-GTK3 segment overlay, accent-colored active card borders without dotted focus rings, always-visible card start/due schedule, seamless column backgrounds, and modern 2026 date & time pickers.',
    changes: [
      'Replaced the Cairo DrawingArea segment overlay with a zero-dependency pure-GTK3 Gtk.Fixed widget layer and added Gtk.AccelGroup + hardware-keycode Ctrl+Alt+Shift+N matching so segment numbers toggle reliably on all keyboard layouts.',
      'Removed GTK3 dotted focus rings on cards and list rows and styled active/selected objects with the active Mint-Y button accent color (@theme_selected_bg_color).',
      'Kept Start and Due date/time always visible right below each card header so collapsing a card hides only its description text.',
      'Made Gtk.ScrolledWindow, viewport, and Gtk.ListBox inside Kanban columns fully transparent so column padding and card background layers share one unified color.',
      'Redesigned the Start/Due date & time editor in both GTK3 and web preview into a modern 2026 popover picker with quick presets (Today, Tomorrow, +1 Week), single-click calendar, quick time slots, and 15-minute steppers.',
    ],
  },
  {
    version: '0.7.0',
    date: '2026-11-25',
    summary: 'Sharp square card corners, card start/due date & time pickers, and internal segment numbering with Ctrl+Alt+Shift+N overlay.',
    changes: [
      'Removed border rounding from cards and card headers for crisp square corners in both GTK3 and web preview.',
      'Added Start Date/Time and Due Date/Time pickers (with native GTK3 calendar popover and 24h hour/minute spinbuttons) synced to Nextcloud Deck duedate and SQLite WAL startdate storage.',
      'Assigned internal sequential segment numbers to every UI segment (header, sidebar sections, boards, columns, and cards) with a toggleable Ctrl+Alt+Shift+N click-through overlay.',
    ],
  },
  {
    version: '0.6.1',
    date: '2026-11-25',
    summary: 'Fixed slow and stuck GTK3 card accordion expansion.',
    changes: [
      'Replaced Gtk.Revealer slide animations inside Gtk.ListBoxRow and the 240 ms click timer with instantaneous zero-lag visibility toggling so cards expand and collapse immediately.',
      'Fixed card clicks permanently locking up after drag-and-drop or double-click dialogs by resetting drag/press state on board rebuilds, drag-failed signals, and every new button press.',
      'Disabled default Gtk.ListBoxRow activation/selection interception and expanded the clickable header hit area.',
    ],
  },
  {
    version: '0.6.0',
    date: '2026-11-25',
    summary: 'Always-visible card action buttons, strict accordion card expansion, centered column titles with inline WIP counts, and dedicated move-to-board icon.',
    changes: [
      'Kept card action buttons (Move to Board and Edit) directly inside the always-visible card header so they remain accessible even when a card is collapsed.',
      'Converted card expansion into a strict accordion mechanism so opening any card automatically closes the previously expanded card.',
      'Centered column header titles and appended the card/WIP counter directly to the title (e.g., "In Progress (2/3)").',
      'Replaced the share-style "send-to-symbolic" icon with a dedicated move/jump icon ("go-jump-symbolic" in GTK3, FolderInput in web preview) for moving cards to another board.',
    ],
  },
  {
    version: '0.5.0',
    date: '2026-11-25',
    summary: 'Two-row column headers, live window-frame header styling, intra-column card sorting, cleaner board/column icons, and click-to-expand / double-click-to-edit cards.',
    changes: [
      'Placed column titles on their own dedicated full-width wrapped row above the column action bar so long stack names remain readable.',
      'Styled column headers (title and icons) and card title headers dynamically with the active Mint-Y window-frame (HeaderBar) background and foreground colors.',
      'Removed left/right arrow buttons from cards and replaced 3-dot grip icons on boards and column headers with semantic board/column icons.',
      'Added Drag-and-Drop intra-column card sorting with live before/after drop indicators synced to Nextcloud Deck.',
      'Implemented collapsed-by-default cards where a single click smoothly expands/collapses the full description and a double click opens the card editor directly.',
    ],
  },
  {
    version: '0.4.0',
    date: '2026-11-25',
    summary: 'Full-width equal columns, fixed GTK3 stack drag-and-drop, per-stack WIP limits, and draggable board ordering.',
    changes: [
      'Changed the Kanban layout to equal-width homogeneous columns sharing available window space with zero horizontal scrollbars.',
      'Fixed GTK3 drag-and-drop column reordering (explicit event masks, header drop targets, and Gdk.drag_status) and removed arrow buttons from column headers.',
      'Added configurable per-stack WIP limits (e.g., max 3 cards, 0 = unlimited) when creating or editing any stack, persisted locally in SQLite WAL.',
      'Enabled manual drag-and-drop sorting of boards inside the "My Boards" sidebar with persistent SQLite WAL ordering.',
    ],
  },
  {
    version: '0.3.0',
    date: '2026-11-25',
    summary: 'Stack drag-and-drop reordering, cross-board card moves, sidebar layout refinement, and Cinnamon foreground focus fix.',
    changes: [
      'Removed the redundant header "New Card" button and moved "+ Add Stack" to the bottom edge of the left "My Boards" sidebar.',
      'Replaced the duplicate inline description preview in the card editor with dedicated Description / Preview tabs.',
      'Added full drag-and-drop column reordering with sequential race-free Nextcloud Deck stack persistence.',
      'Enabled moving cards to other boards via drag-and-drop onto "My Boards" rows or via the "Move to Board" board/stack picker.',
      'Fixed Cinnamon panel clicks opening the GTK3 window behind active apps by forwarding the X11 click timestamp over D-Bus and enforcing foreground focus.',
    ],
  },
  {
    version: '0.2.0',
    date: '2026-11-25',
    summary: 'Collapsible "My Boards" sidebar, cross-stack Deck move fix, and semantic versioning.',
    changes: [
      'Replaced the GTK3 header board dropdown with a collapsible left sidebar titled "My Boards" ("Meine Boards" in German) using Gtk.Revealer.',
      'Fixed cross-stack card moves bouncing back on Nextcloud Deck (issue #6830) by targeting target_stack_id on /reorder with automatic fallback to PUT /cards/{cardId}.',
      'Introduced unified semantic versioning (0.2.0) across Python package, CLI --version flag, Cinnamon metadata.json, gettext catalogs, CHANGELOG.md, and .tar.gz archives.',
    ],
  },
  {
    version: '0.1.1',
    date: '2026-11-25',
    summary: 'Board switching fix, GTK3 text/plain drag-and-drop, and Boards/Stacks CRUD.',
    changes: [
      'Fixed board selection reset during periodic sync by guarding ComboBox rebuilds and separating stack fetches from board discovery.',
      'Switched GTK3 drag-and-drop payload handling to text/plain with empty-column drop targets and quick move left/right buttons.',
      'Added Boards & Stacks CRUD endpoints (POST/PUT/DELETE /boards, /undo_delete, /stacks) and automatic D-Bus service stop in install.sh.',
    ],
  },
  {
    version: '0.1.0',
    date: '2026-11-25',
    summary: 'Initial Linux Mint >= 22.3 GTK3/Python applet foundation.',
    changes: [
      'Implemented GNOME Online Accounts (Goa 1.0) discovery and password retrieval without plaintext credential storage.',
      'Built async GLib/GIO + Libsoup 3.0 Deck client with If-Modified-Since caching and SQLite WAL persistence.',
      'Added Mint-Y Light/Dark live theme monitor, DE/EN gettext localization, and modular plugin engine with 3 built-in plugins.',
    ],
  },
];
