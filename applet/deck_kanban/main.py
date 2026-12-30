#!/usr/bin/env python3
"""Application entry point for the Linux Mint Nextcloud Deck Kanban applet.

Uses GTK3 as the primary toolkit (matching Linux Mint >= 22.3 Cinnamon Mint-Y themes),
with an optional GTK4 adapter selectable via ``--toolkit=gtk4``.
"""

from __future__ import annotations

import argparse
import logging
import os
import sys
from pathlib import Path

import gi

gi.require_version("GLib", "2.0")
gi.require_version("Gio", "2.0")
from gi.repository import Gio, GLib

from deck_kanban import APP_ID, APP_VERSION
from deck_kanban.core.cache import LocalCache
from deck_kanban.core.deck_api import DeckApiClient
from deck_kanban.core.goa_client import GoaNextcloudClient
from deck_kanban.core.i18n import setup_i18n
from deck_kanban.core.sync_engine import SyncEngine
from deck_kanban.core.theme_monitor import SystemThemeMonitor
from deck_kanban.plugins.manager import PluginManager

LOG = logging.getLogger("deck_kanban")


def parse_args(argv: list[str]) -> tuple[argparse.Namespace, list[str]]:
    """Parse CLI arguments while forwarding unknown options to GTK."""
    parser = argparse.ArgumentParser(
        prog="deck-kanban",
        description="Nextcloud Deck Kanban applet for Linux Mint >= 22.3",
    )
    parser.add_argument(
        "--toolkit",
        choices=("gtk3", "gtk4"),
        default=os.environ.get("DECK_KANBAN_TOOLKIT", "gtk3"),
        help="Preferred GTK major version (defaults to gtk3).",
    )
    parser.add_argument(
        "--lang",
        choices=("auto", "de", "en"),
        default="auto",
        help="Override interface language (auto, de, en).",
    )
    parser.add_argument(
        "--background",
        action="store_true",
        help="Start hidden as a low-memory D-Bus resident service.",
    )
    parser.add_argument(
        "--version",
        action="version",
        version=f"%(prog)s {APP_VERSION}",
        help="Print installed version and exit.",
    )
    parser.add_argument(
        "--debug",
        action="store_true",
        help="Enable verbose debug logging.",
    )
    return parser.parse_known_args(argv)


