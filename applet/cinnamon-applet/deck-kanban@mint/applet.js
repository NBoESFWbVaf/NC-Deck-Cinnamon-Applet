/**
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
                        `--toolkit=${this.toolkit || "gtk3"}`,
                        `--lang=${this.language || "auto"}`,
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
