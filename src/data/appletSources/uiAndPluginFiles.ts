import type { AppletSourceFile } from '../../types/applet';

/**
 * GTK3 (primary) and GTK4 (compatibility adapter) UI modules plus the modular
 * plugin framework and built-in plugins. All comments and docstrings are in English.
 */
export const UI_AND_PLUGIN_SOURCE_FILES: AppletSourceFile[] = [
  {
    path: 'deck_kanban/ui/base.py',
    language: 'python',
    category: 'ui',
    description: 'Toolkit-agnostic window contract enabling GTK3 primary UI with GTK4 extensibility.',
    content: `"""Abstract window contract decoupling backend logic from GTK3/GTK4 widgets."""

from __future__ import annotations

from abc import ABC, abstractmethod


class BaseMainWindow(ABC):
    """Interface implemented by both the GTK3 primary UI and GTK4 adapter."""

    @abstractmethod
    def present_window(self, timestamp: int = 0) -> None:
        """Show and focus the main Kanban window in the foreground."""

    @abstractmethod
    def hide_window(self) -> None:
        """Hide the window without terminating the resident D-Bus service."""

    @abstractmethod
    def is_visible_window(self) -> bool:
        """Return True if the Kanban window is currently mapped and visible."""

    @abstractmethod
    def is_active_window(self) -> bool:
        """Return True if the Kanban window currently holds top-level focus."""

    @abstractmethod
    def apply_system_theme(self, is_dark: bool, theme_name: str) -> None:
        """Adapt GTK settings and CSS accents to the active Mint-Y mode."""
`,
  },
  {
    path: 'deck_kanban/ui/gtk3/window.py',
    language: 'python',
    category: 'ui',
    description: 'Primary GTK3 main window with collapsible "My Boards" sidebar and Mint-Y light/dark adaptation.',
    content: `"""Primary GTK3 main window for Linux Mint >= 22.3 (Cinnamon Mint-Y native)."""

from __future__ import annotations

import json
import logging
import re
import time
from typing import Any, Callable

import gi

gi.require_version("Gdk", "3.0")
gi.require_version("GLib", "2.0")
gi.require_version("Gtk", "3.0")
gi.require_version("Pango", "1.0")
from gi.repository import Gdk, GLib, Gtk, Pango

from deck_kanban import APP_VERSION
from deck_kanban.core.i18n import Translator
from deck_kanban.core.sync_engine import SyncEngine
from deck_kanban.core.theme_monitor import SystemThemeMonitor
from deck_kanban.plugins.manager import PluginManager
from deck_kanban.ui.base import BaseMainWindow
from deck_kanban.ui.gtk3.board_view import DRAG_TARGET_CARD, KanbanBoardViewGtk3

LOG = logging.getLogger("deck_kanban.gtk3")

BOARD_COLOR_PALETTE: tuple[str, ...] = (
    "#0082C9",
    "#35A854",
    "#2563EB",
    "#0D9488",
    "#D97706",
    "#DC2626",
    "#7C3AED",
    "#DB2777",
    "#0891B2",
    "#4B5563",
)


def normalize_board_hex(raw: str | None, fallback: str = "#35A854") -> str:
    """Normalize a Nextcloud Deck hex color string into canonical #RRGGBB uppercase format."""
    cleaned = str(raw or "").strip().lstrip("#")
    if len(cleaned) == 3 and all(ch in "0123456789abcdefABCDEF" for ch in cleaned):
        cleaned = "".join(ch * 2 for ch in cleaned)
    if len(cleaned) == 6 and all(ch in "0123456789abcdefABCDEF" for ch in cleaned):
        return f"#{cleaned.upper()}"
    return fallback


def contrast_fg_for_hex(hex_color: str) -> str:
    """Return dark or white text hex achieving strong contrast against the given background hex."""
    norm = normalize_board_hex(hex_color).lstrip("#")
    r = int(norm[0:2], 16) / 255.0
    g = int(norm[2:4], 16) / 255.0
    b = int(norm[4:6], 16) / 255.0

    def _linear(ch: float) -> float:
        return ch / 12.92 if ch <= 0.03928 else ((ch + 0.055) / 1.055) ** 2.4

    lum = 0.2126 * _linear(r) + 0.7152 * _linear(g) + 0.0722 * _linear(b)
    return "#111827" if lum > 0.40 else "#FFFFFF"


MINT_CSS = b"""
.deck-sidebar {
    background-color: @theme_base_color;
    border-right: 1px solid alpha(@borders, 0.85);
}
.deck-sidebar-title {
    font-weight: 700;
}
.deck-boards-list,
.deck-boards-list row,
.deck-boards-list row:focus,
.deck-boards-list row:hover,
.deck-boards-list row:selected,
.deck-boards-list row:selected:focus {
    background-color: transparent;
    background-image: none;
    border: none;
    padding: 0px;
    outline: none;
    outline-width: 0px;
    outline-style: none;
    box-shadow: none;
}
.deck-board-row {
    padding: 8px 10px;
    border-radius: 5px;
    border: 1px solid alpha(@borders, 0.9);
}
.deck-board-drop {
    border: 1px dashed @theme_selected_bg_color;
    border-radius: 5px;
}
.deck-board-dragging {
    opacity: 0.52;
}
.deck-board-drop-gap {
    border-radius: 5px;
    border: 2px dashed @theme_selected_bg_color;
    background-color: alpha(@theme_selected_bg_color, 0.14);
}
.deck-search-popover {
    padding: 6px;
}
.deck-search-count {
    font-size: 11px;
    font-weight: 600;
    opacity: 0.72;
    padding: 3px 10px 6px 10px;
    border-bottom: 1px solid alpha(@theme_fg_color, 0.12);
    margin-bottom: 4px;
}
.deck-search-results {
    background-color: transparent;
}
button.deck-search-result-btn {
    background-image: none;
    background-color: transparent;
    border: none;
    box-shadow: none;
    outline: none;
    border-radius: 4px;
    padding: 6px 10px;
    min-height: 0px;
}
button.deck-search-result-btn:hover {
    background-color: alpha(@theme_selected_bg_color, 0.16);
}
button.deck-search-result-btn.deck-search-result-active {
    background-color: alpha(@theme_selected_bg_color, 0.22);
}
.deck-search-empty {
    opacity: 0.68;
    font-style: italic;
    padding: 8px 10px;
}
.deck-color-swatch {
    min-width: 26px;
    min-height: 26px;
    padding: 0px;
    border-radius: 4px;
    border: 2px solid transparent;
    outline: none;
}
.deck-color-swatch-active {
    border: 2px solid @theme_fg_color;
}
.deck-board-preview {
    padding: 8px 10px;
    border-radius: 5px;
    font-weight: 600;
}
.deck-version-label {
    opacity: 0.68;
    font-size: 11px;
    font-weight: 600;
}
.deck-sync-status-label {
    opacity: 0.66;
    font-size: 10.5px;
}
.deck-column-menu-popover {
    padding: 4px;
}
.deck-column-menu-item {
    padding: 5px 10px;
    border-radius: 4px;
    outline: none;
}
.deck-column-menu-destructive {
    color: #dc2626;
}
.deck-vdots {
    padding: 2px 6px;
}
.deck-vdot {
    min-width: 3px;
    min-height: 3px;
    border-radius: 99px;
    background-color: @theme_fg_color;
}
.deck-group-sidebar {
    background-color: @theme_base_color;
    border-left: 1px solid alpha(@borders, 0.85);
}
.deck-group-drop {
    background-color: alpha(@theme_selected_bg_color, 0.12);
    border-left: 2px dashed @theme_selected_bg_color;
}
.deck-group-empty {
    padding: 20px 12px;
    margin: 8px;
    border-radius: 6px;
    border: 2px dashed alpha(@borders, 0.9);
    opacity: 0.72;
    font-size: 11.5px;
}
.deck-main-empty-drop {
    padding: 36px 24px;
    border-radius: 8px;
    border: 2px dashed alpha(@borders, 0.9);
    opacity: 0.75;
}
.deck-parked-stack {
    border-radius: 5px;
    border: 1px solid alpha(@borders, 0.82);
    background-color: alpha(@theme_fg_color, 0.04);
    margin-bottom: 6px;
}
.deck-parked-stack-header {
    background-color: shade(@theme_bg_color, 0.88);
    color: @theme_fg_color;
    border-radius: 4px 4px 0 0;
    padding: 6px 8px;
}
.deck-parked-stack-body {
    padding: 6px;
    border-top: 1px solid alpha(@borders, 0.65);
}
.deck-group-toggle-count {
    font-size: 11px;
    font-weight: 700;
}
.deck-column {
    border-radius: 6px;
    padding: 0px;
    background-color: alpha(@theme_fg_color, 0.04);
    border: 1px solid alpha(@borders, 0.72);
}
.deck-column-header {
    background-color: shade(@theme_bg_color, 0.88);
    color: @theme_fg_color;
    border-bottom: 1px solid alpha(@borders, 0.78);
    border-radius: 5px 5px 0 0;
    padding: 8px 10px 6px 10px;
}
.deck-column-title {
    font-weight: 700;
}
.deck-column-count {
    opacity: 0.78;
    font-size: 11px;
}
.deck-column-body {
    padding: 8px;
    background-color: transparent;
}
/* Keep ScrolledWindow, Viewport, ListBox, and rows transparent so column padding
   and the card layer share one unified column background color. */
.deck-column-scroll,
.deck-column-scroll viewport,
.deck-card-list,
.deck-card-list row,
.deck-card-list row:hover,
.deck-card-list row:active,
.deck-card-list row:selected,
.deck-card-list row:focus {
    background-color: transparent;
    background-image: none;
    border: none;
    padding: 0px;
    margin: 0px;
    outline: none;
    outline-width: 0px;
    outline-style: none;
    box-shadow: none;
}
.deck-column-drop {
    border-color: @theme_selected_bg_color;
    background-color: alpha(@theme_selected_bg_color, 0.10);
}
.deck-column-dragging {
    opacity: 0.52;
}
.deck-stack-drop-gap {
    border-radius: 6px;
    border: 2px dashed @theme_selected_bg_color;
    background-color: alpha(@theme_selected_bg_color, 0.14);
}
.deck-clarify-zone {
    margin-top: 6px;
    padding: 8px;
    border-radius: 6px;
    border: 1px dashed alpha(#d97706, 0.58);
    background-color: alpha(#d97706, 0.06);
}
.deck-clarify-zone-active {
    border: 1px solid alpha(#d97706, 0.78);
    background-color: alpha(#d97706, 0.13);
}
.deck-clarify-zone-drop {
    border: 1px solid #d97706;
    background-color: alpha(#d97706, 0.20);
}
.deck-clarify-header {
    padding-bottom: 5px;
    margin-bottom: 4px;
    border-bottom: 1px solid alpha(#d97706, 0.35);
}
.deck-clarify-title {
    font-weight: 700;
    font-size: 12px;
    color: #b45309;
}
.deck-clarify-count {
    font-size: 11px;
    font-weight: 700;
    padding: 1px 6px;
    border-radius: 4px;
    background-color: alpha(#d97706, 0.22);
    color: #92400e;
}
.deck-clarify-hint {
    font-size: 11px;
    font-style: italic;
    opacity: 0.75;
    padding: 6px 4px;
}
.deck-card-drop-gap-clarify {
    border-radius: 6px;
    border: 2px dashed #d97706;
    background-color: alpha(#d97706, 0.18);
}
.deck-card {
    border-radius: 6px;
    padding: 0px;
    margin-bottom: 6px;
    border: 1px solid alpha(@borders, 0.85);
    background-color: @theme_base_color;
    outline: none;
    outline-width: 0px;
    box-shadow: none;
}
.deck-card:hover {
    border: 1px solid @theme_selected_bg_color;
}
.deck-card-active {
    border: 1px solid @theme_selected_bg_color;
    outline: none;
    outline-width: 0px;
    box-shadow: none;
}
.deck-card-header {
    background-color: shade(@theme_bg_color, 0.88);
    color: @theme_fg_color;
    border-radius: 5px;
    padding: 6px 5px;
}
.deck-card-header-top {
    border-radius: 5px 5px 0 0;
}
.deck-card-header-expanded {
    border-radius: 5px 5px 0 0;
    border-bottom: 1px solid alpha(@borders, 0.65);
}
.deck-card-header button,
.deck-card-header button:focus {
    min-height: 22px;
    min-width: 22px;
    padding: 2px;
    outline: none;
    outline-width: 0px;
}
.deck-card-title {
    font-weight: 600;
}
.deck-card-tags-bar {
    padding: 6px 8px 6px 8px;
    background-color: transparent;
    border-top: 1px solid alpha(@borders, 0.45);
}
.deck-card-tags-flow,
.deck-card-tags-flow flowboxchild {
    padding: 0px;
    margin: 0px;
    background-color: transparent;
    border: none;
    outline: none;
}
.deck-card-tag {
    font-size: 10px;
    font-weight: 700;
    padding: 2px 6px;
    border-radius: 2px;
}
.deck-card-schedule-bar {
    padding: 7px 8px;
    background-color: transparent;
    border-top: 1px solid alpha(@borders, 0.45);
}
.deck-card-schedule-below-tags {
    padding: 2px 8px 8px 8px;
    background-color: transparent;
    border-top: none;
}
.deck-card-schedule {
    opacity: 0.84;
    font-size: 11px;
}
.deck-tag-toggle {
    padding: 3px 8px;
    font-size: 11px;
    font-weight: 600;
    border-radius: 3px;
    border: 1px solid alpha(@borders, 0.9);
    background-image: none;
    outline: none;
}
.deck-tag-swatch-btn {
    min-width: 20px;
    min-height: 20px;
    padding: 0px;
    border-radius: 3px;
    background-image: none;
    outline: none;
}
.deck-tag-swatch-btn-active {
    border: 2px solid @theme_fg_color;
}
.deck-card-body {
    padding: 11px 10px;
    background-color: transparent;
    border-top: 1px solid alpha(@borders, 0.45);
}
.deck-card-muted {
    opacity: 0.62;
    font-style: italic;
}
.deck-markdown-editor {
    font-family: monospace;
    font-size: 12px;
}
.deck-syntax-hint {
    opacity: 0.68;
    font-size: 10.5px;
}
.deck-webview-frame {
    border: 1px solid alpha(@borders, 0.9);
    border-radius: 4px;
}
.deck-card-dragging {
    opacity: 0.52;
}
.deck-card-drop-gap {
    border-radius: 6px;
    margin-bottom: 6px;
    border: 2px dashed @theme_selected_bg_color;
    background-color: alpha(@theme_selected_bg_color, 0.14);
}
.deck-wip-warning {
    color: #d97706;
    font-weight: 600;
}
/* Pure GTK3 segment numbering overlay (zero Cairo dependency). */
.deck-segment-outlined {
    outline: 2px dashed #d97706;
    outline-offset: -2px;
}
.deck-segment-badge,
.deck-segment-header-badge {
    background-color: #d97706;
    color: #ffffff;
    font-weight: 700;
    font-size: 11px;
    padding: 2px 6px;
    border-radius: 2px;
}
.deck-segment-hud {
    background-color: rgba(24, 26, 30, 0.94);
    color: #ffffff;
    border: 1px solid #d97706;
    border-radius: 4px;
    font-weight: 700;
    font-size: 12px;
    padding: 6px 14px;
}
/* Modern 2026 Date & Time picker styling inside CardEditorDialogGtk3. */
.deck-datetime-label {
    font-size: 11px;
    font-weight: 700;
    opacity: 0.72;
}
.deck-datetime-trigger {
    padding: 6px 10px;
    border-radius: 6px;
    border: 1px solid alpha(@borders, 0.9);
    background-color: @theme_base_color;
    outline: none;
}
.deck-datetime-trigger:hover {
    border-color: @theme_selected_bg_color;
}
.deck-datetime-trigger-muted {
    opacity: 0.65;
}
.deck-datetime-clear {
    padding: 4px 6px;
    border-radius: 6px;
    min-width: 26px;
    outline: none;
}
.deck-datetime-popover {
    padding: 12px;
}
.deck-datetime-preset {
    padding: 4px 8px;
    font-size: 11px;
    font-weight: 600;
    border-radius: 5px;
    outline: none;
}
.deck-datetime-time-chip {
    padding: 3px 6px;
    font-size: 11px;
    border-radius: 4px;
    outline: none;
}
.deck-datetime-time-chip-active {
    background-color: @theme_selected_bg_color;
    color: @theme_selected_fg_color;
    border-color: @theme_selected_bg_color;
}
.deck-datetime-time-entry {
    font-weight: 700;
    font-family: monospace;
    border-radius: 5px;
}
"""


class DeckMainWindowGtk3(BaseMainWindow):
    """High-performance GTK3 Kanban window with collapsible 'My Boards' sidebar."""

    def __init__(
        self,
        app,
        sync_engine: SyncEngine,
        theme_monitor: SystemThemeMonitor,
        plugin_manager: PluginManager,
        translator: Translator,
    ) -> None:
        self._app = app
        self._sync = sync_engine
        self._theme = theme_monitor
        self._plugins = plugin_manager
        self._tr = translator
        self._boards: list[dict[str, Any]] = []
        self._active_board_id: int | None = None
        self._last_deleted_board_id: int | None = None
        self._populating_boards: bool = False
        self._dragging_board: bool = False
        self._dragging_board_id: int | None = None
        self._dragging_board_box: Gtk.Box | None = None
        self._ordered_board_ids: list[int] = []
        self._board_gap_rows: list[Gtk.ListBoxRow] = []
        self._active_board_drop_slot: int | None = None
        self._board_gap_clear_timer_id: int | None = None
        self._segment_overlay_active: bool = False
        self._last_overlay_toggle_ts: float = 0.0
        self._last_overlay_size: tuple[int, int] = (0, 0)
        self._segment_refresh_source_id: int | None = None
        self._board_row_widgets: list[Gtk.Widget] = []
        self._board_row_boxes: dict[int, Gtk.Box] = {}
        self._outlined_segment_widgets: list[Gtk.Widget] = []
        self._pending_focus_card: tuple[int, int] | None = None
        self._search_results: list[dict[str, Any]] = []
        self._search_result_buttons: list[Gtk.Button] = []
        self._active_search_index: int = 0
        self._search_close_timer_id: int | None = None
        self._n_keycodes: set[int] = self._resolve_n_keycodes()

        self._window = Gtk.Window(type=Gtk.WindowType.TOPLEVEL)
        self._window.set_title(f"Deck Kanban v{APP_VERSION}")
        self._window.set_default_size(1200, 720)
        self._window.set_icon_name("view-grid-symbolic")
        # Hide instead of destroying on close for instant Cinnamon panel re-open.
        self._window.connect("delete-event", self._on_delete_event)
        self._window.connect("key-press-event", self._on_window_key_press)
        self._window.connect("size-allocate", self._on_window_size_allocate)

        # Register top-level GTK accelerator so Ctrl+Alt+Shift+N fires regardless of child focus.
        self._accel_group = Gtk.AccelGroup()
        self._window.add_accel_group(self._accel_group)
        for accel_str in ("<Control><Alt><Shift>n", "<Control><Alt><Shift>N"):
            keyval, mods = Gtk.accelerator_parse(accel_str)
            if keyval:
                self._accel_group.connect(
                    keyval,
                    mods,
                    Gtk.AccelFlags.VISIBLE,
                    self._on_segment_accel_activated,
                )

        self._install_css()
        self._build_ui()

        self._theme.subscribe(self.apply_system_theme)
        self.apply_system_theme(self._theme.is_dark, self._theme.theme_name)
        self._sync.subscribe_ui(self._on_sync_event)

    @staticmethod
    def _resolve_n_keycodes() -> set[int]:
        """Resolve physical hardware keycodes for the 'N' key on the active keyboard layout."""
        codes: set[int] = set()
        try:
            keymap = Gdk.Keymap.get_default()
            if keymap is not None:
                ok, entries = keymap.get_entries_for_keyval(Gdk.KEY_n)
                if ok and entries:
                    for entry in entries:
                        codes.add(int(entry.keycode))
        except Exception:
            pass
        return codes

    def _install_css(self) -> None:
        """Apply minimal theme-inheriting CSS and prepare dynamic window-frame/board color providers."""
        provider = Gtk.CssProvider()
        provider.load_from_data(MINT_CSS)
        self._frame_css_provider = Gtk.CssProvider()
        self._boards_css_provider = Gtk.CssProvider()
        screen = Gdk.Screen.get_default()
        if screen is not None:
            Gtk.StyleContext.add_provider_for_screen(
                screen,
                provider,
                Gtk.STYLE_PROVIDER_PRIORITY_APPLICATION,
            )
            Gtk.StyleContext.add_provider_for_screen(
                screen,
                self._frame_css_provider,
                Gtk.STYLE_PROVIDER_PRIORITY_APPLICATION + 1,
            )
            Gtk.StyleContext.add_provider_for_screen(
                screen,
                self._boards_css_provider,
                Gtk.STYLE_PROVIDER_PRIORITY_APPLICATION + 2,
            )

    @staticmethod
    def _pick_icon_name(*candidates: str) -> str:
        """Return the first symbolic icon name available in the active Mint/GTK icon theme."""
        theme = Gtk.IconTheme.get_default()
        if theme is not None:
            for name in candidates:
                if theme.has_icon(name):
                    return name
        return candidates[-1]

    def _sync_frame_color(self) -> bool:
        """Mirror the active GTK3 HeaderBar window-frame color onto column and card headers."""
        if not hasattr(self, "_header"):
            return GLib.SOURCE_REMOVE
        ctx = self._header.get_style_context()
        bg = ctx.get_background_color(Gtk.StateFlags.NORMAL)
        fg = ctx.get_color(Gtk.StateFlags.NORMAL)
        if bg.alpha > 0.05:
            bg_css = (
                f"rgba({int(bg.red * 255)}, {int(bg.green * 255)}, "
                f"{int(bg.blue * 255)}, {bg.alpha:.2f})"
            )
            fg_css = (
                f"rgba({int(fg.red * 255)}, {int(fg.green * 255)}, "
                f"{int(fg.blue * 255)}, {fg.alpha:.2f})"
            )
            css = f"""
            .deck-column-header, .deck-card-header {{
                background-color: {bg_css};
                color: {fg_css};
            }}
            .deck-column-header button, .deck-card-header button {{
                color: {fg_css};
            }}
            .deck-column-header .deck-vdot {{
                background-color: {fg_css};
            }}
            """.encode("utf-8")
            self._frame_css_provider.load_from_data(css)
        return GLib.SOURCE_REMOVE

    def _build_ui(self) -> None:
        header = Gtk.HeaderBar()
        header.set_show_close_button(True)
        header.connect("style-updated", lambda *_: GLib.idle_add(self._sync_frame_color))
        self._header = header
        self._header._deck_segment_id = 1  # type: ignore[attr-defined]
        self._window.set_titlebar(header)

        # Collapsible left Boards sidebar toggle button in HeaderBar.
        self._sidebar_toggle = Gtk.ToggleButton()
        self._sidebar_toggle.set_active(True)
        self._sidebar_toggle_icon = Gtk.Image.new_from_icon_name(
            self._pick_icon_name("pan-start-symbolic", "sidebar-show-symbolic", "view-list-symbolic"),
            Gtk.IconSize.BUTTON,
        )
        self._sidebar_toggle.set_image(self._sidebar_toggle_icon)
        self._sidebar_toggle.set_tooltip_text(self._tr._("Collapse Boards Sidebar"))
        self._sidebar_toggle.connect("toggled", self._on_sidebar_toggled)
        header.pack_start(self._sidebar_toggle)

        # Inline segment #1 badge shown inside HeaderBar only while Ctrl+Alt+Shift+N overlay is active.
        self._header_segment_badge = Gtk.Label(label="#1")
        self._header_segment_badge.get_style_context().add_class("deck-segment-header-badge")
        self._header_segment_badge.set_no_show_all(True)
        self._header_segment_badge.set_visible(False)
        header.pack_start(self._header_segment_badge)

        # Global cross-board card search bar centered directly in the HeaderBar title slot.
        self._search_entry = Gtk.SearchEntry()
        self._search_entry.set_size_request(360, -1)
        self._search_entry.set_width_chars(40)
        self._search_entry.set_placeholder_text(self._tr._("Search cards across all boards..."))
        self._search_entry.connect("changed", self._on_search_changed)
        self._search_entry.connect("key-press-event", self._on_search_key_press)
        self._search_entry.connect("activate", self._on_search_activate)
        self._search_entry.connect("stop-search", self._on_search_stop)
        self._search_entry.connect("focus-in-event", self._on_search_focus_in)
        self._search_entry.connect("focus-out-event", self._on_search_focus_out)
        header.set_custom_title(self._search_entry)

        # Non-modal cross-board suggestion list popover attached directly below the search bar.
        # Non-focusable inner widgets guarantee typing 2, 3, 4+ characters never loses entry focus.
        self._search_popover = Gtk.Popover.new(self._search_entry)
        self._search_popover.set_modal(False)
        self._search_popover.set_constrain_to(Gtk.PopoverConstraint.WINDOW)
        self._search_popover.set_position(Gtk.PositionType.BOTTOM)
        self._search_popover.set_size_request(520, -1)
        self._search_popover.get_style_context().add_class("deck-search-popover")

        self._search_popover_box = Gtk.Box(orientation=Gtk.Orientation.VERTICAL, spacing=0)
        self._search_popover_box.set_can_focus(False)

        self._search_count_label = Gtk.Label(label="")
        self._search_count_label.set_xalign(0.0)
        self._search_count_label.get_style_context().add_class("deck-search-count")
        self._search_popover_box.pack_start(self._search_count_label, False, False, 0)

        self._search_scroll = Gtk.ScrolledWindow()
        self._search_scroll.set_can_focus(False)
        self._search_scroll.set_policy(Gtk.PolicyType.NEVER, Gtk.PolicyType.AUTOMATIC)
        self._search_scroll.set_shadow_type(Gtk.ShadowType.NONE)
        self._search_scroll.set_propagate_natural_height(True)
        self._search_scroll.set_max_content_height(320)

        self._search_results_box = Gtk.Box(orientation=Gtk.Orientation.VERTICAL, spacing=2)
        self._search_results_box.set_can_focus(False)
        self._search_results_box.get_style_context().add_class("deck-search-results")
        self._search_scroll.add(self._search_results_box)
        self._search_popover_box.pack_start(self._search_scroll, True, True, 0)
        self._search_popover.add(self._search_popover_box)

        # Collapsible right Kanban Column Group toggle button (collapsed by default; auto-opens on stack drag-over).
        self._group_toggle = Gtk.ToggleButton()
        self._group_toggle.set_active(False)
        group_toggle_box = Gtk.Box(orientation=Gtk.Orientation.HORIZONTAL, spacing=4)
        self._group_toggle_count_label = Gtk.Label(label="")
        self._group_toggle_count_label.get_style_context().add_class("deck-group-toggle-count")
        self._group_toggle_count_label.set_no_show_all(True)
        self._group_toggle_count_label.set_visible(False)
        self._group_toggle_icon = Gtk.Image.new_from_icon_name(
            self._pick_icon_name("pan-start-symbolic", "view-column-symbolic", "view-list-symbolic"),
            Gtk.IconSize.BUTTON,
        )
        group_toggle_box.pack_start(self._group_toggle_count_label, False, False, 0)
        group_toggle_box.pack_start(self._group_toggle_icon, False, False, 0)
        self._group_toggle.add(group_toggle_box)
        self._group_toggle.set_tooltip_text(self._tr._("Expand Column Group"))
        self._syncing_group_toggle = False
        self._group_toggle.connect("toggled", self._on_group_sidebar_toggled)
        self._group_toggle.drag_dest_set(
            Gtk.DestDefaults.ALL,
            [DRAG_TARGET_CARD],
            Gdk.DragAction.MOVE,
        )
        self._group_toggle.connect("drag-motion", self._on_group_toggle_drag_motion)
        self._group_toggle.connect("drag-data-received", self._on_group_toggle_dropped)
        header.pack_end(self._group_toggle)

        sync_btn = Gtk.Button.new_from_icon_name("view-refresh-symbolic", Gtk.IconSize.BUTTON)
        sync_btn.set_tooltip_text(self._tr._("Sync with Nextcloud Deck"))
        sync_btn.connect("clicked", lambda *_: self._sync.sync_now(force_refresh=True))
        header.pack_end(sync_btn)

        # Allow plugins to attach lightweight toolbar actions.
        self._plugins.dispatch("on_toolbar_build", header=header)

        root_box = Gtk.Box(orientation=Gtk.Orientation.VERTICAL, spacing=0)

        # Undo-delete InfoBar shown after soft-deleting a Nextcloud Deck board.
        self._undo_bar = Gtk.InfoBar()
        self._undo_bar.set_message_type(Gtk.MessageType.INFO)
        self._undo_bar.set_show_close_button(True)
        self._undo_label = Gtk.Label(label="")
        self._undo_bar.get_content_area().pack_start(self._undo_label, False, False, 0)
        self._undo_bar.add_button(self._tr._("Undo"), Gtk.ResponseType.APPLY)
        self._undo_bar.connect("response", self._on_undo_bar_response)
        self._undo_bar.set_no_show_all(True)
        root_box.pack_start(self._undo_bar, False, False, 0)

        # Warning InfoBar for surfacing Nextcloud Deck API errors clearly.
        self._error_bar = Gtk.InfoBar()
        self._error_bar.set_message_type(Gtk.MessageType.WARNING)
        self._error_bar.set_show_close_button(True)
        self._error_label = Gtk.Label(label="")
        self._error_bar.get_content_area().pack_start(self._error_label, False, False, 0)
        self._error_bar.connect("response", lambda bar, _res: bar.set_visible(False))
        self._error_bar.set_no_show_all(True)
        root_box.pack_start(self._error_bar, False, False, 0)

        # Main horizontal workspace: collapsible "My Boards" sidebar + Kanban view.
        content_box = Gtk.Box(orientation=Gtk.Orientation.HORIZONTAL, spacing=0)

        self._sidebar_revealer = Gtk.Revealer()
        self._sidebar_revealer.set_transition_type(Gtk.RevealerTransitionType.SLIDE_RIGHT)
        self._sidebar_revealer.set_transition_duration(180)
        sidebar_widget = self._build_boards_sidebar()
        sidebar_widget.show_all()
        self._sidebar_revealer.add(sidebar_widget)
        self._sidebar_revealer.set_reveal_child(True)
        self._sidebar_revealer.set_visible(True)
        # Guard with no_show_all so present_window().show_all() preserves collapsed state.
        self._sidebar_revealer.set_no_show_all(True)
        self._sidebar_revealer.connect("notify::child-revealed", self._on_sidebar_revealed_changed)
        content_box.pack_start(self._sidebar_revealer, False, False, 0)

        self._board_view = KanbanBoardViewGtk3(
            parent_window=self._window,
            sync_engine=self._sync,
            plugin_manager=self._plugins,
            translator=self._tr,
            on_layout_changed=self._schedule_segment_overlay_refresh,
            on_group_state_changed=self._on_board_group_state_changed,
        )
        content_box.pack_start(self._board_view, True, True, 0)

        root_box.pack_start(content_box, True, True, 0)

        # Wrap content in Gtk.Overlay with a pure-GTK3 Gtk.Fixed layer so Ctrl+Alt+Shift+N
        # displays click-through segment number badges without any Cairo dependency.
        self._window_overlay = Gtk.Overlay()
        self._window_overlay.add(root_box)

        self._segment_layer = Gtk.Fixed()
        self._segment_layer.set_halign(Gtk.Align.FILL)
        self._segment_layer.set_valign(Gtk.Align.FILL)
        self._segment_layer.set_hexpand(True)
        self._segment_layer.set_vexpand(True)
        self._segment_layer.set_no_show_all(True)
        self._segment_layer.set_visible(False)
        self._window_overlay.add_overlay(self._segment_layer)
        self._window_overlay.set_overlay_pass_through(self._segment_layer, True)

        self._window.add(self._window_overlay)
        self._window.show_all()

    def _build_boards_sidebar(self) -> Gtk.Box:
        """Build the collapsible left sidebar titled 'My Boards' ('Meine Boards')."""
        sidebar = Gtk.Box(orientation=Gtk.Orientation.VERTICAL, spacing=8)
        sidebar.set_size_request(240, -1)
        sidebar.get_style_context().add_class("deck-sidebar")

        top_row = Gtk.Box(orientation=Gtk.Orientation.HORIZONTAL, spacing=4)
        top_row.set_margin_start(12)
        top_row.set_margin_end(8)
        top_row.set_margin_top(12)
        self._sidebar_header = top_row

        title_lbl = Gtk.Label(label=self._tr._("My Boards"))
        title_lbl.set_xalign(0.0)
        title_lbl.get_style_context().add_class("deck-sidebar-title")
        top_row.pack_start(title_lbl, True, True, 0)

        edit_board_btn = Gtk.Button.new_from_icon_name("emblem-system-symbolic", Gtk.IconSize.MENU)
        edit_board_btn.set_relief(Gtk.ReliefStyle.NONE)
        edit_board_btn.set_tooltip_text(self._tr._("Edit Board"))
        edit_board_btn.connect("clicked", self._on_edit_board_clicked)
        top_row.pack_end(edit_board_btn, False, False, 0)

        new_board_btn = Gtk.Button.new_from_icon_name("list-add-symbolic", Gtk.IconSize.MENU)
        new_board_btn.set_relief(Gtk.ReliefStyle.NONE)
        new_board_btn.set_tooltip_text(self._tr._("New Board"))
        new_board_btn.connect("clicked", self._on_new_board_clicked)
        top_row.pack_end(new_board_btn, False, False, 0)

        sidebar.pack_start(top_row, False, False, 0)
        sidebar.pack_start(Gtk.Separator(orientation=Gtk.Orientation.HORIZONTAL), False, False, 0)

        scroll = Gtk.ScrolledWindow()
        scroll.set_policy(Gtk.PolicyType.NEVER, Gtk.PolicyType.AUTOMATIC)
        scroll.set_shadow_type(Gtk.ShadowType.NONE)
        scroll.set_vexpand(True)
        self._boards_scroll = scroll

        self._boards_listbox = Gtk.ListBox()
        self._boards_listbox.get_style_context().add_class("deck-boards-list")
        self._boards_listbox.set_selection_mode(Gtk.SelectionMode.SINGLE)
        self._boards_listbox.set_margin_start(0)
        self._boards_listbox.set_margin_end(0)
        self._boards_listbox.connect("row-selected", self._on_board_row_selected)
        scroll.add(self._boards_listbox)
        sidebar.pack_start(scroll, True, True, 0)

        # Bottom action footer: "+ Add Stack", app name/version, and GOA connection status.
        bottom_box = Gtk.Box(orientation=Gtk.Orientation.VERTICAL, spacing=6)
        bottom_box.set_margin_start(10)
        bottom_box.set_margin_end(10)
        bottom_box.set_margin_bottom(10)
        bottom_box.pack_start(Gtk.Separator(orientation=Gtk.Orientation.HORIZONTAL), False, False, 0)
        self._sidebar_footer = bottom_box

        self._add_stack_btn = Gtk.Button.new_with_label(f"+ {self._tr._('Add Stack')}")
        self._add_stack_btn.get_style_context().add_class("suggested-action")
        self._add_stack_btn.connect("clicked", self._on_add_stack_clicked)
        bottom_box.pack_start(self._add_stack_btn, False, False, 0)

        meta_box = Gtk.Box(orientation=Gtk.Orientation.VERTICAL, spacing=2)
        version_lbl = Gtk.Label(label=f"Deck Kanban v{APP_VERSION}")
        version_lbl.set_xalign(0.0)
        version_lbl.get_style_context().add_class("deck-version-label")
        meta_box.pack_start(version_lbl, False, False, 0)

        self._sync_status_label = Gtk.Label(label=self._tr._("Connected via GNOME Online Accounts"))
        self._sync_status_label.set_xalign(0.0)
        self._sync_status_label.set_line_wrap(True)
        self._sync_status_label.set_line_wrap_mode(Pango.WrapMode.WORD_CHAR)
        self._sync_status_label.set_max_width_chars(28)
        self._sync_status_label.get_style_context().add_class("deck-sync-status-label")
        meta_box.pack_start(self._sync_status_label, False, False, 0)
        bottom_box.pack_start(meta_box, False, False, 0)

        sidebar.pack_end(bottom_box, False, False, 0)
        return sidebar

    def _on_sidebar_toggled(self, button: Gtk.ToggleButton) -> None:
        expanded = button.get_active()
        if expanded:
            self._sidebar_revealer.set_visible(True)
            self._sidebar_revealer.set_reveal_child(True)
            icon_name = self._pick_icon_name("pan-start-symbolic", "sidebar-show-symbolic", "view-list-symbolic")
            self._sidebar_toggle.set_tooltip_text(self._tr._("Collapse Boards Sidebar"))
        else:
            self._sidebar_revealer.set_reveal_child(False)
            icon_name = self._pick_icon_name("pan-end-symbolic", "sidebar-show-symbolic", "view-list-symbolic")
            self._sidebar_toggle.set_tooltip_text(self._tr._("Expand Boards Sidebar"))
        self._sidebar_toggle_icon.set_from_icon_name(icon_name, Gtk.IconSize.BUTTON)
        GLib.timeout_add(220, self._rebuild_segment_overlay_idle)

    def _on_sidebar_revealed_changed(self, revealer: Gtk.Revealer, _pspec) -> None:
        if not revealer.get_reveal_child() and not revealer.get_child_revealed():
            revealer.set_visible(False)

    def _on_group_sidebar_toggled(self, button: Gtk.ToggleButton) -> None:
        if self._syncing_group_toggle:
            return
        expanded = button.get_active()
        self._board_view.set_group_sidebar_open(expanded)
        self._update_group_toggle_appearance(expanded)
        GLib.timeout_add(220, self._rebuild_segment_overlay_idle)

    def _update_group_toggle_appearance(self, expanded: bool) -> None:
        if expanded:
            icon_name = self._pick_icon_name("pan-end-symbolic", "view-column-symbolic", "view-list-symbolic")
            self._group_toggle.set_tooltip_text(self._tr._("Collapse Column Group"))
        else:
            icon_name = self._pick_icon_name("pan-start-symbolic", "view-column-symbolic", "view-list-symbolic")
            self._group_toggle.set_tooltip_text(self._tr._("Expand Column Group"))
        self._group_toggle_icon.set_from_icon_name(icon_name, Gtk.IconSize.BUTTON)

    def _on_group_toggle_drag_motion(self, _widget, ctx: Gdk.DragContext, _x: int, _y: int, time: int) -> bool:
        if self._board_view.is_dragging_stack():
            if not self._group_toggle.get_active():
                self._group_toggle.set_active(True)
            Gdk.drag_status(ctx, Gdk.DragAction.MOVE, time)
            return True
        Gdk.drag_status(ctx, Gdk.DragAction.DEFAULT, time)
        return False

    def _on_group_toggle_dropped(
        self,
        _widget,
        _ctx,
        _x: int,
        _y: int,
        selection: Gtk.SelectionData,
        _info: int,
        _time: int,
    ) -> None:
        if self._active_board_id is None:
            return
        text = selection.get_text()
        if not text:
            return
        try:
            data = json.loads(text)
        except (ValueError, TypeError):
            return
        if data.get("type") != "stack":
            return
        try:
            source_stack_id = int(data["stack_id"])
        except (ValueError, KeyError, TypeError):
            return
        self._sync.park_stack_in_group(self._active_board_id, source_stack_id)

    def _on_board_group_state_changed(self, is_open: bool, parked_count: int) -> None:
        if parked_count > 0:
            self._group_toggle_count_label.set_text(str(parked_count))
            self._group_toggle_count_label.set_visible(True)
        else:
            self._group_toggle_count_label.set_visible(False)
        if self._group_toggle.get_active() != is_open:
            self._syncing_group_toggle = True
            try:
                self._group_toggle.set_active(is_open)
            finally:
                self._syncing_group_toggle = False
        self._update_group_toggle_appearance(is_open)

    def _on_segment_accel_activated(
        self,
        _accel_group: Gtk.AccelGroup,
        _acceleratable: Gtk.Widget,
        _keyval: int,
        _modifier: Gdk.ModifierType,
    ) -> bool:
        self._toggle_segment_overlay()
        return True

    def _on_window_key_press(self, _widget: Gtk.Widget, event: Gdk.EventKey) -> bool:
        """Fallback handler for Ctrl+Alt+Shift+N across German/English layouts & AltGr (Escape hides)."""
        state = event.state
        has_ctrl = bool(state & Gdk.ModifierType.CONTROL_MASK)
        has_shift = bool(state & Gdk.ModifierType.SHIFT_MASK)
        has_alt = bool(state & (Gdk.ModifierType.MOD1_MASK | Gdk.ModifierType.MOD5_MASK))
        is_n_key = (
            event.keyval in (Gdk.KEY_n, Gdk.KEY_N)
            or int(event.hardware_keycode) in self._n_keycodes
        )
        if has_ctrl and has_shift and has_alt and is_n_key:
            self._toggle_segment_overlay()
            return True
        if self._segment_overlay_active and event.keyval == Gdk.KEY_Escape:
            self._toggle_segment_overlay(False)
            return True
        return False

    def _toggle_segment_overlay(self, force_state: bool | None = None) -> None:
        now = time.monotonic()
        if force_state is None and (now - self._last_overlay_toggle_ts) < 0.08:
            return
        self._last_overlay_toggle_ts = now

        next_state = (not self._segment_overlay_active) if force_state is None else force_state
        self._segment_overlay_active = next_state
        self._header_segment_badge.set_visible(next_state)

        if next_state:
            self._header.get_style_context().add_class("deck-segment-outlined")
            self._segment_layer.set_visible(True)
            self._schedule_segment_overlay_refresh()
        else:
            self._clear_segment_overlay_widgets()
            self._header.get_style_context().remove_class("deck-segment-outlined")
            self._segment_layer.set_visible(False)

    def _clear_segment_overlay_widgets(self) -> None:
        for widget in self._outlined_segment_widgets:
            try:
                widget.get_style_context().remove_class("deck-segment-outlined")
            except Exception:
                pass
        self._outlined_segment_widgets.clear()
        for child in self._segment_layer.get_children():
            self._segment_layer.remove(child)
            child.destroy()

    def _on_window_size_allocate(self, _widget: Gtk.Widget, allocation: Gdk.Rectangle) -> None:
        size = (int(allocation.width), int(allocation.height))
        if size != self._last_overlay_size:
            self._last_overlay_size = size
            self._schedule_segment_overlay_refresh()

    def _schedule_segment_overlay_refresh(self) -> None:
        if not self._segment_overlay_active:
            return
        if self._segment_refresh_source_id is None:
            self._segment_refresh_source_id = GLib.idle_add(self._rebuild_segment_overlay_idle)

    def _rebuild_segment_overlay_idle(self) -> bool:
        self._segment_refresh_source_id = None
        if self._segment_overlay_active:
            self._rebuild_segment_overlay()
        return GLib.SOURCE_REMOVE

    def _assign_segment_ids(self) -> list[tuple[int, Gtk.Widget, str]]:
        """Assign deterministic internal sequential segment numbers to every UI segment."""
        self._header._deck_segment_id = 1  # type: ignore[attr-defined]
        segments: list[tuple[int, Gtk.Widget, str]] = []
        fixed: list[tuple[int, Gtk.Widget, str]] = [
            (2, self._sidebar_header, "tl"),
            (3, self._boards_scroll, "tr"),
            (4, self._sidebar_footer, "tr"),
            (5, self._board_view, "br"),
        ]
        for seg_id, widget, anchor in fixed:
            widget._deck_segment_id = seg_id  # type: ignore[attr-defined]
            segments.append((seg_id, widget, anchor))

        next_id = 6
        for row_widget in self._board_row_widgets:
            row_widget._deck_segment_id = next_id  # type: ignore[attr-defined]
            segments.append((next_id, row_widget, "rc"))
            next_id += 1

        for _kind, widget, anchor in self._board_view.get_segment_widgets():
            widget._deck_segment_id = next_id  # type: ignore[attr-defined]
            segments.append((next_id, widget, anchor))
            next_id += 1

        return segments

    def _rebuild_segment_overlay(self) -> None:
        """Render pure-GTK3 segment outlines and #N badges inside the click-through Gtk.Fixed layer."""
        self._clear_segment_overlay_widgets()
        if not self._segment_overlay_active:
            return

        segments = self._assign_segment_ids()
        overlay_alloc = self._window_overlay.get_allocation()
        max_w = max(1, overlay_alloc.width)
        max_h = max(1, overlay_alloc.height)
        visible_count = 1  # HeaderBar (#1)

        for seg_id, widget, anchor in segments:
            if not widget.get_visible() or not widget.get_mapped():
                continue
            coords = widget.translate_coordinates(self._window_overlay, 0, 0)
            if coords is None:
                continue
            x, y = coords
            alloc = widget.get_allocation()
            w, h = alloc.width, alloc.height
            if w <= 6 or h <= 6:
                continue

            widget.get_style_context().add_class("deck-segment-outlined")
            self._outlined_segment_widgets.append(widget)
            visible_count += 1

            badge = Gtk.Label(label=f"#{seg_id}")
            badge.get_style_context().add_class("deck-segment-badge")
            badge.show()
            est_w = 24 + len(str(seg_id)) * 7
            est_h = 20

            if anchor == "tr":
                bx = x + w - est_w - 3
                by = y + 3
            elif anchor == "br":
                bx = x + w - est_w - 3
                by = y + h - est_h - 3
            elif anchor == "rc":
                bx = x + w - est_w - 6
                by = y + (h - est_h) // 2
            else:
                bx = x + 3
                by = y + 3

            bx = max(2, min(int(bx), max_w - est_w - 2))
            by = max(2, min(int(by), max_h - est_h - 2))
            self._segment_layer.put(badge, bx, by)

        hud_text = (
            f"{self._tr._('Segment Overlay (Ctrl+Alt+Shift+N)')}  ·  "
            f"{visible_count} {self._tr._('segments')}"
        )
        hud = Gtk.Label(label=hud_text)
        hud.get_style_context().add_class("deck-segment-hud")
        hud.show()
        hud_w = min(max_w - 20, max(260, len(hud_text) * 8 + 28))
        hud_x = max(10, (max_w - hud_w) // 2)
        hud_y = max(10, max_h - 44)
        self._segment_layer.put(hud, int(hud_x), int(hud_y))
        self._segment_layer.show()

    def _on_add_stack_clicked(self, *_args) -> None:
        if self._active_board_id is not None:
            self._board_view.open_create_stack_dialog()

    def apply_system_theme(self, is_dark: bool, theme_name: str) -> None:
        """Sync GTK3 dark preference directly with Linux Mint system settings."""
        gtk_settings = Gtk.Settings.get_default()
        if gtk_settings is not None:
            gtk_settings.set_property("gtk-application-prefer-dark-theme", is_dark)
        GLib.idle_add(self._sync_frame_color)
        LOG.debug("Applied GTK3 system theme: %s (dark=%s)", theme_name, is_dark)

    def _on_sync_event(self, event_name: str, payload: Any) -> None:
        if event_name == "boards-loaded":
            self._populate_boards(payload)
        elif event_name == "stacks-loaded":
            self._active_board_id = int(payload["board_id"])
            self._update_header_title()
            self._update_active_board_button_styles()
            self._board_view.render_stacks(self._active_board_id, payload["stacks"])
            if self._pending_focus_card is not None:
                target_board_id, target_card_id = self._pending_focus_card
                if target_board_id == self._active_board_id:
                    if self._board_view.focus_and_expand_card(target_card_id):
                        self._pending_focus_card = None
        elif event_name == "search-index-updated":
            if len(self._search_entry.get_text().strip()) >= 2 and self._search_popover.get_visible():
                self._refresh_search_results()
        elif event_name == "api-error":
            self._error_label.set_text(str(payload))
            self._error_bar.set_visible(True)
        elif event_name == "sync-status":
            state = payload.get("state", "")
            subtitle_map = {
                "connected": self._tr._("Connected via GNOME Online Accounts"),
                "syncing": self._tr._("Synchronizing..."),
                "offline_cache": self._tr._("Offline Cache (SQLite WAL)"),
                "unconfigured": self._tr._("No Nextcloud account in Online Accounts"),
            }
            self._sync_status_label.set_text(subtitle_map.get(state, ""))

    def _update_header_title(self) -> None:
        board = next((b for b in self._boards if int(b["id"]) == self._active_board_id), None)
        if board is not None:
            self._window.set_title(f"{board.get('title', 'Deck Kanban')} — Deck Kanban")
        else:
            self._window.set_title(f"Deck Kanban v{APP_VERSION}")

    def _update_active_board_button_styles(self) -> None:
        """Keep the active selection border synchronized with the active colored board button."""
        for bid, box in self._board_row_boxes.items():
            ctx = box.get_style_context()
            if bid == self._active_board_id:
                ctx.add_class("deck-board-row-active")
            else:
                ctx.remove_class("deck-board-row-active")

    def _cancel_board_gap_clear_timer(self) -> None:
        if self._board_gap_clear_timer_id is not None:
            GLib.source_remove(self._board_gap_clear_timer_id)
            self._board_gap_clear_timer_id = None

    def _schedule_board_gap_clear(self) -> None:
        self._cancel_board_gap_clear_timer()
        self._board_gap_clear_timer_id = GLib.timeout_add(180, self._clear_board_drop_gap_idle)

    def _clear_board_drop_gap_idle(self) -> bool:
        self._board_gap_clear_timer_id = None
        self._set_active_board_drop_slot(None)
        return GLib.SOURCE_REMOVE

    def _set_active_board_drop_slot(self, slot_idx: int | None) -> None:
        if slot_idx is not None and self._dragging_board_id in self._ordered_board_ids:
            src_idx = self._ordered_board_ids.index(self._dragging_board_id)
            if slot_idx == src_idx or slot_idx == src_idx + 1:
                slot_idx = None
        if slot_idx == self._active_board_drop_slot:
            return
        self._active_board_drop_slot = slot_idx
        for idx, gap_row in enumerate(self._board_gap_rows):
            gap_row.set_visible(slot_idx is not None and idx == slot_idx)

    def _build_board_drop_gap_row(self, slot_idx: int) -> Gtk.ListBoxRow:
        gap_row = Gtk.ListBoxRow()
        gap_row.set_activatable(False)
        gap_row.set_selectable(False)
        gap_row.set_can_focus(False)
        gap_row.set_margin_start(5)
        gap_row.set_margin_end(5)
        gap_row.set_margin_top(2)
        gap_row.set_margin_bottom(2)

        gap_box = Gtk.Box(orientation=Gtk.Orientation.HORIZONTAL, spacing=0)
        gap_box.set_size_request(-1, 22)
        gap_box.get_style_context().add_class("deck-board-drop-gap")
        gap_row.add(gap_box)
        gap_row.show_all()
        gap_row.set_no_show_all(True)
        gap_row.set_visible(False)

        gap_row.drag_dest_set(
            Gtk.DestDefaults.ALL,
            [DRAG_TARGET_CARD],
            Gdk.DragAction.MOVE,
        )
        gap_row.connect("drag-motion", self._on_board_gap_drag_motion, slot_idx)
        gap_row.connect("drag-leave", self._on_board_gap_drag_leave)
        gap_row.connect("drag-data-received", self._on_board_gap_dropped, slot_idx)
        return gap_row

    def _finish_board_drag(self) -> None:
        self._cancel_board_gap_clear_timer()
        if self._dragging_board_box is not None:
            try:
                self._dragging_board_box.get_style_context().remove_class("deck-board-dragging")
            except Exception:
                pass
        self._dragging_board_box = None
        self._dragging_board = False
        self._dragging_board_id = None
        self._set_active_board_drop_slot(None)

    def _commit_board_reorder_at_slot(self, source_board_id: int, insert_slot: int) -> None:
        visible_ids = [int(b["id"]) for b in self._boards if not b.get("deletedAt")]
        if source_board_id not in visible_ids:
            return
        src_idx = visible_ids.index(source_board_id)
        remaining = [bid for bid in visible_ids if bid != source_board_id]
        target_idx = insert_slot - (1 if src_idx < insert_slot else 0)
        target_idx = max(0, min(len(remaining), target_idx))
        if target_idx == src_idx:
            return
        remaining.insert(target_idx, source_board_id)
        self._sync.reorder_boards(remaining)

    def _populate_boards(self, boards: list[dict[str, Any]]) -> None:
        """Rebuild the left 'My Boards' ListBox with full board-colored buttons, 5px margins, and Row-Gaps."""
        self._boards = boards
        self._populating_boards = True
        try:
            self._finish_board_drag()
            self._board_row_widgets.clear()
            self._board_row_boxes.clear()
            self._board_gap_rows.clear()
            self._ordered_board_ids.clear()
            for child in self._boards_listbox.get_children():
                self._boards_listbox.remove(child)
                child.destroy()

            visible_boards = [b for b in boards if not b.get("deletedAt")]
            self._board_view.set_boards(visible_boards)
            self._ordered_board_ids = [int(b["id"]) for b in visible_boards]
            selected_row: Gtk.ListBoxRow | None = None
            board_css_rules: list[str] = []

            if visible_boards:
                first_gap = self._build_board_drop_gap_row(0)
                self._board_gap_rows.append(first_gap)
                self._boards_listbox.add(first_gap)

            for board_idx, board in enumerate(visible_boards):
                board_id = int(board["id"])
                bg_hex = normalize_board_hex(board.get("color"))
                fg_hex = contrast_fg_for_hex(bg_hex)
                border_idle = "rgba(0, 0, 0, 0.28)" if fg_hex == "#FFFFFF" else "rgba(0, 0, 0, 0.22)"
                board_css_rules.append(
                    f"""
                    .deck-board-bg-{board_id} {{
                        background-color: {bg_hex};
                        background-image: none;
                        color: {fg_hex};
                        border: 1px solid {border_idle};
                    }}
                    .deck-board-bg-{board_id} label,
                    .deck-board-bg-{board_id} image {{
                        color: {fg_hex};
                    }}
                    .deck-board-bg-{board_id}.deck-board-row-active {{
                        border: 1px solid {fg_hex};
                        box-shadow: none;
                    }}
                    .deck-board-bg-{board_id}.deck-board-row-active label {{
                        font-weight: 700;
                    }}
                    """
                )

                row = Gtk.ListBoxRow()
                row.board_id = board_id  # type: ignore[attr-defined]
                row.set_margin_start(5)
                row.set_margin_end(5)
                row.set_margin_top(3)
                row.set_margin_bottom(3)

                drag_box = Gtk.EventBox()
                drag_box.set_visible_window(False)
                drag_box.set_above_child(True)
                drag_box.add_events(
                    Gdk.EventMask.BUTTON_PRESS_MASK
                    | Gdk.EventMask.BUTTON_RELEASE_MASK
                    | Gdk.EventMask.POINTER_MOTION_MASK
                )
                drag_box.set_tooltip_text(self._tr._("Drag to reorder boards"))

                row_box = Gtk.Box(orientation=Gtk.Orientation.HORIZONTAL, spacing=6)
                row_ctx = row_box.get_style_context()
                row_ctx.add_class("deck-board-row")
                row_ctx.add_class(f"deck-board-bg-{board_id}")

                board_icon_name = self._pick_icon_name(
                    "view-grid-symbolic",
                    "view-paged-symbolic",
                    "folder-symbolic",
                )
                board_icon = Gtk.Image.new_from_icon_name(board_icon_name, Gtk.IconSize.MENU)
                board_icon.set_opacity(0.88)
                row_box.pack_start(board_icon, False, False, 0)

                suffix = f" ({self._tr._('Archived')})" if board.get("archived") else ""
                name_lbl = Gtk.Label(label=f"{board.get('title', '')}{suffix}")
                name_lbl.set_xalign(0.0)
                name_lbl.set_ellipsize(Pango.EllipsizeMode.END)
                row_box.pack_start(name_lbl, True, True, 0)

                drag_box.add(row_box)
                row.add(drag_box)

                # Enable Drag-and-Drop board reordering with live Row-Gaps while keeping single-click intact.
                drag_box.drag_source_set(
                    Gdk.ModifierType.BUTTON1_MASK,
                    [DRAG_TARGET_CARD],
                    Gdk.DragAction.MOVE,
                )
                drag_box.connect("drag-begin", self._on_board_drag_begin, board_id, row_box)
                drag_box.connect("drag-end", self._on_board_drag_end)
                drag_box.connect("drag-failed", self._on_board_drag_failed)
                drag_box.connect("drag-data-get", self._on_board_drag_get, board_id)
                drag_box.connect("button-release-event", self._on_board_button_release, row)

                # Accept dragged boards (Row-Gap manual sorting) and dragged cards (cross-board move).
                for drop_target in (row, drag_box):
                    drop_target.drag_dest_set(
                        Gtk.DestDefaults.ALL,
                        [DRAG_TARGET_CARD],
                        Gdk.DragAction.MOVE,
                    )
                    drop_target.connect("drag-motion", self._on_board_drag_motion, row_box, board_idx)
                    drop_target.connect("drag-leave", self._on_board_drag_leave, row_box)
                    drop_target.connect(
                        "drag-data-received",
                        self._on_board_drop_received,
                        board_id,
                        board_idx,
                        row_box,
                    )

                self._boards_listbox.add(row)
                self._board_row_widgets.append(row)
                self._board_row_boxes[board_id] = row_box

                after_gap = self._build_board_drop_gap_row(board_idx + 1)
                self._board_gap_rows.append(after_gap)
                self._boards_listbox.add(after_gap)

                if self._active_board_id == board_id:
                    selected_row = row

            self._boards_css_provider.load_from_data("\\n".join(board_css_rules).encode("utf-8"))
            self._boards_listbox.show_all()

            if selected_row is None and self._board_row_widgets:
                first_row = self._board_row_widgets[0]
                if isinstance(first_row, Gtk.ListBoxRow):
                    selected_row = first_row
                    self._active_board_id = int(selected_row.board_id)  # type: ignore[attr-defined]

            if selected_row is not None:
                self._boards_listbox.select_row(selected_row)
            self._update_active_board_button_styles()
            self._update_header_title()
            self._schedule_segment_overlay_refresh()
        finally:
            self._populating_boards = False

    def _on_board_drag_begin(
        self,
        _widget,
        context: Gdk.DragContext,
        board_id: int,
        row_box: Gtk.Box,
    ) -> None:
        self._dragging_board = True
        self._dragging_board_id = board_id
        self._dragging_board_box = row_box
        row_box.get_style_context().add_class("deck-board-dragging")
        Gtk.drag_set_icon_name(context, "view-list-symbolic", 0, 0)

    def _on_board_drag_end(self, _widget, _context: Gdk.DragContext) -> None:
        self._finish_board_drag()

    def _on_board_drag_failed(self, _widget, _context: Gdk.DragContext, _result) -> bool:
        self._finish_board_drag()
        return False

    @staticmethod
    def _on_board_drag_get(
        _widget,
        _ctx,
        selection: Gtk.SelectionData,
        _info: int,
        _time: int,
        board_id: int,
    ) -> None:
        payload = json.dumps({"type": "board", "board_id": board_id})
        selection.set_text(payload, -1)

    def _on_board_button_release(
        self,
        _widget,
        event: Gdk.EventButton,
        row: Gtk.ListBoxRow,
    ) -> bool:
        if event.button == 1 and not self._dragging_board:
            self._boards_listbox.select_row(row)
        return False

    def _on_board_gap_drag_motion(
        self,
        _widget,
        ctx: Gdk.DragContext,
        _x: int,
        _y: int,
        time: int,
        slot_idx: int,
    ) -> bool:
        Gdk.drag_status(ctx, Gdk.DragAction.MOVE, time)
        if self._dragging_board_id is not None:
            self._cancel_board_gap_clear_timer()
            self._set_active_board_drop_slot(slot_idx)
        return True

    def _on_board_gap_drag_leave(self, _widget, _ctx, _time: int) -> None:
        if self._dragging_board_id is not None:
            self._schedule_board_gap_clear()

    def _on_board_gap_dropped(
        self,
        _widget,
        _ctx,
        _x: int,
        _y: int,
        selection: Gtk.SelectionData,
        _info: int,
        _time: int,
        slot_idx: int,
    ) -> None:
        self._finish_board_drag()
        text = selection.get_text()
        if not text:
            return
        try:
            data = json.loads(text)
        except (ValueError, TypeError):
            return
        if data.get("type") != "board":
            return
        try:
            source_board_id = int(data["board_id"])
        except (ValueError, KeyError, TypeError):
            return
        self._commit_board_reorder_at_slot(source_board_id, slot_idx)

    def _on_board_drag_motion(
        self,
        widget: Gtk.Widget,
        ctx: Gdk.DragContext,
        _x: int,
        y: int,
        time: int,
        row_box: Gtk.Box,
        board_idx: int,
    ) -> bool:
        Gdk.drag_status(ctx, Gdk.DragAction.MOVE, time)
        if self._dragging_board_id is not None:
            self._cancel_board_gap_clear_timer()
            coords = widget.translate_coordinates(row_box, 0, y)
            box_y = coords[1] if coords is not None else y
            box_h = max(1, row_box.get_allocated_height())
            slot_idx = board_idx if box_y < (box_h / 2.0) else board_idx + 1
            self._set_active_board_drop_slot(slot_idx)
            row_box.get_style_context().remove_class("deck-board-drop")
        else:
            row_box.get_style_context().add_class("deck-board-drop")
        return True

    def _on_board_drag_leave(self, _widget, _ctx, _time: int, row_box: Gtk.Box) -> None:
        row_box.get_style_context().remove_class("deck-board-drop")
        if self._dragging_board_id is not None:
            self._schedule_board_gap_clear()

    def _on_board_drop_received(
        self,
        widget: Gtk.Widget,
        _ctx,
        _x: int,
        y: int,
        selection: Gtk.SelectionData,
        _info: int,
        _time: int,
        target_board_id: int,
        board_idx: int,
        row_box: Gtk.Box,
    ) -> None:
        row_box.get_style_context().remove_class("deck-board-drop")
        text = selection.get_text()
        if not text:
            self._finish_board_drag()
            return
        try:
            data = json.loads(text)
        except (ValueError, TypeError):
            self._finish_board_drag()
            return

        drag_type = data.get("type", "card")
        if drag_type == "board":
            coords = widget.translate_coordinates(row_box, 0, y)
            box_y = coords[1] if coords is not None else y
            box_h = max(1, row_box.get_allocated_height())
            fallback_slot = board_idx if box_y < (box_h / 2.0) else board_idx + 1
            chosen_slot = (
                self._active_board_drop_slot
                if self._active_board_drop_slot is not None
                else fallback_slot
            )
            self._finish_board_drag()
            try:
                source_board_id = int(data["board_id"])
            except (ValueError, KeyError, TypeError):
                return
            self._commit_board_reorder_at_slot(source_board_id, chosen_slot)
            return

        if drag_type != "card":
            return

        try:
            source_board_id = int(data.get("board_id", self._active_board_id or -1))
            source_stack_id = int(data["stack_id"])
            card_id = int(data["card_id"])
        except (ValueError, KeyError, TypeError):
            return

        if source_board_id > 0 and source_board_id != target_board_id:
            self._sync.move_card_to_board(
                source_board_id=source_board_id,
                source_stack_id=source_stack_id,
                card_id=card_id,
                target_board_id=target_board_id,
            )

    def _on_board_row_selected(self, _listbox: Gtk.ListBox, row: Gtk.ListBoxRow | None) -> None:
        if self._populating_boards or row is None:
            return
        board_id = int(getattr(row, "board_id", -1))
        if board_id > 0 and board_id != self._active_board_id:
            self._active_board_id = board_id
            self._update_active_board_button_styles()
            self._update_header_title()
            self._sync.select_board(board_id)

    @staticmethod
    def _highlight_pango_term(text: str, query: str) -> str:
        """Safely escape text for Pango markup and bold case-insensitive occurrences of all query terms."""
        terms = sorted({t for t in query.strip().split() if t}, key=len, reverse=True)
        if not terms:
            return GLib.markup_escape_text(text)
        pattern = re.compile("|".join(re.escape(t) for t in terms), re.IGNORECASE)
        parts: list[str] = []
        last_end = 0
        for match in pattern.finditer(text):
            if match.start() > last_end:
                parts.append(GLib.markup_escape_text(text[last_end:match.start()]))
            parts.append(f"<u><b>{GLib.markup_escape_text(match.group(0))}</b></u>")
            last_end = match.end()
        if last_end < len(text):
            parts.append(GLib.markup_escape_text(text[last_end:]))
        return "".join(parts)

    def _cancel_search_close_timer(self) -> None:
        if self._search_close_timer_id is not None:
            GLib.source_remove(self._search_close_timer_id)
            self._search_close_timer_id = None

    def _update_active_search_highlight(self) -> None:
        for idx, btn in enumerate(self._search_result_buttons):
            ctx = btn.get_style_context()
            if idx == self._active_search_index:
                ctx.add_class("deck-search-result-active")
            else:
                ctx.remove_class("deck-search-result-active")

    def _refresh_search_results(self) -> None:
        query = self._search_entry.get_text().strip()
        for child in self._search_results_box.get_children():
            self._search_results_box.remove(child)
            child.destroy()
        self._search_result_buttons = []
        self._active_search_index = 0

        # Show suggestion list only once at least 2 characters have been entered.
        if len(query) < 2:
            self._search_results = []
            self._search_popover.popdown()
            return

        hits = self._sync.search_all_boards(query)
        self._search_results = hits

        if not hits:
            self._search_count_label.set_visible(False)
            empty_lbl = Gtk.Label(label=self._tr._("No matching cards found"))
            empty_lbl.set_xalign(0.0)
            empty_lbl.get_style_context().add_class("deck-search-empty")
            self._search_results_box.pack_start(empty_lbl, False, False, 0)
        else:
            count_fmt = self._tr._("%d suggestion") if len(hits) == 1 else self._tr._("%d suggestions")
            self._search_count_label.set_text(count_fmt % len(hits))
            self._search_count_label.set_visible(True)
            for idx, hit in enumerate(hits):
                board_id = int(hit["board_id"])
                card_id = int(hit["card_id"])
                term = str(hit["matched_term"])
                board_markup = self._highlight_pango_term(str(hit["board_title"]), term)
                stack_markup = self._highlight_pango_term(str(hit["stack_title"]), term)
                title_markup = self._highlight_pango_term(str(hit["card_title"]), term)
                if hit.get("matched_in") == "description" and hit.get("snippet"):
                    snippet_markup = self._highlight_pango_term(str(hit["snippet"]), term)
                    label_markup = (
                        f'<span weight="bold">{board_markup}</span> - {stack_markup} - {title_markup} ({snippet_markup})'
                    )
                else:
                    label_markup = f'<span weight="bold">{board_markup}</span> - {stack_markup} - {title_markup}'

                lbl = Gtk.Label()
                lbl.set_markup(label_markup)
                lbl.set_xalign(0.0)
                lbl.set_hexpand(True)
                lbl.set_ellipsize(Pango.EllipsizeMode.END)

                btn = Gtk.Button()
                btn.set_relief(Gtk.ReliefStyle.NONE)
                btn.set_can_focus(False)
                btn.get_style_context().add_class("deck-search-result-btn")
                if idx == 0:
                    btn.get_style_context().add_class("deck-search-result-active")
                btn.add(lbl)
                btn.connect(
                    "clicked",
                    lambda _b, bid=board_id, cid=card_id: self._jump_to_search_hit(bid, cid),
                )
                self._search_results_box.pack_start(btn, False, False, 0)
                self._search_result_buttons.append(btn)

        # Explicitly show the popover container and scrolled window (they sit outside window.show_all).
        self._search_popover_box.show_all()
        if not hits:
            self._search_count_label.set_visible(False)
        if not self._search_popover.get_visible():
            self._search_popover.popup()
        self._search_entry.grab_focus_without_selecting()

    def _on_search_changed(self, _entry: Gtk.SearchEntry) -> None:
        self._cancel_search_close_timer()
        self._refresh_search_results()

    def _on_search_focus_in(self, _entry: Gtk.SearchEntry, _event) -> bool:
        self._cancel_search_close_timer()
        if len(self._search_entry.get_text().strip()) >= 2:
            self._refresh_search_results()
        return False

    def _on_search_focus_out(self, _entry: Gtk.SearchEntry, _event) -> bool:
        self._cancel_search_close_timer()
        # Delay dismissal slightly so clicking a suggestion button inside the popover fires first.
        self._search_close_timer_id = GLib.timeout_add(160, self._close_search_if_unfocused)
        return False

    def _close_search_if_unfocused(self) -> bool:
        self._search_close_timer_id = None
        if not self._search_entry.has_focus():
            self._search_popover.popdown()
        return GLib.SOURCE_REMOVE

    def _on_search_key_press(self, _entry: Gtk.SearchEntry, event: Gdk.EventKey) -> bool:
        if event.keyval == Gdk.KEY_Escape:
            self._search_popover.popdown()
            return True
        if not self._search_results or not self._search_popover.get_visible():
            return False
        if event.keyval in (Gdk.KEY_Down, Gdk.KEY_KP_Down):
            self._active_search_index = (self._active_search_index + 1) % len(self._search_results)
            self._update_active_search_highlight()
            return True
        if event.keyval in (Gdk.KEY_Up, Gdk.KEY_KP_Up):
            self._active_search_index = (self._active_search_index - 1) % len(self._search_results)
            self._update_active_search_highlight()
            return True
        if event.keyval in (Gdk.KEY_Return, Gdk.KEY_KP_Enter):
            idx = min(self._active_search_index, len(self._search_results) - 1)
            chosen = self._search_results[idx]
            self._jump_to_search_hit(int(chosen["board_id"]), int(chosen["card_id"]))
            return True
        return False

    def _on_search_stop(self, _entry: Gtk.SearchEntry) -> None:
        self._cancel_search_close_timer()
        self._search_popover.popdown()

    def _on_search_activate(self, _entry: Gtk.SearchEntry) -> None:
        if self._search_results:
            idx = min(self._active_search_index, len(self._search_results) - 1)
            chosen = self._search_results[idx]
            self._jump_to_search_hit(int(chosen["board_id"]), int(chosen["card_id"]))

    def _jump_to_search_hit(self, board_id: int, card_id: int) -> None:
        """Navigate directly to the target board and expand/scroll to the searched card."""
        self._cancel_search_close_timer()
        self._search_popover.popdown()
        self._search_entry.set_text("")
        self._search_results = []
        self._search_result_buttons = []
        self._active_search_index = 0
        self._pending_focus_card = (board_id, card_id)

        if board_id == self._active_board_id:
            if self._board_view.focus_and_expand_card(card_id):
                self._pending_focus_card = None
            return

        self._active_board_id = board_id
        self._populating_boards = True
        try:
            for row in self._boards_listbox.get_children():
                if int(getattr(row, "board_id", -1)) == board_id:
                    self._boards_listbox.select_row(row)
                    break
        finally:
            self._populating_boards = False

        self._update_active_board_button_styles()
        self._update_header_title()
        self._sync.select_board(board_id)

    def _build_board_color_section(
        self,
        initial_hex: str,
        title_entry: Gtk.Entry,
    ) -> tuple[Gtk.Box, Callable[[], str]]:
        """Build a reusable Nextcloud Deck board color picker with presets, custom chooser, and preview."""
        selected = {"hex": normalize_board_hex(initial_hex)}

        container = Gtk.Box(orientation=Gtk.Orientation.VERTICAL, spacing=8)

        color_lbl = Gtk.Label(label=self._tr._("Board Color"))
        color_lbl.set_xalign(0.0)
        container.pack_start(color_lbl, False, False, 0)

        # Live preview mirroring how the colored board button appears in the sidebar.
        preview_box = Gtk.Box(orientation=Gtk.Orientation.HORIZONTAL, spacing=6)
        preview_box.get_style_context().add_class("deck-board-preview")
        preview_icon = Gtk.Image.new_from_icon_name(
            self._pick_icon_name("view-grid-symbolic", "folder-symbolic"),
            Gtk.IconSize.MENU,
        )
        preview_lbl = Gtk.Label(label=title_entry.get_text().strip() or self._tr._("Board title"))
        preview_lbl.set_xalign(0.0)
        preview_lbl.set_ellipsize(Pango.EllipsizeMode.END)
        preview_box.pack_start(preview_icon, False, False, 0)
        preview_box.pack_start(preview_lbl, True, True, 0)
        container.pack_start(preview_box, False, False, 0)

        preview_providers = [Gtk.CssProvider(), Gtk.CssProvider(), Gtk.CssProvider()]
        for w, prov in zip((preview_box, preview_icon, preview_lbl), preview_providers):
            w.get_style_context().add_provider(prov, Gtk.STYLE_PROVIDER_PRIORITY_USER)

        swatch_row = Gtk.Box(orientation=Gtk.Orientation.HORIZONTAL, spacing=5)
        swatch_buttons: list[tuple[str, Gtk.Button]] = []

        custom_row = Gtk.Box(orientation=Gtk.Orientation.HORIZONTAL, spacing=8)
        custom_lbl = Gtk.Label(label=self._tr._("Custom Color"))
        custom_lbl.set_xalign(0.0)
        custom_row.pack_start(custom_lbl, False, False, 0)

        color_button = Gtk.ColorButton()
        color_button.set_use_alpha(False)
        custom_row.pack_start(color_button, False, False, 0)

        hex_lbl = Gtk.Label(label=selected["hex"])
        hex_lbl.set_xalign(0.0)
        custom_row.pack_start(hex_lbl, True, True, 0)

        syncing_color = {"busy": False}

        def _apply_preview() -> None:
            bg = selected["hex"]
            fg = contrast_fg_for_hex(bg)
            preview_providers[0].load_from_data(
                f"* {{ background-color: {bg}; background-image: none; color: {fg}; border-radius: 5px; padding: 8px 10px; }}".encode("utf-8")
            )
            fg_css = f"* {{ color: {fg}; }}".encode("utf-8")
            preview_providers[1].load_from_data(fg_css)
            preview_providers[2].load_from_data(fg_css)
            preview_lbl.set_text(title_entry.get_text().strip() or self._tr._("Board title"))
            hex_lbl.set_text(bg)
            for sw_hex, btn in swatch_buttons:
                ctx = btn.get_style_context()
                if sw_hex.upper() == bg.upper():
                    ctx.add_class("deck-color-swatch-active")
                    btn.set_label("✓")
                else:
                    ctx.remove_class("deck-color-swatch-active")
                    btn.set_label("")

        def _set_color(new_hex: str, sync_chooser: bool = True) -> None:
            selected["hex"] = normalize_board_hex(new_hex)
            if sync_chooser:
                syncing_color["busy"] = True
                try:
                    rgba = Gdk.RGBA()
                    if rgba.parse(selected["hex"]):
                        color_button.set_rgba(rgba)
                finally:
                    syncing_color["busy"] = False
            _apply_preview()

        for palette_hex in BOARD_COLOR_PALETTE:
            btn = Gtk.Button(label="")
            btn.get_style_context().add_class("deck-color-swatch")
            btn.set_tooltip_text(palette_hex)
            fg = contrast_fg_for_hex(palette_hex)
            prov = Gtk.CssProvider()
            prov.load_from_data(
                f"button {{ background-color: {palette_hex}; background-image: none; color: {fg}; font-weight: 700; }}".encode("utf-8")
            )
            btn.get_style_context().add_provider(prov, Gtk.STYLE_PROVIDER_PRIORITY_USER)
            btn.connect("clicked", lambda _b, h=palette_hex: _set_color(h, sync_chooser=True))
            swatch_buttons.append((palette_hex, btn))
            swatch_row.pack_start(btn, False, False, 0)

        def _on_custom_color_set(cb: Gtk.ColorButton) -> None:
            if syncing_color["busy"]:
                return
            rgba = cb.get_rgba()
            r = max(0, min(255, round(rgba.red * 255)))
            g = max(0, min(255, round(rgba.green * 255)))
            b = max(0, min(255, round(rgba.blue * 255)))
            _set_color(f"#{r:02X}{g:02X}{b:02X}", sync_chooser=False)

        color_button.connect("color-set", _on_custom_color_set)
        title_entry.connect("changed", lambda *_: _apply_preview())

        container.pack_start(swatch_row, False, False, 0)
        container.pack_start(custom_row, False, False, 0)
        _set_color(selected["hex"], sync_chooser=True)

        return container, lambda: selected["hex"]

    def _on_new_board_clicked(self, *_args) -> None:
        dialog = Gtk.Dialog(
            title=self._tr._("New Board"),
            transient_for=self._window,
            flags=Gtk.DialogFlags.MODAL,
        )
        dialog.set_default_size(400, -1)
        dialog.add_button(self._tr._("Cancel"), Gtk.ResponseType.CANCEL)
        save_btn = dialog.add_button(self._tr._("Save"), Gtk.ResponseType.OK)
        save_btn.get_style_context().add_class("suggested-action")

        area = dialog.get_content_area()
        area.set_spacing(10)
        area.set_margin_start(14)
        area.set_margin_end(14)
        area.set_margin_top(12)
        area.set_margin_bottom(12)

        entry = Gtk.Entry()
        entry.set_placeholder_text(self._tr._("Board title"))
        entry.set_activates_default(True)
        area.pack_start(entry, False, False, 0)

        color_section, get_selected_color = self._build_board_color_section("#35A854", entry)
        area.pack_start(color_section, False, False, 0)

        dialog.set_default_response(Gtk.ResponseType.OK)
        dialog.show_all()

        if dialog.run() == Gtk.ResponseType.OK:
            title = entry.get_text().strip()
            if title:
                self._sync.create_board(title=title, color=get_selected_color())
        dialog.destroy()

    def _on_edit_board_clicked(self, *_args) -> None:
        board = next((b for b in self._boards if int(b["id"]) == self._active_board_id), None)
        if board is None:
            return

        dialog = Gtk.Dialog(
            title=self._tr._("Edit Board"),
            transient_for=self._window,
            flags=Gtk.DialogFlags.MODAL,
        )
        dialog.set_default_size(400, -1)
        dialog.add_button(self._tr._("Delete Board"), Gtk.ResponseType.REJECT)
        dialog.add_button(self._tr._("Cancel"), Gtk.ResponseType.CANCEL)
        save_btn = dialog.add_button(self._tr._("Save"), Gtk.ResponseType.OK)
        save_btn.get_style_context().add_class("suggested-action")

        area = dialog.get_content_area()
        area.set_spacing(10)
        area.set_margin_start(14)
        area.set_margin_end(14)
        area.set_margin_top(12)
        area.set_margin_bottom(12)

        entry = Gtk.Entry()
        entry.set_text(str(board.get("title", "")))
        entry.set_activates_default(True)
        area.pack_start(entry, False, False, 0)

        color_section, get_selected_color = self._build_board_color_section(
            str(board.get("color") or "#35A854"),
            entry,
        )
        area.pack_start(color_section, False, False, 0)

        archive_check = Gtk.CheckButton.new_with_label(self._tr._("Archived"))
        archive_check.set_active(bool(board.get("archived", False)))
        area.pack_start(archive_check, False, False, 0)

        dialog.set_default_response(Gtk.ResponseType.OK)
        dialog.show_all()

        response = dialog.run()
        board_id = int(board["id"])
        if response == Gtk.ResponseType.OK:
            new_title = entry.get_text().strip() or str(board.get("title", ""))
            self._sync.update_board(
                board_id=board_id,
                title=new_title,
                color=get_selected_color(),
                archived=archive_check.get_active(),
            )
        elif response == Gtk.ResponseType.REJECT:
            self._last_deleted_board_id = board_id
            self._undo_label.set_text(f"{self._tr._('Board deleted')}: {board.get('title', '')}")
            self._undo_bar.set_visible(True)
            self._sync.delete_board(board_id=board_id)
        dialog.destroy()

    def _on_undo_bar_response(self, _bar: Gtk.InfoBar, response_id: int) -> None:
        if response_id == Gtk.ResponseType.APPLY and self._last_deleted_board_id is not None:
            self._sync.undo_delete_board(self._last_deleted_board_id)
        self._last_deleted_board_id = None
        self._undo_bar.set_visible(False)

    def _on_delete_event(self, *_args) -> bool:
        self.hide_window()
        self._sync.set_active_foreground(False)
        return True

    def _clear_keep_above(self) -> bool:
        self._window.set_keep_above(False)
        return GLib.SOURCE_REMOVE

    def present_window(self, timestamp: int = 0) -> None:
        """Raise and focus the GTK3 window reliably in the foreground on Cinnamon/Muffin."""
        self._window.deiconify()
        self._window.show_all()

        gdk_win = self._window.get_window()
        ts = int(timestamp) if timestamp else 0
        if ts == 0 and gdk_win is not None:
            try:
                gi.require_version("GdkX11", "3.0")
                from gi.repository import GdkX11

                if isinstance(gdk_win, GdkX11.X11Window):
                    ts = int(GdkX11.x11_get_server_time(gdk_win))
            except Exception:
                ts = Gdk.CURRENT_TIME

        # Brief keep-above pulse guarantees raising over active apps under Muffin FSP.
        self._window.set_keep_above(True)
        if gdk_win is not None:
            gdk_win.raise_()
            gdk_win.focus(ts)
        self._window.present_with_time(ts)
        GLib.timeout_add(150, self._clear_keep_above)

    def hide_window(self) -> None:
        self._window.hide()

    def is_visible_window(self) -> bool:
        return bool(self._window.get_visible())

    def is_active_window(self) -> bool:
        return bool(self._window.is_active())
`,
  },
  {
    path: 'deck_kanban/ui/gtk3/board_view.py',
    language: 'python',
    category: 'ui',
    description: 'Memory-efficient GTK3 Kanban board with reliable Drag-and-Drop, quick-move controls, and Stack CRUD.',
    content: `"""Horizontal GTK3 Kanban board view with card/stack Drag-and-Drop and cross-board moves."""

from __future__ import annotations

import json
from datetime import datetime, timezone
from typing import Any, Callable

import gi

gi.require_version("Gdk", "3.0")
gi.require_version("GLib", "2.0")
gi.require_version("Gtk", "3.0")
gi.require_version("Pango", "1.0")
from gi.repository import Gdk, GLib, Gtk, Pango

from deck_kanban.core.i18n import Translator
from deck_kanban.core.sync_engine import SyncEngine
from deck_kanban.plugins.manager import PluginManager
from deck_kanban.ui.gtk3.card_dialog import CardEditorDialogGtk3

# Using text/plain with SAME_APP is rock-solid across PyGObject GTK 3.24 builds.
DRAG_TARGET_CARD = Gtk.TargetEntry.new("text/plain", Gtk.TargetFlags.SAME_APP, 0)
MAX_COLUMN_WIDTH = 600
COLUMN_SPACING = 10
STACK_DROP_GAP_WIDTH = 56
CARD_DROP_GAP_HEIGHT = 28
GROUP_COLUMN_MIN_WIDTH = 280
GROUP_EMPTY_MAX_WIDTH = 400


class CenteredMaxWidthBin(Gtk.Bin):
    """GTK3 container that centers its child and caps width to max_width without inflating min size."""

    __gtype_name__ = "DeckCenteredMaxWidthBin"

    def __init__(self, max_width: int = MAX_COLUMN_WIDTH) -> None:
        super().__init__()
        self._max_width = max_width
        self.set_hexpand(True)
        self.set_vexpand(True)

    def set_max_width(self, max_width: int) -> None:
        if self._max_width != max_width:
            self._max_width = max_width
            self.queue_resize()

    def do_get_request_mode(self) -> Gtk.SizeRequestMode:
        return Gtk.SizeRequestMode.HEIGHT_FOR_WIDTH

    def do_get_preferred_width(self) -> tuple[int, int]:
        child = self.get_child()
        if child is None or not child.get_visible():
            return 0, 0
        min_w, nat_w = child.get_preferred_width()
        if self._max_width > 0:
            capped_nat = min(nat_w, self._max_width)
            return min_w, max(min_w, capped_nat)
        return min_w, max(min_w, nat_w)

    def do_get_preferred_height(self) -> tuple[int, int]:
        child = self.get_child()
        if child is None or not child.get_visible():
            return 0, 0
        return child.get_preferred_height()

    def do_get_preferred_height_for_width(self, width: int) -> tuple[int, int]:
        child = self.get_child()
        if child is None or not child.get_visible():
            return 0, 0
        eff_w = min(width, self._max_width) if self._max_width > 0 else width
        return child.get_preferred_height_for_width(max(1, eff_w))

    def do_size_allocate(self, allocation: Gdk.Rectangle) -> None:
        self.set_allocation(allocation)
        child = self.get_child()
        if child is None or not child.get_visible():
            return
        min_w, _ = child.get_preferred_width()
        target_w = allocation.width
        if self._max_width > 0 and allocation.width > self._max_width:
            target_w = max(min_w, self._max_width)
        child_alloc = Gdk.Rectangle()
        child_alloc.width = min(allocation.width, target_w)
        child_alloc.x = allocation.x + max(0, (allocation.width - child_alloc.width) // 2)
        child_alloc.y = allocation.y
        child_alloc.height = allocation.height
        child.size_allocate(child_alloc)


class KanbanBoardViewGtk3(Gtk.Box):
    """Centered equal-column (max 600px) Kanban container with inter-column drag-drop gaps
    and an integrated collapsible right-hand column grouping sidebar."""

    def __init__(
        self,
        parent_window: Gtk.Window,
        sync_engine: SyncEngine,
        plugin_manager: PluginManager,
        translator: Translator,
        on_layout_changed: Callable[[], None] | None = None,
        on_group_state_changed: Callable[[bool, int], None] | None = None,
    ) -> None:
        super().__init__(orientation=Gtk.Orientation.HORIZONTAL, spacing=0)
        self._parent_window = parent_window
        self._sync = sync_engine
        self._plugins = plugin_manager
        self._tr = translator
        self._on_layout_changed = on_layout_changed
        self._on_group_state_changed = on_group_state_changed
        self._board_id: int | None = None
        self._boards: list[dict[str, Any]] = []
        self._stacks_data: list[dict[str, Any]] = []
        self._ordered_stack_ids: list[int] = []
        self._grouped_stack_ids: list[int] = []
        self._card_stack_map: dict[int, int] = {}
        self._group_sidebar_open: bool = False
        self._filter_query: str = ""
        self._expanded_card_id: int | None = None
        self._card_widgets: dict[int, tuple[Gtk.Box, Gtk.Box, Gtk.Image, Gtk.Box, bool]] = {}
        self._card_context_menu: Gtk.Menu | None = None
        self._card_scroll_targets: dict[int, tuple[Gtk.ScrolledWindow, Gtk.Widget, Gtk.ListBoxRow]] = {}
        self._segment_entries: list[tuple[str, Gtk.Widget, str]] = []
        self._dragging_card: bool = False
        self._dragging_card_info: tuple[int, int] | None = None
        self._dragging_card_box: Gtk.Box | None = None
        self._card_gap_rows: dict[tuple[int, str], list[Gtk.ListBoxRow]] = {}
        self._stack_card_ids: dict[int, list[int]] = {}
        self._stack_section_card_ids: dict[tuple[int, str], list[int]] = {}
        self._stack_active_counts: dict[int, int] = {}
        self._stack_wip_limits: dict[int, int] = {}
        self._clarify_boxes: dict[int, Gtk.Box] = {}
        self._active_card_drop_target: tuple[int, str, int] | None = None
        self._card_gap_clear_timer_id: int | None = None
        self._dragging_stack_id: int | None = None
        self._dragging_column_widget: Gtk.Box | None = None
        self._active_stack_drop_target: tuple[str, int] | None = None
        self._stack_gap_widgets_by_zone: dict[str, list[Gtk.Box]] = {"main": [], "group": []}
        self._stack_gap_clear_timer_id: int | None = None
        self._press_state: tuple[int, float, float] | None = None
        self._tag_css_provider = Gtk.CssProvider()
        screen = Gdk.Screen.get_default()
        if screen is not None:
            Gtk.StyleContext.add_provider_for_screen(
                screen,
                self._tag_css_provider,
                Gtk.STYLE_PROVIDER_PRIORITY_APPLICATION + 3,
            )

        self.set_hexpand(True)
        self.set_vexpand(True)

        # Left/Center: Main centered Kanban viewport with max-600px columns.
        self._main_area = Gtk.Box(orientation=Gtk.Orientation.HORIZONTAL, spacing=0)
        self._main_area.set_hexpand(True)
        self._main_area.set_vexpand(True)
        self._main_area.set_margin_start(12)
        self._main_area.set_margin_end(12)
        self._main_area.set_margin_top(12)
        self._main_area.set_margin_bottom(12)

        self._center_bin = CenteredMaxWidthBin(max_width=MAX_COLUMN_WIDTH)
        self._columns_box = Gtk.Box(orientation=Gtk.Orientation.HORIZONTAL, spacing=COLUMN_SPACING)
        self._columns_box.set_hexpand(True)
        self._columns_box.set_vexpand(True)
        self._column_size_group = Gtk.SizeGroup(mode=Gtk.SizeGroupMode.HORIZONTAL)
        self._center_bin.add(self._columns_box)
        self._main_area.pack_start(self._center_bin, True, True, 0)
        self.pack_start(self._main_area, True, True, 0)

        # Right: Collapsible Kanban Column Group sidebar docked flush to the right edge (collapsed by default).
        self._group_revealer = Gtk.Revealer()
        self._group_revealer.set_transition_type(Gtk.RevealerTransitionType.SLIDE_LEFT)
        self._group_revealer.set_transition_duration(180)
        self._group_revealer.set_hexpand(False)
        self._group_revealer.set_hexpand_set(True)
        self._group_revealer.set_halign(Gtk.Align.END)
        self._group_revealer.set_vexpand(True)
        self._group_sidebar = self._build_group_sidebar()
        self._group_sidebar.show_all()
        self._group_revealer.add(self._group_sidebar)
        self._group_revealer.set_reveal_child(False)
        self._group_revealer.set_visible(False)
        self._group_revealer.set_no_show_all(True)
        self._group_revealer.connect("notify::child-revealed", self._on_group_revealed_changed)
        self.pack_end(self._group_revealer, False, False, 0)

    def is_dragging_stack(self) -> bool:
        """Expose stack drag state so the HeaderBar group toggle can auto-open on drag-over."""
        return self._dragging_stack_id is not None

    def _build_group_sidebar(self) -> Gtk.Box:
        """Build the right-docked collapsible Kanban column grouping panel without header or counter."""
        panel = Gtk.Box(orientation=Gtk.Orientation.VERTICAL, spacing=0)
        panel.set_hexpand(False)
        panel.set_hexpand_set(True)
        panel.set_halign(Gtk.Align.END)
        panel.set_vexpand(True)
        panel.get_style_context().add_class("deck-group-sidebar")

        # Horizontal scroll container so parked columns sit side-by-side; capped at 400px when empty.
        self._group_scroll = Gtk.ScrolledWindow()
        empty_h_policy = getattr(Gtk.PolicyType, "EXTERNAL", Gtk.PolicyType.AUTOMATIC)
        self._group_scroll.set_policy(empty_h_policy, Gtk.PolicyType.NEVER)
        self._group_scroll.set_shadow_type(Gtk.ShadowType.NONE)
        self._group_scroll.set_propagate_natural_width(True)
        self._group_scroll.set_min_content_width(240)
        self._group_scroll.set_max_content_width(GROUP_EMPTY_MAX_WIDTH)
        self._group_scroll.set_hexpand(False)
        self._group_scroll.set_hexpand_set(True)
        self._group_scroll.set_vexpand(True)

        self._group_columns_box = Gtk.Box(orientation=Gtk.Orientation.HORIZONTAL, spacing=COLUMN_SPACING)
        self._group_columns_box.set_margin_start(10)
        self._group_columns_box.set_margin_end(10)
        self._group_columns_box.set_margin_top(12)
        self._group_columns_box.set_margin_bottom(12)
        self._group_columns_box.set_vexpand(True)
        self._group_scroll.add(self._group_columns_box)
        panel.pack_start(self._group_scroll, True, True, 0)

        for target in (panel, self._group_scroll, self._group_columns_box):
            target.drag_dest_set(
                Gtk.DestDefaults.ALL,
                [DRAG_TARGET_CARD],
                Gdk.DragAction.MOVE,
            )
            target.connect("drag-motion", self._on_group_drag_motion)
            target.connect("drag-leave", self._on_group_drag_leave)
            target.connect("drag-data-received", self._on_group_dropped)

        return panel

    def set_group_sidebar_open(self, expanded: bool) -> None:
        """Expand or collapse the right-hand Kanban column grouping panel."""
        self._group_sidebar_open = bool(expanded)
        if self._group_sidebar_open:
            self._group_revealer.set_visible(True)
            self._group_revealer.set_reveal_child(True)
        else:
            self._group_revealer.set_reveal_child(False)
        self._notify_group_state_changed()

    def is_group_sidebar_open(self) -> bool:
        return self._group_sidebar_open

    def _on_group_revealed_changed(self, revealer: Gtk.Revealer, _pspec) -> None:
        if not revealer.get_reveal_child() and not revealer.get_child_revealed():
            revealer.set_visible(False)

    def _notify_group_state_changed(self) -> None:
        if self._on_group_state_changed is not None:
            self._on_group_state_changed(self._group_sidebar_open, len(self._grouped_stack_ids))

    def _on_group_drag_motion(self, _widget, ctx: Gdk.DragContext, _x: int, _y: int, time: int) -> bool:
        if self._dragging_stack_id is not None:
            self._cancel_gap_clear_timer()
            self._group_sidebar.get_style_context().add_class("deck-group-drop")
            if not self._grouped_stack_ids:
                self._set_active_stack_drop_target(None)
            else:
                self._set_active_stack_drop_target(("group", len(self._grouped_stack_ids)))
            Gdk.drag_status(ctx, Gdk.DragAction.MOVE, time)
            return True
        Gdk.drag_status(ctx, Gdk.DragAction.DEFAULT, time)
        return False

    def _on_group_drag_leave(self, _widget, _ctx, _time: int) -> None:
        self._group_sidebar.get_style_context().remove_class("deck-group-drop")
        if self._dragging_stack_id is not None:
            self._schedule_gap_clear()

    def _on_group_dropped(
        self,
        _widget,
        _ctx,
        _x: int,
        _y: int,
        selection: Gtk.SelectionData,
        _info: int,
        _time: int,
    ) -> None:
        self._group_sidebar.get_style_context().remove_class("deck-group-drop")
        chosen_slot = (
            self._active_stack_drop_target[1]
            if self._active_stack_drop_target is not None
            and self._active_stack_drop_target[0] == "group"
            else None
        )
        self._finish_stack_drag()
        if self._board_id is None:
            return
        text = selection.get_text()
        if not text:
            return
        try:
            data = json.loads(text)
        except (ValueError, TypeError):
            return
        if data.get("type") != "stack":
            return
        try:
            source_stack_id = int(data["stack_id"])
        except (ValueError, KeyError, TypeError):
            return
        self._sync.park_stack_in_group(self._board_id, source_stack_id, insert_slot=chosen_slot)

    def get_segment_widgets(self) -> list[tuple[str, Gtk.Widget, str]]:
        """Expose stack, grouping column, and card UI widgets for internal segment numbering overlay."""
        return list(self._segment_entries)

    def _update_center_max_width(self) -> None:
        count = max(1, len(self._ordered_stack_ids))
        gap_extra = (
            STACK_DROP_GAP_WIDTH + COLUMN_SPACING * 2
            if self._active_stack_drop_target is not None
            and self._active_stack_drop_target[0] == "main"
            else 0
        )
        max_group_w = count * MAX_COLUMN_WIDTH + max(0, count - 1) * COLUMN_SPACING + gap_extra
        self._center_bin.set_max_width(max_group_w)

    def _cancel_gap_clear_timer(self) -> None:
        if self._stack_gap_clear_timer_id is not None:
            GLib.source_remove(self._stack_gap_clear_timer_id)
            self._stack_gap_clear_timer_id = None

    def _schedule_gap_clear(self) -> None:
        self._cancel_gap_clear_timer()
        self._stack_gap_clear_timer_id = GLib.timeout_add(180, self._clear_stack_drop_gap_idle)

    def _clear_stack_drop_gap_idle(self) -> bool:
        self._stack_gap_clear_timer_id = None
        self._set_active_stack_drop_target(None)
        return GLib.SOURCE_REMOVE

    def _set_active_stack_drop_target(self, target: tuple[str, int] | None) -> None:
        if target is not None and self._dragging_stack_id is not None:
            zone, slot_idx = target
            zone_ids = self._ordered_stack_ids if zone == "main" else self._grouped_stack_ids
            if self._dragging_stack_id in zone_ids:
                src_idx = zone_ids.index(self._dragging_stack_id)
                # Suppress no-op gaps directly adjacent to the dragged column's own current slot.
                if slot_idx == src_idx or slot_idx == src_idx + 1:
                    target = None

        if target == self._active_stack_drop_target:
            return
        self._active_stack_drop_target = target
        for zone_name, gaps in self._stack_gap_widgets_by_zone.items():
            for idx, gap in enumerate(gaps):
                gap.set_visible(target is not None and target[0] == zone_name and idx == target[1])
        self._update_center_max_width()

    def _build_stack_drop_gap(
        self,
        board_id: int,
        slot_idx: int,
        stack_ids: list[int],
        zone: str = "main",
    ) -> Gtk.Box:
        gap = Gtk.Box(orientation=Gtk.Orientation.VERTICAL, spacing=0)
        gap.set_size_request(STACK_DROP_GAP_WIDTH, -1)
        gap.set_vexpand(True)
        gap.get_style_context().add_class("deck-stack-drop-gap")
        gap.set_no_show_all(True)
        gap.set_visible(False)

        gap.drag_dest_set(
            Gtk.DestDefaults.ALL,
            [DRAG_TARGET_CARD],
            Gdk.DragAction.MOVE,
        )
        gap.connect("drag-motion", self._on_gap_drag_motion, zone, slot_idx)
        gap.connect("drag-leave", self._on_gap_drag_leave)
        gap.connect("drag-data-received", self._on_gap_dropped, board_id, zone, slot_idx, stack_ids)
        return gap

    def _cancel_card_gap_clear_timer(self) -> None:
        if self._card_gap_clear_timer_id is not None:
            GLib.source_remove(self._card_gap_clear_timer_id)
            self._card_gap_clear_timer_id = None

    def _schedule_card_gap_clear(self) -> None:
        self._cancel_card_gap_clear_timer()
        self._card_gap_clear_timer_id = GLib.timeout_add(180, self._clear_card_drop_gap_idle)

    def _clear_card_drop_gap_idle(self) -> bool:
        self._card_gap_clear_timer_id = None
        self._set_active_card_drop_target(None)
        return GLib.SOURCE_REMOVE

    def _set_active_card_drop_target(self, target: tuple[int, str, int] | None) -> None:
        if target is not None and self._dragging_card_info is not None:
            src_stack_id, src_card_id = self._dragging_card_info
            tgt_stack_id, tgt_section, slot_idx = target
            if src_stack_id == tgt_stack_id:
                section_ids = self._stack_section_card_ids.get((tgt_stack_id, tgt_section), [])
                if src_card_id in section_ids:
                    src_idx = section_ids.index(src_card_id)
                    if slot_idx == src_idx or slot_idx == src_idx + 1:
                        target = None

        if target == self._active_card_drop_target:
            return
        self._active_card_drop_target = target
        for (sid, sec), gap_rows in self._card_gap_rows.items():
            for idx, gap_row in enumerate(gap_rows):
                gap_row.set_visible(
                    target is not None
                    and target[0] == sid
                    and target[1] == sec
                    and idx == target[2]
                )
        for sid, clarify_box in self._clarify_boxes.items():
            ctx = clarify_box.get_style_context()
            if target is not None and target[0] == sid and target[1] == "clarify":
                ctx.add_class("deck-clarify-zone-drop")
            else:
                ctx.remove_class("deck-clarify-zone-drop")

    def _build_card_drop_gap_row(
        self,
        board_id: int,
        stack_id: int,
        section: str,
        slot_idx: int,
        ordered_card_ids: list[int],
    ) -> Gtk.ListBoxRow:
        gap_row = Gtk.ListBoxRow()
        gap_row.set_activatable(False)
        gap_row.set_selectable(False)
        gap_row.set_can_focus(False)

        gap_box = Gtk.Box(orientation=Gtk.Orientation.HORIZONTAL, spacing=0)
        gap_box.set_size_request(-1, CARD_DROP_GAP_HEIGHT)
        gap_box.get_style_context().add_class(
            "deck-card-drop-gap-clarify" if section == "clarify" else "deck-card-drop-gap"
        )
        gap_row.add(gap_box)
        gap_row.show_all()
        gap_row.set_no_show_all(True)
        gap_row.set_visible(False)

        gap_row.drag_dest_set(
            Gtk.DestDefaults.ALL,
            [DRAG_TARGET_CARD],
            Gdk.DragAction.MOVE,
        )
        gap_row.connect("drag-motion", self._on_card_gap_drag_motion, stack_id, section, slot_idx)
        gap_row.connect("drag-leave", self._on_card_gap_drag_leave)
        gap_row.connect(
            "drag-data-received",
            self._on_card_gap_dropped,
            board_id,
            stack_id,
            section,
            slot_idx,
            ordered_card_ids,
        )
        return gap_row

    def _format_local_datetime(self, raw: str | None) -> str:
        """Convert an ISO-8601 UTC/local timestamp into compact localized date/time text."""
        if not raw:
            return ""
        text = str(raw).strip()
        if not text:
            return ""
        is_german = self._tr._("Due") == "Fällig"
        date_fmt = "%d.%m.%Y" if is_german else "%Y-%m-%d"
        try:
            normalized = text.replace("Z", "+00:00")
            parsed = datetime.fromisoformat(normalized)
            if parsed.tzinfo is not None:
                parsed = parsed.astimezone()
            if "T" in text or " " in text:
                return parsed.strftime(f"{date_fmt} %H:%M")
            return parsed.strftime(date_fmt)
        except ValueError:
            return text[:16].replace("T", " ")

    @staticmethod
    def _pick_icon_name(*candidates: str) -> str:
        """Return the first symbolic icon name available in the active Mint/GTK icon theme."""
        theme = Gtk.IconTheme.get_default()
        if theme is not None:
            for name in candidates:
                if theme.has_icon(name):
                    return name
        return candidates[-1]

    @staticmethod
    def _build_vertical_dots_icon() -> Gtk.Box:
        """Render a strictly vertical three-dot glyph (⋮) independent of icon theme orientation."""
        dots_box = Gtk.Box(orientation=Gtk.Orientation.VERTICAL, spacing=2)
        dots_box.set_valign(Gtk.Align.CENTER)
        dots_box.set_halign(Gtk.Align.CENTER)
        dots_box.get_style_context().add_class("deck-vdots")
        for _ in range(3):
            dot = Gtk.Box(orientation=Gtk.Orientation.HORIZONTAL, spacing=0)
            dot.set_size_request(3, 3)
            dot.set_halign(Gtk.Align.CENTER)
            dot.set_valign(Gtk.Align.CENTER)
            dot.get_style_context().add_class("deck-vdot")
            dots_box.pack_start(dot, False, False, 0)
        return dots_box

    @staticmethod
    def _normalize_hex6(raw: Any, fallback: str = "317CCC") -> str:
        text = str(raw or "").strip().lstrip("#").upper()
        if len(text) == 6 and all(ch in "0123456789ABCDEF" for ch in text):
            return text
        return fallback

    @staticmethod
    def _tag_contrast_fg(hex6: str) -> str:
        r = int(hex6[0:2], 16) / 255.0
        g = int(hex6[2:4], 16) / 255.0
        b = int(hex6[4:6], 16) / 255.0
        luminance = 0.299 * r + 0.587 * g + 0.114 * b
        return "#1f2328" if luminance > 0.62 else "#ffffff"

    def _sync_tag_css(self, stacks: list[dict[str, Any]]) -> None:
        """Load dynamic CSS classes for all Nextcloud Deck tag colors present in the board."""
        hex_colors: set[str] = set()
        for stack in stacks:
            for card in stack.get("cards") or []:
                for lbl in card.get("labels") or []:
                    if isinstance(lbl, dict):
                        hex_colors.add(self._normalize_hex6(lbl.get("color")))
        if not hex_colors:
            return
        rules: list[str] = []
        for hex6 in sorted(hex_colors):
            fg = self._tag_contrast_fg(hex6)
            rules.append(
                f".deck-tag-c-{hex6} {{ background-color: #{hex6}; color: {fg}; }}"
            )
        self._tag_css_provider.load_from_data("\\n".join(rules).encode("utf-8"))

    def set_boards(self, boards: list[dict[str, Any]]) -> None:
        """Keep the list of available boards synchronized for cross-board card moves."""
        self._boards = list(boards)

    def get_first_stack_id(self) -> int | None:
        """Return the ID of the leftmost stack in the active board."""
        if not self._stacks_data:
            return None
        ordered = sorted(self._stacks_data, key=lambda s: int(s.get("order", 0)))
        return int(ordered[0]["id"])

    def set_filter_query(self, query: str) -> None:
        """Re-render columns filtered by title or description substring."""
        self._filter_query = query
        if self._board_id is not None:
            self.render_stacks(self._board_id, self._stacks_data)

    def open_create_stack_dialog(self) -> None:
        """Open the stack creation dialog for the currently active board."""
        if self._board_id is None:
            return
        self._open_create_stack_dialog(self._board_id, len(self._stacks_data))

    def render_stacks(self, board_id: int, stacks: list[dict[str, Any]]) -> None:
        """Rebuild centered max-600px main columns and horizontal side-by-side grouped columns."""
        self._board_id = board_id
        self._stacks_data = stacks
        # Reset transient pointer/drag state so rebuilding mid-drop can never lock out clicks.
        self._dragging_card = False
        self._dragging_card_info = None
        self._dragging_card_box = None
        self._active_card_drop_target = None
        self._cancel_card_gap_clear_timer()
        self._dragging_stack_id = None
        self._dragging_column_widget = None
        self._active_stack_drop_target = None
        self._cancel_gap_clear_timer()
        self._press_state = None
        self._card_widgets.clear()
        self._card_scroll_targets.clear()
        self._card_stack_map.clear()
        self._card_gap_rows.clear()
        self._stack_card_ids.clear()
        self._stack_section_card_ids.clear()
        self._stack_active_counts.clear()
        self._stack_wip_limits.clear()
        self._clarify_boxes.clear()
        self._segment_entries.clear()
        self._stack_gap_widgets_by_zone = {"main": [], "group": []}

        for child in self._columns_box.get_children():
            self._columns_box.remove(child)
            child.destroy()

        for child in self._group_columns_box.get_children():
            self._group_columns_box.remove(child)
            child.destroy()

        # Reset horizontal size group so equal-width sizing matches the freshly built columns.
        self._column_size_group = Gtk.SizeGroup(mode=Gtk.SizeGroupMode.HORIZONTAL)
        self._sync_tag_css(stacks)

        ordered_all = sorted(stacks, key=lambda s: int(s.get("order", 0)))
        existing_ids = {int(s["id"]) for s in ordered_all}
        persisted_grouped = [
            sid for sid in self._sync.get_grouped_stack_ids(board_id) if sid in existing_ids
        ]
        grouped_set = set(persisted_grouped)
        stack_by_id = {int(s["id"]): s for s in ordered_all}

        main_stacks = [s for s in ordered_all if int(s["id"]) not in grouped_set]
        grouped_stacks = [stack_by_id[sid] for sid in persisted_grouped if sid in stack_by_id]

        main_stack_ids = [int(s["id"]) for s in main_stacks]
        self._ordered_stack_ids = list(main_stack_ids)
        self._grouped_stack_ids = list(persisted_grouped)

        if main_stacks:
            # Interleave N+1 drop-gap slots with N equal-width columns: [gap0, col0, gap1, col1, ..., gapN].
            first_gap = self._build_stack_drop_gap(board_id, 0, main_stack_ids, zone="main")
            self._stack_gap_widgets_by_zone["main"].append(first_gap)
            self._columns_box.pack_start(first_gap, False, False, 0)

            for idx, stack in enumerate(main_stacks):
                column = self._build_stack_column(board_id, stack, idx, main_stack_ids, zone="main")
                self._column_size_group.add_widget(column)
                self._columns_box.pack_start(column, True, True, 0)

                after_gap = self._build_stack_drop_gap(board_id, idx + 1, main_stack_ids, zone="main")
                self._stack_gap_widgets_by_zone["main"].append(after_gap)
                self._columns_box.pack_start(after_gap, False, False, 0)
        elif grouped_stacks:
            # Empty main Kanban drop zone when all columns are currently parked on the right.
            empty_drop = Gtk.Box(orientation=Gtk.Orientation.VERTICAL, spacing=6)
            empty_drop.set_hexpand(True)
            empty_drop.set_vexpand(True)
            empty_drop.set_valign(Gtk.Align.CENTER)
            empty_drop.set_halign(Gtk.Align.CENTER)
            empty_drop.get_style_context().add_class("deck-main-empty-drop")
            empty_lbl = Gtk.Label(label=self._tr._("Drag a parked column here to restore it"))
            empty_lbl.set_justify(Gtk.Justification.CENTER)
            empty_lbl.set_line_wrap(True)
            empty_drop.pack_start(empty_lbl, False, False, 0)
            empty_drop.drag_dest_set(
                Gtk.DestDefaults.ALL,
                [DRAG_TARGET_CARD],
                Gdk.DragAction.MOVE,
            )
            empty_drop.connect("drag-motion", self._on_gap_drag_motion, "main", 0)
            empty_drop.connect("drag-data-received", self._on_gap_dropped, board_id, "main", 0, main_stack_ids)
            self._columns_box.pack_start(empty_drop, True, True, 0)

        # Populate the collapsible right-hand Kanban Column Group sidebar horizontally side-by-side.
        if self._group_sidebar_open:
            self._segment_entries.append(("group-sidebar", self._group_sidebar, "tr"))

        if not grouped_stacks:
            empty_h_policy = getattr(Gtk.PolicyType, "EXTERNAL", Gtk.PolicyType.AUTOMATIC)
            self._group_scroll.set_policy(empty_h_policy, Gtk.PolicyType.NEVER)
            self._group_scroll.set_min_content_width(240)
            self._group_scroll.set_max_content_width(GROUP_EMPTY_MAX_WIDTH)
            self._group_sidebar.set_size_request(-1, -1)
            empty_box = Gtk.Box(orientation=Gtk.Orientation.VERTICAL, spacing=4)
            empty_box.set_hexpand(True)
            empty_box.set_valign(Gtk.Align.CENTER)
            empty_box.get_style_context().add_class("deck-group-empty")
            hint_lbl = Gtk.Label(label=self._tr._("Drag a column here to park it"))
            hint_lbl.set_justify(Gtk.Justification.CENTER)
            hint_lbl.set_line_wrap(True)
            hint_lbl.set_line_wrap_mode(Pango.WrapMode.WORD_CHAR)
            hint_lbl.set_width_chars(32)
            hint_lbl.set_max_width_chars(36)
            empty_box.pack_start(hint_lbl, False, False, 0)
            self._group_columns_box.pack_start(empty_box, True, True, 0)
        else:
            desired_group_w = min(max(304, len(grouped_stacks) * 296 + 24), 640)
            self._group_scroll.set_policy(Gtk.PolicyType.AUTOMATIC, Gtk.PolicyType.NEVER)
            self._group_scroll.set_min_content_width(min(desired_group_w, 304))
            self._group_scroll.set_max_content_width(desired_group_w)
            self._group_sidebar.set_size_request(desired_group_w, -1)

            group_first_gap = self._build_stack_drop_gap(board_id, 0, persisted_grouped, zone="group")
            self._stack_gap_widgets_by_zone["group"].append(group_first_gap)
            self._group_columns_box.pack_start(group_first_gap, False, False, 0)

            for idx, parked_stack in enumerate(grouped_stacks):
                parked_col = self._build_stack_column(
                    board_id,
                    parked_stack,
                    idx,
                    persisted_grouped,
                    zone="group",
                )
                parked_col.set_size_request(GROUP_COLUMN_MIN_WIDTH, -1)
                self._group_columns_box.pack_start(parked_col, False, False, 0)

                group_after_gap = self._build_stack_drop_gap(
                    board_id,
                    idx + 1,
                    persisted_grouped,
                    zone="group",
                )
                self._stack_gap_widgets_by_zone["group"].append(group_after_gap)
                self._group_columns_box.pack_start(group_after_gap, False, False, 0)

        self._update_center_max_width()
        self._main_area.show_all()
        self._group_sidebar.show_all()
        self._notify_group_state_changed()
        if self._on_layout_changed is not None:
            GLib.idle_add(self._notify_layout_changed)

    def _build_stack_menu_button(
        self,
        board_id: int,
        stack: dict[str, Any],
        is_grouped: bool = False,
    ) -> Gtk.MenuButton:
        """Build a strictly vertical three-dots dropdown consolidating Add Card, Edit, Group/Restore, and Delete."""
        stack_id = int(stack["id"])
        menu_btn = Gtk.MenuButton()
        menu_btn.set_relief(Gtk.ReliefStyle.NONE)
        menu_btn.set_can_focus(False)
        menu_btn.set_tooltip_text(self._tr._("Column Actions"))
        menu_btn.add(self._build_vertical_dots_icon())

        popover = Gtk.Popover.new(menu_btn)
        popover.set_position(Gtk.PositionType.BOTTOM)
        popover.get_style_context().add_class("deck-column-menu-popover")

        menu_box = Gtk.Box(orientation=Gtk.Orientation.VERTICAL, spacing=2)

        def _make_item(icon_name: str, label_text: str, callback, destructive: bool = False) -> Gtk.Button:
            btn = Gtk.Button()
            btn.set_relief(Gtk.ReliefStyle.NONE)
            btn.set_can_focus(False)
            btn.get_style_context().add_class("deck-column-menu-item")
            if destructive:
                btn.get_style_context().add_class("deck-column-menu-destructive")
            row_box = Gtk.Box(orientation=Gtk.Orientation.HORIZONTAL, spacing=8)
            img = Gtk.Image.new_from_icon_name(icon_name, Gtk.IconSize.MENU)
            lbl = Gtk.Label(label=label_text)
            lbl.set_xalign(0.0)
            row_box.pack_start(img, False, False, 0)
            row_box.pack_start(lbl, True, True, 0)
            btn.add(row_box)

            def _on_click(_b) -> None:
                popover.popdown()
                callback()

            btn.connect("clicked", _on_click)
            return btn

        menu_box.pack_start(
            _make_item(
                "list-add-symbolic",
                self._tr._("New Card"),
                lambda: self.open_create_card_dialog(board_id, stack_id),
            ),
            False,
            False,
            0,
        )
        menu_box.pack_start(
            _make_item(
                "document-edit-symbolic",
                self._tr._("Edit Stack"),
                lambda: self._open_edit_stack_dialog(board_id, stack),
            ),
            False,
            False,
            0,
        )
        if is_grouped:
            menu_box.pack_start(
                _make_item(
                    self._pick_icon_name("pan-start-symbolic", "go-previous-symbolic"),
                    self._tr._("Restore to Board"),
                    lambda: self._sync.unpark_stack_from_group(board_id, stack_id),
                ),
                False,
                False,
                0,
            )
        else:
            menu_box.pack_start(
                _make_item(
                    self._pick_icon_name("pan-end-symbolic", "go-next-symbolic"),
                    self._tr._("Park in Column Group"),
                    lambda: self._sync.park_stack_in_group(board_id, stack_id),
                ),
                False,
                False,
                0,
            )

        menu_box.pack_start(Gtk.Separator(orientation=Gtk.Orientation.HORIZONTAL), False, False, 2)
        menu_box.pack_start(
            _make_item(
                "user-trash-symbolic",
                self._tr._("Delete Stack"),
                lambda: self._sync.delete_stack(board_id=board_id, stack_id=stack_id),
                destructive=True,
            ),
            False,
            False,
            0,
        )

        menu_box.show_all()
        popover.add(menu_box)
        menu_btn.set_popover(popover)
        return menu_btn

    def _notify_layout_changed(self) -> bool:
        if self._on_layout_changed is not None:
            self._on_layout_changed()
        return GLib.SOURCE_REMOVE

    def _build_stack_column(
        self,
        board_id: int,
        stack: dict[str, Any],
        stack_index: int,
        stack_ids: list[int],
        zone: str = "main",
    ) -> Gtk.Box:
        stack_id = int(stack["id"])
        wip_limit = int(stack.get("wipLimit") or 0)
        has_wip_split = wip_limit > 0
        raw_cards = stack.get("cards") or []
        cards = sorted(
            [c for c in raw_cards if not c.get("archived") and self._matches_filter(c)],
            key=lambda c: int(c.get("order", 0)),
        )
        clarify_flag_ids = self._sync.get_clarify_card_ids() if has_wip_split else set()
        if has_wip_split:
            non_clarify = [c for c in cards if int(c["id"]) not in clarify_flag_ids]
            explicit_clarify = [c for c in cards if int(c["id"]) in clarify_flag_ids]
            active_cards = non_clarify[:wip_limit]
            clarify_cards = non_clarify[wip_limit:] + explicit_clarify
        else:
            active_cards = cards
            clarify_cards = []

        display_cards = active_cards + clarify_cards
        ordered_card_ids = [int(c["id"]) for c in display_cards]
        active_card_ids = [int(c["id"]) for c in active_cards]
        clarify_card_ids = [int(c["id"]) for c in clarify_cards]

        self._stack_card_ids[stack_id] = list(ordered_card_ids)
        self._stack_section_card_ids[(stack_id, "active")] = list(active_card_ids)
        self._stack_section_card_ids[(stack_id, "clarify")] = list(clarify_card_ids)
        self._stack_active_counts[stack_id] = len(active_cards)
        self._stack_wip_limits[stack_id] = wip_limit

        # Column keeps clean neutral styling; only the lower "Zu klären" zone is color-highlighted.
        column = Gtk.Box(orientation=Gtk.Orientation.VERTICAL, spacing=0)
        column.set_hexpand(zone == "main")
        column.set_vexpand(True)
        column.get_style_context().add_class("deck-column")

        # Two-row column header styled with the live GTK window-frame color.
        header_box = Gtk.Box(orientation=Gtk.Orientation.VERTICAL, spacing=4)
        header_box.get_style_context().add_class("deck-column-header")

        # Row 1: Full-width centered column title with inline card/WIP count.
        drag_title_event = Gtk.EventBox()
        drag_title_event.set_visible_window(False)
        drag_title_event.set_above_child(True)
        drag_title_event.set_hexpand(True)
        drag_title_event.add_events(
            Gdk.EventMask.BUTTON_PRESS_MASK
            | Gdk.EventMask.BUTTON_RELEASE_MASK
            | Gdk.EventMask.POINTER_MOTION_MASK
        )
        drag_title_event.set_tooltip_text(self._tr._("Drag to reorder stack"))
        drag_title_event.connect("realize", self._on_set_grab_cursor)

        count_suffix = f"({len(cards)}/{wip_limit})" if wip_limit > 0 else f"({len(cards)})"
        title_lbl = Gtk.Label(label=f"{stack.get('title', '')} {count_suffix}")
        title_lbl.set_xalign(0.5)
        title_lbl.set_halign(Gtk.Align.CENTER)
        title_lbl.set_hexpand(True)
        title_lbl.set_justify(Gtk.Justification.CENTER)
        title_lbl.set_line_wrap(True)
        title_lbl.set_line_wrap_mode(Pango.WrapMode.WORD_CHAR)
        title_lbl.set_width_chars(1)
        title_lbl.set_max_width_chars(24)
        title_lbl.get_style_context().add_class("deck-column-title")
        drag_title_event.add(title_lbl)

        drag_title_event.drag_source_set(
            Gdk.ModifierType.BUTTON1_MASK,
            [DRAG_TARGET_CARD],
            Gdk.DragAction.MOVE,
        )
        drag_title_event.connect("drag-begin", self._on_stack_drag_begin, stack_id, column)
        drag_title_event.connect("drag-end", self._on_stack_drag_end)
        drag_title_event.connect("drag-failed", self._on_stack_drag_failed)
        drag_title_event.connect("drag-data-get", self._on_stack_drag_get, board_id, stack_id)
        header_box.pack_start(drag_title_event, False, True, 0)

        # Row 2: Column drag icon on the left, management actions on the right.
        actions_row = Gtk.Box(orientation=Gtk.Orientation.HORIZONTAL, spacing=4)

        drag_icon_event = Gtk.EventBox()
        drag_icon_event.set_visible_window(False)
        drag_icon_event.set_above_child(True)
        drag_icon_event.add_events(
            Gdk.EventMask.BUTTON_PRESS_MASK
            | Gdk.EventMask.BUTTON_RELEASE_MASK
            | Gdk.EventMask.POINTER_MOTION_MASK
        )
        drag_icon_event.set_tooltip_text(self._tr._("Drag to reorder stack"))
        drag_icon_event.connect("realize", self._on_set_grab_cursor)

        col_icon_name = self._pick_icon_name(
            "view-column-symbolic",
            "view-dual-symbolic",
            "view-list-symbolic",
        )
        col_icon = Gtk.Image.new_from_icon_name(col_icon_name, Gtk.IconSize.MENU)
        col_icon.set_opacity(0.72)
        col_icon.set_halign(Gtk.Align.START)
        drag_icon_event.add(col_icon)

        drag_icon_event.drag_source_set(
            Gdk.ModifierType.BUTTON1_MASK,
            [DRAG_TARGET_CARD],
            Gdk.DragAction.MOVE,
        )
        drag_icon_event.connect("drag-begin", self._on_stack_drag_begin, stack_id, column)
        drag_icon_event.connect("drag-end", self._on_stack_drag_end)
        drag_icon_event.connect("drag-failed", self._on_stack_drag_failed)
        drag_icon_event.connect("drag-data-get", self._on_stack_drag_get, board_id, stack_id)
        actions_row.pack_start(drag_icon_event, True, True, 0)

        # Consolidated strictly vertical three-dots dropdown (Add Card, Edit Stack, Park/Restore, Delete Stack).
        menu_btn = self._build_stack_menu_button(board_id, stack, is_grouped=(zone == "group"))
        actions_row.pack_end(menu_btn, False, False, 0)

        header_box.pack_start(actions_row, False, False, 0)
        column.pack_start(header_box, False, False, 0)

        # Allow plugins (e.g., wip_limits) to annotate stack headers.
        self._plugins.dispatch(
            "on_stack_render",
            stack=stack,
            card_count=len(cards),
            header_widget=actions_row,
        )

        body_box = Gtk.Box(orientation=Gtk.Orientation.VERTICAL, spacing=6)
        body_box.get_style_context().add_class("deck-column-body")
        body_box.set_vexpand(True)

        self._segment_entries.append(("stack-header", header_box, "tl"))
        self._segment_entries.append(("stack-body", body_box, "br"))

        list_scroll = Gtk.ScrolledWindow()
        list_scroll.set_policy(Gtk.PolicyType.NEVER, Gtk.PolicyType.AUTOMATIC)
        list_scroll.set_shadow_type(Gtk.ShadowType.NONE)
        list_scroll.get_style_context().add_class("deck-column-scroll")
        list_scroll.set_vexpand(True)
        list_scroll.get_vadjustment().connect(
            "value-changed", lambda *_: self._notify_layout_changed()
        )

        column_content = Gtk.Box(orientation=Gtk.Orientation.VERTICAL, spacing=4)
        column_content.set_vexpand(True)

        listbox = Gtk.ListBox()
        listbox.get_style_context().add_class("deck-card-list")
        listbox.set_selection_mode(Gtk.SelectionMode.NONE)
        listbox.set_vexpand(not has_wip_split)

        # Register column, header, drag handles, and active listbox as drop targets for the active WIP zone.
        for drop_widget in (column, header_box, drag_title_event, drag_icon_event, actions_row, listbox):
            drop_widget.drag_dest_set(
                Gtk.DestDefaults.ALL,
                [DRAG_TARGET_CARD],
                Gdk.DragAction.MOVE,
            )
            drop_widget.connect(
                "drag-data-received",
                self._on_column_dropped,
                board_id,
                stack_id,
                stack_index,
                stack_ids,
                ordered_card_ids,
                column,
                zone,
                "active",
            )
            drop_widget.connect(
                "drag-motion",
                self._on_drag_motion,
                column,
                stack_index,
                zone,
                stack_id,
                "active",
                len(active_card_ids),
            )
            drop_widget.connect("drag-leave", self._on_drag_leave, column)

        # Populate Upper Active WIP zone: [gap0, card0, gap1, ..., gapA].
        active_gap_rows: list[Gtk.ListBoxRow] = []
        first_active_gap = self._build_card_drop_gap_row(
            board_id, stack_id, "active", 0, ordered_card_ids
        )
        active_gap_rows.append(first_active_gap)
        listbox.add(first_active_gap)

        for card_idx, card in enumerate(active_cards):
            row = self._build_card_row(
                board_id,
                stack_id,
                stack_index,
                column,
                card,
                card_idx,
                ordered_card_ids,
                stack_ids,
                zone=zone,
                section="active",
            )
            listbox.add(row)
            self._card_stack_map[int(card["id"])] = stack_id
            self._card_scroll_targets[int(card["id"])] = (list_scroll, column_content, row)

            after_gap = self._build_card_drop_gap_row(
                board_id, stack_id, "active", card_idx + 1, ordered_card_ids
            )
            active_gap_rows.append(after_gap)
            listbox.add(after_gap)

        self._card_gap_rows[(stack_id, "active")] = active_gap_rows
        column_content.pack_start(listbox, not has_wip_split, True, 0)

        # Split lower section at the WIP boundary: color-highlighted "Zu klären" clarification zone.
        if has_wip_split:
            clarify_box = Gtk.Box(orientation=Gtk.Orientation.VERTICAL, spacing=4)
            clarify_box.get_style_context().add_class("deck-clarify-zone")
            if clarify_cards:
                clarify_box.get_style_context().add_class("deck-clarify-zone-active")
            self._clarify_boxes[stack_id] = clarify_box

            clarify_header = Gtk.Box(orientation=Gtk.Orientation.HORIZONTAL, spacing=6)
            clarify_header.get_style_context().add_class("deck-clarify-header")
            clarify_icon = Gtk.Image.new_from_icon_name(
                self._pick_icon_name("dialog-warning-symbolic", "dialog-question-symbolic"),
                Gtk.IconSize.MENU,
            )
            clarify_title = Gtk.Label(label=self._tr._("To Clarify"))
            clarify_title.set_xalign(0.0)
            clarify_title.get_style_context().add_class("deck-clarify-title")
            clarify_header.pack_start(clarify_icon, False, False, 0)
            clarify_header.pack_start(clarify_title, True, True, 0)
            if clarify_cards:
                clarify_count = Gtk.Label(label=str(len(clarify_cards)))
                clarify_count.get_style_context().add_class("deck-clarify-count")
                clarify_header.pack_end(clarify_count, False, False, 0)
            clarify_box.pack_start(clarify_header, False, False, 0)

            clarify_listbox = Gtk.ListBox()
            clarify_listbox.get_style_context().add_class("deck-card-list")
            clarify_listbox.set_selection_mode(Gtk.SelectionMode.NONE)

            clarify_gap_rows: list[Gtk.ListBoxRow] = []
            first_clarify_gap = self._build_card_drop_gap_row(
                board_id, stack_id, "clarify", 0, ordered_card_ids
            )
            clarify_gap_rows.append(first_clarify_gap)
            clarify_listbox.add(first_clarify_gap)

            if not clarify_cards:
                hint_row = Gtk.ListBoxRow()
                hint_row.set_activatable(False)
                hint_row.set_selectable(False)
                hint_row.set_can_focus(False)
                hint_lbl = Gtk.Label(label=self._tr._("Drop cards needing clarification here"))
                hint_lbl.set_xalign(0.5)
                hint_lbl.set_line_wrap(True)
                hint_lbl.get_style_context().add_class("deck-clarify-hint")
                hint_row.add(hint_lbl)
                clarify_listbox.add(hint_row)
            else:
                for c_idx, card in enumerate(clarify_cards):
                    row = self._build_card_row(
                        board_id,
                        stack_id,
                        stack_index,
                        column,
                        card,
                        c_idx,
                        ordered_card_ids,
                        stack_ids,
                        zone=zone,
                        section="clarify",
                    )
                    clarify_listbox.add(row)
                    self._card_stack_map[int(card["id"])] = stack_id
                    self._card_scroll_targets[int(card["id"])] = (list_scroll, column_content, row)

                    after_c_gap = self._build_card_drop_gap_row(
                        board_id, stack_id, "clarify", c_idx + 1, ordered_card_ids
                    )
                    clarify_gap_rows.append(after_c_gap)
                    clarify_listbox.add(after_c_gap)

            self._card_gap_rows[(stack_id, "clarify")] = clarify_gap_rows
            clarify_box.pack_start(clarify_listbox, False, False, 0)

            for c_drop_widget in (clarify_box, clarify_header, clarify_listbox):
                c_drop_widget.drag_dest_set(
                    Gtk.DestDefaults.ALL,
                    [DRAG_TARGET_CARD],
                    Gdk.DragAction.MOVE,
                )
                c_drop_widget.connect(
                    "drag-data-received",
                    self._on_column_dropped,
                    board_id,
                    stack_id,
                    stack_index,
                    stack_ids,
                    ordered_card_ids,
                    column,
                    zone,
                    "clarify",
                )
                c_drop_widget.connect(
                    "drag-motion",
                    self._on_drag_motion,
                    column,
                    stack_index,
                    zone,
                    stack_id,
                    "clarify",
                    len(clarify_card_ids),
                )
                c_drop_widget.connect("drag-leave", self._on_drag_leave, column)

            column_content.pack_start(clarify_box, False, False, 0)

        list_scroll.add(column_content)
        body_box.pack_start(list_scroll, True, True, 0)
        column.pack_start(body_box, True, True, 0)
        return column

    def _build_card_row(
        self,
        board_id: int,
        stack_id: int,
        stack_index: int,
        column: Gtk.Box,
        card: dict[str, Any],
        card_index: int,
        ordered_card_ids: list[int],
        stack_ids: list[int],
        zone: str = "main",
        section: str = "active",
    ) -> Gtk.ListBoxRow:
        card_id = int(card["id"])
        is_expanded = card_id == self._expanded_card_id

        row = Gtk.ListBoxRow()
        row.set_activatable(False)
        row.set_selectable(False)
        row.set_can_focus(False)

        card_box = Gtk.Box(orientation=Gtk.Orientation.VERTICAL, spacing=0)
        card_box.get_style_context().add_class("deck-card")
        if is_expanded:
            card_box.get_style_context().add_class("deck-card-active")

        # Always-visible Card Header styled with the live window-frame color.
        # Action buttons sit as siblings outside header_event so clicks do not toggle accordion or drag.
        card_header = Gtk.Box(orientation=Gtk.Orientation.HORIZONTAL, spacing=4)
        card_header.get_style_context().add_class("deck-card-header")
        if is_expanded:
            card_header.get_style_context().add_class("deck-card-header-expanded")

        header_event = Gtk.EventBox()
        header_event.set_visible_window(False)
        header_event.set_above_child(True)
        header_event.set_can_focus(False)
        header_event.set_hexpand(True)
        header_event.add_events(
            Gdk.EventMask.BUTTON_PRESS_MASK
            | Gdk.EventMask.BUTTON_RELEASE_MASK
            | Gdk.EventMask.POINTER_MOTION_MASK
        )
        header_event.set_tooltip_text(
            self._tr._("Click to expand, double-click to edit, right-click for menu")
        )

        title_row = Gtk.Box(orientation=Gtk.Orientation.HORIZONTAL, spacing=6)
        title_row.set_margin_start(4)
        title_row.set_margin_end(2)
        title_row.set_margin_top(4)
        title_row.set_margin_bottom(4)

        chevron = Gtk.Image.new_from_icon_name(
            "pan-down-symbolic" if is_expanded else "pan-end-symbolic",
            Gtk.IconSize.MENU,
        )
        chevron.set_valign(Gtk.Align.START)
        title_row.pack_start(chevron, False, False, 0)

        title = Gtk.Label(label=str(card.get("title", "")))
        title.set_xalign(0.0)
        title.set_line_wrap(True)
        title.set_line_wrap_mode(Pango.WrapMode.WORD_CHAR)
        title.set_width_chars(1)
        title.set_max_width_chars(20)
        title.get_style_context().add_class("deck-card-title")
        title_row.pack_start(title, True, True, 0)

        header_event.add(title_row)
        card_header.pack_start(header_event, True, True, 0)

        # Card Edit action button (Move-to-Board / Move-to-Column live in the right-click context menu).
        edit_btn = Gtk.Button.new_from_icon_name("document-edit-symbolic", Gtk.IconSize.MENU)
        edit_btn.set_relief(Gtk.ReliefStyle.NONE)
        edit_btn.set_can_focus(False)
        edit_btn.set_valign(Gtk.Align.START)
        edit_btn.set_tooltip_text(self._tr._("Edit Deck Card"))
        edit_btn.connect(
            "clicked",
            lambda *_: self._open_edit_card_dialog(board_id, stack_id, card),
        )
        card_header.pack_start(edit_btn, False, False, 0)

        card_box.pack_start(card_header, False, False, 0)

        # Always-visible Nextcloud Deck Tags strip (positioned directly ABOVE the Due Date).
        interactive_widgets: list[Gtk.Widget] = [header_event]
        card_labels = [
            lbl
            for lbl in (card.get("labels") or [])
            if isinstance(lbl, dict) and str(lbl.get("title") or "").strip()
        ]
        if card_labels:
            tags_event = Gtk.EventBox()
            tags_event.set_visible_window(False)
            tags_event.set_above_child(True)
            tags_event.set_can_focus(False)
            tags_event.add_events(
                Gdk.EventMask.BUTTON_PRESS_MASK
                | Gdk.EventMask.BUTTON_RELEASE_MASK
                | Gdk.EventMask.POINTER_MOTION_MASK
            )
            tags_bar = Gtk.Box(orientation=Gtk.Orientation.HORIZONTAL, spacing=0)
            tags_bar.get_style_context().add_class("deck-card-tags-bar")

            tags_flow = Gtk.FlowBox()
            tags_flow.set_selection_mode(Gtk.SelectionMode.NONE)
            tags_flow.set_homogeneous(False)
            tags_flow.set_row_spacing(4)
            tags_flow.set_column_spacing(4)
            tags_flow.set_max_children_per_line(12)
            tags_flow.set_can_focus(False)
            tags_flow.set_hexpand(True)
            tags_flow.get_style_context().add_class("deck-card-tags-flow")

            for lbl in card_labels:
                hex6 = self._normalize_hex6(lbl.get("color"))
                tag_lbl = Gtk.Label(label=str(lbl.get("title", "")).strip())
                tag_lbl.set_xalign(0.0)
                tag_lbl.set_ellipsize(Pango.EllipsizeMode.END)
                tag_lbl.set_max_width_chars(24)
                tag_ctx = tag_lbl.get_style_context()
                tag_ctx.add_class("deck-card-tag")
                tag_ctx.add_class(f"deck-tag-c-{hex6}")
                tags_flow.add(tag_lbl)

            tags_bar.pack_start(tags_flow, True, True, 0)
            tags_event.add(tags_bar)
            card_box.pack_start(tags_event, False, False, 0)
            interactive_widgets.append(tags_event)

        # Always-visible Due Date strip positioned directly BELOW the Tags (Start Date removed from card view).
        due_fmt = self._format_local_datetime(card.get("duedate"))
        if due_fmt:
            schedule_event = Gtk.EventBox()
            schedule_event.set_visible_window(False)
            schedule_event.set_above_child(True)
            schedule_event.set_can_focus(False)
            schedule_event.add_events(
                Gdk.EventMask.BUTTON_PRESS_MASK
                | Gdk.EventMask.BUTTON_RELEASE_MASK
                | Gdk.EventMask.POINTER_MOTION_MASK
            )
            schedule_bar = Gtk.Box(orientation=Gtk.Orientation.HORIZONTAL, spacing=6)
            schedule_bar.get_style_context().add_class(
                "deck-card-schedule-below-tags" if card_labels else "deck-card-schedule-bar"
            )

            schedule_lbl = Gtk.Label(label=f"{self._tr._('Due')}: {due_fmt}")
            schedule_lbl.set_xalign(0.0)
            schedule_lbl.set_line_wrap(True)
            schedule_lbl.set_line_wrap_mode(Pango.WrapMode.WORD_CHAR)
            schedule_lbl.set_width_chars(1)
            schedule_lbl.set_max_width_chars(24)
            schedule_lbl.get_style_context().add_class("deck-card-schedule")
            schedule_bar.pack_start(schedule_lbl, True, True, 0)

            schedule_event.add(schedule_bar)
            card_box.pack_start(schedule_event, False, False, 0)
            interactive_widgets.append(schedule_event)

        # Collapsible Accordion Description Body (only description is hidden when collapsed).
        body_outer = Gtk.Box(orientation=Gtk.Orientation.VERTICAL, spacing=6)
        body_outer.get_style_context().add_class("deck-card-body")

        desc_event = Gtk.EventBox()
        desc_event.set_visible_window(False)
        desc_event.set_above_child(True)
        desc_event.set_can_focus(False)
        desc_event.add_events(
            Gdk.EventMask.BUTTON_PRESS_MASK
            | Gdk.EventMask.BUTTON_RELEASE_MASK
            | Gdk.EventMask.POINTER_MOTION_MASK
        )
        desc_box = Gtk.Box(orientation=Gtk.Orientation.VERTICAL, spacing=4)

        # Dispatch plugin hook (e.g., markdown_preview) to render the full card description.
        self._plugins.dispatch("on_card_render", card=card, container=desc_box)

        if not desc_box.get_children():
            description = str(card.get("description") or "").strip()
            desc_lbl = Gtk.Label(label=description if description else self._tr._("No description"))
            desc_lbl.set_xalign(0.0)
            desc_lbl.set_line_wrap(True)
            desc_lbl.set_line_wrap_mode(Pango.WrapMode.WORD_CHAR)
            desc_lbl.set_width_chars(1)
            desc_lbl.set_max_width_chars(24)
            if not description:
                desc_lbl.get_style_context().add_class("deck-card-muted")
            desc_box.pack_start(desc_lbl, False, False, 0)

        desc_event.add(desc_box)
        body_outer.pack_start(desc_event, False, False, 0)
        interactive_widgets.append(desc_event)

        # Pre-show children once, then guard body_outer with no_show_all so render_stacks().show_all()
        # respects collapsed state while expanding/collapsing remains an instant visibility flip.
        body_outer.show_all()
        body_outer.set_no_show_all(True)
        body_outer.set_visible(is_expanded)

        has_static_below = bool(card_labels or due_fmt)
        if is_expanded or has_static_below:
            card_header.get_style_context().add_class("deck-card-header-top")

        card_box.pack_start(body_outer, False, False, 0)
        row.add(card_box)

        # Register card widgets so accordion switching collapses the previous card immediately.
        self._card_widgets[card_id] = (card_box, body_outer, chevron, card_header, has_static_below)
        self._segment_entries.append(("card-header", card_header, "tl"))
        self._segment_entries.append(("card-body", body_outer, "br"))

        # Bind single-click accordion toggle, double-click edit, and Drag-and-Drop source.
        for interactive in interactive_widgets:
            interactive.drag_source_set(
                Gdk.ModifierType.BUTTON1_MASK,
                [DRAG_TARGET_CARD],
                Gdk.DragAction.MOVE,
            )
            interactive.connect("drag-begin", self._on_card_drag_begin, stack_id, card_id, card_box)
            interactive.connect("drag-end", self._on_card_drag_end)
            interactive.connect("drag-failed", self._on_card_drag_failed)
            interactive.connect("drag-data-get", self._on_card_drag_get, board_id, stack_id, card_id)
            interactive.connect(
                "button-press-event",
                self._on_card_button_press,
                board_id,
                stack_id,
                card,
            )
            interactive.connect(
                "button-release-event",
                self._on_card_button_release,
                card_id,
            )

        # Register card as a drop target for live Row-Gap card sorting and two-zone Column-Gap drops.
        for drop_target in [row, *interactive_widgets]:
            drop_target.drag_dest_set(
                Gtk.DestDefaults.ALL,
                [DRAG_TARGET_CARD],
                Gdk.DragAction.MOVE,
            )
            drop_target.connect(
                "drag-motion",
                self._on_card_drag_motion,
                card_box,
                column,
                stack_id,
                stack_index,
                card_index,
                zone,
                section,
            )
            drop_target.connect("drag-leave", self._on_card_drag_leave)
            drop_target.connect(
                "drag-data-received",
                self._on_card_dropped,
                board_id,
                stack_id,
                stack_index,
                column,
                card_id,
                card_index,
                ordered_card_ids,
                stack_ids,
                zone,
                section,
            )

        return row

    def _set_card_ui_expanded(self, card_id: int, expanded: bool) -> None:
        widgets = self._card_widgets.get(card_id)
        if widgets is None:
            return
        card_box, body_outer, chevron, card_header, has_static_below = widgets
        if expanded:
            body_outer.set_no_show_all(False)
            body_outer.show_all()
            body_outer.set_no_show_all(True)
            body_outer.set_visible(True)
        else:
            body_outer.set_visible(False)
        chevron.set_from_icon_name(
            "pan-down-symbolic" if expanded else "pan-end-symbolic",
            Gtk.IconSize.MENU,
        )
        card_ctx = card_box.get_style_context()
        header_ctx = card_header.get_style_context()
        if expanded:
            card_ctx.add_class("deck-card-active")
            header_ctx.add_class("deck-card-header-expanded")
            header_ctx.add_class("deck-card-header-top")
        else:
            card_ctx.remove_class("deck-card-active")
            header_ctx.remove_class("deck-card-header-expanded")
            if has_static_below:
                header_ctx.add_class("deck-card-header-top")
            else:
                header_ctx.remove_class("deck-card-header-top")

    def _toggle_card_expanded(self, card_id: int) -> None:
        """Enforce strict accordion behavior instantaneously: at most one card open at a time."""
        previous_id = self._expanded_card_id
        if previous_id == card_id:
            self._expanded_card_id = None
            self._set_card_ui_expanded(card_id, False)
        else:
            if previous_id is not None:
                self._set_card_ui_expanded(previous_id, False)
            self._expanded_card_id = card_id
            self._set_card_ui_expanded(card_id, True)
        if self._on_layout_changed is not None:
            GLib.idle_add(self._notify_layout_changed)

    def focus_and_expand_card(self, card_id: int) -> bool:
        """Open a searched card via accordion logic (auto-opening the right column group if needed) and scroll to it."""
        if card_id not in self._card_widgets:
            return False
        stack_id = self._card_stack_map.get(card_id)
        if stack_id is not None and stack_id in self._grouped_stack_ids and not self._group_sidebar_open:
            self.set_group_sidebar_open(True)
        previous_id = self._expanded_card_id
        if previous_id is not None and previous_id != card_id:
            self._set_card_ui_expanded(previous_id, False)
        self._expanded_card_id = card_id
        self._set_card_ui_expanded(card_id, True)
        GLib.idle_add(self._scroll_card_into_view, card_id)
        if self._on_layout_changed is not None:
            GLib.idle_add(self._notify_layout_changed)
        return True

    def _scroll_card_into_view(self, card_id: int) -> bool:
        target = self._card_scroll_targets.get(card_id)
        if target is None:
            return GLib.SOURCE_REMOVE
        list_scroll, listbox, row = target
        try:
            coords = row.translate_coordinates(listbox, 0, 0)
            row_y = coords[1] if coords is not None else row.get_allocation().y
            row_h = max(1, row.get_allocated_height())
            vadj = list_scroll.get_vadjustment()
            if vadj is not None:
                page = vadj.get_page_size()
                upper = max(0.0, vadj.get_upper() - page)
                desired = max(0.0, min(upper, float(row_y) - max(0.0, (page - row_h) / 2.0)))
                vadj.set_value(desired)
        except Exception:
            pass
        return GLib.SOURCE_REMOVE

    def _on_card_button_press(
        self,
        _widget,
        event: Gdk.EventButton,
        board_id: int,
        stack_id: int,
        card: dict[str, Any],
    ) -> bool:
        if event.button == 3 and event.type == Gdk.EventType.BUTTON_PRESS:
            self._press_state = None
            self._dragging_card = False
            self._open_card_context_menu(board_id, stack_id, card, event)
            return True
        if event.button != 1:
            return False
        card_id = int(card["id"])
        if event.type == Gdk.EventType._2BUTTON_PRESS:
            self._press_state = None
            self._dragging_card = False
            self._open_edit_card_dialog(board_id, stack_id, card)
            return True
        if event.type == Gdk.EventType.BUTTON_PRESS:
            # A fresh button press guarantees no prior drag is still in flight.
            self._dragging_card = False
            self._press_state = (card_id, float(event.x_root), float(event.y_root))
        return False

    def _open_card_context_menu(
        self,
        board_id: int,
        stack_id: int,
        card: dict[str, Any],
        event: Gdk.EventButton,
    ) -> None:
        """Show a native GTK3 right-click context menu on a card for moving and editing."""
        menu = Gtk.Menu()
        card_id = int(card["id"])

        other_boards = [
            b for b in self._boards if int(b["id"]) != board_id and not b.get("archived")
        ]
        if other_boards:
            move_board_item = Gtk.MenuItem(label=self._tr._("Move to Board"))
            boards_submenu = Gtk.Menu()
            for target_board in other_boards:
                target_board_id = int(target_board["id"])
                b_item = Gtk.MenuItem(label=str(target_board.get("title", "")))
                b_item.connect(
                    "activate",
                    lambda *_args, tbid=target_board_id: self._sync.move_card_to_board(
                        source_board_id=board_id,
                        source_stack_id=stack_id,
                        card_id=card_id,
                        target_board_id=tbid,
                    ),
                )
                boards_submenu.append(b_item)

            boards_submenu.append(Gtk.SeparatorMenuItem())
            choose_item = Gtk.MenuItem(label=self._tr._("Choose Board & Column..."))
            choose_item.connect(
                "activate",
                lambda *_args: self._open_move_to_board_dialog(board_id, stack_id, card, other_boards),
            )
            boards_submenu.append(choose_item)
            move_board_item.set_submenu(boards_submenu)
            menu.append(move_board_item)

        other_stacks = [
            s
            for s in sorted(self._stacks_data, key=lambda st: int(st.get("order", 0)))
            if int(s["id"]) != stack_id
        ]
        if other_stacks:
            move_col_item = Gtk.MenuItem(label=self._tr._("Move to Column"))
            cols_submenu = Gtk.Menu()
            for target_stack in other_stacks:
                target_stack_id = int(target_stack["id"])
                s_item = Gtk.MenuItem(label=str(target_stack.get("title", "")))
                s_item.connect(
                    "activate",
                    lambda *_args, tsid=target_stack_id: self._sync.move_card(
                        board_id,
                        stack_id,
                        card_id,
                        tsid,
                    ),
                )
                cols_submenu.append(s_item)
            move_col_item.set_submenu(cols_submenu)
            menu.append(move_col_item)

        if other_boards or other_stacks:
            menu.append(Gtk.SeparatorMenuItem())

        if self._stack_wip_limits.get(stack_id, 0) > 0:
            in_clarify = card_id in self._stack_section_card_ids.get((stack_id, "clarify"), [])
            clarify_label = (
                self._tr._("Move back to active WIP")
                if in_clarify
                else self._tr._("Move to 'To Clarify'")
            )
            clarify_item = Gtk.MenuItem(label=clarify_label)
            target_order_clarify = 0 if in_clarify else len(self._stack_card_ids.get(stack_id, []))
            clarify_item.connect(
                "activate",
                lambda *_args, cid=card_id, sid=stack_id, to=target_order_clarify, cl=not in_clarify: self._sync.move_card(
                    board_id=board_id,
                    source_stack_id=sid,
                    card_id=cid,
                    target_stack_id=sid,
                    target_order=to,
                    clarify=cl,
                ),
            )
            menu.append(clarify_item)
            menu.append(Gtk.SeparatorMenuItem())

        edit_item = Gtk.MenuItem(label=self._tr._("Edit Deck Card"))
        edit_item.connect(
            "activate",
            lambda *_args: self._open_edit_card_dialog(board_id, stack_id, card),
        )
        menu.append(edit_item)

        menu.show_all()
        self._card_context_menu = menu
        menu.popup_at_pointer(event)

    def _on_card_button_release(
        self,
        _widget,
        event: Gdk.EventButton,
        card_id: int,
    ) -> bool:
        if event.button != 1:
            return False
        press = self._press_state
        self._press_state = None
        if self._dragging_card or press is None:
            self._dragging_card = False
            return False
        pressed_card_id, start_x, start_y = press
        if pressed_card_id != card_id:
            return False
        if abs(float(event.x_root) - start_x) < 10.0 and abs(float(event.y_root) - start_y) < 10.0:
            self._toggle_card_expanded(card_id)
        return False

    @staticmethod
    def _on_set_grab_cursor(widget: Gtk.Widget) -> None:
        if isinstance(widget, Gtk.EventBox) and not widget.get_visible_window():
            return
        gdk_win = widget.get_window()
        if gdk_win is not None:
            cursor = Gdk.Cursor.new_from_name(widget.get_display(), "grab")
            if cursor is not None:
                gdk_win.set_cursor(cursor)

    def _on_stack_drag_begin(
        self,
        _widget,
        context: Gdk.DragContext,
        stack_id: int,
        column: Gtk.Box,
    ) -> None:
        self._dragging_stack_id = stack_id
        self._dragging_column_widget = column
        column.get_style_context().add_class("deck-column-dragging")
        Gtk.drag_set_icon_name(context, "view-column-symbolic", 0, 0)

    def _finish_stack_drag(self) -> None:
        self._cancel_gap_clear_timer()
        if self._dragging_column_widget is not None:
            try:
                self._dragging_column_widget.get_style_context().remove_class("deck-column-dragging")
            except Exception:
                pass
        self._group_sidebar.get_style_context().remove_class("deck-group-drop")
        self._dragging_column_widget = None
        self._dragging_stack_id = None
        self._set_active_stack_drop_target(None)

    def _on_stack_drag_end(self, _widget, _context: Gdk.DragContext) -> None:
        self._finish_stack_drag()

    def _on_stack_drag_failed(self, _widget, _context: Gdk.DragContext, _result) -> bool:
        self._finish_stack_drag()
        return False

    @staticmethod
    def _on_stack_drag_get(
        _widget,
        _ctx,
        selection: Gtk.SelectionData,
        _info: int,
        _time: int,
        board_id: int,
        stack_id: int,
    ) -> None:
        payload = json.dumps({"type": "stack", "board_id": board_id, "stack_id": stack_id})
        selection.set_text(payload, -1)

    def _compute_stack_insert_slot(
        self,
        widget: Gtk.Widget,
        x: int,
        column: Gtk.Box,
        stack_index: int,
    ) -> int:
        coords = widget.translate_coordinates(column, x, 0)
        col_x = coords[0] if coords is not None else x
        col_w = max(1, column.get_allocated_width())
        return stack_index if col_x < (col_w / 2.0) else stack_index + 1

    def _commit_stack_reorder_at_slot(
        self,
        board_id: int,
        source_stack_id: int,
        stack_ids: list[int],
        insert_slot: int,
        zone: str = "main",
    ) -> None:
        if zone == "group":
            self._sync.park_stack_in_group(board_id, source_stack_id, insert_slot=insert_slot)
            return
        # If the dragged column came from the right-hand Column Group, unpark it into this exact main slot.
        if source_stack_id in self._grouped_stack_ids or source_stack_id not in stack_ids:
            self._sync.unpark_stack_from_group(board_id, source_stack_id, insert_slot=insert_slot)
            return
        src_idx = stack_ids.index(source_stack_id)
        remaining = [sid for sid in stack_ids if sid != source_stack_id]
        target_idx = insert_slot - (1 if src_idx < insert_slot else 0)
        target_idx = max(0, min(len(remaining), target_idx))
        if target_idx == src_idx:
            return
        remaining.insert(target_idx, source_stack_id)
        full_order = remaining + [gid for gid in self._grouped_stack_ids if gid not in remaining]
        self._sync.reorder_stacks(board_id, full_order)

    def _on_gap_drag_motion(
        self,
        _widget,
        ctx: Gdk.DragContext,
        _x: int,
        _y: int,
        time: int,
        zone: str,
        slot_idx: int,
    ) -> bool:
        Gdk.drag_status(ctx, Gdk.DragAction.MOVE, time)
        if self._dragging_stack_id is not None:
            self._cancel_gap_clear_timer()
            self._set_active_stack_drop_target((zone, slot_idx))
        return True

    def _on_gap_drag_leave(self, _widget, _ctx, _time: int) -> None:
        if self._dragging_stack_id is not None:
            self._schedule_gap_clear()

    def _on_gap_dropped(
        self,
        _widget,
        _ctx,
        _x: int,
        _y: int,
        selection: Gtk.SelectionData,
        _info: int,
        _time: int,
        board_id: int,
        zone: str,
        slot_idx: int,
        stack_ids: list[int],
    ) -> None:
        self._finish_stack_drag()
        text = selection.get_text()
        if not text:
            return
        try:
            data = json.loads(text)
        except (ValueError, TypeError):
            return
        if data.get("type") != "stack":
            return
        try:
            source_stack_id = int(data["stack_id"])
        except (ValueError, KeyError, TypeError):
            return
        self._commit_stack_reorder_at_slot(board_id, source_stack_id, stack_ids, slot_idx, zone=zone)

    def _on_card_drag_begin(
        self,
        _widget,
        context: Gdk.DragContext,
        stack_id: int,
        card_id: int,
        card_box: Gtk.Box,
    ) -> None:
        self._dragging_card = True
        self._dragging_card_info = (stack_id, card_id)
        self._dragging_card_box = card_box
        self._press_state = None
        card_box.get_style_context().add_class("deck-card-dragging")
        Gtk.drag_set_icon_name(context, "view-grid-symbolic", 0, 0)

    def _finish_card_drag(self) -> None:
        self._cancel_card_gap_clear_timer()
        if self._dragging_card_box is not None:
            try:
                self._dragging_card_box.get_style_context().remove_class("deck-card-dragging")
            except Exception:
                pass
        self._dragging_card = False
        self._dragging_card_info = None
        self._dragging_card_box = None
        self._press_state = None
        self._set_active_card_drop_target(None)

    def _on_card_drag_end(self, _widget, _context: Gdk.DragContext) -> None:
        self._finish_card_drag()

    def _on_card_drag_failed(self, _widget, _context: Gdk.DragContext, _result) -> bool:
        self._finish_card_drag()
        return False

    @staticmethod
    def _on_card_drag_get(
        _widget,
        _ctx,
        selection: Gtk.SelectionData,
        _info: int,
        _time: int,
        board_id: int,
        stack_id: int,
        card_id: int,
    ) -> None:
        payload = json.dumps(
            {
                "type": "card",
                "board_id": board_id,
                "stack_id": stack_id,
                "card_id": card_id,
            }
        )
        selection.set_text(payload, -1)

    def _commit_card_move_at_slot(
        self,
        board_id: int,
        source_stack_id: int,
        source_card_id: int,
        target_stack_id: int,
        ordered_card_ids: list[int],
        insert_slot: int,
        section: str = "active",
    ) -> None:
        has_wip_split = self._stack_wip_limits.get(target_stack_id, 0) > 0
        target_clarify: bool | None = (section == "clarify") if has_wip_split else None
        active_count = self._stack_active_counts.get(target_stack_id, len(ordered_card_ids))
        full_slot = (active_count + insert_slot) if (has_wip_split and section == "clarify") else insert_slot

        if source_stack_id == target_stack_id:
            if source_card_id not in ordered_card_ids:
                return
            src_idx = ordered_card_ids.index(source_card_id)
            src_in_clarify = source_card_id in self._stack_section_card_ids.get((target_stack_id, "clarify"), [])
            remaining = [cid for cid in ordered_card_ids if cid != source_card_id]
            target_order = full_slot - (1 if src_idx < full_slot else 0)
            target_order = max(0, min(len(remaining), target_order))
            clarify_changed = target_clarify is not None and (target_clarify != src_in_clarify)
            if target_order == src_idx and not clarify_changed:
                return
        else:
            target_order = max(0, min(len(ordered_card_ids), full_slot))

        self._sync.move_card(
            board_id=board_id,
            source_stack_id=source_stack_id,
            card_id=source_card_id,
            target_stack_id=target_stack_id,
            target_order=target_order,
            clarify=target_clarify,
        )

    def _on_card_gap_drag_motion(
        self,
        _widget,
        ctx: Gdk.DragContext,
        _x: int,
        _y: int,
        time: int,
        stack_id: int,
        section: str,
        slot_idx: int,
    ) -> bool:
        Gdk.drag_status(ctx, Gdk.DragAction.MOVE, time)
        if self._dragging_card:
            self._cancel_card_gap_clear_timer()
            self._set_active_card_drop_target((stack_id, section, slot_idx))
        return True

    def _on_card_gap_drag_leave(self, _widget, _ctx, _time: int) -> None:
        if self._dragging_card:
            self._schedule_card_gap_clear()

    def _on_card_gap_dropped(
        self,
        _widget,
        _ctx,
        _x: int,
        _y: int,
        selection: Gtk.SelectionData,
        _info: int,
        _time: int,
        board_id: int,
        target_stack_id: int,
        section: str,
        slot_idx: int,
        ordered_card_ids: list[int],
    ) -> None:
        self._finish_card_drag()
        text = selection.get_text()
        if not text:
            return
        try:
            data = json.loads(text)
        except (ValueError, TypeError):
            return
        if data.get("type", "card") != "card":
            return
        try:
            source_stack_id = int(data["stack_id"])
            source_card_id = int(data["card_id"])
        except (ValueError, KeyError, TypeError):
            return
        self._commit_card_move_at_slot(
            board_id,
            source_stack_id,
            source_card_id,
            target_stack_id,
            ordered_card_ids,
            slot_idx,
            section=section,
        )

    def _on_card_drag_motion(
        self,
        widget: Gtk.Widget,
        ctx: Gdk.DragContext,
        x: int,
        y: int,
        time: int,
        card_box: Gtk.Box,
        column: Gtk.Box,
        stack_id: int,
        stack_index: int,
        card_index: int,
        zone: str,
        section: str,
    ) -> bool:
        Gdk.drag_status(ctx, Gdk.DragAction.MOVE, time)
        if self._dragging_stack_id is not None:
            self._cancel_gap_clear_timer()
            slot_idx = self._compute_stack_insert_slot(widget, x, column, stack_index)
            self._set_active_stack_drop_target((zone, slot_idx))
            return True

        self._cancel_card_gap_clear_timer()
        coords = widget.translate_coordinates(card_box, 0, y)
        card_y = coords[1] if coords is not None else y
        card_h = max(1, card_box.get_allocated_height())
        slot_idx = card_index if card_y < (card_h / 2.0) else card_index + 1
        self._set_active_card_drop_target((stack_id, section, slot_idx))
        return True

    def _on_card_drag_leave(self, _widget, _ctx, _time: int) -> None:
        if self._dragging_stack_id is not None:
            self._schedule_gap_clear()
        elif self._dragging_card:
            self._schedule_card_gap_clear()

    def _on_card_dropped(
        self,
        widget: Gtk.Widget,
        _ctx,
        x: int,
        y: int,
        selection: Gtk.SelectionData,
        _info: int,
        _time: int,
        board_id: int,
        target_stack_id: int,
        stack_index: int,
        column: Gtk.Box,
        target_card_id: int,
        card_index: int,
        ordered_card_ids: list[int],
        stack_ids: list[int],
        zone: str,
        section: str,
    ) -> None:
        text = selection.get_text()
        if not text:
            self._finish_stack_drag()
            self._finish_card_drag()
            return
        try:
            data = json.loads(text)
        except (ValueError, TypeError):
            self._finish_stack_drag()
            self._finish_card_drag()
            return

        drag_type = data.get("type", "card")
        if drag_type == "stack":
            active = self._active_stack_drop_target
            insert_slot = (
                active[1]
                if active is not None and active[0] == zone
                else self._compute_stack_insert_slot(widget, x, column, stack_index)
            )
            self._finish_stack_drag()
            try:
                source_stack_id = int(data["stack_id"])
            except (ValueError, KeyError, TypeError):
                return
            self._commit_stack_reorder_at_slot(board_id, source_stack_id, stack_ids, insert_slot, zone=zone)
            return

        if drag_type != "card":
            self._finish_card_drag()
            return

        active_card_target = self._active_card_drop_target
        insert_after = y >= (max(1, widget.get_allocated_height()) / 2.0)
        insert_slot = (
            active_card_target[2]
            if active_card_target is not None
            and active_card_target[0] == target_stack_id
            and active_card_target[1] == section
            else card_index + (1 if insert_after else 0)
        )
        self._finish_card_drag()

        try:
            source_stack_id = int(data["stack_id"])
            source_card_id = int(data["card_id"])
        except (ValueError, KeyError, TypeError):
            return

        if source_card_id == target_card_id and source_stack_id == target_stack_id:
            return

        self._commit_card_move_at_slot(
            board_id,
            source_stack_id,
            source_card_id,
            target_stack_id,
            ordered_card_ids,
            insert_slot,
            section=section,
        )

    def _on_drag_motion(
        self,
        widget: Gtk.Widget,
        ctx: Gdk.DragContext,
        x: int,
        _y: int,
        time: int,
        column: Gtk.Box,
        stack_index: int,
        zone: str,
        stack_id: int,
        section: str,
        section_card_count: int,
    ) -> bool:
        Gdk.drag_status(ctx, Gdk.DragAction.MOVE, time)
        if self._dragging_stack_id is not None:
            self._cancel_gap_clear_timer()
            slot_idx = self._compute_stack_insert_slot(widget, x, column, stack_index)
            self._set_active_stack_drop_target((zone, slot_idx))
            column.get_style_context().remove_class("deck-column-drop")
        else:
            self._cancel_card_gap_clear_timer()
            self._set_active_card_drop_target((stack_id, section, section_card_count))
            column.get_style_context().add_class("deck-column-drop")
        return True

    def _on_drag_leave(self, _widget, _ctx, _time: int, column: Gtk.Box) -> None:
        column.get_style_context().remove_class("deck-column-drop")
        if self._dragging_stack_id is not None:
            self._schedule_gap_clear()
        elif self._dragging_card:
            self._schedule_card_gap_clear()

    def _on_column_dropped(
        self,
        widget: Gtk.Widget,
        _ctx,
        x: int,
        _y: int,
        selection: Gtk.SelectionData,
        _info: int,
        _time: int,
        board_id: int,
        target_stack_id: int,
        stack_index: int,
        stack_ids: list[int],
        ordered_card_ids: list[int],
        column: Gtk.Box,
        zone: str,
        section: str = "active",
    ) -> None:
        column.get_style_context().remove_class("deck-column-drop")
        text = selection.get_text()
        if not text:
            self._finish_stack_drag()
            self._finish_card_drag()
            return
        try:
            data = json.loads(text)
        except (ValueError, TypeError):
            self._finish_stack_drag()
            self._finish_card_drag()
            return

        drag_type = data.get("type", "card")
        if drag_type == "stack":
            active = self._active_stack_drop_target
            insert_slot = (
                active[1]
                if active is not None and active[0] == zone
                else self._compute_stack_insert_slot(widget, x, column, stack_index)
            )
            self._finish_stack_drag()
            try:
                source_stack_id = int(data["stack_id"])
            except (ValueError, KeyError, TypeError):
                return
            self._commit_stack_reorder_at_slot(board_id, source_stack_id, stack_ids, insert_slot, zone=zone)
            return

        if drag_type != "card":
            self._finish_card_drag()
            return

        active_card_target = self._active_card_drop_target
        if active_card_target is not None and active_card_target[0] == target_stack_id:
            target_section = active_card_target[1]
            insert_slot = active_card_target[2]
        else:
            target_section = section
            insert_slot = len(self._stack_section_card_ids.get((target_stack_id, section), []))
        self._finish_card_drag()

        try:
            source_stack_id = int(data["stack_id"])
            source_card_id = int(data["card_id"])
        except (ValueError, KeyError, TypeError):
            return

        self._commit_card_move_at_slot(
            board_id,
            source_stack_id,
            source_card_id,
            target_stack_id,
            ordered_card_ids,
            insert_slot,
            section=target_section,
        )

    def _open_move_to_board_dialog(
        self,
        source_board_id: int,
        source_stack_id: int,
        card: dict[str, Any],
        other_boards: list[dict[str, Any]],
    ) -> None:
        """Let the user pick a destination board and stack to migrate a card."""
        dialog = Gtk.Dialog(
            title=self._tr._("Move to Board"),
            transient_for=self._parent_window,
            flags=Gtk.DialogFlags.MODAL,
        )
        dialog.set_default_size(380, 180)
        dialog.add_button(self._tr._("Cancel"), Gtk.ResponseType.CANCEL)
        move_btn = dialog.add_button(self._tr._("Move"), Gtk.ResponseType.OK)
        move_btn.get_style_context().add_class("suggested-action")
        move_btn.set_sensitive(False)

        area = dialog.get_content_area()
        area.set_spacing(10)
        area.set_margin_start(16)
        area.set_margin_end(16)
        area.set_margin_top(12)
        area.set_margin_bottom(12)

        board_lbl = Gtk.Label(label=self._tr._("Target Board"))
        board_lbl.set_xalign(0.0)
        area.pack_start(board_lbl, False, False, 0)

        board_combo = Gtk.ComboBoxText()
        for board in other_boards:
            board_combo.append(str(board["id"]), str(board.get("title", "")))
        area.pack_start(board_combo, False, False, 0)

        stack_lbl = Gtk.Label(label=self._tr._("Target Stack"))
        stack_lbl.set_xalign(0.0)
        area.pack_start(stack_lbl, False, False, 0)

        stack_combo = Gtk.ComboBoxText()
        area.pack_start(stack_combo, False, False, 0)

        dialog_alive = {"open": True}

        def _load_stacks_for_selected_board(*_args) -> None:
            active_id = board_combo.get_active_id()
            if not active_id:
                return
            selected_board_id = int(active_id)
            stack_combo.remove_all()
            stack_combo.append("", self._tr._("Loading stacks..."))
            stack_combo.set_active(0)
            move_btn.set_sensitive(False)

            def _on_stacks(stacks: list[dict[str, Any]], _err: str | None) -> None:
                if not dialog_alive["open"]:
                    return
                if board_combo.get_active_id() != str(selected_board_id):
                    return
                stack_combo.remove_all()
                ordered = sorted(stacks, key=lambda s: int(s.get("order", 0)))
                for st in ordered:
                    stack_combo.append(str(st["id"]), str(st.get("title", "")))
                if ordered:
                    stack_combo.set_active(0)
                    move_btn.set_sensitive(True)
                else:
                    stack_combo.append("", self._tr._("Target board has no stacks"))
                    stack_combo.set_active(0)
                    move_btn.set_sensitive(False)

            self._sync.fetch_board_stacks_async(selected_board_id, _on_stacks)

        board_combo.connect("changed", _load_stacks_for_selected_board)
        board_combo.set_active(0)
        dialog.show_all()

        response = dialog.run()
        dialog_alive["open"] = False
        if response == Gtk.ResponseType.OK:
            t_board = board_combo.get_active_id()
            t_stack = stack_combo.get_active_id()
            if t_board and t_stack:
                self._sync.move_card_to_board(
                    source_board_id=source_board_id,
                    source_stack_id=source_stack_id,
                    card_id=int(card["id"]),
                    target_board_id=int(t_board),
                    target_stack_id=int(t_stack),
                )
        dialog.destroy()

    def open_create_card_dialog(self, board_id: int, stack_id: int) -> None:
        """Prompt for a new card and persist it (with Nextcloud Deck tags) via POST /cards."""
        board_labels = self._sync.get_board_labels(board_id)
        dialog = CardEditorDialogGtk3(
            parent=self._parent_window,
            plugin_manager=self._plugins,
            translator=self._tr,
            board_labels=board_labels,
        )
        if dialog.run() == Gtk.ResponseType.OK:
            data = dialog.get_card_payload()
            if data["title"]:
                self._sync.create_card(
                    board_id=board_id,
                    stack_id=stack_id,
                    title=data["title"],
                    description=data["description"],
                    duedate=data["duedate"],
                    startdate=data["startdate"],
                    label_ids=data["label_ids"],
                    new_labels=data["new_labels"],
                )
        dialog.destroy()

    def _open_edit_card_dialog(
        self,
        board_id: int,
        stack_id: int,
        card: dict[str, Any],
    ) -> None:
        """Open CardEditorDialogGtk3 and submit PUT /cards/{card_id} + Nextcloud Deck label sync."""
        board_labels = self._sync.get_board_labels(board_id)
        dialog = CardEditorDialogGtk3(
            parent=self._parent_window,
            plugin_manager=self._plugins,
            translator=self._tr,
            card=card,
            board_labels=board_labels,
        )
        if dialog.run() == Gtk.ResponseType.OK:
            data = dialog.get_card_payload()
            if data["title"]:
                self._sync.update_card(
                    board_id=board_id,
                    stack_id=stack_id,
                    card=card,
                    title=data["title"],
                    description=data["description"],
                    duedate=data["duedate"],
                    startdate=data["startdate"],
                    update_dates=True,
                    label_ids=data["label_ids"],
                    new_labels=data["new_labels"],
                    update_labels=True,
                )
        dialog.destroy()

    def _open_create_stack_dialog(self, board_id: int, next_order: int) -> None:
        dialog = Gtk.Dialog(
            title=self._tr._("Add Stack"),
            transient_for=self._parent_window,
            flags=Gtk.DialogFlags.MODAL,
        )
        dialog.add_button(self._tr._("Cancel"), Gtk.ResponseType.CANCEL)
        dialog.add_button(self._tr._("Save"), Gtk.ResponseType.OK)

        area = dialog.get_content_area()
        area.set_spacing(8)
        area.set_margin_start(14)
        area.set_margin_end(14)
        area.set_margin_top(10)
        area.set_margin_bottom(10)

        entry = Gtk.Entry()
        entry.set_placeholder_text(self._tr._("Stack title"))
        area.pack_start(entry, False, False, 0)

        wip_row = Gtk.Box(orientation=Gtk.Orientation.HORIZONTAL, spacing=8)
        wip_lbl = Gtk.Label(label=self._tr._("WIP Limit (0 = unlimited)"))
        wip_lbl.set_xalign(0.0)
        wip_row.pack_start(wip_lbl, True, True, 0)

        wip_spin = Gtk.SpinButton.new_with_range(0, 99, 1)
        wip_spin.set_value(0)
        wip_row.pack_end(wip_spin, False, False, 0)
        area.pack_start(wip_row, False, False, 0)

        dialog.show_all()
        if dialog.run() == Gtk.ResponseType.OK:
            title = entry.get_text().strip()
            if title:
                self._sync.create_stack(
                    board_id=board_id,
                    title=title,
                    order=next_order,
                    wip_limit=int(wip_spin.get_value()),
                )
        dialog.destroy()

    def _open_edit_stack_dialog(self, board_id: int, stack: dict[str, Any]) -> None:
        dialog = Gtk.Dialog(
            title=self._tr._("Edit Stack"),
            transient_for=self._parent_window,
            flags=Gtk.DialogFlags.MODAL,
        )
        dialog.add_button(self._tr._("Cancel"), Gtk.ResponseType.CANCEL)
        dialog.add_button(self._tr._("Save"), Gtk.ResponseType.OK)

        area = dialog.get_content_area()
        area.set_spacing(8)
        area.set_margin_start(14)
        area.set_margin_end(14)
        area.set_margin_top(10)
        area.set_margin_bottom(10)

        entry = Gtk.Entry()
        entry.set_text(str(stack.get("title", "")))
        area.pack_start(entry, False, False, 0)

        wip_row = Gtk.Box(orientation=Gtk.Orientation.HORIZONTAL, spacing=8)
        wip_lbl = Gtk.Label(label=self._tr._("WIP Limit (0 = unlimited)"))
        wip_lbl.set_xalign(0.0)
        wip_row.pack_start(wip_lbl, True, True, 0)

        wip_spin = Gtk.SpinButton.new_with_range(0, 99, 1)
        wip_spin.set_value(int(stack.get("wipLimit") or 0))
        wip_row.pack_end(wip_spin, False, False, 0)
        area.pack_start(wip_row, False, False, 0)

        dialog.show_all()
        if dialog.run() == Gtk.ResponseType.OK:
            new_title = entry.get_text().strip()
            if new_title:
                self._sync.update_stack(
                    board_id=board_id,
                    stack_id=int(stack["id"]),
                    title=new_title,
                    order=int(stack.get("order", 0)),
                    wip_limit=int(wip_spin.get_value()),
                )
        dialog.destroy()

    def _matches_filter(self, card: dict[str, Any]) -> bool:
        if not self._filter_query:
            return True
        tag_text = " ".join(
            str(lbl.get("title") or "")
            for lbl in (card.get("labels") or [])
            if isinstance(lbl, dict)
        )
        haystack = f"{card.get('title', '')} {card.get('description', '')} {tag_text}".lower()
        return self._filter_query in haystack
`,
  },
  {
    path: 'deck_kanban/ui/gtk3/card_dialog.py',
    language: 'python',
    category: 'ui',
    description: 'GTK3 modal card editor with Start/Due date & time pickers, Nextcloud tags, and dual Rendered WebView / Markdown Code editor.',
    content: `"""GTK3 card creation and editing dialog with dual Rendered WebView and Nextcloud Markdown Code editor."""

from __future__ import annotations

import json
import re
from datetime import date, datetime, time, timedelta, timezone
from typing import Any

import gi

gi.require_version("Gtk", "3.0")
from gi.repository import Gdk, Gtk

WebKit2: Any = None
try:
    # Require WebKit2 4.1 exclusively because it links libsoup-3.0, matching our Soup 3.0 client.
    # Loading WebKit2 4.0 (libsoup-2.4) in the same process as Soup 3.0 triggers a fatal ABI abort.
    gi.require_version("WebKit2", "4.1")
    from gi.repository import WebKit2 as _WebKit2Module  # type: ignore[no-redef]

    WebKit2 = _WebKit2Module
except (ImportError, ValueError):
    WebKit2 = None

from deck_kanban.core.i18n import Translator
from deck_kanban.plugins.manager import PluginManager

_WEEKDAYS_DE = ("Mo", "Di", "Mi", "Do", "Fr", "Sa", "So")
_WEEKDAYS_EN = ("Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun")
_MONTHS_DE = (
    "Jan", "Feb", "Mär", "Apr", "Mai", "Jun",
    "Jul", "Aug", "Sep", "Okt", "Nov", "Dez",
)
_MONTHS_EN = (
    "Jan", "Feb", "Mar", "Apr", "May", "Jun",
    "Jul", "Aug", "Sep", "Oct", "Nov", "Dec",
)
_TIME_PRESETS = ((8, 0), (9, 0), (12, 0), (14, 0), (17, 0), (18, 0))
_DECK_TAG_PALETTE = (
    "31CC7C",
    "317CCC",
    "FF7A66",
    "F1DB50",
    "8E44AD",
    "F09B4B",
)


def _build_nextcloud_webview_html(
    initial_markdown: str,
    colors: dict[str, str],
    labels: dict[str, str],
) -> str:
    """Build a hardened, CSP-locked HTML document for editing strict Nextcloud Deck Markdown.

    Security invariants:
    - Content-Security-Policy blocks all network requests, remote assets, and plugins.
    - DOM rendering uses exclusively document.createElement / createTextNode (never innerHTML).
    - Links strictly allow only http://, https://, and mailto: schemes.
    - Serializer emits exclusively Nextcloud Deck Markdown (CommonMark + GFM strikethrough & checklists),
      stripping all raw HTML tags and inline styles to prevent conflicts in the Nextcloud web app.
    """
    initial_md_json = json.dumps(initial_markdown).replace("</", "<\\/")
    labels_json = json.dumps(labels).replace("</", "<\\/")
    return rf"""<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline';">
<style>
  :root {{
    --bg: {colors["base"]};
    --fg: {colors["fg"]};
    --toolbar-bg: {colors["toolbar"]};
    --border: {colors["border"]};
    --accent: {colors["accent"]};
    --code-bg: {colors["code_bg"]};
    --muted: {colors["muted"]};
  }}
  * {{ box-sizing: border-box; }}
  html, body {{
    margin: 0;
    padding: 0;
    height: 100%;
    background: var(--bg);
    color: var(--fg);
    font-family: system-ui, -apple-system, "Ubuntu", "Noto Sans", sans-serif;
    font-size: 13px;
    line-height: 1.5;
  }}
  .wrap {{
    display: flex;
    flex-direction: column;
    height: 100%;
  }}
  .toolbar {{
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 2px;
    padding: 4px 6px;
    background: var(--toolbar-bg);
    border-bottom: 1px solid var(--border);
    user-select: none;
  }}
  .toolbar button {{
    border: 1px solid transparent;
    background: transparent;
    color: var(--fg);
    font-size: 11.5px;
    font-weight: 600;
    padding: 3px 6px;
    border-radius: 3px;
    cursor: pointer;
    line-height: 1.2;
  }}
  .toolbar button:hover {{
    background: var(--code-bg);
    border-color: var(--border);
  }}
  .toolbar .sep {{
    width: 1px;
    height: 16px;
    background: var(--border);
    margin: 0 3px;
  }}
  .link-bar {{
    display: none;
    align-items: center;
    gap: 6px;
    padding: 6px 8px;
    background: var(--toolbar-bg);
    border-bottom: 1px solid var(--border);
  }}
  .link-bar.open {{ display: flex; }}
  .link-bar input {{
    background: var(--bg);
    color: var(--fg);
    border: 1px solid var(--border);
    border-radius: 3px;
    padding: 4px 6px;
    font-size: 12px;
    outline: none;
  }}
  .link-bar input:focus {{ border-color: var(--accent); }}
  .link-bar input.err {{ border-color: #dc2626; }}
  .link-bar .url {{ flex: 1; font-family: monospace; }}
  .link-bar .ok {{
    background: var(--accent);
    color: #ffffff;
    border: none;
    border-radius: 3px;
    padding: 4px 10px;
    font-size: 12px;
    font-weight: 600;
    cursor: pointer;
  }}
  .link-bar .cancel {{
    background: transparent;
    color: var(--fg);
    border: 1px solid var(--border);
    border-radius: 3px;
    padding: 4px 8px;
    font-size: 12px;
    cursor: pointer;
  }}
  #editor {{
    flex: 1;
    overflow-y: auto;
    padding: 10px 12px;
    outline: none;
    word-wrap: break-word;
  }}
  #editor h1 {{ font-size: 1.35em; font-weight: 700; margin: 0.45em 0 0.25em; }}
  #editor h2 {{ font-size: 1.18em; font-weight: 700; margin: 0.45em 0 0.25em; }}
  #editor h3 {{ font-size: 1.05em; font-weight: 700; margin: 0.4em 0 0.2em; }}
  #editor p {{ margin: 0.25em 0; }}
  #editor ul, #editor ol {{ margin: 0.3em 0; padding-left: 1.4em; }}
  #editor ul[data-task-list] {{ list-style: none; padding-left: 0.2em; }}
  #editor li[data-task-item] {{ display: flex; align-items: flex-start; gap: 6px; margin: 2px 0; }}
  #editor li[data-task-item] input[type="checkbox"] {{ margin-top: 3px; accent-color: var(--accent); }}
  #editor blockquote {{
    margin: 0.4em 0;
    padding-left: 10px;
    border-left: 3px solid var(--accent);
    color: var(--muted);
    font-style: italic;
  }}
  #editor code {{
    font-family: monospace;
    font-size: 0.92em;
    background: var(--code-bg);
    padding: 1px 4px;
    border-radius: 3px;
  }}
  #editor pre {{
    margin: 0.4em 0;
    padding: 8px 10px;
    background: var(--code-bg);
    border: 1px solid var(--border);
    border-radius: 4px;
    overflow-x: auto;
  }}
  #editor pre code {{ background: transparent; padding: 0; }}
  #editor a {{ color: var(--accent); text-decoration: underline; }}
  #editor hr {{ border: none; border-top: 1px solid var(--border); margin: 0.6em 0; }}
</style>
</head>
<body>
<div class="wrap">
  <div class="toolbar" id="toolbar">
    <button type="button" data-cmd="h1" title="# H1">H1</button>
    <button type="button" data-cmd="h2" title="## H2">H2</button>
    <button type="button" data-cmd="h3" title="### H3">H3</button>
    <span class="sep"></span>
    <button type="button" data-cmd="bold" title="**Bold**"><b>B</b></button>
    <button type="button" data-cmd="italic" title="*Italic*"><i>I</i></button>
    <button type="button" data-cmd="strike" title="~~Strike~~"><s>S</s></button>
    <button type="button" data-cmd="code" title="\`Code\`">&lt;&gt;</button>
    <span class="sep"></span>
    <button type="button" data-cmd="ul" title="- List">&bull;</button>
    <button type="button" data-cmd="ol" title="1. List">1.</button>
    <button type="button" data-cmd="task" title="- [ ] Checklist">&#9745;</button>
    <span class="sep"></span>
    <button type="button" data-cmd="quote" title="&gt; Quote">&ldquo;</button>
    <button type="button" data-cmd="codeblock" title="\`\`\` Code Block">{{ }}</button>
    <button type="button" data-cmd="link" title="[Text](https://...)">Link</button>
    <button type="button" data-cmd="hr" title="---">&mdash;</button>
  </div>
  <div class="link-bar" id="linkBar">
    <input type="text" id="linkText" style="width:130px" />
    <input type="url" id="linkUrl" class="url" />
    <button type="button" class="ok" id="linkOk"></button>
    <button type="button" class="cancel" id="linkCancel">&times;</button>
  </div>
  <div id="editor" contenteditable="true" spellcheck="true"></div>
</div>
<script>
(function() {{
  "use strict";
  var LABELS = {labels_json};
  var SAFE_URL_RE = /^(https?:\\/\\/|mailto:)/i;
  var editor = document.getElementById("editor");
  var linkBar = document.getElementById("linkBar");
  var linkTextEl = document.getElementById("linkText");
  var linkUrlEl = document.getElementById("linkUrl");
  var linkOkBtn = document.getElementById("linkOk");
  var linkCancelBtn = document.getElementById("linkCancel");
  var savedRange = null;
  var lastPosted = null;

  linkTextEl.placeholder = LABELS.linkText || "Link label";
  linkUrlEl.placeholder = LABELS.linkUrl || "https://...";
  linkOkBtn.textContent = LABELS.insertLink || "Insert";

  function isSafeUrl(raw) {{
    var s = String(raw || "").trim();
    if (!s || /[\\u0000-\\u001f\\s]/.test(s)) return false;
    return SAFE_URL_RE.test(s);
  }}

  function sanitizeUrl(raw) {{
    var s = String(raw || "").trim();
    if (!s) return null;
    if (!/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(s) && /^[\\w.-]+\\.[a-zA-Z]{{2,}}(\\/|$)/.test(s)) {{
      s = "https://" + s;
    }}
    return isSafeUrl(s) ? s : null;
  }}

  function appendInline(parent, text) {{
    var re = /(\`[^\`\\n]+\`|\\*\\*[^*\\n]+?\\*\\*|~~[^~\\n]+?~~|\\*[^*\\n]+?\\*|\\[([^\\]\\n]+)\\]\\(([^)\\s]+)\\))/g;
    var last = 0;
    var m;
    while ((m = re.exec(text)) !== null) {{
      if (m.index > last) {{
        parent.appendChild(document.createTextNode(text.slice(last, m.index)));
      }}
      var tok = m[0];
      if (tok.charAt(0) === "\`" && tok.charAt(tok.length - 1) === "\`" && tok.length >= 3) {{
        var c = document.createElement("code");
        c.textContent = tok.slice(1, -1);
        parent.appendChild(c);
      }} else if (tok.slice(0, 2) === "**" && tok.slice(-2) === "**" && tok.length >= 5) {{
        var st = document.createElement("strong");
        appendInline(st, tok.slice(2, -2));
        parent.appendChild(st);
      }} else if (tok.slice(0, 2) === "~~" && tok.slice(-2) === "~~" && tok.length >= 5) {{
        var dl = document.createElement("del");
        appendInline(dl, tok.slice(2, -2));
        parent.appendChild(dl);
      }} else if (tok.charAt(0) === "*" && tok.charAt(tok.length - 1) === "*" && tok.length >= 3) {{
        var em = document.createElement("em");
        appendInline(em, tok.slice(1, -1));
        parent.appendChild(em);
      }} else if (m[2] !== undefined && m[3] !== undefined) {{
        if (isSafeUrl(m[3])) {{
          var a = document.createElement("a");
          a.setAttribute("href", m[3]);
          a.textContent = m[2];
          parent.appendChild(a);
        }} else {{
          parent.appendChild(document.createTextNode(m[2]));
        }}
      }} else {{
        parent.appendChild(document.createTextNode(tok));
      }}
      last = m.index + tok.length;
    }}
    if (last < text.length) {{
      parent.appendChild(document.createTextNode(text.slice(last)));
    }}
  }}

  function makeTaskLi(checked, text) {{
    var li = document.createElement("li");
    li.setAttribute("data-task-item", "true");
    var cb = document.createElement("input");
    cb.type = "checkbox";
    cb.checked = !!checked;
    if (checked) cb.setAttribute("checked", "checked");
    cb.setAttribute("contenteditable", "false");
    li.appendChild(cb);
    li.appendChild(document.createTextNode(" "));
    var sp = document.createElement("span");
    appendInline(sp, text);
    if (!sp.childNodes.length) sp.appendChild(document.createElement("br"));
    li.appendChild(sp);
    return li;
  }}

  function populateDom(md) {{
    while (editor.firstChild) editor.removeChild(editor.firstChild);
    var norm = String(md || "").replace(/\\r\\n/g, "\\n").replace(/\\r/g, "\\n");
    if (!norm.trim()) {{
      var emptyP = document.createElement("p");
      emptyP.appendChild(document.createElement("br"));
      editor.appendChild(emptyP);
      return;
    }}
    var lines = norm.split("\\n");
    var i = 0;
    while (i < lines.length) {{
      var line = lines[i];
      if (!line.trim()) {{ i += 1; continue; }}
      var fence = line.match(/^\`\`\`([a-zA-Z0-9_+-]*)\\s*$/);
      if (fence) {{
        var lang = fence[1] || "";
        var codeLines = [];
        i += 1;
        while (i < lines.length && !/^\`\`\`\\s*$/.test(lines[i])) {{
          codeLines.push(lines[i]);
          i += 1;
        }}
        if (i < lines.length) i += 1;
        var pre = document.createElement("pre");
        if (lang) pre.setAttribute("data-lang", lang);
        var codeEl = document.createElement("code");
        codeEl.textContent = codeLines.join("\\n");
        pre.appendChild(codeEl);
        editor.appendChild(pre);
        continue;
      }}
      if (/^\\s*(?:---+|\\*\\*\\*+|___+)\\s*$/.test(line)) {{
        editor.appendChild(document.createElement("hr"));
        i += 1;
        continue;
      }}
      var hm = line.match(/^(#{{1,6}})\\s+(.*)$/);
      if (hm) {{
        var h = document.createElement("h" + Math.min(6, hm[1].length));
        appendInline(h, hm[2].trim());
        editor.appendChild(h);
        i += 1;
        continue;
      }}
      if (/^\\s*>\\s?/.test(line)) {{
        var qLines = [];
        while (i < lines.length && /^\\s*>\\s?/.test(lines[i])) {{
          qLines.push(lines[i].replace(/^\\s*>\\s?/, ""));
          i += 1;
        }}
        var bq = document.createElement("blockquote");
        var qp = document.createElement("p");
        for (var qi = 0; qi < qLines.length; qi++) {{
          if (qi > 0) qp.appendChild(document.createElement("br"));
          appendInline(qp, qLines[qi]);
        }}
        bq.appendChild(qp);
        editor.appendChild(bq);
        continue;
      }}
      if (/^\\s*[-*+]\\s+/.test(line)) {{
        var ul = document.createElement("ul");
        while (i < lines.length && /^\\s*[-*+]\\s+/.test(lines[i])) {{
          var tm = lines[i].match(/^\\s*[-*+]\\s+\\[([ xX])\\]\\s*(.*)$/);
          if (tm) {{
            ul.setAttribute("data-task-list", "true");
            ul.appendChild(makeTaskLi(tm[1].toLowerCase() === "x", tm[2]));
          }} else {{
            var li = document.createElement("li");
            appendInline(li, lines[i].replace(/^\\s*[-*+]\\s+/, ""));
            ul.appendChild(li);
          }}
          i += 1;
        }}
        editor.appendChild(ul);
        continue;
      }}
      if (/^\\s*\\d+\\.\\s+/.test(line)) {{
        var ol = document.createElement("ol");
        while (i < lines.length && /^\\s*\\d+\\.\\s+/.test(lines[i])) {{
          var oli = document.createElement("li");
          appendInline(oli, lines[i].replace(/^\\s*\\d+\\.\\s+/, ""));
          ol.appendChild(oli);
          i += 1;
        }}
        editor.appendChild(ol);
        continue;
      }}
      var pLines = [];
      while (
        i < lines.length &&
        lines[i].trim() &&
        !/^\`\`\`/.test(lines[i]) &&
        !/^\\s*(?:---+|\\*\\*\\*+|___+)\\s*$/.test(lines[i]) &&
        !/^(#{{1,6}})\\s+/.test(lines[i]) &&
        !/^\\s*>\\s?/.test(lines[i]) &&
        !/^\\s*[-*+]\\s+/.test(lines[i]) &&
        !/^\\s*\\d+\\.\\s+/.test(lines[i])
      ) {{
        pLines.push(lines[i]);
        i += 1;
      }}
      var p = document.createElement("p");
      for (var pi = 0; pi < pLines.length; pi++) {{
        if (pi > 0) p.appendChild(document.createElement("br"));
        appendInline(p, pLines[pi]);
      }}
      editor.appendChild(p);
    }}
  }}

  function serInline(node) {{
    if (node.nodeType === 3) return (node.textContent || "").replace(/\\u00a0/g, " ");
    if (node.nodeType !== 1) return "";
    var tag = node.tagName.toLowerCase();
    if (tag === "script" || tag === "style" || tag === "iframe" || tag === "input") return "";
    if (tag === "br") return "\\n";
    if (tag === "code") {{
      var raw = (node.textContent || "").replace(/\\u00a0/g, " ").replace(/\`/g, "");
      return raw ? "\`" + raw + "\`" : "";
    }}
    var out = "";
    for (var i = 0; i < node.childNodes.length; i++) out += serInline(node.childNodes[i]);
    if (tag === "strong" || tag === "b") {{
      var t = out.trim();
      if (!t) return out;
      return (out.match(/^\\s*/)[0]) + "**" + t + "**" + (out.match(/\\s*$/)[0]);
    }}
    if (tag === "em" || tag === "i") {{
      var t2 = out.trim();
      if (!t2) return out;
      return (out.match(/^\\s*/)[0]) + "*" + t2 + "*" + (out.match(/\\s*$/)[0]);
    }}
    if (tag === "del" || tag === "s" || tag === "strike") {{
      var t3 = out.trim();
      if (!t3) return out;
      return (out.match(/^\\s*/)[0]) + "~~" + t3 + "~~" + (out.match(/\\s*$/)[0]);
    }}
    if (tag === "a") {{
      var href = node.getAttribute("href") || "";
      var lbl = out.trim();
      if (lbl && isSafeUrl(href)) return "[" + lbl + "](" + href.trim() + ")";
      return out;
    }}
    return out;
  }}

  function serList(listEl, indent) {{
    var ordered = listEl.tagName.toLowerCase() === "ol";
    var rows = [];
    var num = 1;
    for (var i = 0; i < listEl.childNodes.length; i++) {{
      var ch = listEl.childNodes[i];
      if (ch.nodeType !== 1 || ch.tagName.toLowerCase() !== "li") continue;
      var cb = ch.querySelector(":scope > input[type='checkbox']");
      var prefix = cb ? (cb.checked ? "- [x] " : "- [ ] ") : (ordered ? (num + ". ") : "- ");
      var parts = [];
      var nested = [];
      for (var j = 0; j < ch.childNodes.length; j++) {{
        var sub = ch.childNodes[j];
        if (sub.nodeType === 1) {{
          var st = sub.tagName.toLowerCase();
          if (st === "input") continue;
          if (st === "ul" || st === "ol") {{
            var subMd = serList(sub, indent + "  ");
            if (subMd) nested.push(subMd);
            continue;
          }}
        }}
        parts.push(serInline(sub));
      }}
      var line = indent + prefix + parts.join("").replace(/\\n+$/, "").trim();
      rows.push(nested.length ? (line + "\\n" + nested.join("\\n")) : line);
      num += 1;
    }}
    return rows.join("\\n");
  }}

  function serBlocks(root) {{
    var blocks = [];
    var buf = "";
    function flush() {{
      var c = buf.replace(/\\n+$/, "").trim();
      if (c) blocks.push(c);
      buf = "";
    }}
    for (var i = 0; i < root.childNodes.length; i++) {{
      var n = root.childNodes[i];
      if (n.nodeType === 3) {{ buf += (n.textContent || "").replace(/\\u00a0/g, " "); continue; }}
      if (n.nodeType !== 1) continue;
      var tag = n.tagName.toLowerCase();
      if (tag === "script" || tag === "style" || tag === "iframe") continue;
      if (/^h[1-6]$/.test(tag)) {{
        flush();
        var lv = parseInt(tag.charAt(1), 10);
        var txt = serInline(n).replace(/\\n+/g, " ").trim();
        if (txt) blocks.push(Array(lv + 1).join("#") + " " + txt);
        continue;
      }}
      if (tag === "hr") {{ flush(); blocks.push("---"); continue; }}
      if (tag === "pre") {{
        flush();
        var lang = (n.getAttribute("data-lang") || "").replace(/[^a-zA-Z0-9_+-]/g, "");
        var ce = n.querySelector("code");
        var ct = (ce ? ce.textContent : n.textContent || "").replace(/\\u00a0/g, " ").replace(/\\n+$/, "");
        blocks.push("\`\`\`" + lang + "\\n" + ct + "\\n\`\`\`");
        continue;
      }}
      if (tag === "blockquote") {{
        flush();
        var bqInner = serBlocks(n);
        if (bqInner) {{
          blocks.push(bqInner.split("\\n").map(function(l) {{ return l.trim() ? ("> " + l) : ">"; }}).join("\\n"));
        }}
        continue;
      }}
      if (tag === "ul" || tag === "ol") {{
        flush();
        var lmd = serList(n, "");
        if (lmd) blocks.push(lmd);
        continue;
      }}
      if (tag === "p" || tag === "div") {{
        flush();
        var hasBlock = false;
        for (var k = 0; k < n.children.length; k++) {{
          var ct2 = n.children[k].tagName.toLowerCase();
          if (["p","div","ul","ol","blockquote","pre","hr","h1","h2","h3","h4","h5","h6"].indexOf(ct2) >= 0) {{
            hasBlock = true;
            break;
          }}
        }}
        var content = hasBlock ? serBlocks(n) : serInline(n).replace(/\\n+$/, "").trim();
        if (content) blocks.push(content);
        continue;
      }}
      buf += serInline(n);
    }}
    flush();
    return blocks.join("\\n\\n").replace(/\\n{{3,}}/g, "\\n\\n").trim();
  }}

  function postMarkdown() {{
    var md = serBlocks(editor);
    if (md === lastPosted) return;
    lastPosted = md;
    if (window.webkit && window.webkit.messageHandlers && window.webkit.messageHandlers.deckMarkdown) {{
      window.webkit.messageHandlers.deckMarkdown.postMessage(md);
    }}
  }}

  function ensureSelection() {{
    editor.focus();
    var sel = window.getSelection();
    if (!sel) return null;
    if (sel.rangeCount === 0 || !editor.contains(sel.getRangeAt(0).commonAncestorContainer)) {{
      var r = document.createRange();
      r.selectNodeContents(editor);
      r.collapse(false);
      sel.removeAllRanges();
      sel.addRange(r);
      return {{ sel: sel, range: r }};
    }}
    return {{ sel: sel, range: sel.getRangeAt(0) }};
  }}

  function toggleBlock(tag) {{
    var info = ensureSelection();
    if (!info) return;
    var cur = info.range.startContainer;
    var active = false;
    while (cur && cur !== editor) {{
      if (cur.nodeType === 1 && cur.tagName.toLowerCase() === tag) {{ active = true; break; }}
      cur = cur.parentNode;
    }}
    document.execCommand("formatBlock", false, active ? "p" : tag);
    postMarkdown();
  }}

  document.getElementById("toolbar").addEventListener("mousedown", function(e) {{
    if (e.target.closest("button")) e.preventDefault();
  }});

  document.getElementById("toolbar").addEventListener("click", function(e) {{
    var btn = e.target.closest("button[data-cmd]");
    if (!btn) return;
    var cmd = btn.getAttribute("data-cmd");
    if (cmd === "h1" || cmd === "h2" || cmd === "h3") {{ toggleBlock(cmd); return; }}
    if (cmd === "quote") {{ toggleBlock("blockquote"); return; }}
    if (cmd === "bold") {{ editor.focus(); document.execCommand("bold"); postMarkdown(); return; }}
    if (cmd === "italic") {{ editor.focus(); document.execCommand("italic"); postMarkdown(); return; }}
    if (cmd === "strike") {{ editor.focus(); document.execCommand("strikeThrough"); postMarkdown(); return; }}
    if (cmd === "ul") {{ editor.focus(); document.execCommand("insertUnorderedList"); postMarkdown(); return; }}
    if (cmd === "ol") {{ editor.focus(); document.execCommand("insertOrderedList"); postMarkdown(); return; }}
    if (cmd === "code") {{
      var info = ensureSelection();
      if (!info) return;
      var txt = info.range.toString();
      var ce = document.createElement("code");
      ce.textContent = txt || "code";
      info.range.deleteContents();
      info.range.insertNode(ce);
      var nr = document.createRange();
      if (txt) {{ nr.setStartAfter(ce); nr.collapse(true); }} else {{ nr.selectNodeContents(ce); }}
      info.sel.removeAllRanges();
      info.sel.addRange(nr);
      postMarkdown();
      return;
    }}
    if (cmd === "codeblock") {{
      var info2 = ensureSelection();
      if (!info2) return;
      var txt2 = info2.range.toString();
      var pre = document.createElement("pre");
      var c2 = document.createElement("code");
      c2.textContent = txt2;
      if (!txt2) c2.appendChild(document.createElement("br"));
      pre.appendChild(c2);
      var tp = document.createElement("p");
      tp.appendChild(document.createElement("br"));
      info2.range.deleteContents();
      info2.range.insertNode(tp);
      info2.range.insertNode(pre);
      var nr2 = document.createRange();
      nr2.selectNodeContents(c2);
      nr2.collapse(false);
      info2.sel.removeAllRanges();
      info2.sel.addRange(nr2);
      postMarkdown();
      return;
    }}
    if (cmd === "task") {{
      var info3 = ensureSelection();
      if (!info3) return;
      var ul = document.createElement("ul");
      ul.setAttribute("data-task-list", "true");
      var li = makeTaskLi(false, info3.range.toString().trim());
      ul.appendChild(li);
      info3.range.deleteContents();
      info3.range.insertNode(ul);
      var sp = li.querySelector("span");
      if (sp) {{
        var nr3 = document.createRange();
        nr3.selectNodeContents(sp);
        nr3.collapse(false);
        info3.sel.removeAllRanges();
        info3.sel.addRange(nr3);
      }}
      postMarkdown();
      return;
    }}
    if (cmd === "hr") {{
      var info4 = ensureSelection();
      if (!info4) return;
      var hr = document.createElement("hr");
      var p4 = document.createElement("p");
      p4.appendChild(document.createElement("br"));
      info4.range.deleteContents();
      info4.range.insertNode(p4);
      info4.range.insertNode(hr);
      var nr4 = document.createRange();
      nr4.selectNodeContents(p4);
      nr4.collapse(true);
      info4.sel.removeAllRanges();
      info4.sel.addRange(nr4);
      postMarkdown();
      return;
    }}
    if (cmd === "link") {{
      var info5 = ensureSelection();
      savedRange = info5 ? info5.range.cloneRange() : null;
      linkTextEl.value = info5 ? info5.range.toString() : "";
      linkUrlEl.value = "";
      linkUrlEl.classList.remove("err");
      linkBar.classList.add("open");
      linkUrlEl.focus();
    }}
  }});

  function applyLink() {{
    var safe = sanitizeUrl(linkUrlEl.value);
    if (!safe) {{ linkUrlEl.classList.add("err"); return; }}
    var label = linkTextEl.value.trim() || safe;
    linkBar.classList.remove("open");
    editor.focus();
    var sel = window.getSelection();
    if (!sel) return;
    var r = savedRange && editor.contains(savedRange.commonAncestorContainer) ? savedRange : null;
    if (!r) {{
      r = document.createRange();
      r.selectNodeContents(editor);
      r.collapse(false);
    }}
    sel.removeAllRanges();
    sel.addRange(r);
    var a = document.createElement("a");
    a.setAttribute("href", safe);
    a.textContent = label;
    r.deleteContents();
    r.insertNode(a);
    var sp = document.createTextNode(" ");
    var ar = document.createRange();
    ar.setStartAfter(a);
    ar.collapse(true);
    ar.insertNode(sp);
    ar.setStartAfter(sp);
    ar.collapse(true);
    sel.removeAllRanges();
    sel.addRange(ar);
    savedRange = null;
    postMarkdown();
  }}

  linkOkBtn.addEventListener("click", applyLink);
  linkCancelBtn.addEventListener("click", function() {{ linkBar.classList.remove("open"); editor.focus(); }});
  linkUrlEl.addEventListener("keydown", function(e) {{
    if (e.key === "Enter") {{ e.preventDefault(); applyLink(); }}
    else if (e.key === "Escape") {{ e.preventDefault(); linkBar.classList.remove("open"); editor.focus(); }}
  }});

  editor.addEventListener("paste", function(e) {{
    e.preventDefault();
    var plain = (e.clipboardData && e.clipboardData.getData("text/plain")) || "";
    if (!plain) return;
    var info = ensureSelection();
    if (!info) return;
    info.range.deleteContents();
    var tn = document.createTextNode(plain);
    info.range.insertNode(tn);
    var nr = document.createRange();
    nr.setStartAfter(tn);
    nr.collapse(true);
    info.sel.removeAllRanges();
    info.sel.addRange(nr);
    postMarkdown();
  }});

  editor.addEventListener("keydown", function(e) {{
    if (e.key !== "Enter" || e.shiftKey) return;
    var sel = window.getSelection();
    if (!sel || sel.rangeCount === 0) return;
    var cur = sel.getRangeAt(0).startContainer;
    var taskLi = null;
    while (cur && cur !== editor) {{
      if (cur.nodeType === 1 && cur.tagName.toLowerCase() === "li" && cur.querySelector(":scope > input[type='checkbox']")) {{
        taskLi = cur;
        break;
      }}
      cur = cur.parentNode;
    }}
    if (!taskLi || !taskLi.parentNode) return;
    e.preventDefault();
    if (!(taskLi.textContent || "").trim()) {{
      var ul = taskLi.parentNode;
      var p = document.createElement("p");
      p.appendChild(document.createElement("br"));
      ul.parentNode.insertBefore(p, ul.nextSibling);
      taskLi.remove();
      if (!ul.children.length) ul.remove();
      var rExit = document.createRange();
      rExit.selectNodeContents(p);
      rExit.collapse(true);
      sel.removeAllRanges();
      sel.addRange(rExit);
      postMarkdown();
      return;
    }}
    var nextLi = makeTaskLi(false, "");
    taskLi.parentNode.insertBefore(nextLi, taskLi.nextSibling);
    var sp = nextLi.querySelector("span");
    var rNext = document.createRange();
    rNext.selectNodeContents(sp);
    rNext.collapse(true);
    sel.removeAllRanges();
    sel.addRange(rNext);
    postMarkdown();
  }});

  editor.addEventListener("click", function(e) {{
    if (e.target && e.target.tagName && e.target.tagName.toLowerCase() === "a") {{
      e.preventDefault();
    }}
    if (e.target && e.target.tagName && e.target.tagName.toLowerCase() === "input" && e.target.type === "checkbox") {{
      setTimeout(postMarkdown, 0);
    }}
  }});

  editor.addEventListener("input", postMarkdown);
  editor.addEventListener("blur", postMarkdown);

  window.__deckSetMarkdown = function(md) {{
    lastPosted = String(md || "");
    populateDom(lastPosted);
  }};

  var initial = {initial_md_json};
  lastPosted = initial;
  populateDom(initial);
}})();
</script>
</body>
</html>"""


class CardEditorDialogGtk3(Gtk.Dialog):
    """GTK3 dialog for creating or modifying Nextcloud Deck cards with a primary Rendered WebView
    and secondary raw Nextcloud Markdown Code editor."""

    def __init__(
        self,
        parent: Gtk.Window,
        plugin_manager: PluginManager,
        translator: Translator,
        card: dict[str, Any] | None = None,
        board_labels: list[dict[str, Any]] | None = None,
    ) -> None:
        title = translator._("Edit Deck Card") if card else translator._("Create Deck Card")
        super().__init__(title=title, transient_for=parent, flags=Gtk.DialogFlags.MODAL)
        self._plugins = plugin_manager
        self._tr = translator
        self._is_german = translator._("Due") == "Fällig"
        self._board_labels: list[dict[str, Any]] = list(board_labels or [])
        self._existing_tag_buttons: list[tuple[int, str, Gtk.ToggleButton]] = []
        self._custom_tags: list[dict[str, Any]] = []
        self._new_tag_color_hex: str = _DECK_TAG_PALETTE[1]
        self._swatch_buttons: list[tuple[str, Gtk.Button]] = []
        self._markdown_text: str = str(card.get("description", "")) if card else ""
        self._syncing_desc: bool = False
        self._webview: Any = None
        self._webview_loaded: bool = False
        self.set_default_size(640, 580)

        self.add_button(translator._("Cancel"), Gtk.ResponseType.CANCEL)
        save_btn = self.add_button(translator._("Save"), Gtk.ResponseType.OK)
        save_btn.get_style_context().add_class("suggested-action")

        area = self.get_content_area()
        area.set_spacing(12)
        area.set_margin_start(16)
        area.set_margin_end(16)
        area.set_margin_top(12)
        area.set_margin_bottom(12)

        self._title_entry = Gtk.Entry()
        self._title_entry.set_placeholder_text(translator._("Card title"))
        if card:
            self._title_entry.set_text(str(card.get("title", "")))
        area.pack_start(self._title_entry, False, False, 0)

        # Modern two-column Start & Due Date/Time pickers with unified popover controls.
        schedule_row = Gtk.Box(orientation=Gtk.Orientation.HORIZONTAL, spacing=12)
        schedule_row.set_homogeneous(True)

        self._start_state, start_widget = self._build_modern_datetime_picker(
            label_text=translator._("Start Date"),
            initial_iso=card.get("startdate") if card else None,
            default_hour=9,
            default_minute=0,
        )
        self._due_state, due_widget = self._build_modern_datetime_picker(
            label_text=translator._("Due Date"),
            initial_iso=card.get("duedate") if card else None,
            default_hour=17,
            default_minute=0,
        )
        schedule_row.pack_start(start_widget, True, True, 0)
        schedule_row.pack_start(due_widget, True, True, 0)
        area.pack_start(schedule_row, False, False, 0)

        # Nextcloud Deck Tag selector + inline custom tag creator synchronized with the board.
        tags_section = self._build_tags_section(card)
        area.pack_start(tags_section, False, False, 0)

        # Dual-mode Description Editor:
        # Page 0 (PRIMARY / DEFAULT): Rendered WebView (strict Nextcloud Deck Markdown syntax)
        # Page 1: Raw Nextcloud Markdown Code editor
        desc_container = Gtk.Box(orientation=Gtk.Orientation.VERTICAL, spacing=4)
        self._notebook = Gtk.Notebook()

        rendered_page = self._build_rendered_webview_page(parent)
        self._notebook.append_page(
            rendered_page,
            Gtk.Label(label=translator._("Rendered (WebView)")),
        )

        self._desc_view = Gtk.TextView()
        self._desc_view.set_wrap_mode(Gtk.WrapMode.WORD_CHAR)
        self._desc_view.get_style_context().add_class("deck-markdown-editor")
        self._desc_view.get_buffer().set_text(self._markdown_text)
        self._desc_view.get_buffer().connect("changed", self._on_markdown_buffer_changed)

        markdown_scroller = Gtk.ScrolledWindow()
        markdown_scroller.set_min_content_height(190)
        markdown_scroller.add(self._desc_view)
        self._notebook.append_page(
            markdown_scroller,
            Gtk.Label(label=translator._("Markdown Code")),
        )

        self._notebook.connect("switch-page", self._on_switch_page)
        desc_container.pack_start(self._notebook, True, True, 0)

        syntax_hint = Gtk.Label(
            label=translator._("Strictly Nextcloud Deck Markdown syntax (no raw HTML)")
        )
        syntax_hint.set_xalign(0.0)
        syntax_hint.get_style_context().add_class("deck-syntax-hint")
        desc_container.pack_start(syntax_hint, False, False, 0)

        area.pack_start(desc_container, True, True, 0)

        self.show_all()
        self._notebook.set_current_page(0)

    @staticmethod
    def _lookup_theme_hex(widget: Gtk.Widget, name: str, fallback: str) -> str:
        ctx = widget.get_style_context()
        found, rgba = ctx.lookup_color(name)
        if not found:
            return fallback
        r = max(0, min(255, int(round(rgba.red * 255))))
        g = max(0, min(255, int(round(rgba.green * 255))))
        b = max(0, min(255, int(round(rgba.blue * 255))))
        return f"#{r:02x}{g:02x}{b:02x}"

    def _build_rendered_webview_page(self, theme_source: Gtk.Widget) -> Gtk.Widget:
        """Build the primary Rendered WebView editor using WebKit2GTK (with safe GTK fallback)."""
        if WebKit2 is not None:
            ucm = WebKit2.UserContentManager()
            ucm.register_script_message_handler("deckMarkdown")
            ucm.connect("script-message-received::deckMarkdown", self._on_webview_markdown_changed)

            webview = WebKit2.WebView.new_with_user_content_manager(ucm)
            webview.set_hexpand(True)
            webview.set_vexpand(True)
            webview.set_size_request(-1, 210)

            settings = webview.get_settings()
            settings.set_enable_javascript(True)
            for setter, val in (
                ("set_enable_plugins", False),
                ("set_enable_java", False),
                ("set_allow_file_access_from_file_urls", False),
                ("set_allow_universal_access_from_file_urls", False),
                ("set_enable_developer_extras", False),
                ("set_enable_write_console_messages_to_stdout", False),
            ):
                if hasattr(settings, setter):
                    getattr(settings, setter)(val)

            webview.connect("decide-policy", self._on_webview_decide_policy)
            webview.connect("context-menu", self._on_webview_context_menu)
            webview.connect("load-changed", self._on_webview_load_changed)

            base_hex = self._lookup_theme_hex(theme_source, "theme_base_color", "#ffffff")
            fg_hex = self._lookup_theme_hex(theme_source, "theme_text_color", "#232629")
            bg_hex = self._lookup_theme_hex(theme_source, "theme_bg_color", "#eceef0")
            border_hex = self._lookup_theme_hex(theme_source, "borders", "#cfd4dc")
            accent_hex = self._lookup_theme_hex(theme_source, "theme_selected_bg_color", "#35a854")
            is_dark = int(base_hex[1:3], 16) < 90
            colors = {
                "base": base_hex,
                "fg": fg_hex,
                "toolbar": bg_hex,
                "border": border_hex,
                "accent": accent_hex,
                "code_bg": "#2b2d30" if is_dark else "#e6e8ec",
                "muted": "#a0a6af" if is_dark else "#5c636b",
            }
            labels = {
                "linkText": self._tr._("Link label"),
                "linkUrl": "https://...",
                "insertLink": self._tr._("Insert Link"),
            }
            html = _build_nextcloud_webview_html(self._markdown_text, colors, labels)
            webview.load_html(html, None)
            self._webview = webview

            frame = Gtk.Box(orientation=Gtk.Orientation.VERTICAL, spacing=0)
            frame.get_style_context().add_class("deck-webview-frame")
            frame.pack_start(webview, True, True, 0)
            return frame

        # Graceful fallback when gir1.2-webkit2-4.1 is not installed yet.
        fallback_box = Gtk.Box(orientation=Gtk.Orientation.VERTICAL, spacing=6)
        fallback_box.set_margin_start(8)
        fallback_box.set_margin_end(8)
        fallback_box.set_margin_top(8)
        fallback_box.set_margin_bottom(8)

        notice = Gtk.Label(
            label=self._tr._("Install gir1.2-webkit2-4.1 for live WebView editing (showing Pango preview).")
        )
        notice.set_xalign(0.0)
        notice.set_line_wrap(True)
        notice.get_style_context().add_class("deck-syntax-hint")
        fallback_box.pack_start(notice, False, False, 0)

        self._fallback_preview_label = Gtk.Label()
        self._fallback_preview_label.set_xalign(0.0)
        self._fallback_preview_label.set_yalign(0.0)
        self._fallback_preview_label.set_line_wrap(True)
        scroller = Gtk.ScrolledWindow()
        scroller.set_min_content_height(170)
        scroller.add(self._fallback_preview_label)
        fallback_box.pack_start(scroller, True, True, 0)
        self._refresh_fallback_preview()
        return fallback_box

    def _on_webview_decide_policy(self, _webview: Any, decision: Any, decision_type: Any) -> bool:
        """Block all external navigation and popup windows inside the card editor WebView."""
        if WebKit2 is None:
            return False
        if decision_type == WebKit2.PolicyDecisionType.NEW_WINDOW_ACTION:
            decision.ignore()
            return True
        if decision_type == WebKit2.PolicyDecisionType.NAVIGATION_ACTION:
            nav_action = decision.get_navigation_action()
            nav_type = nav_action.get_navigation_type()
            uri = nav_action.get_request().get_uri() or ""
            if nav_type == WebKit2.NavigationType.OTHER and (uri == "" or uri.startswith("about:blank")):
                decision.use()
                return True
            decision.ignore()
            return True
        return False

    @staticmethod
    def _on_webview_context_menu(_webview: Any, context_menu: Any, _event: Any, _hit_test: Any) -> bool:
        """Restrict WebView context menu strictly to text-editing clipboard actions."""
        if WebKit2 is None:
            return True
        allowed = {
            WebKit2.ContextMenuAction.CUT,
            WebKit2.ContextMenuAction.COPY,
            WebKit2.ContextMenuAction.PASTE,
            WebKit2.ContextMenuAction.DELETE,
            WebKit2.ContextMenuAction.SELECT_ALL,
            WebKit2.ContextMenuAction.UNDO,
            WebKit2.ContextMenuAction.REDO,
        }
        for item in list(context_menu.get_items()):
            if item.get_stock_action() not in allowed:
                context_menu.remove(item)
        return False

    def _on_webview_load_changed(self, _webview: Any, load_event: Any) -> None:
        if WebKit2 is not None and load_event == WebKit2.LoadEvent.FINISHED:
            self._webview_loaded = True
            self._push_markdown_to_webview()

    def _on_webview_markdown_changed(self, _ucm: Any, js_result: Any) -> None:
        try:
            js_val = js_result.get_js_value()
            new_md = js_val.to_string() if js_val is not None else ""
        except Exception:
            return
        if new_md == self._markdown_text:
            return
        self._markdown_text = new_md
        self._syncing_desc = True
        try:
            self._desc_view.get_buffer().set_text(new_md)
        finally:
            self._syncing_desc = False

    def _on_markdown_buffer_changed(self, buf: Gtk.TextBuffer) -> None:
        if self._syncing_desc:
            return
        self._markdown_text = buf.get_text(buf.get_start_iter(), buf.get_end_iter(), True)

    def _push_markdown_to_webview(self) -> None:
        if self._webview is None or not self._webview_loaded:
            return
        script = f"if (window.__deckSetMarkdown) {{ window.__deckSetMarkdown({json.dumps(self._markdown_text)}); }}"
        if hasattr(self._webview, "evaluate_javascript"):
            self._webview.evaluate_javascript(script, -1, None, None, None, None, None)
        else:
            self._webview.run_javascript(script, None, None, None)

    def _refresh_fallback_preview(self) -> None:
        lbl = getattr(self, "_fallback_preview_label", None)
        if lbl is None:
            return
        results = self._plugins.dispatch("on_card_detail_open", markdown=self._markdown_text)
        pango_markup = next((r for r in results if isinstance(r, str)), None)
        if pango_markup:
            lbl.set_markup(pango_markup)
        else:
            lbl.set_text(self._markdown_text)

    @staticmethod
    def _normalize_hex6(raw: Any, fallback: str = "317CCC") -> str:
        text = str(raw or "").strip().lstrip("#").upper()
        if len(text) == 6 and all(ch in "0123456789ABCDEF" for ch in text):
            return text
        return fallback

    @staticmethod
    def _contrast_fg(hex6: str) -> str:
        r = int(hex6[0:2], 16) / 255.0
        g = int(hex6[2:4], 16) / 255.0
        b = int(hex6[4:6], 16) / 255.0
        return "#1f2328" if (0.299 * r + 0.587 * g + 0.114 * b) > 0.62 else "#ffffff"

    def _create_tag_toggle_button(self, title: str, hex6: str, active: bool) -> Gtk.ToggleButton:
        fg = self._contrast_fg(hex6)
        btn = Gtk.ToggleButton()
        btn.set_can_focus(False)
        btn.get_style_context().add_class("deck-tag-toggle")

        inner = Gtk.Box(orientation=Gtk.Orientation.HORIZONTAL, spacing=6)
        swatch = Gtk.Box(orientation=Gtk.Orientation.HORIZONTAL, spacing=0)
        swatch.set_size_request(10, 10)
        swatch.set_valign(Gtk.Align.CENTER)
        sw_prov = Gtk.CssProvider()
        sw_prov.load_from_data(
            f"* {{ background-color: #{hex6}; border-radius: 2px; }}".encode("utf-8")
        )
        swatch.get_style_context().add_provider(sw_prov, Gtk.STYLE_PROVIDER_PRIORITY_APPLICATION + 4)

        lbl = Gtk.Label(label=title)
        inner.pack_start(swatch, False, False, 0)
        inner.pack_start(lbl, False, False, 0)
        btn.add(inner)

        btn_prov = Gtk.CssProvider()
        btn_prov.load_from_data(
            (
                f"button.deck-tag-toggle:checked {{ background-color: #{hex6}; "
                f"border-color: #{hex6}; color: {fg}; }}"
            ).encode("utf-8")
        )
        btn.get_style_context().add_provider(btn_prov, Gtk.STYLE_PROVIDER_PRIORITY_APPLICATION + 4)
        btn.set_active(active)
        return btn

    def _build_tags_section(self, card: dict[str, Any] | None) -> Gtk.Box:
        section = Gtk.Box(orientation=Gtk.Orientation.VERTICAL, spacing=6)

        heading = Gtk.Label(label=self._tr._("Tags (Nextcloud Deck)"))
        heading.set_xalign(0.0)
        heading.get_style_context().add_class("deck-datetime-label")
        section.pack_start(heading, False, False, 0)

        self._tags_flow = Gtk.FlowBox()
        self._tags_flow.set_selection_mode(Gtk.SelectionMode.NONE)
        self._tags_flow.set_homogeneous(False)
        self._tags_flow.set_row_spacing(6)
        self._tags_flow.set_column_spacing(6)
        self._tags_flow.set_max_children_per_line(8)
        self._tags_flow.set_can_focus(False)
        self._tags_flow.get_style_context().add_class("deck-card-tags-flow")

        assigned_ids: set[int] = set()
        merged_labels: list[dict[str, Any]] = list(self._board_labels)
        seen_ids = {int(l["id"]) for l in merged_labels if isinstance(l, dict) and "id" in l}
        if card:
            for clbl in card.get("labels") or []:
                if isinstance(clbl, dict) and "id" in clbl:
                    lid = int(clbl["id"])
                    assigned_ids.add(lid)
                    if lid not in seen_ids:
                        seen_ids.add(lid)
                        merged_labels.append(
                            {
                                "id": lid,
                                "title": str(clbl.get("title") or "").strip(),
                                "color": self._normalize_hex6(clbl.get("color")),
                            }
                        )

        self._empty_tags_lbl = Gtk.Label(label=self._tr._("No tags defined on this board yet"))
        self._empty_tags_lbl.set_xalign(0.0)
        self._empty_tags_lbl.get_style_context().add_class("deck-card-muted")
        self._empty_tags_lbl.set_no_show_all(True)
        section.pack_start(self._empty_tags_lbl, False, False, 0)

        for lbl in merged_labels:
            lid = int(lbl["id"])
            ltitle = str(lbl.get("title") or "").strip()
            if not ltitle:
                continue
            hex6 = self._normalize_hex6(lbl.get("color"))
            tbtn = self._create_tag_toggle_button(ltitle, hex6, lid in assigned_ids)
            self._tags_flow.add(tbtn)
            self._existing_tag_buttons.append((lid, ltitle, tbtn))

        self._empty_tags_lbl.set_visible(len(self._existing_tag_buttons) == 0)
        section.pack_start(self._tags_flow, False, False, 0)

        # Inline custom tag creator synchronized directly with Nextcloud Deck on save.
        create_row = Gtk.Box(orientation=Gtk.Orientation.HORIZONTAL, spacing=6)

        self._new_tag_entry = Gtk.Entry()
        self._new_tag_entry.set_placeholder_text(self._tr._("Create custom tag..."))
        self._new_tag_entry.set_hexpand(True)
        self._new_tag_entry.connect("activate", lambda *_: self._on_add_custom_tag())
        create_row.pack_start(self._new_tag_entry, True, True, 0)

        self._tag_color_btn = Gtk.ColorButton()
        self._tag_color_btn.set_tooltip_text(self._tr._("Tag Color"))
        rgba = Gdk.RGBA()
        rgba.parse(f"#{self._new_tag_color_hex}")
        self._tag_color_btn.set_rgba(rgba)

        def _select_tag_color(hex6: str) -> None:
            self._new_tag_color_hex = hex6
            c_rgba = Gdk.RGBA()
            if c_rgba.parse(f"#{hex6}"):
                self._tag_color_btn.set_rgba(c_rgba)
            for sw_hex, sw_btn in self._swatch_buttons:
                ctx = sw_btn.get_style_context()
                if sw_hex == hex6:
                    ctx.add_class("deck-tag-swatch-btn-active")
                else:
                    ctx.remove_class("deck-tag-swatch-btn-active")

        for sw_hex in _DECK_TAG_PALETTE:
            sw_btn = Gtk.Button()
            sw_btn.set_can_focus(False)
            sw_btn.set_tooltip_text(f"#{sw_hex}")
            sw_btn.get_style_context().add_class("deck-tag-swatch-btn")
            if sw_hex == self._new_tag_color_hex:
                sw_btn.get_style_context().add_class("deck-tag-swatch-btn-active")
            sw_prov = Gtk.CssProvider()
            sw_prov.load_from_data(
                f"button {{ background-color: #{sw_hex}; }}".encode("utf-8")
            )
            sw_btn.get_style_context().add_provider(sw_prov, Gtk.STYLE_PROVIDER_PRIORITY_APPLICATION + 4)
            sw_btn.connect("clicked", lambda _b, h=sw_hex: _select_tag_color(h))
            self._swatch_buttons.append((sw_hex, sw_btn))
            create_row.pack_start(sw_btn, False, False, 0)

        def _on_color_btn_set(btn: Gtk.ColorButton) -> None:
            c = btn.get_rgba()
            hex6 = f"{int(c.red * 255):02X}{int(c.green * 255):02X}{int(c.blue * 255):02X}"
            self._new_tag_color_hex = hex6
            for sw_hex, sw_btn in self._swatch_buttons:
                ctx = sw_btn.get_style_context()
                if sw_hex == hex6:
                    ctx.add_class("deck-tag-swatch-btn-active")
                else:
                    ctx.remove_class("deck-tag-swatch-btn-active")

        self._tag_color_btn.connect("color-set", _on_color_btn_set)
        create_row.pack_start(self._tag_color_btn, False, False, 0)

        add_tag_btn = Gtk.Button.new_with_label(self._tr._("Add Tag"))
        add_tag_btn.set_can_focus(False)
        add_tag_btn.connect("clicked", lambda *_: self._on_add_custom_tag())
        create_row.pack_start(add_tag_btn, False, False, 0)

        section.pack_start(create_row, False, False, 0)
        return section

    def _on_add_custom_tag(self) -> None:
        title = self._new_tag_entry.get_text().strip()
        if not title:
            return
        lower = title.lower()
        for _lid, existing_title, btn in self._existing_tag_buttons:
            if existing_title.lower() == lower:
                btn.set_active(True)
                self._new_tag_entry.set_text("")
                return
        for item in self._custom_tags:
            if item["title"].lower() == lower:
                item["button"].set_active(True)
                self._new_tag_entry.set_text("")
                return

        hex6 = self._normalize_hex6(self._new_tag_color_hex)
        tbtn = self._create_tag_toggle_button(title, hex6, True)
        self._tags_flow.add(tbtn)
        tbtn.show_all()
        self._empty_tags_lbl.set_visible(False)
        self._custom_tags.append({"title": title, "color": hex6, "button": tbtn})
        self._new_tag_entry.set_text("")

    @staticmethod
    def _parse_iso_to_local(raw: Any) -> tuple[date, int, int] | None:
        if not raw:
            return None
        text = str(raw).strip()
        if not text:
            return None
        try:
            normalized = text.replace("Z", "+00:00")
            parsed = datetime.fromisoformat(normalized)
            if parsed.tzinfo is not None:
                parsed = parsed.astimezone()
            return parsed.date(), parsed.hour, parsed.minute
        except ValueError:
            try:
                parsed_date = date.fromisoformat(text[:10])
                return parsed_date, 0, 0
            except ValueError:
                return None

    def _format_human_datetime(self, d: date | None, hour: int, minute: int) -> str:
        if d is None:
            return self._tr._("Pick date & time...")
        if self._is_german:
            wd = _WEEKDAYS_DE[d.weekday()]
            mo = _MONTHS_DE[d.month - 1]
            return f"{wd}, {d.day}. {mo} {d.year} · {hour:02d}:{minute:02d}"
        wd = _WEEKDAYS_EN[d.weekday()]
        mo = _MONTHS_EN[d.month - 1]
        return f"{wd}, {d.day} {mo} {d.year} · {hour:02d}:{minute:02d}"

    def _build_modern_datetime_picker(
        self,
        label_text: str,
        initial_iso: Any,
        default_hour: int,
        default_minute: int,
    ) -> tuple[dict[str, Any], Gtk.Box]:
        parsed = self._parse_iso_to_local(initial_iso)
        state: dict[str, Any] = {
            "date": parsed[0] if parsed is not None else None,
            "hour": parsed[1] if parsed is not None else default_hour,
            "minute": parsed[2] if parsed is not None else default_minute,
            "syncing": False,
        }

        container = Gtk.Box(orientation=Gtk.Orientation.VERTICAL, spacing=4)

        heading = Gtk.Label(label=label_text)
        heading.set_xalign(0.0)
        heading.get_style_context().add_class("deck-datetime-label")
        container.pack_start(heading, False, False, 0)

        control_row = Gtk.Box(orientation=Gtk.Orientation.HORIZONTAL, spacing=4)

        trigger_btn = Gtk.MenuButton()
        trigger_btn.set_hexpand(True)
        trigger_btn.get_style_context().add_class("deck-datetime-trigger")

        trigger_inner = Gtk.Box(orientation=Gtk.Orientation.HORIZONTAL, spacing=8)
        cal_icon = Gtk.Image.new_from_icon_name("x-office-calendar-symbolic", Gtk.IconSize.MENU)
        trigger_lbl = Gtk.Label()
        trigger_lbl.set_xalign(0.0)
        trigger_lbl.set_ellipsize(3)
        trigger_inner.pack_start(cal_icon, False, False, 0)
        trigger_inner.pack_start(trigger_lbl, True, True, 0)
        trigger_btn.add(trigger_inner)

        clear_inline_btn = Gtk.Button.new_from_icon_name("window-close-symbolic", Gtk.IconSize.MENU)
        clear_inline_btn.set_relief(Gtk.ReliefStyle.NONE)
        clear_inline_btn.set_tooltip_text(self._tr._("Clear"))
        clear_inline_btn.get_style_context().add_class("deck-datetime-clear")
        clear_inline_btn.set_no_show_all(True)

        control_row.pack_start(trigger_btn, True, True, 0)
        control_row.pack_start(clear_inline_btn, False, False, 0)
        container.pack_start(control_row, False, False, 0)

        # Build modern unified popover with quick presets, single-click calendar, and time chips.
        popover = Gtk.Popover.new(trigger_btn)
        pop_box = Gtk.Box(orientation=Gtk.Orientation.VERTICAL, spacing=10)
        pop_box.get_style_context().add_class("deck-datetime-popover")

        # 1. Quick Date Presets bar (Today, Tomorrow, +1 Week).
        preset_row = Gtk.Box(orientation=Gtk.Orientation.HORIZONTAL, spacing=6)
        preset_row.set_homogeneous(True)
        preset_specs = [
            (self._tr._("Today"), 0),
            (self._tr._("Tomorrow"), 1),
            (self._tr._("+1 Week"), 7),
        ]

        # 2. Interactive Month Calendar.
        calendar = Gtk.Calendar()

        # 3. Quick Time Chips (08:00 .. 18:00) + precision -15m / HH:MM / +15m stepper.
        time_title = Gtk.Label(label=self._tr._("Time"))
        time_title.set_xalign(0.0)
        time_title.get_style_context().add_class("deck-datetime-label")

        chips_grid = Gtk.Grid()
        chips_grid.set_row_spacing(4)
        chips_grid.set_column_spacing(4)
        chips_grid.set_column_homogeneous(True)
        chip_buttons: list[tuple[int, int, Gtk.Button]] = []

        stepper_row = Gtk.Box(orientation=Gtk.Orientation.HORIZONTAL, spacing=6)
        minus_btn = Gtk.Button.new_with_label("-15m")
        minus_btn.get_style_context().add_class("deck-datetime-preset")

        time_entry = Gtk.Entry()
        time_entry.set_width_chars(6)
        time_entry.set_alignment(0.5)
        time_entry.set_placeholder_text("HH:MM")
        time_entry.get_style_context().add_class("deck-datetime-time-entry")

        plus_btn = Gtk.Button.new_with_label("+15m")
        plus_btn.get_style_context().add_class("deck-datetime-preset")

        stepper_row.pack_start(minus_btn, False, False, 0)
        stepper_row.pack_start(time_entry, True, True, 0)
        stepper_row.pack_start(plus_btn, False, False, 0)

        # 4. Popover Footer (Clear + Done).
        footer_row = Gtk.Box(orientation=Gtk.Orientation.HORIZONTAL, spacing=8)
        pop_clear_btn = Gtk.Button.new_with_label(self._tr._("Clear"))
        pop_done_btn = Gtk.Button.new_with_label(self._tr._("Done"))
        pop_done_btn.get_style_context().add_class("suggested-action")
        footer_row.pack_start(pop_clear_btn, False, False, 0)
        footer_row.pack_end(pop_done_btn, False, False, 0)

        def _refresh_ui() -> None:
            has_date = state["date"] is not None
            trigger_lbl.set_text(
                self._format_human_datetime(state["date"], state["hour"], state["minute"])
            )
            lbl_ctx = trigger_lbl.get_style_context()
            if has_date:
                lbl_ctx.remove_class("deck-datetime-trigger-muted")
            else:
                lbl_ctx.add_class("deck-datetime-trigger-muted")
            clear_inline_btn.set_visible(has_date)

            state["syncing"] = True
            try:
                target_d = state["date"] or date.today()
                calendar.select_month(target_d.month - 1, target_d.year)
                calendar.select_day(target_d.day)
                time_entry.set_text(f"{state['hour']:02d}:{state['minute']:02d}")
                for h_val, m_val, chip_btn in chip_buttons:
                    ctx = chip_btn.get_style_context()
                    if has_date and state["hour"] == h_val and state["minute"] == m_val:
                        ctx.add_class("deck-datetime-time-chip-active")
                    else:
                        ctx.remove_class("deck-datetime-time-chip-active")
            finally:
                state["syncing"] = False

        def _apply_date(new_d: date) -> None:
            state["date"] = new_d
            _refresh_ui()

        def _apply_time(new_h: int, new_m: int) -> None:
            if state["date"] is None:
                state["date"] = date.today()
            state["hour"] = new_h % 24
            state["minute"] = new_m % 60
            _refresh_ui()

        def _step_minutes(delta_minutes: int) -> None:
            if state["date"] is None:
                state["date"] = date.today()
            total = (state["hour"] * 60 + state["minute"] + delta_minutes) % (24 * 60)
            state["hour"] = total // 60
            state["minute"] = total % 60
            _refresh_ui()

        def _clear_value(*_args) -> None:
            state["date"] = None
            state["hour"] = default_hour
            state["minute"] = default_minute
            _refresh_ui()
            popover.popdown()

        def _on_calendar_day_selected(_cal: Gtk.Calendar) -> None:
            if state["syncing"]:
                return
            y, m, d = calendar.get_date()
            _apply_date(date(y, m + 1, d))

        def _on_calendar_double_click(_cal: Gtk.Calendar) -> None:
            _on_calendar_day_selected(_cal)
            popover.popdown()

        def _on_time_entry_commit(*_args) -> None:
            if state["syncing"]:
                return
            match = re.match(r"^\\s*(\\d{1,2})\\s*[:.,]?\\s*(\\d{2})\\s*$", time_entry.get_text())
            if match:
                hh = min(23, max(0, int(match.group(1))))
                mm = min(59, max(0, int(match.group(2))))
                _apply_time(hh, mm)

        for preset_lbl, offset_days in preset_specs:
            p_btn = Gtk.Button.new_with_label(preset_lbl)
            p_btn.get_style_context().add_class("deck-datetime-preset")
            p_btn.connect("clicked", lambda _b, d_off=offset_days: _apply_date(date.today() + timedelta(days=d_off)))
            preset_row.pack_start(p_btn, True, True, 0)

        for idx, (h_val, m_val) in enumerate(_TIME_PRESETS):
            chip = Gtk.Button.new_with_label(f"{h_val:02d}:{m_val:02d}")
            chip.get_style_context().add_class("deck-datetime-time-chip")
            chip.connect("clicked", lambda _b, hh=h_val, mm=m_val: _apply_time(hh, mm))
            chips_grid.attach(chip, idx % 3, idx // 3, 1, 1)
            chip_buttons.append((h_val, m_val, chip))

        calendar.connect("day-selected", _on_calendar_day_selected)
        calendar.connect("day-selected-double-click", _on_calendar_double_click)
        minus_btn.connect("clicked", lambda *_: _step_minutes(-15))
        plus_btn.connect("clicked", lambda *_: _step_minutes(15))
        time_entry.connect("activate", _on_time_entry_commit)
        time_entry.connect("focus-out-event", lambda *_: _on_time_entry_commit() or False)
        clear_inline_btn.connect("clicked", _clear_value)
        pop_clear_btn.connect("clicked", _clear_value)
        pop_done_btn.connect("clicked", lambda *_: (_on_time_entry_commit(), popover.popdown()))
        trigger_btn.connect("clicked", lambda *_: _refresh_ui())

        pop_box.pack_start(preset_row, False, False, 0)
        pop_box.pack_start(calendar, False, False, 0)
        pop_box.pack_start(Gtk.Separator(orientation=Gtk.Orientation.HORIZONTAL), False, False, 0)
        pop_box.pack_start(time_title, False, False, 0)
        pop_box.pack_start(chips_grid, False, False, 0)
        pop_box.pack_start(stepper_row, False, False, 0)
        pop_box.pack_start(Gtk.Separator(orientation=Gtk.Orientation.HORIZONTAL), False, False, 0)
        pop_box.pack_start(footer_row, False, False, 0)

        popover.add(pop_box)
        pop_box.show_all()
        trigger_btn.set_popover(popover)

        _refresh_ui()
        return state, container

    @staticmethod
    def _compose_utc_iso(state: dict[str, Any]) -> str | None:
        selected_date = state.get("date")
        if not isinstance(selected_date, date):
            return None
        local_tz = datetime.now().astimezone().tzinfo or timezone.utc
        local_dt = datetime.combine(
            selected_date,
            time(int(state.get("hour", 0)), int(state.get("minute", 0))),
            tzinfo=local_tz,
        )
        return local_dt.astimezone(timezone.utc).isoformat()

    def _on_switch_page(self, _notebook: Gtk.Notebook, _page: Gtk.Widget, page_num: int) -> None:
        if page_num == 0:
            if self._webview is not None:
                self._push_markdown_to_webview()
            else:
                self._refresh_fallback_preview()
        elif page_num == 1:
            buf = self._desc_view.get_buffer()
            current_buf = buf.get_text(buf.get_start_iter(), buf.get_end_iter(), True)
            if current_buf != self._markdown_text:
                self._syncing_desc = True
                try:
                    buf.set_text(self._markdown_text)
                finally:
                    self._syncing_desc = False

    def get_card_payload(self) -> dict[str, Any]:
        if self._notebook.get_current_page() == 1 or self._webview is None:
            buf = self._desc_view.get_buffer()
            description = buf.get_text(buf.get_start_iter(), buf.get_end_iter(), True)
        else:
            description = self._markdown_text
        selected_label_ids = [
            lid for lid, _title, btn in self._existing_tag_buttons if btn.get_active()
        ]
        new_labels = [
            {
                "title": item["title"],
                "color": item["color"],
                "selected": bool(item["button"].get_active()),
            }
            for item in self._custom_tags
        ]
        return {
            "title": self._title_entry.get_text().strip(),
            "description": description.strip(),
            "startdate": self._compose_utc_iso(self._start_state),
            "duedate": self._compose_utc_iso(self._due_state),
            "label_ids": selected_label_ids,
            "new_labels": new_labels,
        }
`,
  },
  {
    path: 'deck_kanban/ui/gtk4/window.py',
    language: 'python',
    category: 'ui',
    description: 'Optional GTK4 compatibility window implementing the shared BaseMainWindow contract.',
    content: `"""Optional GTK4 adapter window for forward compatibility alongside GTK3 primary UI."""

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
    """GTK4 main window implementation activated via \`\`--toolkit=gtk4\`\`."""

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
`,
  },
  {
    path: 'deck_kanban/plugins/base.py',
    language: 'python',
    category: 'plugins',
    description: 'Plugin SDK base class and lifecycle hook specification for modular extensibility.',
    content: `"""Plugin base contract for extending Deck Kanban without core modifications."""

from __future__ import annotations

from abc import ABC
from dataclasses import dataclass
from typing import Any


@dataclass(frozen=True, slots=True)
class PluginMetadata:
    """Declarative metadata exposed by every plugin module."""

    plugin_id: str
    name: str
    version: str
    author: str
    hooks: tuple[str, ...]


class DeckPlugin(ABC):
    """Base class for built-in and user-installed Deck Kanban plugins.

    Subclasses only implement the hook methods listed in \`\`metadata.hooks\`\`.
    All hook invocations are isolated by \`\`PluginManager\`\` so unhandled exceptions
    never destabilize the GTK main loop.
    """

    metadata: PluginMetadata

    def __init__(self, app: Any) -> None:
        self.app = app

    def on_load(self) -> None:
        """Called once when the plugin is activated."""

    def on_unload(self) -> None:
        """Called during graceful shutdown or live plugin deactivation."""

    def on_toolbar_build(self, header: Any) -> None:
        """Optional hook to attach custom buttons to the GTK HeaderBar."""

    def on_stack_render(self, stack: dict[str, Any], card_count: int, header_widget: Any) -> None:
        """Optional hook invoked when each Kanban column header is rendered."""

    def on_card_render(self, card: dict[str, Any], container: Any) -> None:
        """Optional hook invoked when each card row is built."""

    def on_card_detail_open(self, markdown: str) -> str | None:
        """Optional hook transforming card Markdown into Pango markup."""
        return None

    def on_card_moved(
        self,
        board_id: int,
        card_id: int,
        source_stack_id: int,
        target_stack_id: int,
    ) -> None:
        """Optional hook invoked whenever a card changes stack."""

    def on_sync_complete(self, board_id: int, stacks: list[dict[str, Any]]) -> None:
        """Optional hook fired after every successful Nextcloud Deck sync."""
`,
  },
  {
    path: 'deck_kanban/plugins/manager.py',
    language: 'python',
    category: 'plugins',
    description: 'Fault-isolated plugin discovery and dynamic hook dispatcher.',
    content: `"""Dynamic plugin loader and fault-isolated hook dispatcher."""

from __future__ import annotations

import importlib
import importlib.util
import logging
from pathlib import Path
from typing import Any

from deck_kanban.plugins.base import DeckPlugin

LOG = logging.getLogger("deck_kanban.plugins")

BUILTIN_PLUGIN_MODULES = (
    "deck_kanban.plugins.builtin.due_date_notifier",
    "deck_kanban.plugins.builtin.markdown_preview",
    "deck_kanban.plugins.builtin.wip_limits",
)


class PluginManager:
    """Discovers built-in and user plugins and dispatches lifecycle hooks safely."""

    def __init__(self, user_plugin_dir: Path, app: Any) -> None:
        self._user_dir = user_plugin_dir
        self._app = app
        self._plugins: dict[str, DeckPlugin] = {}
        self._enabled_ids: set[str] = set()

    def load_all(self) -> None:
        """Load built-in plugins and scan ~/.local/share/deck-kanban/plugins/*.py."""
        for module_path in BUILTIN_PLUGIN_MODULES:
            self._load_builtin(module_path)

        if self._user_dir.exists():
            for py_file in sorted(self._user_dir.glob("*.py")):
                if not py_file.name.startswith("_"):
                    self._load_external_file(py_file)

    def _load_builtin(self, module_path: str) -> None:
        try:
            module = importlib.import_module(module_path)
            self._register_module(module)
        except Exception as exc:  # noqa: BLE001
            LOG.exception("Failed loading built-in plugin %s: %s", module_path, exc)

    def _load_external_file(self, py_file: Path) -> None:
        try:
            spec = importlib.util.spec_from_file_location(py_file.stem, py_file)
            if spec is None or spec.loader is None:
                return
            module = importlib.util.module_from_spec(spec)
            spec.loader.exec_module(module)
            self._register_module(module)
        except Exception as exc:  # noqa: BLE001
            LOG.exception("Failed loading user plugin %s: %s", py_file, exc)

    def _register_module(self, module: Any) -> None:
        factory = getattr(module, "create_plugin", None)
        if not callable(factory):
            return
        instance: DeckPlugin = factory(self._app)
        pid = instance.metadata.plugin_id
        self._plugins[pid] = instance
        self._enabled_ids.add(pid)
        instance.on_load()
        LOG.info("Activated plugin %s v%s", pid, instance.metadata.version)

    def set_enabled(self, plugin_id: str, enabled: bool) -> None:
        """Toggle a plugin at runtime without restarting the GTK application."""
        plugin = self._plugins.get(plugin_id)
        if plugin is None:
            return
        if enabled and plugin_id not in self._enabled_ids:
            self._enabled_ids.add(plugin_id)
            plugin.on_load()
        elif not enabled and plugin_id in self._enabled_ids:
            self._enabled_ids.remove(plugin_id)
            plugin.on_unload()

    def dispatch(self, hook_name: str, **kwargs: Any) -> list[Any]:
        """Execute a named hook across all enabled plugins with error isolation."""
        results: list[Any] = []
        for pid in tuple(self._enabled_ids):
            plugin = self._plugins.get(pid)
            if plugin is None or hook_name not in plugin.metadata.hooks:
                continue
            handler = getattr(plugin, hook_name, None)
            if not callable(handler):
                continue
            try:
                res = handler(**kwargs)
                if res is not None:
                    results.append(res)
            except Exception as exc:  # noqa: BLE001
                LOG.error("Plugin %s raised in %s: %s", pid, hook_name, exc)
        return results

    def unload_all(self) -> None:
        """Cleanly unload all active plugins on application exit."""
        for pid in list(self._enabled_ids):
            self.set_enabled(pid, False)
`,
  },
  {
    path: 'deck_kanban/plugins/builtin/due_date_notifier.py',
    language: 'python',
    category: 'plugins',
    description: 'Built-in plugin sending native desktop alerts via Gio.Notification for upcoming due dates.',
    content: `"""Built-in plugin dispatching native desktop alerts via Gio.Notification."""

from __future__ import annotations

from datetime import datetime, timedelta, timezone
from typing import Any

import gi

gi.require_version("Gio", "2.0")
from gi.repository import Gio

from deck_kanban.plugins.base import DeckPlugin, PluginMetadata


class DueDateNotifierPlugin(DeckPlugin):
    """Notifies the user when synced Deck cards are due within 24 hours."""

    metadata = PluginMetadata(
        plugin_id="due_date_notifier",
        name="Due Date Notifier",
        version="1.0.0",
        author="Deck Kanban Core",
        hooks=("on_sync_complete",),
    )

    def __init__(self, app: Any, window_hours: int = 24) -> None:
        super().__init__(app)
        self._window = timedelta(hours=window_hours)
        self._notified_card_ids: set[int] = set()

    def on_sync_complete(self, board_id: int, stacks: list[dict[str, Any]]) -> None:
        now = datetime.now(timezone.utc)
        for stack in stacks:
            for card in stack.get("cards", []):
                due_raw = card.get("duedate")
                card_id = int(card.get("id", 0))
                if not due_raw or card_id in self._notified_card_ids:
                    continue
                due_dt = self._parse_iso(str(due_raw))
                if due_dt is None:
                    continue
                if due_dt <= now + self._window:
                    self._dispatch_notification(card_id, str(card.get("title", "")), str(due_raw))
                    self._notified_card_ids.add(card_id)

    def _dispatch_notification(self, card_id: int, title: str, due_text: str) -> None:
        notif = Gio.Notification.new("Nextcloud Deck")
        notif.set_body(f"{title} ({due_text})")
        notif.set_priority(Gio.NotificationPriority.NORMAL)
        self.app.send_notification(f"deck-due-{card_id}", notif)

    @staticmethod
    def _parse_iso(value: str) -> datetime | None:
        try:
            normalized = value.replace("Z", "+00:00")
            parsed = datetime.fromisoformat(normalized)
            return parsed if parsed.tzinfo else parsed.replace(tzinfo=timezone.utc)
        except ValueError:
            return None


def create_plugin(app: Any) -> DeckPlugin:
    return DueDateNotifierPlugin(app)
`,
  },
  {
    path: 'deck_kanban/plugins/builtin/markdown_preview.py',
    language: 'python',
    category: 'plugins',
    description: 'Built-in zero-WebKit plugin converting Deck Markdown descriptions to Pango markup.',
    content: `"""Built-in lightweight Markdown-to-Pango renderer (zero WebKitGTK RAM overhead)."""

from __future__ import annotations

import re
from typing import Any

import gi

gi.require_version("GLib", "2.0")
from gi.repository import GLib

from deck_kanban.plugins.base import DeckPlugin, PluginMetadata

BOLD_RE = re.compile(r"\\*\\*([^*\\n]+?)\\*\\*")
ITALIC_RE = re.compile(r"(?<!\\*)\\*([^*\\n]+?)\\*(?!\\*)")
STRIKE_RE = re.compile(r"~~([^~\\n]+?)~~")
CODE_RE = re.compile(r"\`([^\`\\n]+)\`")
LINK_RE = re.compile(r"\\[([^\\]\\n]+)\\]\\((https?://[^)\\s]+|mailto:[^)\\s]+)\\)")


class MarkdownPangoPlugin(DeckPlugin):
    """Converts official Nextcloud Deck Markdown syntax into safe, escaped Pango markup."""

    metadata = PluginMetadata(
        plugin_id="markdown_preview",
        name="Pango Markdown Renderer",
        version="1.1.0",
        author="Deck Kanban Core",
        hooks=("on_card_render", "on_card_detail_open"),
    )

    def on_card_detail_open(self, markdown: str) -> str:
        return self.to_pango(markdown)

    def on_card_render(self, card: dict[str, Any], container: Any) -> None:
        description = str(card.get("description", "")).strip()
        if not description:
            return
        from gi.repository import Gtk, Pango

        lbl = Gtk.Label()
        lbl.set_xalign(0.0)
        lbl.set_line_wrap(True)
        lbl.set_line_wrap_mode(Pango.WrapMode.WORD_CHAR)
        lbl.set_width_chars(1)
        lbl.set_max_width_chars(24)
        lbl.set_markup(self.to_pango(description))
        container.pack_start(lbl, False, False, 0)

    @classmethod
    def _format_inline(cls, text: str) -> str:
        escaped = GLib.markup_escape_text(text)
        formatted = CODE_RE.sub(r"<tt>\\1</tt>", escaped)
        formatted = BOLD_RE.sub(r"<b>\\1</b>", formatted)
        formatted = STRIKE_RE.sub(r"<s>\\1</s>", formatted)
        formatted = ITALIC_RE.sub(r"<i>\\1</i>", formatted)
        formatted = LINK_RE.sub(r'<a href="\\2">\\1</a>', formatted)
        return formatted

    @classmethod
    def to_pango(cls, markdown: str) -> str:
        """Escape untrusted text first, then apply safe Pango tags for Nextcloud Deck Markdown."""
        out_lines: list[str] = []
        in_code_block = False
        for raw_line in markdown.replace("\\r\\n", "\\n").splitlines():
            stripped = raw_line.strip()
            if stripped.startswith("\`\`\`"):
                in_code_block = not in_code_block
                continue
            if in_code_block:
                out_lines.append(f"<tt>{GLib.markup_escape_text(raw_line)}</tt>")
                continue
            if re.match(r"^(?:---+|\\*\\*\\*+|___+)$", stripped):
                out_lines.append("────────")
                continue
            h_match = re.match(r"^(#{1,6})\\s+(.*)$", stripped)
            if h_match:
                out_lines.append(f"<b>{cls._format_inline(h_match.group(2))}</b>")
                continue
            task_match = re.match(r"^[-*+]\\s+\\[([ xX])\\]\\s*(.*)$", stripped)
            if task_match:
                checked = task_match.group(1).lower() == "x"
                box = "☑" if checked else "☐"
                content = cls._format_inline(task_match.group(2))
                out_lines.append(f"{box} <s>{content}</s>" if checked else f"{box} {content}")
                continue
            if re.match(r"^[-*+]\\s+", stripped):
                bullet_body = re.sub(r"^[-*+]\\s+", "", stripped)
                out_lines.append(f"• {cls._format_inline(bullet_body)}")
                continue
            if stripped.startswith(">"):
                q_body = re.sub(r"^>\\s?", "", stripped)
                out_lines.append(f"│ <i>{cls._format_inline(q_body)}</i>")
                continue
            out_lines.append(cls._format_inline(raw_line))
        return "\\n".join(out_lines)


def create_plugin(app: Any) -> DeckPlugin:
    return MarkdownPangoPlugin(app)
`,
  },
  {
    path: 'deck_kanban/plugins/builtin/wip_limits.py',
    language: 'python',
    category: 'plugins',
    description: 'Built-in Kanban Work-In-Progress limit monitor for active stacks.',
    content: `"""Built-in plugin enforcing soft Work-In-Progress (WIP) limits on Kanban stacks."""

from __future__ import annotations

from typing import Any

from deck_kanban.plugins.base import DeckPlugin, PluginMetadata


class WipLimitsPlugin(DeckPlugin):
    """Highlights stacks exceeding the configured card limit."""

    metadata = PluginMetadata(
        plugin_id="wip_limits",
        name="Stack WIP Limits",
        version="1.0.0",
        author="Deck Kanban Core",
        hooks=("on_stack_render",),
    )

    def __init__(self, app: Any) -> None:
        super().__init__(app)

    def on_stack_render(self, stack: dict[str, Any], card_count: int, header_widget: Any) -> None:
        limit = int(stack.get("wipLimit") or 0)
        if limit <= 0 or card_count <= limit:
            return

        from gi.repository import Gtk

        warning = Gtk.Label(label=f"WIP {card_count}/{limit}")
        warning.get_style_context().add_class("deck-wip-warning")
        header_widget.pack_end(warning, False, False, 0)


def create_plugin(app: Any) -> DeckPlugin:
    return WipLimitsPlugin(app)
`,
  },
];