class DeckKanbanApplication(Gio.Application):
    """Single-instance Gio.Application exposing D-Bus actions to the Cinnamon panel."""

    def __init__(self, toolkit: str, lang: str, start_hidden: bool) -> None:
        super().__init__(
            application_id=APP_ID,
            flags=Gio.ApplicationFlags.HANDLES_COMMAND_LINE,
        )
        self.toolkit = toolkit
        self.start_hidden = start_hidden
        self.translator = setup_i18n(lang)

        data_dir = Path(GLib.get_user_data_dir()) / "deck-kanban"
        cache_dir = Path(GLib.get_user_cache_dir()) / "deck-kanban"
        data_dir.mkdir(parents=True, exist_ok=True)
        cache_dir.mkdir(parents=True, exist_ok=True)

        self.cache = LocalCache(cache_dir / "deck_cache.sqlite3")
        self.goa_client = GoaNextcloudClient()
        self.api_client = DeckApiClient()
        self.plugin_manager = PluginManager(
            user_plugin_dir=data_dir / "plugins",
            app=self,
        )
        self.sync_engine = SyncEngine(
            goa_client=self.goa_client,
            api_client=self.api_client,
            cache=self.cache,
            plugin_manager=self.plugin_manager,
        )
        self.theme_monitor = SystemThemeMonitor()
        self.window = None

        self._register_dbus_actions()

    def _register_dbus_actions(self) -> None:
        """Expose lightweight D-Bus actions consumed by the Cinnamon applet."""
        # Parameterless toggle-window preserves compatibility with older loaded applets.
        toggle_action = Gio.SimpleAction.new("toggle-window", None)
        toggle_action.connect("activate", lambda *_: self._toggle_window_with_timestamp(0))
        self.add_action(toggle_action)

        # Timestamped variant receives Cinnamon's X11 click time (uint32) to satisfy Muffin FSP.
        toggle_at_action = Gio.SimpleAction.new("toggle-window-at", GLib.VariantType.new("u"))
        toggle_at_action.connect(
            "activate",
            lambda _act, param: self._toggle_window_with_timestamp(
                int(param.get_uint32()) if param is not None else 0
            ),
        )
        self.add_action(toggle_at_action)

        present_action = Gio.SimpleAction.new("present-window", None)
        present_action.connect("activate", self._on_present_window)
        self.add_action(present_action)

        sync_action = Gio.SimpleAction.new("sync-now", None)
        sync_action.connect("activate", lambda *_: self.sync_engine.sync_now())
        self.add_action(sync_action)

        quit_action = Gio.SimpleAction.new("quit", None)
        quit_action.connect("activate", lambda *_: self.quit())
        self.add_action(quit_action)

    def do_startup(self) -> None:
        """Initialize GTK, theme watchers, GOA discovery, and plugins once."""
        Gio.Application.do_startup(self)
        self._init_gtk_runtime()
        self.plugin_manager.load_all()
        self.theme_monitor.start()
        self.goa_client.discover_async(self._on_goa_ready)
        # Keep the GApplication alive when the window is minimized to the panel.
        self.hold()

    def _init_gtk_runtime(self) -> None:
        """Load GTK3 by default, or GTK4 when explicitly requested."""
        if self.toolkit == "gtk4":
            gi.require_version("Gtk", "4.0")
            from gi.repository import Gtk

            Gtk.init()
            from deck_kanban.ui.gtk4.window import DeckMainWindowGtk4

            self._window_cls = DeckMainWindowGtk4
        else:
            gi.require_version("Gtk", "3.0")
            from gi.repository import Gtk

            Gtk.init(sys.argv)
            from deck_kanban.ui.gtk3.window import DeckMainWindowGtk3

            self._window_cls = DeckMainWindowGtk3

    def do_activate(self) -> None:
        """Present or construct the main Kanban window."""
        if self.window is None:
            self.window = self._window_cls(
                app=self,
                sync_engine=self.sync_engine,
                theme_monitor=self.theme_monitor,
                plugin_manager=self.plugin_manager,
                translator=self.translator,
            )
        if not self.start_hidden:
            self.window.present_window()
            self.sync_engine.set_active_foreground(True)
        self.start_hidden = False

    def do_command_line(self, command_line: Gio.ApplicationCommandLine) -> int:
        """Handle secondary invocations by activating the running instance."""
        self.activate()
        return 0

    def _on_goa_ready(self, account, error: str | None) -> None:
        """Kick off initial delta sync once GOA resolves a Nextcloud account."""
        if error:
            LOG.warning("GOA discovery warning: %s", error)
        if account is not None:
            LOG.info("Connected GOA account: %s (%s)", account.identity, account.base_url)
            self.sync_engine.start_periodic_sync(interval_seconds=120)
            self.sync_engine.sync_now()

    def _on_present_window(self, *_args) -> None:
        """Force-present the window in the foreground."""
        if self.window is None:
            self.activate()
            return
        self.window.present_window(timestamp=0)
        self.sync_engine.set_active_foreground(True)

    def _toggle_window_with_timestamp(self, timestamp: int = 0) -> None:
        """Toggle visibility or raise to foreground when clicked from the Cinnamon panel."""
        if self.window is None:
            self.start_hidden = False
            self.activate()
            if self.window is not None:
                self.window.present_window(timestamp=timestamp)
            return
        # Hide only when the window is already visible AND actively focused in the foreground.
        # If it is obscured behind other windows, raise it to the foreground instead.
        if self.window.is_visible_window() and self.window.is_active_window():
            self.window.hide_window()
            self.sync_engine.set_active_foreground(False)
        else:
            self.window.present_window(timestamp=timestamp)
            self.sync_engine.set_active_foreground(True)

    def do_shutdown(self) -> None:
        """Cleanly release GLib timers, GOA cancellables, plugins, and SQLite."""
        self.sync_engine.stop()
        self.goa_client.cancel()
        self.plugin_manager.unload_all()
        self.cache.close()
        Gio.Application.do_shutdown(self)


def main(argv: list[str] | None = None) -> int:
    """CLI entry point."""
    args, remaining = parse_args(sys.argv[1:] if argv is None else argv)
    logging.basicConfig(
        level=logging.DEBUG if args.debug else logging.INFO,
        format="%(asctime)s [%(levelname)s] %(name)s: %(message)s",
    )
    LOG.info("Starting Deck Kanban %s (toolkit=%s)", APP_VERSION, args.toolkit)
    app = DeckKanbanApplication(
        toolkit=args.toolkit,
        lang=args.lang,
        start_hidden=args.background,
    )
    return app.run([sys.argv[0], *remaining])


if __name__ == "__main__":
    raise SystemExit(main())
