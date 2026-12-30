import type { AppletSourceFile } from '../../types/applet';

/**
 * Cinnamon panel applet wrapper, GNU gettext translation catalogs, installer
 * script, and strictly English technical documentation.
 */
export const CINNAMON_AND_DOCS_FILES: AppletSourceFile[] = [
  {
    path: 'cinnamon-applet/deck-kanban@mint/metadata.json',
    language: 'json',
    category: 'cinnamon',
    description: 'Cinnamon applet manifest declaring compatibility with Linux Mint >= 22.3.',
    content: `{
  "uuid": "deck-kanban@mint",
  "name": "Nextcloud Deck Kanban",
  "description": "Lightweight GTK3/Python Kanban board synchronized with Nextcloud Deck via GNOME Online Accounts.",
  "version": "0.8.7",
  "cinnamon-version": ["6.2", "6.4", "6.6"],
  "max-instances": 1,
  "icon": "view-grid-symbolic"
}
`,
  },
  {
    path: 'cinnamon-applet/deck-kanban@mint/settings-schema.json',
    language: 'json',
    category: 'cinnamon',
    description: 'Cinnamon applet configuration schema for language, toolkit priority, and sync interval.',
    content: `{
  "language": {
    "type": "combobox",
    "default": "auto",
    "description": "Interface language",
    "options": {
      "System default": "auto",
      "Deutsch": "de",
      "English": "en"
    }
  },
  "toolkit": {
    "type": "combobox",
    "default": "gtk3",
    "description": "GTK toolkit version",
    "options": {
      "GTK3 (Recommended for Mint-Y)": "gtk3",
      "GTK4 (Experimental adapter)": "gtk4"
    }
  },
  "syncInterval": {
    "type": "spinbutton",
    "default": 120,
    "min": 30,
    "max": 900,
    "step": 30,
    "units": "seconds",
    "description": "Background synchronization interval"
  }
}
`,
  },
  {
    path: 'cinnamon-applet/deck-kanban@mint/applet.js',
    language: 'javascript',
    category: 'cinnamon',
    description: 'Ultra-lightweight Cinnamon GJS panel launcher communicating via D-Bus with Python/GTK3.',
    content: `/**
 * Lightweight Cinnamon panel applet for Linux Mint >= 22.3.
 *
 * Delegates all networking, GOA authentication, and Kanban UI rendering to the
 * single-instance Python/GTK3 D-Bus service (org.mint.DeckKanban) so Cinnamon
 * shell memory usage remains negligible.
 */

const Applet = imports.ui.applet;
const Gio = imports.gi.Gio;
const GLib = imports.gi.GLib;
const PopupMenu = imports.ui.popupMenu;
const Settings = imports.ui.settings;

const APP_BUS_NAME = "org.mint.DeckKanban";
const APP_OBJECT_PATH = "/org/mint/DeckKanban";

class DeckKanbanPanelApplet extends Applet.IconApplet {
    constructor(metadata, orientation, panelHeight, instanceId) {
        super(orientation, panelHeight, instanceId);

        this.settings = new Settings.AppletSettings(this, metadata.uuid, instanceId);
        this.settings.bind("language", "language");
        this.settings.bind("toolkit", "toolkit");

        this.set_applet_icon_symbolic_name("view-grid-symbolic");
        this.set_applet_tooltip("Nextcloud Deck Kanban");

        this._buildContextMenu();
    }

    _buildContextMenu() {
        const syncItem = new PopupMenu.PopupMenuItem("Sync Nextcloud Deck");
        syncItem.connect("activate", () => this._activateRemoteAction("sync-now"));
        this._applet_context_menu.addMenuItem(syncItem);

        const quitItem = new PopupMenu.PopupMenuItem("Stop Background Service");
        quitItem.connect("activate", () => this._activateRemoteAction("quit"));
        this._applet_context_menu.addMenuItem(quitItem);
    }

    on_applet_clicked() {
        // Forward Cinnamon's real X11 user-interaction timestamp to avoid Muffin FSP blocking focus.
        const timestamp =
            typeof global !== "undefined" && typeof global.get_current_time === "function"
                ? global.get_current_time()
                : 0;
        this._activateRemoteAction("toggle-window-at", GLib.Variant.new_uint32(timestamp));
    }

    _activateRemoteAction(actionName, paramVariant = null) {
        const params = paramVariant ? [paramVariant] : [];
        Gio.DBus.session.call(
            APP_BUS_NAME,
            APP_OBJECT_PATH,
            "org.gtk.Actions",
            "Activate",
            new GLib.Variant("(sava{sv})", [actionName, params, {}]),
            null,
            Gio.DBusCallFlags.NONE,
            1500,
            null,
            (connection, res) => {
                try {
                    connection.call_finish(res);
                } catch (_err) {
                    // Launch the Python/GTK3 backend on demand if not yet running.
                    const cmd = [
                        "deck-kanban",
                        \`--toolkit=\${this.toolkit || "gtk3"}\`,
                        \`--lang=\${this.language || "auto"}\`,
                    ];
                    GLib.spawn_async(null, cmd, null, GLib.SpawnFlags.SEARCH_PATH, null);
                }
            }
        );
    }
}

function main(metadata, orientation, panelHeight, instanceId) {
    return new DeckKanbanPanelApplet(metadata, orientation, panelHeight, instanceId);
}
`,
  },
  {
    path: 'locale/de/LC_MESSAGES/deck-kanban.po',
    language: 'po',
    category: 'i18n',
    description: 'German GNU gettext message catalog.',
    content: `# German translation for Deck Kanban.
# Copyright (C) 2026 Deck Kanban Contributors
msgid ""
msgstr ""
"Project-Id-Version: deck-kanban 0.8.7\\n"
"Language: de\\n"
"MIME-Version: 1.0\\n"
"Content-Type: text/plain; charset=UTF-8\\n"
"Content-Transfer-Encoding: 8bit\\n"

msgid "Filter cards..."
msgstr "Karten durchsuchen..."

msgid "Sync with Nextcloud Deck"
msgstr "Mit Nextcloud Deck synchronisieren"

msgid "New Card"
msgstr "Neue Karte"

msgid "Connected via GNOME Online Accounts"
msgstr "Verbunden über GNOME Online-Konten"

msgid "Synchronizing..."
msgstr "Synchronisiere..."

msgid "Offline Cache (SQLite WAL)"
msgstr "Offline-Cache (SQLite WAL)"

msgid "No Nextcloud account in Online Accounts"
msgstr "Kein Nextcloud-Konto in den Online-Konten"

msgid "Create Deck Card"
msgstr "Neue Deck-Karte erstellen"

msgid "Edit Deck Card"
msgstr "Deck-Karte bearbeiten"

msgid "Card title"
msgstr "Kartentitel"

msgid "Cancel"
msgstr "Abbrechen"

msgid "Save"
msgstr "Speichern"

msgid "New Board"
msgstr "Neues Board"

msgid "Board title"
msgstr "Board-Name"

msgid "Delete Stack"
msgstr "Spalte löschen"

msgid "Edit Board"
msgstr "Board bearbeiten"

msgid "Delete Board"
msgstr "Board löschen"

msgid "Archived"
msgstr "Archiviert"

msgid "Undo"
msgstr "Rückgängig"

msgid "Board deleted"
msgstr "Board gelöscht"

msgid "Add Stack"
msgstr "Spalte hinzufügen"

msgid "Stack title"
msgstr "Spaltenname"

msgid "Rename Stack"
msgstr "Spalte umbenennen"

msgid "Move Stack Left"
msgstr "Spalte nach links"

msgid "Move Stack Right"
msgstr "Spalte nach rechts"

msgid "Move Left"
msgstr "Nach links verschieben"

msgid "Move Right"
msgstr "Nach rechts verschieben"

msgid "My Boards"
msgstr "Meine Boards"

msgid "Toggle Boards Sidebar"
msgstr "Meine Boards ein-/ausklappen"

msgid "Description"
msgstr "Beschreibung"

msgid "Preview"
msgstr "Vorschau"

msgid "Rendered (WebView)"
msgstr "Gerendert (Webview)"

msgid "Markdown Code"
msgstr "Markdown-Code"

msgid "Strictly Nextcloud Deck Markdown syntax (no raw HTML)"
msgstr "Ausschließlich Nextcloud-Deck-Markdown-Syntax (kein Roh-HTML)"

msgid "Link label"
msgstr "Linktext"

msgid "Insert Link"
msgstr "Link einfügen"

msgid "Install gir1.2-webkit2-4.1 for live WebView editing (showing Pango preview)."
msgstr "Installieren Sie gir1.2-webkit2-4.1 für die Live-Webview-Eingabe (zeige Pango-Vorschau)."

msgid "Move to Board"
msgstr "In anderes Board verschieben"

msgid "Target Board"
msgstr "Ziel-Board"

msgid "Target Stack"
msgstr "Ziel-Spalte"

msgid "Move"
msgstr "Verschieben"

msgid "Loading stacks..."
msgstr "Spalten werden geladen..."

msgid "Target board has no stacks"
msgstr "Ziel-Board enthält keine Spalten"

msgid "Drag to reorder stack"
msgstr "Ziehen zum Verschieben der Spalte"

msgid "Edit Stack"
msgstr "Spalte bearbeiten"

msgid "WIP Limit (0 = unlimited)"
msgstr "WIP-Limit (0 = unbegrenzt)"

msgid "Drag to reorder boards"
msgstr "Ziehen zum Sortieren der Boards"

msgid "No description"
msgstr "Keine Beschreibung vorhanden"

msgid "Click to expand, double-click to edit"
msgstr "Einzelklick: Aufklappen · Doppelklick: Bearbeiten"

msgid "Click to expand, double-click to edit, right-click for menu"
msgstr "Einzelklick: Aufklappen · Doppelklick: Bearbeiten · Rechtsklick: Menü"

msgid "Move to Column"
msgstr "In Spalte verschieben"

msgid "Choose Board & Column..."
msgstr "Board & Spalte wählen..."

msgid "Start Date"
msgstr "Startdatum"

msgid "Due Date"
msgstr "Fälligkeitsdatum"

msgid "Start"
msgstr "Start"

msgid "Due"
msgstr "Fällig"

msgid "Pick Date"
msgstr "Datum auswählen"

msgid "Segment Overlay (Ctrl+Alt+Shift+N)"
msgstr "Segment-Overlay (Strg+Alt+Shift+N)"

msgid "segments"
msgstr "Segmente"

msgid "Pick date & time..."
msgstr "Datum & Zeit wählen..."

msgid "Today"
msgstr "Heute"

msgid "Tomorrow"
msgstr "Morgen"

msgid "+1 Week"
msgstr "+1 Woche"

msgid "Time"
msgstr "Uhrzeit"

msgid "Clear"
msgstr "Löschen"

msgid "Done"
msgstr "Übernehmen"

msgid "Search cards across all boards..."
msgstr "Karten in allen Boards suchen..."

msgid "No matching cards found"
msgstr "Keine passenden Karten gefunden"

msgid "%d suggestion"
msgstr "%d Vorschlag"

msgid "%d suggestions"
msgstr "%d Vorschläge"

msgid "To Clarify"
msgstr "Zu klären"

msgid "Drop cards needing clarification here"
msgstr "Karten mit Klärungsbedarf hierher ziehen"

msgid "Move to 'To Clarify'"
msgstr "In „Zu klären“ verschieben"

msgid "Move back to active WIP"
msgstr "Zurück in aktiven WIP-Bereich"

msgid "Collapse Boards Sidebar"
msgstr "Meine Boards einklappen"

msgid "Expand Boards Sidebar"
msgstr "Meine Boards ausklappen"

msgid "Board Color"
msgstr "Board-Farbe (Schaltflächenhintergrund)"

msgid "Custom Color"
msgstr "Eigene Farbe"

msgid "Column Actions"
msgstr "Spaltenaktionen"

msgid "Column Group"
msgstr "Gruppierung"

msgid "Collapse Column Group"
msgstr "Gruppierungsspalte einklappen"

msgid "Expand Column Group"
msgstr "Gruppierungsspalte ausklappen"

msgid "Park in Column Group"
msgstr "In Gruppierung parken"

msgid "Restore to Board"
msgstr "Zurück ins Kanban"

msgid "Drag a column here to park it"
msgstr "Spalten per Drag & Drop hierher ziehen"

msgid "Drag a parked column here to restore it"
msgstr "Geparkte Spalte hierher ziehen, um sie anzuzeigen"

msgid "Tags (Nextcloud Deck)"
msgstr "Tags (Nextcloud Deck)"

msgid "Create custom tag..."
msgstr "Eigenes Tag eingeben..."

msgid "Add Tag"
msgstr "Tag erstellen"

msgid "Tag Color"
msgstr "Tag-Farbe"

msgid "No tags defined on this board yet"
msgstr "Noch keine Tags in diesem Board definiert"
`,
  },
  {
    path: 'locale/en/LC_MESSAGES/deck-kanban.po',
    language: 'po',
    category: 'i18n',
    description: 'English GNU gettext message catalog.',
    content: `# English translation for Deck Kanban.
# Copyright (C) 2026 Deck Kanban Contributors
msgid ""
msgstr ""
"Project-Id-Version: deck-kanban 0.8.7\\n"
"Language: en\\n"
"MIME-Version: 1.0\\n"
"Content-Type: text/plain; charset=UTF-8\\n"
"Content-Transfer-Encoding: 8bit\\n"

msgid "Filter cards..."
msgstr "Filter cards..."

msgid "Sync with Nextcloud Deck"
msgstr "Sync with Nextcloud Deck"

msgid "New Card"
msgstr "New Card"

msgid "Connected via GNOME Online Accounts"
msgstr "Connected via GNOME Online Accounts"

msgid "Synchronizing..."
msgstr "Synchronizing..."

msgid "Offline Cache (SQLite WAL)"
msgstr "Offline Cache (SQLite WAL)"

msgid "No Nextcloud account in Online Accounts"
msgstr "No Nextcloud account in Online Accounts"

msgid "Create Deck Card"
msgstr "Create Deck Card"

msgid "Edit Deck Card"
msgstr "Edit Deck Card"

msgid "Card title"
msgstr "Card title"

msgid "Cancel"
msgstr "Cancel"

msgid "Save"
msgstr "Save"

msgid "New Board"
msgstr "New Board"

msgid "Board title"
msgstr "Board title"

msgid "Delete Stack"
msgstr "Delete Stack"

msgid "Edit Board"
msgstr "Edit Board"

msgid "Delete Board"
msgstr "Delete Board"

msgid "Archived"
msgstr "Archived"

msgid "Undo"
msgstr "Undo"

msgid "Board deleted"
msgstr "Board deleted"

msgid "Add Stack"
msgstr "Add Stack"

msgid "Stack title"
msgstr "Stack title"

msgid "Rename Stack"
msgstr "Rename Stack"

msgid "Move Stack Left"
msgstr "Move Stack Left"

msgid "Move Stack Right"
msgstr "Move Stack Right"

msgid "Move Left"
msgstr "Move Left"

msgid "Move Right"
msgstr "Move Right"

msgid "My Boards"
msgstr "My Boards"

msgid "Toggle Boards Sidebar"
msgstr "Toggle Boards Sidebar"

msgid "Description"
msgstr "Description"

msgid "Preview"
msgstr "Preview"

msgid "Rendered (WebView)"
msgstr "Rendered (WebView)"

msgid "Markdown Code"
msgstr "Markdown Code"

msgid "Strictly Nextcloud Deck Markdown syntax (no raw HTML)"
msgstr "Strictly Nextcloud Deck Markdown syntax (no raw HTML)"

msgid "Link label"
msgstr "Link label"

msgid "Insert Link"
msgstr "Insert Link"

msgid "Install gir1.2-webkit2-4.1 for live WebView editing (showing Pango preview)."
msgstr "Install gir1.2-webkit2-4.1 for live WebView editing (showing Pango preview)."

msgid "Move to Board"
msgstr "Move to Board"

msgid "Target Board"
msgstr "Target Board"

msgid "Target Stack"
msgstr "Target Stack"

msgid "Move"
msgstr "Move"

msgid "Loading stacks..."
msgstr "Loading stacks..."

msgid "Target board has no stacks"
msgstr "Target board has no stacks"

msgid "Drag to reorder stack"
msgstr "Drag to reorder stack"

msgid "Edit Stack"
msgstr "Edit Stack"

msgid "WIP Limit (0 = unlimited)"
msgstr "WIP Limit (0 = unlimited)"

msgid "Drag to reorder boards"
msgstr "Drag to reorder boards"

msgid "No description"
msgstr "No description"

msgid "Click to expand, double-click to edit"
msgstr "Click to expand, double-click to edit"

msgid "Click to expand, double-click to edit, right-click for menu"
msgstr "Click to expand, double-click to edit, right-click for menu"

msgid "Move to Column"
msgstr "Move to Column"

msgid "Choose Board & Column..."
msgstr "Choose Board & Column..."

msgid "Start Date"
msgstr "Start Date"

msgid "Due Date"
msgstr "Due Date"

msgid "Start"
msgstr "Start"

msgid "Due"
msgstr "Due"

msgid "Pick Date"
msgstr "Pick Date"

msgid "Segment Overlay (Ctrl+Alt+Shift+N)"
msgstr "Segment Overlay (Ctrl+Alt+Shift+N)"

msgid "segments"
msgstr "segments"

msgid "Pick date & time..."
msgstr "Pick date & time..."

msgid "Today"
msgstr "Today"

msgid "Tomorrow"
msgstr "Tomorrow"

msgid "+1 Week"
msgstr "+1 Week"

msgid "Time"
msgstr "Time"

msgid "Clear"
msgstr "Clear"

msgid "Done"
msgstr "Done"

msgid "Search cards across all boards..."
msgstr "Search cards across all boards..."

msgid "No matching cards found"
msgstr "No matching cards found"

msgid "%d suggestion"
msgstr "%d suggestion"

msgid "%d suggestions"
msgstr "%d suggestions"

msgid "To Clarify"
msgstr "To Clarify"

msgid "Drop cards needing clarification here"
msgstr "Drop cards needing clarification here"

msgid "Move to 'To Clarify'"
msgstr "Move to 'To Clarify'"

msgid "Move back to active WIP"
msgstr "Move back to active WIP"

msgid "Collapse Boards Sidebar"
msgstr "Collapse Boards Sidebar"

msgid "Expand Boards Sidebar"
msgstr "Expand Boards Sidebar"

msgid "Board Color"
msgstr "Board Color (Button Background)"

msgid "Custom Color"
msgstr "Custom Color"

msgid "Column Actions"
msgstr "Column Actions"

msgid "Column Group"
msgstr "Column Group"

msgid "Collapse Column Group"
msgstr "Collapse Column Group"

msgid "Expand Column Group"
msgstr "Expand Column Group"

msgid "Park in Column Group"
msgstr "Park in Column Group"

msgid "Restore to Board"
msgstr "Restore to Board"

msgid "Drag a column here to park it"
msgstr "Drag a column here to park it"

msgid "Drag a parked column here to restore it"
msgstr "Drag a parked column here to restore it"

msgid "Tags (Nextcloud Deck)"
msgstr "Tags (Nextcloud Deck)"

msgid "Create custom tag..."
msgstr "Create custom tag..."

msgid "Add Tag"
msgstr "Add Tag"

msgid "Tag Color"
msgstr "Tag Color"

msgid "No tags defined on this board yet"
msgstr "No tags defined on this board yet"
`,
  },
  {
    path: 'pyproject.toml',
    language: 'toml',
    category: 'packaging',
    description: 'Python packaging metadata with zero external PyPI runtime dependencies.',
    content: `[build-system]
requires = ["setuptools>=68.0"]
build-backend = "setuptools.build_meta"

[project]
name = "mint-deck-kanban"
version = "0.8.7"
description = "GTK3/Python Nextcloud Deck Kanban applet for Linux Mint >= 22.3"
readme = "README.md"
requires-python = ">=3.12"
dependencies = []

[project.scripts]
deck-kanban = "deck_kanban.main:main"

[tool.setuptools.packages.find]
include = ["deck_kanban*"]
`,
  },
  {
    path: 'install.sh',
    language: 'bash',
    category: 'packaging',
    description: 'Automated installer for Linux Mint >= 22.3 compiling locales and registering the Cinnamon applet.',
    executable: true,
    content: `#!/usr/bin/env bash
# Installer for Nextcloud Deck Kanban Applet on Linux Mint >= 22.3
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "\${BASH_SOURCE[0]}")" && pwd)"
APPLET_UUID="deck-kanban@mint"
APPLET_DEST="\${HOME}/.local/share/cinnamon/applets/\${APPLET_UUID}"
LOCALE_DEST="\${HOME}/.local/share/locale"
DBUS_DEST="\${HOME}/.local/share/dbus-1/services"

echo "Installing Nextcloud Deck Kanban Applet v0.8.7..."
echo "[1/4] Checking Linux Mint system GI/GTK3/GOA/WebKit2 packages..."
MISSING=()
for pkg in python3-gi gir1.2-gtk-3.0 gir1.2-goa-1.0 gir1.2-soup-3.0 gnome-online-accounts gettext; do
    if ! dpkg -s "\${pkg}" >/dev/null 2>&1; then
        MISSING+=("\${pkg}")
    fi
done

if ! dpkg -s gir1.2-webkit2-4.1 >/dev/null 2>&1; then
    if apt-cache show gir1.2-webkit2-4.1 >/dev/null 2>&1; then
        MISSING+=("gir1.2-webkit2-4.1")
    fi
fi

if [ "\${#MISSING[@]}" -gt 0 ]; then
    echo "Installing missing APT dependencies: \${MISSING[*]}"
    sudo apt-get update
    sudo apt-get install -y "\${MISSING[@]}"
fi

echo "[2/4] Compiling DE/EN GNU gettext catalogs..."
for lang in de en; do
    mkdir -p "\${LOCALE_DEST}/\${lang}/LC_MESSAGES"
    msgfmt "\${ROOT_DIR}/locale/\${lang}/LC_MESSAGES/deck-kanban.po" \\
        -o "\${LOCALE_DEST}/\${lang}/LC_MESSAGES/deck-kanban.mo"
done

echo "[3/4] Installing Python package into user prefix..."
python3 -m pip install --user --no-build-isolation --no-deps --break-system-packages "\${ROOT_DIR}"

echo "[4/4] Installing Cinnamon panel applet & D-Bus activation service..."
mkdir -p "\${APPLET_DEST}" "\${DBUS_DEST}"
cp -r "\${ROOT_DIR}/cinnamon-applet/\${APPLET_UUID}/." "\${APPLET_DEST}/"

cat > "\${DBUS_DEST}/org.mint.DeckKanban.service" <<EOF
[D-BUS Service]
Name=org.mint.DeckKanban
Exec=\${HOME}/.local/bin/deck-kanban --background
EOF

# Stop any previously running background instance and reload the Cinnamon panel applet.
gdbus call --session --dest org.mint.DeckKanban \\
    --object-path /org/mint/DeckKanban \\
    --method org.gtk.Actions.Activate "quit" "[]" "{}" >/dev/null 2>&1 || true
gdbus call --session --dest org.Cinnamon \\
    --object-path /org/Cinnamon \\
    --method org.Cinnamon.ReloadXlet "\${APPLET_UUID}" "APPLET" >/dev/null 2>&1 || true

echo "Installation complete. Right-click the Cinnamon panel -> Applets -> enable 'Nextcloud Deck Kanban'."
`,
  },
  {
    path: 'README.md',
    language: 'markdown',
    category: 'packaging',
    description: 'English technical overview, prerequisites, installation, and performance guide.',
    content: `# Nextcloud Deck Kanban Applet for Linux Mint >= 22.3

A native, high-performance Kanban board applet for **Linux Mint >= 22.3 (Cinnamon)** written in **Python 3** with **GTK3** (primary) and an optional **GTK4** compatibility adapter.

## Key Capabilities

- **Zero-Credential-Storage Authentication**: Discovers Nextcloud accounts directly from **GNOME Online Accounts** (\`gir1.2-goa-1.0\`) and reads app tokens via \`org.gnome.OnlineAccounts.PasswordBased\`.
- **Non-Blocking GLib/GIO Networking**: Uses \`Gio.AsyncResult\` and **Libsoup 3.0** (\`gir1.2-soup-3.0\`) with HTTP/2, \`OCS-APIRequest: true\`, and \`If-Modified-Since\` delta sync.
- **Native Mint-Y Light/Dark Adaptation**: Subscribes to \`org.cinnamon.desktop.interface\` (\`gtk-theme\`) and the XDG Desktop Portal \`color-scheme\` property with zero polling.
- **Bilingual UI (German & English)**: Full GNU \`gettext\` localization (\`de\` / \`en\`).
- **Modular Plugin System**: Drop-in Python plugins in \`~/.local/share/deck-kanban/plugins/\` with fault-isolated lifecycle hooks.

## Installation on Linux Mint >= 22.3

\`\`\`bash
tar -xzf mint-deck-kanban-applet.tar.gz
cd mint-deck-kanban-applet
chmod +x install.sh
./install.sh
\`\`\`

After installation, add **Nextcloud Deck Kanban** from *System Settings -> Applets* and configure your Nextcloud instance in *System Settings -> Online Accounts*.

## Performance Architecture

1. **Single-Instance D-Bus Service**: Cinnamon's panel applet (\`applet.js\`) stays under ~2 MB overhead and wakes the Python/GTK3 window via \`org.mint.DeckKanban\`.
2. **SQLite WAL Local Cache**: Boards and stacks render immediately from disk while delta requests execute asynchronously in the background.
3. **Idle Power Scaling**: Closing the window hides it into background mode and relaxes the GLib sync timer from 90s to 300s.
`,
  },
  {
    path: 'docs/PLUGIN_API.md',
    language: 'markdown',
    category: 'packaging',
    description: 'English developer reference for creating custom Deck Kanban Python plugins.',
    content: `# Deck Kanban Plugin Developer Guide

Deck Kanban automatically loads Python modules from:

\`\`\`
~/.local/share/deck-kanban/plugins/*.py
\`\`\`

## Plugin Contract

Each plugin module must expose a \`create_plugin(app)\` factory returning a subclass of \`deck_kanban.plugins.base.DeckPlugin\`.

### Supported Lifecycle Hooks

| Hook | Arguments | Purpose |
| :--- | :--- | :--- |
| \`on_load\` | \`()\` | Allocate resources when plugin activates |
| \`on_unload\` | \`()\` | Release timers or signals on deactivate |
| \`on_toolbar_build\` | \`header\` | Append custom widgets to \`Gtk.HeaderBar\` |
| \`on_stack_render\` | \`stack, card_count, header_widget\` | Annotate Kanban column headers (e.g. WIP limits) |
| \`on_card_render\` | \`card, container\` | Render custom labels or metadata inside card rows |
| \`on_card_detail_open\` | \`markdown\` | Transform raw Markdown into safe Pango markup |
| \`on_card_moved\` | \`board_id, card_id, source_stack_id, target_stack_id\` | React to card transitions across stacks |
| \`on_sync_complete\` | \`board_id, stacks\` | Inspect fresh Deck payloads (e.g. due-date alerts) |

## Minimal Example

\`\`\`python
from deck_kanban.plugins.base import DeckPlugin, PluginMetadata

class AuditLoggerPlugin(DeckPlugin):
    metadata = PluginMetadata(
        plugin_id="audit_logger",
        name="Card Transition Logger",
        version="1.0.0",
        author="Community",
        hooks=("on_card_moved",),
    )

    def on_card_moved(self, board_id, card_id, source_stack_id, target_stack_id):
        print(f"Card {card_id} moved {source_stack_id} -> {target_stack_id}")

def create_plugin(app):
    return AuditLoggerPlugin(app)
\`\`\`
`,
  },
  {
    path: 'CHANGELOG.md',
    language: 'markdown',
    category: 'packaging',
    description: 'Semantic versioning changelog tracking every release of Deck Kanban.',
    content: `# Changelog

All notable changes to **Nextcloud Deck Kanban Applet** are documented in this file.
This project adheres to [Semantic Versioning](https://semver.org/).

## [0.8.7] - 2026-12-01

### Changed
- Removed full-column amber highlighting when a column's WIP limit is exceeded so active cards within the WIP limit remain cleanly styled.
- Split every column with a WIP limit right at the WIP boundary into an upper active WIP zone and a lower, amber-highlighted **Zu klären** (**To Clarify**) section.

### Added
- Drag-and-drop and right-click context menu support for moving cards directly into and out of **Zu klären**, persisted locally in SQLite (\`card_clarify_flags\`) alongside Nextcloud Deck card ordering.

## [0.8.6] - 2026-12-01

### Fixed
- Fixed GTK3 search suggestion popover visibility by explicitly displaying the inner popover container and scrolled list before popup, and switched suggestion entries to non-focus-stealing buttons so typing remains uninterrupted.

### Added
- Live cross-board search suggestion list that opens as soon as **2 characters** are entered and progressively narrows as additional characters or keywords are typed, ranked by match precision with a live suggestion counter.
- Full keyboard navigation (\`ArrowDown\`, \`ArrowUp\`, \`Enter\`, \`Escape\`) plus reliable single-click navigation directly to the target board and expanded card.

## [0.8.5] - 2026-12-01

### Added
- **Dual-Mode Card Description Editor**: Primary **Rendered (WebView)** WYSIWYG editor powered by hardened WebKit2GTK (\`gir1.2-webkit2-4.1\`) with live Mint-Y light/dark styling, paired with a synchronized **Markdown Code** tab.
- **Strict Nextcloud Deck Markdown Syntax Engine**: Bidirectional DOM renderer and serializer supporting exclusively Nextcloud Deck Markdown (headings \`#\`–\`######\`, \`**bold**\`, \`*italic*\`, \`~~strikethrough~~\`, inline/fenced code, bullet/numbered lists, interactive \`- [ ]\` / \`- [x]\` checklists, blockquotes, safe \`http(s)/mailto\` links, and \`---\` rules) with zero raw HTML leakage.
- Hardened WebKit2GTK security controls (strict CSP blocking all network calls, navigation/new-window blocking, safe DOM node creation without \`innerHTML\`, plain-text paste sanitization, and URL scheme allowlisting) plus automatic WebKit2GTK installation in \`install.sh\`.

### Changed
- Upgraded \`MarkdownPangoPlugin\` so headings, italic, strikethrough, checklists (\`☐\`/\`☑\`), blockquotes, horizontal rules, and links render cleanly on expanded cards.

## [0.8.4] - 2026-11-29

### Changed
- Matched Kanban card \`border-radius\` (6px outer / 5px header) to Kanban columns and made inner card strips transparent so bottom rounded corners render cleanly in GTK3.
- Standardized borders to **1px** across all cards (default, hover, and active/expanded) and every board button in the left sidebar.
- Removed the Move-to-Board arrow button from card headers and replaced it with a native right-click context menu on cards (**Move to Board**, **Move to Column**, and **Edit Deck Card**).
- Increased top and bottom card padding by **+3px** across collapsed and expanded card states.

## [0.8.3] - 2026-11-25

### Changed
- Docked the right-hand Kanban grouping column flush to the right window edge and prevented GTK3 \`hexpand\` propagation so its empty state never stretches beyond a maximum width of **400px**.
- Removed the column title header and counter from the grouping column so parked columns align cleanly at the same top baseline as the main Kanban columns.

## [0.8.2] - 2026-11-25

### Changed
- Removed the start date display from Kanban cards so only assigned tags and the due date appear below the card title.

### Added
- Full **Nextcloud Deck Tag / Label System** synchronized directly with Nextcloud Deck via \`POST /boards/{boardId}/labels\`, \`PUT .../assignLabel\`, and \`PUT .../removeLabel\`.
- Colored Nextcloud Deck tags rendered directly above the due date on every card in the Kanban view (with automatic high-contrast foreground text and tag search support).
- Inline tag selection and custom tag creation (with Nextcloud Deck color palette and custom color picker) inside \`CardEditorDialogGtk3\`, automatically creating new tags on Nextcloud Deck and assigning them to cards.

## [0.8.1] - 2026-11-25

### Changed
- Rendered the column dropdown button icon as three strictly vertical dots (\`.deck-vdot\`) instead of relying on icon themes where \`view-more-symbolic\` renders horizontally.
- Changed the right-hand **Column Group** panel to arrange parked columns side-by-side horizontally (with horizontal scrolling and full Kanban columns) instead of vertically stacked, and collapsed the grouping panel by default on startup.

### Added
- Live visible Drag-and-Drop **Column-Gap** slots inside both the main Kanban area and the horizontal right **Column Group** panel.
- Live visible Drag-and-Drop **Row-Gap** slots between card rows when dragging cards inside or across columns, and between board rows when reordering boards in the left sidebar.

## [0.8.0] - 2026-11-25

### Added
- Collapsible right-hand **Column Group** sidebar integrated into the Kanban workspace: drag and drop columns you do not need immediately into the right sidebar to park them, expand parked columns to inspect or edit cards in place, drop cards directly onto parked columns, or drag parked columns back out into any main Kanban drop slot (persisted per board in SQLite WAL).
- Consolidated vertical three-dots (\`view-more-symbolic\`) column dropdown menu grouping **New Card**, **Edit Stack**, **Park in Column Group / Restore to Board**, and **Delete Stack**.

### Changed
- Removed the window \`Gtk.HeaderBar\` board title and sync subtitle and centered the cross-board card search bar directly in the HeaderBar title slot.
- Moved the GNOME Online Accounts sync status label directly below \`Deck Kanban v0.8.0\` at the bottom of the left **My Boards** sidebar.
- Removed the duplicate inline collapse button from the **My Boards** sidebar title row so collapsing is controlled cleanly via the window HeaderBar toggle.

## [0.7.3] - 2026-11-25

### Added
- Global cross-board card search across all boards (backed by SQLite WAL cache + background \`If-Modified-Since\` prefetch) displaying \`Board - Stack - Match\` results in a dropdown popover; clicking any result jumps directly to that board and expands/scrolls to the card.
- Board background color picker (Nextcloud Deck preset palette, custom \`Gtk.ColorButton\`, and live contrast button preview) when creating or editing a board.

### Changed
- Improved the collapsible **My Boards** sidebar with an inline collapse button inside the sidebar header and guaranteed zero-width hiding across window show/hide cycles.
- Widened the card search bar by \`150px\` for clearer search input visibility.
- Replaced the small colored board rectangles with full board-colored buttons using automatic contrast text/icons and exact \`5px\` left and right margins.

## [0.7.2] - 2026-11-25

### Changed
- Capped each Kanban column to a maximum width of \`600px\` and centered the column group horizontally from the middle of the Kanban viewport (a single column stays max \`600px\` wide and centered; smaller windows still share available space evenly without horizontal scrollbars).
- Added a live visible drop gap between neighboring columns while dragging a stack so the exact placement slot opens clearly before release.

## [0.7.1] - 2026-11-25

### Fixed
- Fixed **Ctrl+Alt+Shift+N** segment number overlay not appearing by replacing the Cairo \`Gtk.DrawingArea\` layer with a zero-dependency pure-GTK3 \`Gtk.Fixed\` widget overlay and binding both \`Gtk.AccelGroup\` and hardware-keycode \`key-press-event\` detection (working across German/English layouts and Left/Right Alt).
- Removed GTK3 dotted focus rings on clicked/active cards and list rows, replacing them with crisp solid borders using the active Mint-Y button accent color (\`@theme_selected_bg_color\`).
- Made \`Gtk.ScrolledWindow\`, \`Gtk.Viewport\`, and \`Gtk.ListBox\` inside Kanban columns fully transparent so column padding and the card list area share a single unified background color.

### Changed
- Kept card **Start** and **Due** dates & times always visible directly under the card title header; collapsing a card now hides only its description text.
- Redesigned the card **Start** and **Due** date/time inputs into a modern popover picker with one-click presets (\`Today\`, \`Tomorrow\`, \`+1 Week\`), single-click calendar selection, quick time chips, \`-15m\` / \`HH:MM\` / \`+15m\` controls, and one-click clear.

## [0.7.0] - 2026-11-25

### Added
- Card **Start Date / Time** and **Due Date / Time** pickers in the GTK3 card editor (native \`Gtk.Calendar\` popover + 24-hour spinbuttons), persisting \`duedate\` directly to Nextcloud Deck and \`startdate\` in SQLite WAL, with local-timezone schedule display on expanded cards.
- Internal sequential segment numbering for every UI segment (HeaderBar, sidebar header/list/footer, boards, columns, and cards) with a toggleable **Ctrl+Alt+Shift+N** click-through \`Gtk.Overlay\` showing dashed borders and live \`#N\` number badges.

### Changed
- Removed rounded corners from cards and card headers (\`border-radius: 0px\`) for crisp rectangular card styling.

## [0.6.1] - 2026-11-25

### Fixed
- Fixed slow and eventually unresponsive GTK3 card expansion by replacing \`Gtk.Revealer\` animations inside \`Gtk.ListBoxRow\` and the 240 ms click delay timer with instant zero-lag accordion visibility switching.
- Fixed card clicks locking up permanently after drag-and-drop or double-click edit dialogs by removing stale \`_suppress_next_release\` state and resetting drag/press tracking on every fresh button press, \`drag-failed\`, \`drag-end\`, and board re-render.
- Disabled \`Gtk.ListBoxRow\` built-in activation/selection interception so card header clicks route deterministically.

## [0.6.0] - 2026-11-25

### Changed
- Kept card action buttons (**Move to Board** and **Edit**) directly inside the always-visible card header so they remain accessible even when a card is collapsed.
- Switched card expansion to a strict accordion mechanism: clicking a card opens its description and automatically closes any previously opened card.
- Centered column header titles horizontally and appended the card/WIP count directly to the title (e.g., \`In Progress (2/3)\`).
- Replaced the share-style \`send-to-symbolic\` icon with \`go-jump-symbolic\` (with \`folder-move-symbolic\` / \`mail-forward-symbolic\` fallbacks) for moving cards to another board.

## [0.5.0] - 2026-11-25

### Added
- Intra-column card sorting via Drag-and-Drop with live before/after drop indicators synchronized to Nextcloud Deck.
- Collapsed-by-default cards with single-click expansion (revealing the full Markdown/Pango description) and double-click opening the card editor directly.
- Dynamic window-frame color mirroring from the live GTK3 \`HeaderBar\` onto both column headers (title + action icons) and card title headers.

### Changed
- Moved column titles onto their own full-width wrapped row above the column action bar so long stack names remain legible.
- Removed left/right arrow buttons from card rows.
- Replaced 3-dot grip icons on boards and column headers with semantic board (\`view-grid-symbolic\`) and column (\`view-column-symbolic\`) icons.

## [0.4.0] - 2026-11-25

### Added
- Per-stack Work-In-Progress (WIP) limits configurable when creating or editing any column (\`0\` = unlimited), persisted locally in SQLite WAL with visual warnings when exceeded.
- Manual Drag-and-Drop board reordering inside the left **My Boards** sidebar with persistent local ordering.

### Changed
- Columns now share all available horizontal window space evenly (\`Gtk.Box\` with \`homogeneous=True\`), removing horizontal scrollbars completely.
- Removed the left/right reorder arrow buttons from column headers in favor of native Drag-and-Drop.

### Fixed
- Fixed GTK3 column Drag-and-Drop by adding pointer event masks and \`set_above_child(True)\` to column drag handles, registering headers and handles as drop targets, and explicitly invoking \`Gdk.drag_status()\` during \`drag-motion\`.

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
- Collapsible left sidebar titled **My Boards** (**Meine Boards** in German) powered by \`Gtk.Revealer\` and \`Gtk.ListBox\`, replacing the header board dropdown.
- Unified semantic versioning (\`0.2.0\`) across Python package metadata, \`deck-kanban --version\`, Cinnamon \`metadata.json\`, gettext catalogs, and archive filenames.
- Non-blocking GTK3 warning \`InfoBar\` for surfacing Nextcloud Deck HTTP API errors directly in the window.

### Fixed
- Fixed cross-stack card moves jumping back on Nextcloud Deck instances affected by issue #6830 by validating server stack relocation and falling back from source-stack \`/reorder\` to target-stack \`/reorder\` and full card \`PUT /cards/{cardId}\`.

## [0.1.1] - 2026-11-25

### Added
- Boards & Stacks CRUD (\`POST/PUT/DELETE /boards\`, \`POST /boards/{id}/undo_delete\`, \`POST/PUT/DELETE /boards/{id}/stacks\`).
- Quick move left/right and edit action buttons on every GTK3 card row.
- Automatic D-Bus service shutdown inside \`install.sh\` on upgrades.

### Fixed
- Fixed board selection resetting to index 0 on periodic sync.
- Switched GTK3 drag-and-drop payload to \`text/plain\` with empty-column drop support.

## [0.1.0] - 2026-11-25

### Added
- Initial Linux Mint >= 22.3 Cinnamon panel applet and Python 3 / GTK3 + optional GTK4 desktop application.
- GNOME Online Accounts (\`Goa 1.0\`) credential discovery and GLib/GIO + Libsoup 3.0 async synchronization with SQLite WAL caching.
- Live Mint-Y Light/Dark theme monitor, DE/EN GNU gettext localization, and modular plugin engine.
`,
  },
];
