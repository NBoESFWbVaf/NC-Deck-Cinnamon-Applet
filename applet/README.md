# Nextcloud Deck Kanban Applet for Linux Mint >= 22.3

A native, high-performance Kanban board applet for **Linux Mint >= 22.3 (Cinnamon)** written in **Python 3** with **GTK3** (primary) and an optional **GTK4** compatibility adapter.

## Key Capabilities

- **Zero-Credential-Storage Authentication**: Discovers Nextcloud accounts directly from **GNOME Online Accounts** (`gir1.2-goa-1.0`) and reads app tokens via `org.gnome.OnlineAccounts.PasswordBased`.
- **Non-Blocking GLib/GIO Networking**: Uses `Gio.AsyncResult` and **Libsoup 3.0** (`gir1.2-soup-3.0`) with HTTP/2, `OCS-APIRequest: true`, and `If-Modified-Since` delta sync.
- **Native Mint-Y Light/Dark Adaptation**: Subscribes to `org.cinnamon.desktop.interface` (`gtk-theme`) and the XDG Desktop Portal `color-scheme` property with zero polling.
- **Bilingual UI (German & English)**: Full GNU `gettext` localization (`de` / `en`).
- **Modular Plugin System**: Drop-in Python plugins in `~/.local/share/deck-kanban/plugins/` with fault-isolated lifecycle hooks.

## Installation on Linux Mint >= 22.3

```bash
tar -xzf mint-deck-kanban-applet.tar.gz
cd mint-deck-kanban-applet
chmod +x install.sh
./install.sh
```

After installation, add **Nextcloud Deck Kanban** from *System Settings -> Applets* and configure your Nextcloud instance in *System Settings -> Online Accounts*.

## Performance Architecture

1. **Single-Instance D-Bus Service**: Cinnamon's panel applet (`applet.js`) stays under ~2 MB overhead and wakes the Python/GTK3 window via `org.mint.DeckKanban`.
2. **SQLite WAL Local Cache**: Boards and stacks render immediately from disk while delta requests execute asynchronously in the background.
3. **Idle Power Scaling**: Closing the window hides it into background mode and relaxes the GLib sync timer from 90s to 300s.
