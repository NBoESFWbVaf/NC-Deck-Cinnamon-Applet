"""Optional GTK4 adapter window for forward compatibility alongside GTK3 primary UI."""

from __future__ import annotations

import logging
from typing import Any

import gi

gi.require_version("Gtk", "4.0")
from gi.repository import Gtk

from deck_kanban.core.i18n import Translator
from deck_kanban.core.sync_engine import SyncEngine
from deck_kanban.core.theme_monitor import SystemThemeMonitor
from deck_kanban.plugins.manager import PluginManager
from deck_kanban.ui.base import BaseMainWindow

LOG = logging.getLogger("deck_kanban.gtk4")


class DeckMainWindowGtk4(BaseMainWindow):
    """GTK4 main window implementation activated via ``--toolkit=gtk4``."""

    def __init__(
        self,
        app,
        sync_engine: SyncEngine,
        theme_monitor: SystemThemeMonitor,
        plugin_manager: PluginManager,
        translator: Translator,
    ) -> None:
        self._sync = sync_engine
        self._theme = theme_monitor
        self._plugins = plugin_manager
        self._tr = translator

        self._window = Gtk.Window(title="Deck Kanban")
        self._window.set_default_size(1120, 680)
        self._window.connect("close-request", self._on_close_request)

        header = Gtk.HeaderBar()
        sync_btn = Gtk.Button.new_from_icon_name("view-refresh-symbolic")
        sync_btn.connect("clicked", lambda *_: self._sync.sync_now())
        header.pack_end(sync_btn)
        self._window.set_titlebar(header)

        self._stacks_box = Gtk.Box(orientation=Gtk.Orientation.HORIZONTAL, spacing=12)
        scroller = Gtk.ScrolledWindow(child=self._stacks_box)
        self._window.set_child(scroller)

        self._theme.subscribe(self.apply_system_theme)
        self.apply_system_theme(self._theme.is_dark, self._theme.theme_name)
        self._sync.subscribe_ui(self._on_sync_event)

    def apply_system_theme(self, is_dark: bool, theme_name: str) -> None:
        settings = Gtk.Settings.get_default()
        if settings is not None:
            settings.set_property("gtk-application-prefer-dark-theme", is_dark)
        LOG.debug("Applied GTK4 system theme: %s (dark=%s)", theme_name, is_dark)

    def _on_sync_event(self, event_name: str, payload: Any) -> None:
        if event_name != "stacks-loaded":
            return
        while child := self._stacks_box.get_first_child():
            self._stacks_box.remove(child)
        for stack in payload["stacks"]:
            col = Gtk.Box(orientation=Gtk.Orientation.VERTICAL, spacing=6)
            col.append(Gtk.Label(label=str(stack.get("title", ""))))
            for card in stack.get("cards", []):
                col.append(Gtk.Label(label=str(card.get("title", ""))))
            self._stacks_box.append(col)

    def _on_close_request(self, *_args) -> bool:
        self.hide_window()
        return True

    def present_window(self, timestamp: int = 0) -> None:
        if timestamp:
            self._window.present_with_time(timestamp)
        else:
            self._window.present()

    def hide_window(self) -> None:
        self._window.set_visible(False)

    def is_visible_window(self) -> bool:
        return bool(self._window.get_visible())

    def is_active_window(self) -> bool:
        return bool(self._window.is_active())
