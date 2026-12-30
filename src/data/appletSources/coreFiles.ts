import type { AppletSourceFile } from '../../types/applet';

/**
 * Core Python 3, GLib/GIO, GNOME Online Accounts, SQLite WAL, and Theme Monitor
 * modules for the Linux Mint >= 22.3 Nextcloud Deck Kanban Applet.
 * All code comments and docstrings are written strictly in English.
 */
export const CORE_SOURCE_FILES: AppletSourceFile[] = [
  {
    path: 'deck_kanban/__init__.py',
    language: 'python',
    category: 'core',
    description: 'Package metadata and shared D-Bus application identifiers.',
    content: `"""Nextcloud Deck Kanban applet backend and GTK3/GTK4 desktop UI for Linux Mint."""

APP_ID = "org.mint.DeckKanban"
APP_NAME = "Deck Kanban"
APP_VERSION = "0.8.7"
GETTEXT_DOMAIN = "deck-kanban"
`,
  },
  {
    path: 'deck_kanban/main.py',
    language: 'python',
    category: 'core',
    description: 'Single-instance Gio/GTK application entry point with D-Bus activation and GTK3 priority.',
    executable: true,
    content: `#!/usr/bin/env python3
"""Application entry point for the Linux Mint Nextcloud Deck Kanban applet.

Uses GTK3 as the primary toolkit (matching Linux Mint >= 22.3 Cinnamon Mint-Y themes),
with an optional GTK4 adapter selectable via \`\`--toolkit=gtk4\`\`.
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
`,
  },
  {
    path: 'deck_kanban/core/goa_client.py',
    language: 'python',
    category: 'core',
    description: 'Asynchronous GNOME Online Accounts client resolving Nextcloud credentials without plaintext storage.',
    content: `"""GNOME Online Accounts (GOA) integration for Nextcloud authentication.

Uses GObject Introspection (\`\`Goa 1.0\`\`) over GLib/GIO asynchronous calls so
credentials remain strictly inside the system keyring managed by GOA.
"""

from __future__ import annotations

import logging
from dataclasses import dataclass
from typing import Callable
from urllib.parse import urlsplit

import gi

gi.require_version("Gio", "2.0")
gi.require_version("Goa", "1.0")
from gi.repository import Gio, GLib, Goa

LOG = logging.getLogger("deck_kanban.goa")

NEXTCLOUD_PROVIDERS = frozenset({"owncloud", "nextcloud"})


@dataclass(frozen=True, slots=True)
class NextcloudAccount:
    """Resolved Nextcloud endpoint and account metadata from GOA."""

    goa_id: str
    identity: str
    base_url: str
    username: str
    provider_type: str


class GoaNextcloudClient:
    """Async wrapper around \`\`Goa.Client\`\` with live account change signals."""

    def __init__(self) -> None:
        self._client: Goa.Client | None = None
        self._cancellable = Gio.Cancellable()
        self._active_object: Goa.Object | None = None
        self._active_account: NextcloudAccount | None = None
        self._listeners: list[Callable[[NextcloudAccount | None], None]] = []

    @property
    def active_account(self) -> NextcloudAccount | None:
        """Return the currently bound Nextcloud GOA account, if available."""
        return self._active_account

    def subscribe(self, callback: Callable[[NextcloudAccount | None], None]) -> None:
        """Register a callback invoked when GOA Nextcloud accounts change."""
        self._listeners.append(callback)

    def discover_async(
        self,
        callback: Callable[[NextcloudAccount | None, str | None], None],
    ) -> None:
        """Connect to the GOA daemon asynchronously without blocking GTK."""
        Goa.Client.new(self._cancellable, self._on_client_ready, callback)

    def _on_client_ready(
        self,
        _source: Goa.Client | None,
        result: Gio.AsyncResult,
        callback: Callable[[NextcloudAccount | None, str | None], None],
    ) -> None:
        try:
            self._client = Goa.Client.new_finish(result)
        except GLib.Error as exc:
            LOG.error("Failed to initialize Goa.Client: %s", exc.message)
            callback(None, exc.message)
            return

        # Monitor GOA signals for dynamic account additions or removals.
        self._client.connect("account-added", self._on_accounts_changed)
        self._client.connect("account-removed", self._on_accounts_changed)
        self._client.connect("account-changed", self._on_accounts_changed)

        account = self._select_nextcloud_account()
        if account is None:
            callback(None, "No Nextcloud/ownCloud account configured in GNOME Online Accounts.")
        else:
            callback(account, None)

    def _on_accounts_changed(self, *_args) -> None:
        """Re-evaluate active Nextcloud account when system settings change."""
        account = self._select_nextcloud_account()
        for listener in self._listeners:
            listener(account)

    def _select_nextcloud_account(self) -> NextcloudAccount | None:
        """Scan GOA objects for the first enabled Nextcloud/ownCloud provider."""
        if self._client is None:
            return None

        for goa_obj in self._client.get_accounts():
            acct = goa_obj.get_account()
            if acct is None:
                continue
            provider = (acct.props.provider_type or "").lower()
            if provider not in NEXTCLOUD_PROVIDERS:
                continue
            if acct.props.attention_needed:
                LOG.warning("GOA account %s requires re-authentication.", acct.props.id)
                continue

            base_url = self._extract_base_url(goa_obj, acct)
            if not base_url:
                continue

            username = acct.props.identity or ""
            self._active_object = goa_obj
            self._active_account = NextcloudAccount(
                goa_id=acct.props.id,
                identity=acct.props.presentation_identity or username,
                base_url=base_url.rstrip("/"),
                username=username,
                provider_type=provider,
            )
            return self._active_account

        self._active_object = None
        self._active_account = None
        return None

    @staticmethod
    def _extract_base_url(goa_obj: Goa.Object, acct: Goa.Account) -> str | None:
        """Derive the HTTPS base URL from GOA Files (WebDAV) interface."""
        files_iface = goa_obj.get_files()
        if files_iface is not None and files_iface.props.uri:
            parts = urlsplit(files_iface.props.uri)
            scheme = "https" if parts.scheme in ("davs", "https") else "http"
            host = parts.hostname or ""
            port = f":{parts.port}" if parts.port else ""
            # Strip standard WebDAV suffix (/remote.php/dav/files/...)
            root_path = parts.path.split("/remote.php")[0] if "/remote.php" in parts.path else ""
            if host:
                return f"{scheme}://{host}{port}{root_path}"

        # Fallback: extract host from presentation_identity (user@cloud.example.org)
        identity = acct.props.presentation_identity or ""
        if "@" in identity:
            host = identity.split("@", 1)[1].strip()
            if host:
                return f"https://{host}"
        return None

    def get_password_async(
        self,
        callback: Callable[[str | None, str | None], None],
    ) -> None:
        """Fetch password or app-token directly from GOA PasswordBased interface."""
        if self._active_object is None:
            callback(None, "No active Nextcloud GOA account.")
            return

        pwd_iface = self._active_object.get_password_based()
        if pwd_iface is None:
            callback(None, "GOA account does not expose PasswordBased credentials.")
            return

        pwd_iface.call_get_password(
            "password",
            self._cancellable,
            self._on_password_ready,
            callback,
        )

    @staticmethod
    def _on_password_ready(
        pwd_iface: Goa.PasswordBased,
        result: Gio.AsyncResult,
        callback: Callable[[str | None, str | None], None],
    ) -> None:
        try:
            secret = pwd_iface.call_get_password_finish(result)
            callback(secret, None)
        except GLib.Error as exc:
            LOG.error("Unable to retrieve GOA password: %s", exc.message)
            callback(None, exc.message)

    def cancel(self) -> None:
        """Cancel all pending asynchronous GOA D-Bus requests."""
        self._cancellable.cancel()
`,
  },
  {
    path: 'deck_kanban/core/deck_api.py',
    language: 'python',
    category: 'core',
    description: 'Non-blocking Nextcloud Deck REST v1.0/v1.1 client built on GLib, GIO, and Libsoup 3.0.',
    content: `"""Non-blocking Nextcloud Deck REST API client built on GLib/GIO and Libsoup 3.0.

All network I/O runs asynchronously inside the default \`\`GLib.MainContext\`\` using
\`\`Gio.AsyncResult\`\` callbacks, eliminating Python thread overhead and keeping
the GTK3 interface responsive at 60 FPS.
"""

from __future__ import annotations

import base64
import json
import logging
from typing import Any, Callable

import gi

gi.require_version("Gio", "2.0")
gi.require_version("GLib", "2.0")
gi.require_version("Soup", "3.0")
from gi.repository import Gio, GLib, Soup

from deck_kanban import APP_VERSION
from deck_kanban.core.goa_client import NextcloudAccount

LOG = logging.getLogger("deck_kanban.api")

JsonCallback = Callable[[Any | None, int, str | None, str | None], None]


class DeckApiClient:
    """Async HTTP/2 REST client for Nextcloud Deck (/index.php/apps/deck/api/v1.0)."""

    API_PREFIX = "/index.php/apps/deck/api/v1.0"

    def __init__(self, timeout_seconds: int = 15) -> None:
        self._session = Soup.Session()
        self._session.set_timeout(timeout_seconds)
        self._session.set_user_agent(f"MintDeckKanban/{APP_VERSION} (Linux Mint; GLib/GIO)")
        self._cancellable = Gio.Cancellable()

    def _build_message(
        self,
        method: str,
        account: NextcloudAccount,
        password: str,
        endpoint: str,
        payload: dict[str, Any] | None = None,
        if_modified_since: str | None = None,
    ) -> Soup.Message:
        """Construct an authenticated OCS-compliant Soup.Message."""
        url = f"{account.base_url}{self.API_PREFIX}{endpoint}"
        msg = Soup.Message.new(method, url)
        headers = msg.get_request_headers()

        # Required by Nextcloud OCS/Deck endpoints to avoid CSRF rejection.
        headers.append("OCS-APIRequest", "true")
        headers.append("Accept", "application/json")

        token = base64.b64encode(f"{account.username}:{password}".encode("utf-8")).decode("ascii")
        headers.append("Authorization", f"Basic {token}")

        if if_modified_since:
            headers.append("If-Modified-Since", if_modified_since)

        if payload is not None:
            raw_bytes = json.dumps(payload, separators=(",", ":")).encode("utf-8")
            msg.set_request_body_from_bytes("application/json", GLib.Bytes.new(raw_bytes))

        return msg

    def _send_json_async(
        self,
        msg: Soup.Message,
        callback: JsonCallback,
    ) -> None:
        """Execute a Soup.Message asynchronously via GIO and parse JSON responses."""
        self._session.send_and_read_async(
            msg,
            GLib.PRIORITY_DEFAULT,
            self._cancellable,
            self._on_response_bytes,
            (msg, callback),
        )

    @staticmethod
    def _on_response_bytes(
        session: Soup.Session,
        result: Gio.AsyncResult,
        user_data: tuple[Soup.Message, JsonCallback],
    ) -> None:
        msg, callback = user_data
        try:
            glib_bytes = session.send_and_read_finish(result)
        except GLib.Error as exc:
            LOG.warning("GIO network error: %s", exc.message)
            callback(None, 0, None, exc.message)
            return

        status = msg.get_status()
        resp_headers = msg.get_response_headers()
        last_modified = resp_headers.get_one("Last-Modified")

        # HTTP 304 Not Modified allows skipping JSON decoding completely.
        if status == Soup.Status.NOT_MODIFIED:
            callback(None, int(status), last_modified, None)
            return

        if status < 200 or status >= 300:
            callback(None, int(status), last_modified, f"HTTP {status}: {msg.get_reason_phrase()}")
            return

        raw = glib_bytes.get_data() if glib_bytes is not None else b""
        if not raw:
            callback(None, int(status), last_modified, None)
            return

        try:
            decoded = json.loads(raw.decode("utf-8"))
            callback(decoded, int(status), last_modified, None)
        except (UnicodeDecodeError, json.JSONDecodeError) as exc:
            callback(None, int(status), last_modified, f"Invalid JSON payload: {exc}")

    def fetch_boards_async(
        self,
        account: NextcloudAccount,
        password: str,
        callback: JsonCallback,
        if_modified_since: str | None = None,
    ) -> None:
        """GET /boards?details=true with optional If-Modified-Since delta check."""
        msg = self._build_message(
            "GET",
            account,
            password,
            "/boards?details=true",
            if_modified_since=if_modified_since,
        )
        self._send_json_async(msg, callback)

    def fetch_stacks_async(
        self,
        account: NextcloudAccount,
        password: str,
        board_id: int,
        callback: JsonCallback,
        if_modified_since: str | None = None,
    ) -> None:
        """GET /boards/{board_id}/stacks including nested Deck cards."""
        msg = self._build_message(
            "GET",
            account,
            password,
            f"/boards/{board_id}/stacks",
            if_modified_since=if_modified_since,
        )
        self._send_json_async(msg, callback)

    def create_card_async(
        self,
        account: NextcloudAccount,
        password: str,
        board_id: int,
        stack_id: int,
        title: str,
        description: str,
        duedate: str | None,
        callback: JsonCallback,
    ) -> None:
        """POST /boards/{board_id}/stacks/{stack_id}/cards to create a Deck card."""
        payload: dict[str, Any] = {
            "title": title,
            "type": "plain",
            "order": 999,
            "description": description,
        }
        if duedate:
            payload["duedate"] = duedate

        msg = self._build_message(
            "POST",
            account,
            password,
            f"/boards/{board_id}/stacks/{stack_id}/cards",
            payload=payload,
        )
        self._send_json_async(msg, callback)

    def update_card_async(
        self,
        account: NextcloudAccount,
        password: str,
        board_id: int,
        stack_id: int,
        card_id: int,
        card_payload: dict[str, Any],
        callback: JsonCallback,
    ) -> None:
        """PUT /boards/{board_id}/stacks/{stack_id}/cards/{card_id} to update a card."""
        msg = self._build_message(
            "PUT",
            account,
            password,
            f"/boards/{board_id}/stacks/{stack_id}/cards/{card_id}",
            payload=card_payload,
        )
        self._send_json_async(msg, callback)

    def delete_card_async(
        self,
        account: NextcloudAccount,
        password: str,
        board_id: int,
        stack_id: int,
        card_id: int,
        callback: JsonCallback,
    ) -> None:
        """DELETE /boards/{board_id}/stacks/{stack_id}/cards/{card_id} to remove a card."""
        msg = self._build_message(
            "DELETE",
            account,
            password,
            f"/boards/{board_id}/stacks/{stack_id}/cards/{card_id}",
        )
        self._send_json_async(msg, callback)

    def reorder_card_async(
        self,
        account: NextcloudAccount,
        password: str,
        board_id: int,
        url_stack_id: int,
        card_id: int,
        target_stack_id: int,
        target_order: int,
        callback: JsonCallback,
    ) -> None:
        """PUT /boards/{board_id}/stacks/{url_stack_id}/cards/{card_id}/reorder."""
        msg = self._build_message(
            "PUT",
            account,
            password,
            f"/boards/{board_id}/stacks/{url_stack_id}/cards/{card_id}/reorder",
            payload={"order": int(target_order), "stackId": int(target_stack_id)},
        )
        self._send_json_async(msg, callback)

    def create_board_async(
        self,
        account: NextcloudAccount,
        password: str,
        title: str,
        color: str,
        callback: JsonCallback,
    ) -> None:
        """POST /boards to create a new Nextcloud Deck board (color without leading #)."""
        msg = self._build_message(
            "POST",
            account,
            password,
            "/boards",
            payload={"title": title, "color": color.lstrip("#")},
        )
        self._send_json_async(msg, callback)

    def update_board_async(
        self,
        account: NextcloudAccount,
        password: str,
        board_id: int,
        title: str,
        color: str,
        archived: bool,
        callback: JsonCallback,
    ) -> None:
        """PUT /boards/{board_id} to rename, recolor, or archive/unarchive a board."""
        msg = self._build_message(
            "PUT",
            account,
            password,
            f"/boards/{board_id}",
            payload={"title": title, "color": color.lstrip("#"), "archived": archived},
        )
        self._send_json_async(msg, callback)

    def delete_board_async(
        self,
        account: NextcloudAccount,
        password: str,
        board_id: int,
        callback: JsonCallback,
    ) -> None:
        """DELETE /boards/{board_id} to soft-delete a board."""
        msg = self._build_message("DELETE", account, password, f"/boards/{board_id}")
        self._send_json_async(msg, callback)

    def undo_delete_board_async(
        self,
        account: NextcloudAccount,
        password: str,
        board_id: int,
        callback: JsonCallback,
    ) -> None:
        """POST /boards/{board_id}/undo_delete to restore a recently deleted board."""
        msg = self._build_message("POST", account, password, f"/boards/{board_id}/undo_delete")
        self._send_json_async(msg, callback)

    def create_stack_async(
        self,
        account: NextcloudAccount,
        password: str,
        board_id: int,
        title: str,
        order: int,
        callback: JsonCallback,
    ) -> None:
        """POST /boards/{board_id}/stacks to append a new Kanban column."""
        msg = self._build_message(
            "POST",
            account,
            password,
            f"/boards/{board_id}/stacks",
            payload={"title": title, "order": order},
        )
        self._send_json_async(msg, callback)

    def update_stack_async(
        self,
        account: NextcloudAccount,
        password: str,
        board_id: int,
        stack_id: int,
        title: str,
        order: int,
        callback: JsonCallback,
    ) -> None:
        """PUT /boards/{board_id}/stacks/{stack_id} to rename or reorder a column."""
        msg = self._build_message(
            "PUT",
            account,
            password,
            f"/boards/{board_id}/stacks/{stack_id}",
            payload={"title": title, "order": order},
        )
        self._send_json_async(msg, callback)

    def delete_stack_async(
        self,
        account: NextcloudAccount,
        password: str,
        board_id: int,
        stack_id: int,
        callback: JsonCallback,
    ) -> None:
        """DELETE /boards/{board_id}/stacks/{stack_id} to remove a column."""
        msg = self._build_message(
            "DELETE",
            account,
            password,
            f"/boards/{board_id}/stacks/{stack_id}",
        )
        self._send_json_async(msg, callback)

    def fetch_board_async(
        self,
        account: NextcloudAccount,
        password: str,
        board_id: int,
        callback: JsonCallback,
    ) -> None:
        """GET /boards/{board_id} to retrieve board details including Nextcloud Deck labels."""
        msg = self._build_message("GET", account, password, f"/boards/{board_id}")
        self._send_json_async(msg, callback)

    def create_label_async(
        self,
        account: NextcloudAccount,
        password: str,
        board_id: int,
        title: str,
        color: str,
        callback: JsonCallback,
    ) -> None:
        """POST /boards/{board_id}/labels to create a synchronized Nextcloud Deck board tag."""
        msg = self._build_message(
            "POST",
            account,
            password,
            f"/boards/{board_id}/labels",
            payload={"title": title, "color": color.lstrip("#").upper()},
        )
        self._send_json_async(msg, callback)

    def update_label_async(
        self,
        account: NextcloudAccount,
        password: str,
        board_id: int,
        label_id: int,
        title: str,
        color: str,
        callback: JsonCallback,
    ) -> None:
        """PUT /boards/{board_id}/labels/{label_id} to rename or recolor a board tag."""
        msg = self._build_message(
            "PUT",
            account,
            password,
            f"/boards/{board_id}/labels/{label_id}",
            payload={"title": title, "color": color.lstrip("#").upper()},
        )
        self._send_json_async(msg, callback)

    def delete_label_async(
        self,
        account: NextcloudAccount,
        password: str,
        board_id: int,
        label_id: int,
        callback: JsonCallback,
    ) -> None:
        """DELETE /boards/{board_id}/labels/{label_id} to delete a board tag."""
        msg = self._build_message(
            "DELETE",
            account,
            password,
            f"/boards/{board_id}/labels/{label_id}",
        )
        self._send_json_async(msg, callback)

    def assign_label_async(
        self,
        account: NextcloudAccount,
        password: str,
        board_id: int,
        stack_id: int,
        card_id: int,
        label_id: int,
        callback: JsonCallback,
    ) -> None:
        """PUT /boards/{board_id}/stacks/{stack_id}/cards/{card_id}/assignLabel."""
        msg = self._build_message(
            "PUT",
            account,
            password,
            f"/boards/{board_id}/stacks/{stack_id}/cards/{card_id}/assignLabel",
            payload={"labelId": int(label_id)},
        )
        self._send_json_async(msg, callback)

    def remove_label_async(
        self,
        account: NextcloudAccount,
        password: str,
        board_id: int,
        stack_id: int,
        card_id: int,
        label_id: int,
        callback: JsonCallback,
    ) -> None:
        """PUT /boards/{board_id}/stacks/{stack_id}/cards/{card_id}/removeLabel."""
        msg = self._build_message(
            "PUT",
            account,
            password,
            f"/boards/{board_id}/stacks/{stack_id}/cards/{card_id}/removeLabel",
            payload={"labelId": int(label_id)},
        )
        self._send_json_async(msg, callback)

    def cancel_all(self) -> None:
        """Abort all in-flight Soup/GIO transfers."""
        self._cancellable.cancel()
        self._cancellable = Gio.Cancellable()
`,
  },
  {
    path: 'deck_kanban/core/cache.py',
    language: 'python',
    category: 'core',
    description: 'SQLite WAL-mode cache and offline write queue for instant cold start and low disk wear.',
    content: `"""Lightweight SQLite WAL cache for instant UI startup and offline resilience."""

from __future__ import annotations

import json
import sqlite3
from pathlib import Path
from typing import Any


class LocalCache:
    """Stores board snapshots, HTTP Last-Modified tokens, and offline mutations."""

    def __init__(self, db_path: Path) -> None:
        self._conn = sqlite3.connect(str(db_path), isolation_level=None)
        self._conn.execute("PRAGMA journal_mode=WAL;")
        self._conn.execute("PRAGMA synchronous=NORMAL;")
        self._conn.execute("PRAGMA temp_store=MEMORY;")
        self._init_schema()

    def _init_schema(self) -> None:
        self._conn.executescript(
            """
            CREATE TABLE IF NOT EXISTS sync_meta (
                key TEXT PRIMARY KEY,
                value TEXT NOT NULL
            );
            CREATE TABLE IF NOT EXISTS boards_cache (
                board_id INTEGER PRIMARY KEY,
                payload_json TEXT NOT NULL,
                updated_at TEXT NOT NULL
            );
            CREATE TABLE IF NOT EXISTS stacks_cache (
                board_id INTEGER PRIMARY KEY,
                payload_json TEXT NOT NULL,
                last_modified TEXT
            );
            CREATE TABLE IF NOT EXISTS pending_ops (
                op_id INTEGER PRIMARY KEY AUTOINCREMENT,
                op_type TEXT NOT NULL,
                payload_json TEXT NOT NULL,
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
            );
            CREATE TABLE IF NOT EXISTS stack_wip_limits (
                stack_id INTEGER PRIMARY KEY,
                wip_limit INTEGER NOT NULL
            );
            CREATE TABLE IF NOT EXISTS card_start_dates (
                card_id INTEGER PRIMARY KEY,
                startdate TEXT NOT NULL
            );
            CREATE TABLE IF NOT EXISTS board_grouped_stacks (
                board_id INTEGER NOT NULL,
                stack_id INTEGER NOT NULL,
                position INTEGER NOT NULL,
                PRIMARY KEY (board_id, stack_id)
            );
            CREATE TABLE IF NOT EXISTS card_clarify_flags (
                card_id INTEGER PRIMARY KEY
            );
            """
        )

    def get_meta(self, key: str) -> str | None:
        row = self._conn.execute(
            "SELECT value FROM sync_meta WHERE key = ?",
            (key,),
        ).fetchone()
        return row[0] if row else None

    def set_meta(self, key: str, value: str) -> None:
        self._conn.execute(
            "INSERT OR REPLACE INTO sync_meta (key, value) VALUES (?, ?)",
            (key, value),
        )

    def get_board_order(self) -> list[int]:
        """Return the user's persisted manual board ordering."""
        raw = self.get_meta("board_order")
        if not raw:
            return []
        try:
            parsed = json.loads(raw)
            return [int(x) for x in parsed] if isinstance(parsed, list) else []
        except (ValueError, TypeError):
            return []

    def save_board_order(self, board_ids: list[int]) -> None:
        """Persist custom manual board ordering across sessions."""
        self.set_meta("board_order", json.dumps([int(bid) for bid in board_ids]))

    def get_stack_wip_limits(self) -> dict[int, int]:
        """Return mapping of stack_id -> configured WIP limit."""
        rows = self._conn.execute(
            "SELECT stack_id, wip_limit FROM stack_wip_limits"
        ).fetchall()
        return {int(r[0]): int(r[1]) for r in rows if int(r[1]) > 0}

    def set_stack_wip_limit(self, stack_id: int, wip_limit: int | None) -> None:
        """Store or clear a per-stack WIP limit (0 or None clears the limit)."""
        with self._conn:
            if wip_limit is None or int(wip_limit) <= 0:
                self._conn.execute(
                    "DELETE FROM stack_wip_limits WHERE stack_id = ?",
                    (int(stack_id),),
                )
            else:
                self._conn.execute(
                    "INSERT OR REPLACE INTO stack_wip_limits (stack_id, wip_limit) VALUES (?, ?)",
                    (int(stack_id), int(wip_limit)),
                )

    def get_clarify_card_ids(self) -> set[int]:
        """Return the set of card IDs explicitly placed in the WIP 'Zu klären' section."""
        rows = self._conn.execute("SELECT card_id FROM card_clarify_flags").fetchall()
        return {int(r[0]) for r in rows}

    def set_card_clarify(self, card_id: int, clarify: bool) -> None:
        """Persist or clear a card's placement in the column's 'Zu klären' section."""
        with self._conn:
            if clarify:
                self._conn.execute(
                    "INSERT OR REPLACE INTO card_clarify_flags (card_id) VALUES (?)",
                    (int(card_id),),
                )
            else:
                self._conn.execute(
                    "DELETE FROM card_clarify_flags WHERE card_id = ?",
                    (int(card_id),),
                )

    def get_card_start_dates(self) -> dict[int, str]:
        """Return mapping of card_id -> ISO-8601 start date/time string."""
        rows = self._conn.execute(
            "SELECT card_id, startdate FROM card_start_dates"
        ).fetchall()
        return {int(r[0]): str(r[1]) for r in rows if r[1]}

    def set_card_start_date(self, card_id: int, startdate: str | None) -> None:
        """Persist or clear a card's start date/time locally in SQLite WAL."""
        cleaned = (startdate or "").strip()
        with self._conn:
            if not cleaned:
                self._conn.execute(
                    "DELETE FROM card_start_dates WHERE card_id = ?",
                    (int(card_id),),
                )
            else:
                self._conn.execute(
                    "INSERT OR REPLACE INTO card_start_dates (card_id, startdate) VALUES (?, ?)",
                    (int(card_id), cleaned),
                )

    def get_grouped_stack_ids(self, board_id: int) -> list[int]:
        """Return ordered stack IDs parked in the right collapsible grouping column for a board."""
        rows = self._conn.execute(
            "SELECT stack_id FROM board_grouped_stacks WHERE board_id = ? ORDER BY position ASC, stack_id ASC",
            (int(board_id),),
        ).fetchall()
        return [int(r[0]) for r in rows]

    def set_grouped_stack_ids(self, board_id: int, stack_ids: list[int]) -> None:
        """Persist the ordered list of parked stack IDs for a board in SQLite WAL."""
        seen: set[int] = set()
        deduped: list[int] = []
        for raw_sid in stack_ids:
            sid = int(raw_sid)
            if sid not in seen:
                seen.add(sid)
                deduped.append(sid)
        with self._conn:
            self._conn.execute(
                "DELETE FROM board_grouped_stacks WHERE board_id = ?",
                (int(board_id),),
            )
            for pos, sid in enumerate(deduped):
                self._conn.execute(
                    "INSERT INTO board_grouped_stacks (board_id, stack_id, position) VALUES (?, ?, ?)",
                    (int(board_id), sid, pos),
                )

    def save_boards(self, boards: list[dict[str, Any]], timestamp: str) -> None:
        with self._conn:
            for board in boards:
                self._conn.execute(
                    "INSERT OR REPLACE INTO boards_cache (board_id, payload_json, updated_at) VALUES (?, ?, ?)",
                    (int(board["id"]), json.dumps(board), timestamp),
                )

    def load_boards(self) -> list[dict[str, Any]]:
        rows = self._conn.execute(
            "SELECT payload_json FROM boards_cache ORDER BY board_id ASC"
        ).fetchall()
        return [json.loads(row[0]) for row in rows]

    def save_stacks(
        self,
        board_id: int,
        stacks: list[dict[str, Any]],
        last_modified: str | None,
    ) -> None:
        with self._conn:
            self._conn.execute(
                "INSERT OR REPLACE INTO stacks_cache (board_id, payload_json, last_modified) VALUES (?, ?, ?)",
                (board_id, json.dumps(stacks), last_modified),
            )

    def load_stacks(self, board_id: int) -> tuple[list[dict[str, Any]], str | None]:
        row = self._conn.execute(
            "SELECT payload_json, last_modified FROM stacks_cache WHERE board_id = ?",
            (board_id,),
        ).fetchone()
        if not row:
            return [], None
        return json.loads(row[0]), row[1]

    def load_all_stacks(self) -> dict[int, list[dict[str, Any]]]:
        """Load all cached board stack snapshots for instant cross-board card search."""
        rows = self._conn.execute(
            "SELECT board_id, payload_json FROM stacks_cache"
        ).fetchall()
        result: dict[int, list[dict[str, Any]]] = {}
        for board_id, payload_json in rows:
            try:
                parsed = json.loads(payload_json)
                if isinstance(parsed, list):
                    result[int(board_id)] = parsed
            except (ValueError, TypeError):
                continue
        return result

    def enqueue_operation(self, op_type: str, payload: dict[str, Any]) -> None:
        with self._conn:
            self._conn.execute(
                "INSERT INTO pending_ops (op_type, payload_json) VALUES (?, ?)",
                (op_type, json.dumps(payload)),
            )

    def pop_pending_operations(self) -> list[tuple[int, str, dict[str, Any]]]:
        rows = self._conn.execute(
            "SELECT op_id, op_type, payload_json FROM pending_ops ORDER BY op_id ASC"
        ).fetchall()
        return [(int(r[0]), str(r[1]), json.loads(r[2])) for r in rows]

    def delete_pending_operation(self, op_id: int) -> None:
        with self._conn:
            self._conn.execute("DELETE FROM pending_ops WHERE op_id = ?", (op_id,))

    def close(self) -> None:
        self._conn.close()
`,
  },
  {
    path: 'deck_kanban/core/sync_engine.py',
    language: 'python',
    category: 'core',
    description: 'Adaptive GLib timer synchronization coordinator with foreground/idle power scaling.',
    content: `"""Event-driven synchronization engine coordinating GOA, DeckApiClient, cache, and plugins."""

from __future__ import annotations

import logging
from datetime import datetime, timezone
from typing import Any, Callable

import gi

gi.require_version("GLib", "2.0")
from gi.repository import GLib

from deck_kanban.core.cache import LocalCache
from deck_kanban.core.deck_api import DeckApiClient
from deck_kanban.core.goa_client import GoaNextcloudClient
from deck_kanban.plugins.manager import PluginManager

LOG = logging.getLogger("deck_kanban.sync")


class SyncEngine:
    """Manages delta synchronization with adaptive intervals to minimize idle CPU."""

    FOREGROUND_INTERVAL_S = 90
    BACKGROUND_INTERVAL_S = 300

    def __init__(
        self,
        goa_client: GoaNextcloudClient,
        api_client: DeckApiClient,
        cache: LocalCache,
        plugin_manager: PluginManager,
    ) -> None:
        self.goa = goa_client
        self.api = api_client
        self.cache = cache
        self.plugins = plugin_manager

        self._timer_id: int = 0
        self._is_foreground: bool = True
        self._selected_board_id: int | None = None
        self._boards: list[dict[str, Any]] = []
        self._current_stacks: list[dict[str, Any]] = []
        self._all_board_stacks: dict[int, list[dict[str, Any]]] = self.cache.load_all_stacks()
        self._sync_in_flight: bool = False
        self._ui_listeners: list[Callable[[str, Any], None]] = []

    def subscribe_ui(self, listener: Callable[[str, Any], None]) -> None:
        """Subscribe UI widgets to sync lifecycle events."""
        self._ui_listeners.append(listener)

    def _emit(self, event_name: str, payload: Any = None) -> None:
        for listener in self._ui_listeners:
            listener(event_name, payload)

    def set_active_foreground(self, active: bool) -> None:
        """Relax polling cadence when the Kanban window is hidden to save battery."""
        self._is_foreground = active
        interval = self.FOREGROUND_INTERVAL_S if active else self.BACKGROUND_INTERVAL_S
        self.start_periodic_sync(interval)

    def start_periodic_sync(self, interval_seconds: int = FOREGROUND_INTERVAL_S) -> None:
        """Schedule GLib timeout source without creating Python background threads."""
        if self._timer_id:
            GLib.source_remove(self._timer_id)
        self._timer_id = GLib.timeout_add_seconds(interval_seconds, self._on_timer_tick)

    def _on_timer_tick(self) -> bool:
        self.sync_now()
        return GLib.SOURCE_CONTINUE

    def _apply_board_order(self, boards: list[dict[str, Any]]) -> list[dict[str, Any]]:
        """Sort boards according to the user's persisted drag-and-drop board order."""
        order = self.cache.get_board_order()
        if not order:
            return list(boards)
        rank = {bid: idx for idx, bid in enumerate(order)}
        return sorted(
            boards,
            key=lambda b: (rank.get(int(b.get("id", -1)), len(rank) + 100000), int(b.get("id", 0))),
        )

    def _attach_wip_limits(self, stacks: list[dict[str, Any]]) -> list[dict[str, Any]]:
        """Attach locally persisted per-stack WIP limits and card start dates onto stack payloads."""
        limits = self.cache.get_stack_wip_limits()
        start_dates = self.cache.get_card_start_dates()
        enriched: list[dict[str, Any]] = []
        for stack in stacks:
            copy = dict(stack)
            sid = int(copy.get("id", -1))
            copy["wipLimit"] = limits.get(sid, 0)
            enriched_cards: list[dict[str, Any]] = []
            for card in copy.get("cards") or []:
                card_copy = dict(card)
                cid = int(card_copy.get("id", -1))
                if not card_copy.get("startdate") and cid in start_dates:
                    card_copy["startdate"] = start_dates[cid]
                enriched_cards.append(card_copy)
            copy["cards"] = enriched_cards
            enriched.append(copy)
        return enriched

    def reorder_boards(self, ordered_board_ids: list[int]) -> None:
        """Persist custom manual board ordering and refresh the sidebar immediately."""
        self.cache.save_board_order(ordered_board_ids)
        if self._boards:
            self._boards = self._apply_board_order(self._boards)
            self._emit("boards-loaded", self._boards)

    def select_board(self, board_id: int) -> None:
        """Switch active board immediately and fetch its stacks without reloading boards."""
        self._selected_board_id = int(board_id)
        stacks, _ = self.cache.load_stacks(self._selected_board_id)
        self._current_stacks = self._attach_wip_limits(stacks)
        self._all_board_stacks[self._selected_board_id] = list(self._current_stacks)
        # Always emit immediately so previous board columns are replaced without lag.
        self._emit("stacks-loaded", {"board_id": self._selected_board_id, "stacks": self._current_stacks})
        self.fetch_stacks_for_board(self._selected_board_id, force_refresh=True)

    def search_all_boards(self, query: str) -> list[dict[str, Any]]:
        """Search cards across all non-deleted boards once at least 2 characters are entered.

        Uses multi-token progressive filtering across card title, description, tags, stack title,
        and board title so suggestions narrow cleanly as the query becomes more precise.
        """
        cleaned = query.strip()
        if len(cleaned) < 2:
            return []
        full_needle = cleaned.lower()
        terms = [t for t in full_needle.split() if t]
        if not terms:
            return []

        ranked_results: list[tuple[int, int, dict[str, Any]]] = []
        order_idx = 0

        for board in self._boards:
            if board.get("deletedAt"):
                continue
            board_id = int(board.get("id", -1))
            if board_id <= 0:
                continue
            board_title = str(board.get("title") or "")
            board_lower = board_title.lower()
            board_color = str(board.get("color") or "35A854")

            if board_id == self._selected_board_id and self._current_stacks:
                stacks = self._current_stacks
            else:
                stacks = self._all_board_stacks.get(board_id)
                if stacks is None:
                    cached_stacks, _ = self.cache.load_stacks(board_id)
                    stacks = cached_stacks
                    if cached_stacks:
                        self._all_board_stacks[board_id] = cached_stacks

            ordered_stacks = sorted(stacks or [], key=lambda s: int(s.get("order", 0)))
            for stack in ordered_stacks:
                stack_id = int(stack.get("id", -1))
                stack_title = str(stack.get("title") or "")
                stack_lower = stack_title.lower()
                cards = sorted(
                    [c for c in (stack.get("cards") or []) if not c.get("archived")],
                    key=lambda c: int(c.get("order", 0)),
                )
                for card in cards:
                    card_id = int(card.get("id", -1))
                    card_title = str(card.get("title") or "")
                    card_desc = str(card.get("description") or "")
                    card_labels = card.get("labels") or []
                    label_titles = [
                        str(lbl.get("title") or "")
                        for lbl in card_labels
                        if isinstance(lbl, dict) and str(lbl.get("title") or "").strip()
                    ]
                    title_lower = card_title.lower()
                    desc_lower = card_desc.lower()
                    labels_lower = " ".join(lt.lower() for lt in label_titles)
                    combined = f"{title_lower} {desc_lower} {labels_lower} {stack_lower} {board_lower}"

                    # Every token must match so results shrink monotonically as the user refines the query.
                    if not all(term in combined for term in terms):
                        continue

                    matched_tag = next(
                        (lt for lt in label_titles if any(term in lt.lower() for term in terms)),
                        "",
                    )
                    title_has_all = all(term in title_lower for term in terms)
                    title_has_full = full_needle in title_lower
                    desc_match_term = next((term for term in terms if term in desc_lower), "")
                    desc_idx = desc_lower.find(desc_match_term) if desc_match_term else -1

                    if title_lower.startswith(full_needle):
                        rank = 0
                    elif title_has_full:
                        rank = 1
                    elif title_has_all:
                        rank = 2
                    elif matched_tag:
                        rank = 3
                    elif desc_idx >= 0:
                        rank = 4
                    else:
                        rank = 5

                    snippet = ""
                    matched_in = "title"
                    if not title_has_all and matched_tag:
                        matched_in = "description"
                        snippet = f"#{matched_tag}"
                    elif not title_has_all and desc_idx >= 0 and desc_match_term:
                        matched_in = "description"
                        start = max(0, desc_idx - 18)
                        end = min(len(card_desc), desc_idx + len(desc_match_term) + 24)
                        raw_excerpt = card_desc[start:end].replace("\\n", " ").strip()
                        prefix = "…" if start > 0 else ""
                        suffix = "…" if end < len(card_desc) else ""
                        snippet = f"{prefix}{raw_excerpt}{suffix}"

                    ranked_results.append(
                        (
                            rank,
                            order_idx,
                            {
                                "board_id": board_id,
                                "board_title": board_title,
                                "board_color": board_color,
                                "stack_id": stack_id,
                                "stack_title": stack_title,
                                "card_id": card_id,
                                "card_title": card_title,
                                "matched_in": matched_in,
                                "matched_term": cleaned,
                                "snippet": snippet,
                            },
                        )
                    )
                    order_idx += 1

        ranked_results.sort(key=lambda item: (item[0], item[1]))
        return [item[2] for item in ranked_results[:50]]

    def fetch_stacks_for_board(self, board_id: int, force_refresh: bool = False) -> None:
        """Fetch stacks for a specific board independently of full board discovery."""
        account = self.goa.active_account
        if account is None:
            self._emit("sync-status", {"state": "unconfigured"})
            return

        self._emit("sync-status", {"state": "syncing"})

        def _on_secret(password: str | None, error: str | None) -> None:
            if error or not password:
                self._emit("sync-status", {"state": "offline_cache", "error": error})
                return
            stack_lm = None
            if not force_refresh:
                _, stack_lm = self.cache.load_stacks(board_id)
            self.api.fetch_stacks_async(
                account=account,
                password=password,
                board_id=board_id,
                if_modified_since=stack_lm,
                callback=lambda data, status, lm, err: self._on_stacks_fetched(
                    board_id, data, status, lm, err
                ),
            )

        self.goa.get_password_async(_on_secret)

    def sync_now(self, force_refresh: bool = False) -> None:
        """Trigger an asynchronous Nextcloud Deck delta sync."""
        if self._sync_in_flight and not force_refresh:
            return
        account = self.goa.active_account
        if account is None:
            self._emit("sync-status", {"state": "unconfigured"})
            return

        self._sync_in_flight = True
        self._emit("sync-status", {"state": "syncing"})
        self.goa.get_password_async(
            lambda pwd, err: self._on_secret_ready(pwd, err, force_refresh)
        )

    def _on_secret_ready(
        self,
        password: str | None,
        error: str | None,
        force_refresh: bool = False,
    ) -> None:
        account = self.goa.active_account
        if error or not password or account is None:
            self._sync_in_flight = False
            self._emit("sync-status", {"state": "offline_cache", "error": error})
            return

        last_mod = None if force_refresh else self.cache.get_meta("boards_last_modified")
        self.api.fetch_boards_async(
            account=account,
            password=password,
            if_modified_since=last_mod,
            callback=lambda data, status, lm, err: self._on_boards_fetched(
                account, password, data, status, lm, err, force_refresh
            ),
        )

    def _on_boards_fetched(
        self,
        account,
        password: str,
        boards: list[dict[str, Any]] | None,
        status: int,
        last_modified: str | None,
        error: str | None,
        force_refresh: bool = False,
    ) -> None:
        if error:
            self._sync_in_flight = False
            cached = self._apply_board_order(self.cache.load_boards())
            self._boards = cached
            self._emit("boards-loaded", cached)
            self._emit("sync-status", {"state": "offline_cache", "error": error})
            return

        if status == 304:
            boards_list = self.cache.load_boards()
        else:
            boards_list = boards or []
            now_iso = datetime.now(timezone.utc).isoformat()
            self.cache.save_boards(boards_list, now_iso)
            if last_modified:
                self.cache.set_meta("boards_last_modified", last_modified)

        boards_list = self._apply_board_order(boards_list)
        self._boards = boards_list

        board_ids = {int(b["id"]) for b in boards_list if "id" in b}
        if self._selected_board_id not in board_ids:
            self._selected_board_id = int(boards_list[0]["id"]) if boards_list else None

        self._emit("boards-loaded", boards_list)

        target_board_id = self._selected_board_id
        other_board_ids = [
            int(b["id"])
            for b in boards_list
            if "id" in b and not b.get("deletedAt") and int(b["id"]) != target_board_id
        ]
        if target_board_id is not None:
            stack_lm = None
            if not force_refresh:
                _, stack_lm = self.cache.load_stacks(target_board_id)
            self.api.fetch_stacks_async(
                account=account,
                password=password,
                board_id=target_board_id,
                if_modified_since=stack_lm,
                callback=lambda data, st, lm, err: self._on_stacks_fetched(
                    target_board_id, data, st, lm, err
                ),
            )
            if other_board_ids:
                self._prefetch_other_boards_stacks(account, password, other_board_ids)
        else:
            self._sync_in_flight = False
            self._emit("sync-status", {"state": "connected"})

    def _prefetch_other_boards_stacks(
        self,
        account,
        password: str,
        board_ids: list[int],
    ) -> None:
        """Sequentially warm the local search cache for non-active boards using If-Modified-Since."""
        queue = list(board_ids)

        def _next() -> None:
            if not queue:
                return
            bid = queue.pop(0)
            _, cached_lm = self.cache.load_stacks(bid)

            def _after(data, status: int, lm: str | None, err: str | None) -> None:
                if not err:
                    if status == 304:
                        cached_stacks, _ = self.cache.load_stacks(bid)
                        self._all_board_stacks[bid] = cached_stacks
                    elif isinstance(data, list):
                        self.cache.save_stacks(bid, data, lm)
                        self._all_board_stacks[bid] = data
                        self._emit("search-index-updated", {"board_id": bid})
                _next()

            self.api.fetch_stacks_async(
                account=account,
                password=password,
                board_id=bid,
                if_modified_since=cached_lm,
                callback=_after,
            )

        _next()

    def _on_stacks_fetched(
        self,
        board_id: int,
        stacks: list[dict[str, Any]] | None,
        status: int,
        last_modified: str | None,
        error: str | None,
    ) -> None:
        self._sync_in_flight = False

        if error:
            LOG.warning("Failed fetching stacks for board %s: %s", board_id, error)
            self._emit("sync-status", {"state": "offline_cache", "error": error})
            return

        if status == 304:
            resolved_stacks, _ = self.cache.load_stacks(board_id)
        else:
            resolved_stacks = stacks or []
            self.cache.save_stacks(board_id, resolved_stacks, last_modified)

        enriched = self._attach_wip_limits(resolved_stacks)
        self._all_board_stacks[board_id] = list(enriched)

        # Ignore stale responses if the user already switched to another board.
        if self._selected_board_id != board_id:
            self._emit("search-index-updated", {"board_id": board_id})
            return

        self._current_stacks = enriched
        self._emit("stacks-loaded", {"board_id": board_id, "stacks": self._current_stacks})
        self._emit("search-index-updated", {"board_id": board_id})
        self._emit("sync-status", {"state": "connected", "status_code": status})
        self.plugins.dispatch("on_sync_complete", board_id=board_id, stacks=self._current_stacks)

    def _apply_optimistic_move(
        self,
        board_id: int,
        source_stack_id: int,
        card_id: int,
        target_stack_id: int,
        target_order: int,
    ) -> None:
        """Update local stack state immediately so drag-and-drop feels instantaneous."""
        if self._selected_board_id != board_id:
            return
        moved_card: dict[str, Any] | None = None
        for stack in self._current_stacks:
            if int(stack.get("id", -1)) == source_stack_id:
                cards = sorted(list(stack.get("cards") or []), key=lambda c: int(c.get("order", 0)))
                for idx, card in enumerate(cards):
                    if int(card.get("id", -1)) == card_id:
                        moved_card = cards.pop(idx)
                        break
                for idx, card in enumerate(cards):
                    card["order"] = idx
                stack["cards"] = cards
                break

        if moved_card is None:
            return

        moved_card["stackId"] = target_stack_id
        moved_card["order"] = target_order
        for stack in self._current_stacks:
            if int(stack.get("id", -1)) == target_stack_id:
                cards = sorted(list(stack.get("cards") or []), key=lambda c: int(c.get("order", 0)))
                insert_idx = max(0, min(target_order, len(cards)))
                cards.insert(insert_idx, moved_card)
                for idx, card in enumerate(cards):
                    card["order"] = idx
                stack["cards"] = cards
                break

        self._all_board_stacks[board_id] = list(self._current_stacks)
        self.cache.save_stacks(board_id, self._current_stacks, None)
        self._emit("stacks-loaded", {"board_id": board_id, "stacks": self._current_stacks})

    def _find_card_snapshot(self, stack_id: int, card_id: int) -> dict[str, Any] | None:
        """Return a shallow copy of the card prior to optimistic stack relocation."""
        for stack in self._current_stacks:
            if int(stack.get("id", -1)) == stack_id:
                for card in stack.get("cards") or []:
                    if int(card.get("id", -1)) == card_id:
                        return dict(card)
        return None

    @staticmethod
    def _response_confirms_stack(data: Any, card_id: int, target_stack_id: int) -> bool:
        """Verify whether Deck API response confirms card_id now resides in target_stack_id."""
        if isinstance(data, dict):
            if int(data.get("id", -1)) == card_id:
                return int(data.get("stackId", -1)) == target_stack_id
            cards = data.get("cards")
            if isinstance(cards, list):
                return any(
                    int(c.get("id", -1)) == card_id and int(c.get("stackId", -1)) == target_stack_id
                    for c in cards
                    if isinstance(c, dict)
                )
        elif isinstance(data, list):
            for item in data:
                if not isinstance(item, dict):
                    continue
                if "cards" in item and isinstance(item["cards"], list):
                    for c in item["cards"]:
                        if (
                            isinstance(c, dict)
                            and int(c.get("id", -1)) == card_id
                            and int(c.get("stackId", item.get("id", -1))) == target_stack_id
                        ):
                            return True
                elif int(item.get("id", -1)) == card_id:
                    return int(item.get("stackId", -1)) == target_stack_id
        return False

    def get_clarify_card_ids(self) -> set[int]:
        """Return locally persisted card IDs placed in the WIP 'Zu klären' clarification zone."""
        return self.cache.get_clarify_card_ids()

    def move_card(
        self,
        board_id: int,
        source_stack_id: int,
        card_id: int,
        target_stack_id: int,
        target_order: int = 0,
        clarify: bool | None = None,
    ) -> None:
        """Move a card across stacks with Deck #6830 cross-version fallback pipeline.

        Some Nextcloud Deck releases ignore body \`\`stackId\`\` when URL \`\`{stackId}\`\`
        equals \`\`source_stack_id\`\` and return HTTP 200 without relocating the card.
        This method verifies relocation and falls back cleanly to:
          1. PUT /boards/{board_id}/stacks/{source_stack_id}/cards/{card_id}/reorder
          2. PUT /boards/{board_id}/stacks/{target_stack_id}/cards/{card_id}/reorder
          3. PUT /boards/{board_id}/stacks/{source_stack_id}/cards/{card_id} (full card update)
        """
        if clarify is not None:
            self.cache.set_card_clarify(card_id, bool(clarify))
        elif source_stack_id != target_stack_id:
            self.cache.set_card_clarify(card_id, False)

        card_snapshot = self._find_card_snapshot(source_stack_id, card_id)
        self._apply_optimistic_move(board_id, source_stack_id, card_id, target_stack_id, target_order)
        self.plugins.dispatch(
            "on_card_moved",
            board_id=board_id,
            card_id=card_id,
            source_stack_id=source_stack_id,
            target_stack_id=target_stack_id,
        )

        account = self.goa.active_account
        if account is None:
            self.cache.enqueue_operation(
                "reorder",
                {
                    "board_id": board_id,
                    "source_stack_id": source_stack_id,
                    "card_id": card_id,
                    "target_stack_id": target_stack_id,
                    "target_order": target_order,
                },
            )
            return

        def _send(password: str | None, error: str | None) -> None:
            if error or not password:
                self._emit("api-error", error or "Missing GOA credentials")
                self.fetch_stacks_for_board(board_id, force_refresh=True)
                return

            def _after_update_fallback(_data, status: int, _lm, err: str | None) -> None:
                if err:
                    LOG.error("Card stack update fallback failed (HTTP %s): %s", status, err)
                    self._emit("api-error", f"Move card failed: {err}")
                self.fetch_stacks_for_board(board_id, force_refresh=True)

            def _try_update_fallback() -> None:
                snap = card_snapshot or {"id": card_id, "title": "", "type": "plain"}
                owner = snap.get("owner")
                if isinstance(owner, dict):
                    owner_id = owner.get("uid") or owner.get("primaryKey") or account.username
                else:
                    owner_id = owner or account.username

                payload: dict[str, Any] = {
                    "title": str(snap.get("title", "")),
                    "description": str(snap.get("description") or ""),
                    "type": snap.get("type") or "plain",
                    "owner": owner_id,
                    "order": int(target_order),
                    "stackId": int(target_stack_id),
                    "duedate": snap.get("duedate"),
                    "archived": bool(snap.get("archived", False)),
                }
                LOG.info(
                    "Falling back to PUT /cards/%s with stackId=%s",
                    card_id,
                    target_stack_id,
                )
                self.api.update_card_async(
                    account=account,
                    password=password,
                    board_id=board_id,
                    stack_id=source_stack_id,
                    card_id=card_id,
                    card_payload=payload,
                    callback=_after_update_fallback,
                )

            def _after_target_url_reorder(data, status: int, _lm, err: str | None) -> None:
                if not err and self._response_confirms_stack(data, card_id, target_stack_id):
                    self.fetch_stacks_for_board(board_id, force_refresh=True)
                    return
                LOG.warning(
                    "Target-stack reorder did not relocate card %s (status=%s, err=%s); using card PUT fallback",
                    card_id,
                    status,
                    err,
                )
                _try_update_fallback()

            def _after_source_url_reorder(data, status: int, _lm, err: str | None) -> None:
                if not err and self._response_confirms_stack(data, card_id, target_stack_id):
                    self.fetch_stacks_for_board(board_id, force_refresh=True)
                    return
                if source_stack_id != target_stack_id:
                    LOG.info(
                        "Source-stack reorder did not move card %s to stack %s (status=%s); retrying via target stack URL",
                        card_id,
                        target_stack_id,
                        status,
                    )
                    self.api.reorder_card_async(
                        account=account,
                        password=password,
                        board_id=board_id,
                        url_stack_id=target_stack_id,
                        card_id=card_id,
                        target_stack_id=target_stack_id,
                        target_order=target_order,
                        callback=_after_target_url_reorder,
                    )
                else:
                    if err:
                        self._emit("api-error", f"Reorder failed: {err}")
                    self.fetch_stacks_for_board(board_id, force_refresh=True)

            self.api.reorder_card_async(
                account=account,
                password=password,
                board_id=board_id,
                url_stack_id=source_stack_id,
                card_id=card_id,
                target_stack_id=target_stack_id,
                target_order=target_order,
                callback=_after_source_url_reorder,
            )

        self.goa.get_password_async(_send)

    def get_board_labels(self, board_id: int) -> list[dict[str, Any]]:
        """Return all Nextcloud Deck labels (tags) defined on the specified board."""
        sources = self._boards or self.cache.load_boards()
        for board in sources:
            if int(board.get("id", -1)) != int(board_id):
                continue
            raw_labels = board.get("labels") or []
            normalized: list[dict[str, Any]] = []
            for lbl in raw_labels:
                if not isinstance(lbl, dict) or "id" not in lbl:
                    continue
                color_hex = str(lbl.get("color") or "317CCC").strip().lstrip("#").upper()
                if len(color_hex) != 6:
                    color_hex = "317CCC"
                normalized.append(
                    {
                        "id": int(lbl["id"]),
                        "title": str(lbl.get("title") or "").strip(),
                        "color": color_hex,
                    }
                )
            return normalized
        return []

    def _store_board_label_locally(self, board_id: int, label_obj: dict[str, Any]) -> None:
        """Persist a newly created Nextcloud Deck board label in memory and SQLite WAL cache."""
        if not isinstance(label_obj, dict) or "id" not in label_obj:
            return
        lid = int(label_obj["id"])
        clean_label = {
            "id": lid,
            "title": str(label_obj.get("title") or "").strip(),
            "color": str(label_obj.get("color") or "317CCC").strip().lstrip("#").upper(),
            "boardId": int(board_id),
        }
        updated = False
        for board in self._boards:
            if int(board.get("id", -1)) == int(board_id):
                labels = list(board.get("labels") or [])
                if not any(isinstance(x, dict) and int(x.get("id", -1)) == lid for x in labels):
                    labels.append(clean_label)
                    board["labels"] = labels
                    updated = True
                break
        if updated:
            now_iso = datetime.now(timezone.utc).isoformat()
            self.cache.save_boards(self._boards, now_iso)
            self._emit("boards-loaded", list(self._boards))

    def _create_labels_sequence(
        self,
        account,
        password: str,
        board_id: int,
        new_labels: list[dict[str, Any]],
        on_done: Callable[[list[int], bool], None],
    ) -> None:
        """Create any newly defined custom tags on Nextcloud Deck via POST /boards/{id}/labels."""
        existing = self.get_board_labels(board_id)
        existing_by_title = {lbl["title"].lower(): int(lbl["id"]) for lbl in existing}
        queue = list(new_labels or [])
        selected_created_ids: list[int] = []
        created_any = False

        def _step() -> None:
            nonlocal created_any
            if not queue:
                on_done(selected_created_ids, created_any)
                return
            spec = queue.pop(0)
            title = str(spec.get("title") or "").strip()
            color = str(spec.get("color") or "317CCC").strip().lstrip("#").upper()
            selected = bool(spec.get("selected", True))
            if not title:
                _step()
                return
            existing_id = existing_by_title.get(title.lower())
            if existing_id is not None:
                if selected and existing_id not in selected_created_ids:
                    selected_created_ids.append(existing_id)
                _step()
                return

            def _after_label(data, status: int, _lm, err: str | None) -> None:
                nonlocal created_any
                if err:
                    LOG.error("Creating Deck label '%s' failed (HTTP %s): %s", title, status, err)
                    self._emit("api-error", f"Tag creation failed: {err}")
                elif isinstance(data, dict) and "id" in data:
                    lid = int(data["id"])
                    created_any = True
                    existing_by_title[title.lower()] = lid
                    self._store_board_label_locally(board_id, data)
                    if selected and lid not in selected_created_ids:
                        selected_created_ids.append(lid)
                _step()

            self.api.create_label_async(
                account=account,
                password=password,
                board_id=board_id,
                title=title,
                color=color,
                callback=_after_label,
            )

        _step()

    def _sync_card_labels_sequence(
        self,
        account,
        password: str,
        board_id: int,
        stack_id: int,
        card_id: int,
        to_assign: list[int],
        to_remove: list[int],
        on_done: Callable[[], None],
    ) -> None:
        """Sequentially apply assignLabel and removeLabel mutations on Nextcloud Deck."""
        ops: list[tuple[str, int]] = [("assign", int(lid)) for lid in to_assign] + [
            ("remove", int(lid)) for lid in to_remove
        ]

        def _next() -> None:
            if not ops:
                on_done()
                return
            action, lid = ops.pop(0)

            def _after(_data, status: int, _lm, err: str | None) -> None:
                if err:
                    LOG.warning(
                        "Card %s %s label %s failed (HTTP %s): %s",
                        card_id,
                        action,
                        lid,
                        status,
                        err,
                    )
                _next()

            if action == "assign":
                self.api.assign_label_async(
                    account=account,
                    password=password,
                    board_id=board_id,
                    stack_id=stack_id,
                    card_id=card_id,
                    label_id=lid,
                    callback=_after,
                )
            else:
                self.api.remove_label_async(
                    account=account,
                    password=password,
                    board_id=board_id,
                    stack_id=stack_id,
                    card_id=card_id,
                    label_id=lid,
                    callback=_after,
                )

        _next()

    def _refresh_board_metadata(self, account, password: str, board_id: int) -> None:
        """Fetch updated board details (including fresh Nextcloud Deck labels) into cache."""

        def _after_board(data, _status: int, _lm, err: str | None) -> None:
            if err or not isinstance(data, dict) or "id" not in data:
                return
            bid = int(data["id"])
            for idx, board in enumerate(self._boards):
                if int(board.get("id", -1)) == bid:
                    self._boards[idx] = data
                    break
            now_iso = datetime.now(timezone.utc).isoformat()
            self.cache.save_boards(self._boards, now_iso)
            self._emit("boards-loaded", list(self._boards))

        self.api.fetch_board_async(
            account=account,
            password=password,
            board_id=board_id,
            callback=_after_board,
        )

    def create_card(
        self,
        board_id: int,
        stack_id: int,
        title: str,
        description: str = "",
        duedate: str | None = None,
        startdate: str | None = None,
        label_ids: list[int] | None = None,
        new_labels: list[dict[str, Any]] | None = None,
    ) -> None:
        """Create a Deck card via POST /cards and sync selected/custom Nextcloud Deck tags."""
        account = self.goa.active_account
        if account is None:
            self.cache.enqueue_operation(
                "create_card",
                {
                    "board_id": board_id,
                    "stack_id": stack_id,
                    "title": title,
                    "description": description,
                    "duedate": duedate,
                    "startdate": startdate,
                    "label_ids": list(label_ids or []),
                    "new_labels": list(new_labels or []),
                },
            )
            return

        def _send(password: str | None, error: str | None) -> None:
            if error or not password:
                return

            def _after_labels_ready(created_label_ids: list[int], created_any: bool) -> None:
                all_label_ids: list[int] = []
                for lid in list(label_ids or []) + created_label_ids:
                    if int(lid) > 0 and int(lid) not in all_label_ids:
                        all_label_ids.append(int(lid))

                def _after_create(data, status: int, _lm, err: str | None) -> None:
                    if err:
                        LOG.error("Card creation failed (status=%s): %s", status, err)
                        self.fetch_stacks_for_board(board_id, force_refresh=True)
                        return
                    new_card_id = int(data["id"]) if isinstance(data, dict) and "id" in data else None
                    if new_card_id is not None and startdate:
                        self.cache.set_card_start_date(new_card_id, startdate)

                    def _finish() -> None:
                        if created_any:
                            self._refresh_board_metadata(account, password, board_id)
                        self.fetch_stacks_for_board(board_id, force_refresh=True)

                    if new_card_id is not None and all_label_ids:
                        self._sync_card_labels_sequence(
                            account=account,
                            password=password,
                            board_id=board_id,
                            stack_id=stack_id,
                            card_id=new_card_id,
                            to_assign=all_label_ids,
                            to_remove=[],
                            on_done=_finish,
                        )
                    else:
                        _finish()

                self.api.create_card_async(
                    account=account,
                    password=password,
                    board_id=board_id,
                    stack_id=stack_id,
                    title=title,
                    description=description,
                    duedate=duedate,
                    callback=_after_create,
                )

            if new_labels:
                self._create_labels_sequence(
                    account=account,
                    password=password,
                    board_id=board_id,
                    new_labels=new_labels,
                    on_done=_after_labels_ready,
                )
            else:
                _after_labels_ready([], False)

        self.goa.get_password_async(_send)

    def update_card(
        self,
        board_id: int,
        stack_id: int,
        card: dict[str, Any],
        title: str,
        description: str,
        duedate: str | None = None,
        startdate: str | None = None,
        update_dates: bool = False,
        label_ids: list[int] | None = None,
        new_labels: list[dict[str, Any]] | None = None,
        update_labels: bool = False,
    ) -> None:
        """Update an existing card via PUT /cards/{card_id}, syncing dates and Nextcloud Deck tags."""
        card_id = int(card["id"])
        if update_dates:
            self.cache.set_card_start_date(card_id, startdate)

        account = self.goa.active_account
        if account is None:
            return

        owner = card.get("owner")
        if isinstance(owner, dict):
            owner_id = owner.get("uid") or owner.get("primaryKey") or account.username
        else:
            owner_id = owner or account.username

        resolved_due = duedate if update_dates else card.get("duedate")
        payload: dict[str, Any] = {
            "title": title,
            "description": description,
            "type": card.get("type") or "plain",
            "owner": owner_id,
            "order": int(card.get("order", 0)),
            "duedate": resolved_due,
            "archived": bool(card.get("archived", False)),
        }

        def _send(password: str | None, error: str | None) -> None:
            if error or not password:
                return

            def _after_update(_data, status: int, _lm, err: str | None) -> None:
                if err:
                    LOG.error("Card update failed (status=%s): %s", status, err)
                    self.fetch_stacks_for_board(board_id, force_refresh=True)
                    return

                if not update_labels:
                    self.fetch_stacks_for_board(board_id, force_refresh=True)
                    return

                def _after_labels_ready(created_label_ids: list[int], created_any: bool) -> None:
                    desired_ids: list[int] = []
                    for lid in list(label_ids or []) + created_label_ids:
                        if int(lid) > 0 and int(lid) not in desired_ids:
                            desired_ids.append(int(lid))

                    existing_ids = {
                        int(lbl["id"])
                        for lbl in (card.get("labels") or [])
                        if isinstance(lbl, dict) and "id" in lbl
                    }
                    to_assign = [lid for lid in desired_ids if lid not in existing_ids]
                    to_remove = [lid for lid in existing_ids if lid not in set(desired_ids)]

                    def _finish() -> None:
                        if created_any:
                            self._refresh_board_metadata(account, password, board_id)
                        self.fetch_stacks_for_board(board_id, force_refresh=True)

                    if to_assign or to_remove:
                        self._sync_card_labels_sequence(
                            account=account,
                            password=password,
                            board_id=board_id,
                            stack_id=stack_id,
                            card_id=card_id,
                            to_assign=to_assign,
                            to_remove=to_remove,
                            on_done=_finish,
                        )
                    else:
                        _finish()

                if new_labels:
                    self._create_labels_sequence(
                        account=account,
                        password=password,
                        board_id=board_id,
                        new_labels=new_labels,
                        on_done=_after_labels_ready,
                    )
                else:
                    _after_labels_ready([], False)

            self.api.update_card_async(
                account=account,
                password=password,
                board_id=board_id,
                stack_id=stack_id,
                card_id=card_id,
                card_payload=payload,
                callback=_after_update,
            )

        self.goa.get_password_async(_send)

    def create_board(self, title: str, color: str) -> None:
        """Create a Deck board via POST /boards or queue offline."""
        account = self.goa.active_account
        if account is None:
            self.cache.enqueue_operation("create_board", {"title": title, "color": color})
            return

        def _after(data, _status: int, _lm, err: str | None) -> None:
            if not err and isinstance(data, dict) and "id" in data:
                self._selected_board_id = int(data["id"])
            self.sync_now(force_refresh=True)

        def _send(password: str | None, error: str | None) -> None:
            if error or not password:
                return
            self.api.create_board_async(
                account=account,
                password=password,
                title=title,
                color=color,
                callback=_after,
            )

        self.goa.get_password_async(_send)

    def update_board(self, board_id: int, title: str, color: str, archived: bool) -> None:
        """Update board metadata or archive state via PUT /boards/{board_id}."""
        account = self.goa.active_account
        if account is None:
            self.cache.enqueue_operation(
                "update_board",
                {"board_id": board_id, "title": title, "color": color, "archived": archived},
            )
            return

        def _send(password: str | None, error: str | None) -> None:
            if error or not password:
                return
            self.api.update_board_async(
                account=account,
                password=password,
                board_id=board_id,
                title=title,
                color=color,
                archived=archived,
                callback=lambda *_: self.sync_now(force_refresh=True),
            )

        self.goa.get_password_async(_send)

    def delete_board(self, board_id: int) -> None:
        """Soft-delete a board; can be reversed via undo_delete_board."""
        account = self.goa.active_account
        if account is None:
            return

        def _send(password: str | None, error: str | None) -> None:
            if error or not password:
                return
            self.api.delete_board_async(
                account=account,
                password=password,
                board_id=board_id,
                callback=lambda *_: self.sync_now(force_refresh=True),
            )

        self.goa.get_password_async(_send)

    def undo_delete_board(self, board_id: int) -> None:
        """Restore a soft-deleted board via POST /boards/{board_id}/undo_delete."""
        account = self.goa.active_account
        if account is None:
            return

        def _after(*_args) -> None:
            self._selected_board_id = board_id
            self.sync_now(force_refresh=True)

        def _send(password: str | None, error: str | None) -> None:
            if error or not password:
                return
            self.api.undo_delete_board_async(
                account=account,
                password=password,
                board_id=board_id,
                callback=_after,
            )

        self.goa.get_password_async(_send)

    def create_stack(
        self,
        board_id: int,
        title: str,
        order: int,
        wip_limit: int = 0,
    ) -> None:
        """Append a stack to a board via POST /boards/{board_id}/stacks and persist its WIP limit."""
        account = self.goa.active_account
        if account is None:
            self.cache.enqueue_operation(
                "create_stack",
                {"board_id": board_id, "title": title, "order": order, "wip_limit": wip_limit},
            )
            return

        def _after_create(data, _status: int, _lm, err: str | None) -> None:
            if not err and isinstance(data, dict) and "id" in data and wip_limit > 0:
                self.cache.set_stack_wip_limit(int(data["id"]), int(wip_limit))
            self.fetch_stacks_for_board(board_id, force_refresh=True)

        def _send(password: str | None, error: str | None) -> None:
            if error or not password:
                return
            self.api.create_stack_async(
                account=account,
                password=password,
                board_id=board_id,
                title=title,
                order=order,
                callback=_after_create,
            )

        self.goa.get_password_async(_send)

    def update_stack(
        self,
        board_id: int,
        stack_id: int,
        title: str,
        order: int,
        wip_limit: int | None = None,
    ) -> None:
        """Update stack title, order, and optional per-stack WIP limit."""
        if wip_limit is not None:
            self.cache.set_stack_wip_limit(stack_id, wip_limit)
            for stack in self._current_stacks:
                if int(stack.get("id", -1)) == stack_id:
                    stack["title"] = title
                    stack["wipLimit"] = max(0, int(wip_limit))
            self._emit("stacks-loaded", {"board_id": board_id, "stacks": self._current_stacks})

        account = self.goa.active_account
        if account is None:
            return

        def _send(password: str | None, error: str | None) -> None:
            if error or not password:
                return
            self.api.update_stack_async(
                account=account,
                password=password,
                board_id=board_id,
                stack_id=stack_id,
                title=title,
                order=order,
                callback=lambda *_: self.fetch_stacks_for_board(board_id, force_refresh=True),
            )

        self.goa.get_password_async(_send)

    def reorder_stacks(self, board_id: int, ordered_stack_ids: list[int]) -> None:
        """Reorder columns optimistically and persist sequential order indices to Deck.

        Persists PUT /boards/{board_id}/stacks/{stack_id} sequentially so parallel
        requests never race on the Nextcloud Deck backend.
        """
        if self._selected_board_id != board_id or not ordered_stack_ids:
            return

        stack_map = {int(s["id"]): dict(s) for s in self._current_stacks if "id" in s}
        reordered: list[dict[str, Any]] = []
        updates: list[tuple[int, str, int]] = []

        for new_order, sid in enumerate(ordered_stack_ids):
            if sid not in stack_map:
                continue
            stack_copy = stack_map.pop(sid)
            old_order = int(stack_copy.get("order", -1))
            stack_copy["order"] = new_order
            reordered.append(stack_copy)
            if old_order != new_order:
                updates.append((sid, str(stack_copy.get("title", "")), new_order))

        # Keep any remaining stacks appended cleanly at the end.
        for remaining in stack_map.values():
            new_order = len(reordered)
            remaining["order"] = new_order
            reordered.append(remaining)
            updates.append((int(remaining["id"]), str(remaining.get("title", "")), new_order))

        self._current_stacks = reordered
        self._all_board_stacks[board_id] = list(self._current_stacks)
        self.cache.save_stacks(board_id, self._current_stacks, None)
        self._emit("stacks-loaded", {"board_id": board_id, "stacks": self._current_stacks})

        account = self.goa.active_account
        if account is None or not updates:
            return

        def _send(password: str | None, error: str | None) -> None:
            if error or not password:
                self._emit("api-error", error or "Missing GOA credentials")
                self.fetch_stacks_for_board(board_id, force_refresh=True)
                return

            def _step(index: int) -> None:
                if index >= len(updates):
                    self.fetch_stacks_for_board(board_id, force_refresh=True)
                    return
                sid, title, new_order = updates[index]

                def _after_put(_data, status: int, _lm, err: str | None) -> None:
                    if err:
                        LOG.error("Failed reordering stack %s (HTTP %s): %s", sid, status, err)
                        self._emit("api-error", f"Reorder stack failed: {err}")
                        self.fetch_stacks_for_board(board_id, force_refresh=True)
                        return
                    _step(index + 1)

                self.api.update_stack_async(
                    account=account,
                    password=password,
                    board_id=board_id,
                    stack_id=sid,
                    title=title,
                    order=new_order,
                    callback=_after_put,
                )

            _step(0)

        self.goa.get_password_async(_send)

    def get_grouped_stack_ids(self, board_id: int) -> list[int]:
        """Return persisted grouped (parked) stack IDs for the given board."""
        return self.cache.get_grouped_stack_ids(board_id)

    def park_stack_in_group(
        self,
        board_id: int,
        stack_id: int,
        insert_slot: int | None = None,
    ) -> None:
        """Move or reorder a column at an exact horizontal slot inside the right Kanban grouping panel."""
        sid = int(stack_id)
        grouped = self.cache.get_grouped_stack_ids(board_id)
        if sid in grouped:
            if insert_slot is None:
                return
            src_idx = grouped.index(sid)
            remaining = [gid for gid in grouped if gid != sid]
            target_idx = int(insert_slot) - (1 if src_idx < int(insert_slot) else 0)
            target_idx = max(0, min(len(remaining), target_idx))
            if target_idx == src_idx:
                return
            remaining.insert(target_idx, sid)
            grouped = remaining
        else:
            if insert_slot is None:
                grouped.append(sid)
            else:
                slot = max(0, min(len(grouped), int(insert_slot)))
                grouped.insert(slot, sid)
        self.cache.set_grouped_stack_ids(board_id, grouped)
        if self._selected_board_id == board_id:
            self._emit("stacks-loaded", {"board_id": board_id, "stacks": self._current_stacks})

    def unpark_stack_from_group(
        self,
        board_id: int,
        stack_id: int,
        insert_slot: int | None = None,
    ) -> None:
        """Restore a parked column back into the main Kanban area, optionally at an exact slot."""
        sid = int(stack_id)
        grouped = self.cache.get_grouped_stack_ids(board_id)
        if sid not in grouped:
            return
        remaining_grouped = [gid for gid in grouped if gid != sid]
        self.cache.set_grouped_stack_ids(board_id, remaining_grouped)

        if self._selected_board_id != board_id:
            return

        if insert_slot is not None:
            ordered_all = sorted(self._current_stacks, key=lambda s: int(s.get("order", 0)))
            grouped_set = set(remaining_grouped)
            main_ids = [
                int(s["id"])
                for s in ordered_all
                if int(s["id"]) != sid and int(s["id"]) not in grouped_set
            ]
            slot = max(0, min(len(main_ids), int(insert_slot)))
            main_ids.insert(slot, sid)
            full_order = main_ids + [gid for gid in remaining_grouped if gid not in main_ids]
            self.reorder_stacks(board_id, full_order)
            return

        self._emit("stacks-loaded", {"board_id": board_id, "stacks": self._current_stacks})

    def fetch_board_stacks_async(
        self,
        board_id: int,
        callback: Callable[[list[dict[str, Any]], str | None], None],
    ) -> None:
        """Fetch stacks for any board (used when choosing a destination stack for cross-board moves)."""
        account = self.goa.active_account
        if account is None:
            cached, _ = self.cache.load_stacks(board_id)
            callback(cached, None)
            return

        def _on_secret(password: str | None, error: str | None) -> None:
            if error or not password:
                cached, _ = self.cache.load_stacks(board_id)
                callback(cached, error)
                return

            def _on_done(data, _status: int, lm: str | None, err: str | None) -> None:
                if err:
                    cached, _ = self.cache.load_stacks(board_id)
                    callback(cached, err)
                    return
                stacks_list = data if isinstance(data, list) else []
                self._all_board_stacks[board_id] = list(stacks_list)
                self.cache.save_stacks(board_id, stacks_list, lm)
                callback(stacks_list, None)

            self.api.fetch_stacks_async(
                account=account,
                password=password,
                board_id=board_id,
                if_modified_since=None,
                callback=_on_done,
            )

        self.goa.get_password_async(_on_secret)

    def move_card_to_board(
        self,
        source_board_id: int,
        source_stack_id: int,
        card_id: int,
        target_board_id: int,
        target_stack_id: int | None = None,
    ) -> None:
        """Safely migrate a card to another Nextcloud Deck board (POST target, then DELETE source).

        Nextcloud Deck REST v1.0/v1.1 scopes /reorder strictly to a single board, so
        cross-board relocation creates the card on the target board first and only
        deletes the source card after HTTP 2xx confirmation to prevent data loss.
        """
        if source_board_id == target_board_id:
            if target_stack_id is not None and target_stack_id != source_stack_id:
                self.move_card(source_board_id, source_stack_id, card_id, target_stack_id, 0)
            return

        card_snapshot = self._find_card_snapshot(source_stack_id, card_id)
        if card_snapshot is None:
            return

        account = self.goa.active_account
        if account is None:
            self._emit("api-error", "Cannot move card across boards while offline.")
            return

        def _send(password: str | None, error: str | None) -> None:
            if error or not password:
                self._emit("api-error", error or "Missing GOA credentials")
                return

            def _create_then_delete(resolved_target_stack_id: int) -> None:
                def _after_delete(_d, status: int, _lm, err: str | None) -> None:
                    if err:
                        LOG.warning(
                            "Created card on board %s, but deleting source card %s failed (HTTP %s): %s",
                            target_board_id,
                            card_id,
                            status,
                            err,
                        )
                        self._emit("api-error", f"Source card cleanup failed: {err}")
                    self.fetch_stacks_for_board(source_board_id, force_refresh=True)
                    # Refresh target board cache silently in background.
                    self.api.fetch_stacks_async(
                        account=account,
                        password=password,
                        board_id=target_board_id,
                        if_modified_since=None,
                        callback=lambda d, _s, lm, e: (
                            self.cache.save_stacks(target_board_id, d, lm)
                            if not e and isinstance(d, list)
                            else None
                        ),
                    )

                def _after_create(created_data, status: int, _lm, err: str | None) -> None:
                    if err:
                        LOG.error(
                            "Cross-board card creation on board %s failed (HTTP %s): %s",
                            target_board_id,
                            status,
                            err,
                        )
                        self._emit("api-error", f"Move to board failed: {err}")
                        self.fetch_stacks_for_board(source_board_id, force_refresh=True)
                        return
                    if (
                        isinstance(created_data, dict)
                        and "id" in created_data
                        and card_snapshot.get("startdate")
                    ):
                        self.cache.set_card_start_date(
                            int(created_data["id"]),
                            str(card_snapshot.get("startdate")),
                        )
                    self.api.delete_card_async(
                        account=account,
                        password=password,
                        board_id=source_board_id,
                        stack_id=source_stack_id,
                        card_id=card_id,
                        callback=_after_delete,
                    )

                self.api.create_card_async(
                    account=account,
                    password=password,
                    board_id=target_board_id,
                    stack_id=resolved_target_stack_id,
                    title=str(card_snapshot.get("title", "")),
                    description=str(card_snapshot.get("description") or ""),
                    duedate=card_snapshot.get("duedate"),
                    callback=_after_create,
                )

            if target_stack_id is not None:
                _create_then_delete(int(target_stack_id))
                return

            # Resolve the first stack of the destination board when dropped directly on a board row.
            def _on_target_stacks(data, status: int, lm: str | None, err: str | None) -> None:
                if err or not isinstance(data, list) or not data:
                    msg = err or "Target board has no stacks"
                    LOG.warning("Cannot drop card onto board %s: %s (HTTP %s)", target_board_id, msg, status)
                    self._emit("api-error", msg)
                    return
                self.cache.save_stacks(target_board_id, data, lm)
                ordered = sorted(data, key=lambda s: int(s.get("order", 0)))
                _create_then_delete(int(ordered[0]["id"]))

            self.api.fetch_stacks_async(
                account=account,
                password=password,
                board_id=target_board_id,
                if_modified_since=None,
                callback=_on_target_stacks,
            )

        self.goa.get_password_async(_send)

    def delete_stack(self, board_id: int, stack_id: int) -> None:
        """Delete a stack via DELETE /boards/{board_id}/stacks/{stack_id}."""
        account = self.goa.active_account
        if account is None:
            return

        def _send(password: str | None, error: str | None) -> None:
            if error or not password:
                return
            self.api.delete_stack_async(
                account=account,
                password=password,
                board_id=board_id,
                stack_id=stack_id,
                callback=lambda *_: self.fetch_stacks_for_board(board_id, force_refresh=True),
            )

        self.goa.get_password_async(_send)

    def stop(self) -> None:
        """Remove active GLib timer sources and abort pending requests."""
        if self._timer_id:
            GLib.source_remove(self._timer_id)
            self._timer_id = 0
        self.api.cancel_all()
`,
  },
  {
    path: 'deck_kanban/core/theme_monitor.py',
    language: 'python',
    category: 'core',
    description: 'Zero-polling Linux Mint theme monitor syncing Cinnamon gtk-theme and XDG Portal color-scheme.',
    content: `"""Live Linux Mint system theme monitor (Mint-Y Light / Dark detection).

Listens directly to \`\`org.cinnamon.desktop.interface\`\` (\`\`gtk-theme\`\`) via
\`\`Gio.Settings\`\` and falls back to the XDG Desktop Portal \`\`color-scheme\`\`
D-Bus property so dark/light mode updates instantaneously with zero polling.
"""

from __future__ import annotations

import logging
from typing import Callable

import gi

gi.require_version("Gio", "2.0")
from gi.repository import Gio, GLib

LOG = logging.getLogger("deck_kanban.theme")


class SystemThemeMonitor:
    """Detects and broadcasts dark/light theme changes on Linux Mint >= 22.3."""

    CINNAMON_SCHEMA = "org.cinnamon.desktop.interface"
    GNOME_SCHEMA = "org.gnome.desktop.interface"

    def __init__(self) -> None:
        self._settings: Gio.Settings | None = None
        self._portal_proxy: Gio.DBusProxy | None = None
        self._is_dark: bool = False
        self._theme_name: str = "Mint-Y"
        self._listeners: list[Callable[[bool, str], None]] = []

    @property
    def is_dark(self) -> bool:
        return self._is_dark

    @property
    def theme_name(self) -> str:
        return self._theme_name

    def subscribe(self, callback: Callable[[bool, str], None]) -> None:
        self._listeners.append(callback)

    def start(self) -> None:
        """Bind to Cinnamon/GNOME GSettings schemas and XDG portal signals."""
        source = Gio.SettingsSchemaSource.get_default()
        schema_id = None
        if source is not None:
            if source.lookup(self.CINNAMON_SCHEMA, True) is not None:
                schema_id = self.CINNAMON_SCHEMA
            elif source.lookup(self.GNOME_SCHEMA, True) is not None:
                schema_id = self.GNOME_SCHEMA

        if schema_id is not None:
            self._settings = Gio.Settings.new(schema_id)
            self._settings.connect("changed::gtk-theme", self._on_gsettings_changed)
            self._evaluate_from_gsettings()

        self._connect_xdg_portal()

    def _evaluate_from_gsettings(self) -> None:
        if self._settings is None:
            return
        theme = self._settings.get_string("gtk-theme") or "Mint-Y"
        dark = "dark" in theme.lower()
        self._update_state(dark, theme)

    def _on_gsettings_changed(self, *_args) -> None:
        self._evaluate_from_gsettings()

    def _connect_xdg_portal(self) -> None:
        """Monitor org.freedesktop.portal.Settings for Mint 22.x color-scheme."""
        try:
            self._portal_proxy = Gio.DBusProxy.new_for_bus_sync(
                Gio.BusType.SESSION,
                Gio.DBusProxyFlags.NONE,
                None,
                "org.freedesktop.portal.Desktop",
                "/org/freedesktop/portal/desktop",
                "org.freedesktop.portal.Settings",
                None,
            )
            self._portal_proxy.connect("g-signal", self._on_portal_signal)
            result = self._portal_proxy.call_sync(
                "Read",
                GLib.Variant("(ss)", ("org.freedesktop.appearance", "color-scheme")),
                Gio.DBusCallFlags.NONE,
                1000,
                None,
            )
            # XDG color-scheme: 1 = prefer dark, 2 = prefer light, 0 = no preference
            scheme_val = result.unpack()[0]
            if scheme_val == 1:
                self._update_state(True, self._theme_name)
            elif scheme_val == 2:
                self._update_state(False, self._theme_name)
        except GLib.Error as exc:
            LOG.debug("XDG Portal color-scheme unavailable, relying on GSettings: %s", exc.message)

    def _on_portal_signal(
        self,
        _proxy: Gio.DBusProxy,
        _sender: str | None,
        signal_name: str,
        parameters: GLib.Variant,
    ) -> None:
        if signal_name != "SettingChanged":
            return
        namespace, key, value = parameters.unpack()
        if namespace == "org.freedesktop.appearance" and key == "color-scheme":
            self._update_state(value == 1, self._theme_name)

    def _update_state(self, is_dark: bool, theme_name: str) -> None:
        changed = (is_dark != self._is_dark) or (theme_name != self._theme_name)
        self._is_dark = is_dark
        self._theme_name = theme_name
        if changed:
            LOG.info("System theme updated: %s (dark=%s)", theme_name, is_dark)
            for listener in self._listeners:
                listener(is_dark, theme_name)
`,
  },
  {
    path: 'deck_kanban/core/i18n.py',
    language: 'python',
    category: 'core',
    description: 'GNU gettext bilingual (DE/EN) runtime translator with system locale auto-detection.',
    content: `"""Multilingual gettext loader supporting German (de) and English (en)."""

from __future__ import annotations

import gettext
import locale
from pathlib import Path
from typing import Callable

from deck_kanban import GETTEXT_DOMAIN


class Translator:
    """Thin wrapper around GNU gettext allowing live runtime language switching."""

    def __init__(self, locale_dir: Path, language: str = "auto") -> None:
        self._locale_dir = locale_dir
        self._language = language
        self._gettext: Callable[[str], str] = lambda s: s
        self.set_language(language)

    @property
    def language(self) -> str:
        return self._language

    def set_language(self, language: str) -> None:
        """Activate 'de', 'en', or 'auto' (reads LC_MESSAGES / LANG)."""
        if language == "auto":
            sys_locale, _ = locale.getlocale()
            resolved = "de" if (sys_locale or "").lower().startswith("de") else "en"
        else:
            resolved = language

        self._language = resolved
        translation = gettext.translation(
            domain=GETTEXT_DOMAIN,
            localedir=str(self._locale_dir),
            languages=[resolved],
            fallback=True,
        )
        self._gettext = translation.gettext

    def _(self, message: str) -> str:
        """Translate a msgid into the active interface language."""
        return self._gettext(message)


def setup_i18n(language: str = "auto") -> Translator:
    """Resolve system or local checkout locale directory and return a Translator."""
    candidates = [
        Path.home() / ".local/share/locale",
        Path("/usr/share/locale"),
        Path(__file__).resolve().parents[2] / "locale",
    ]
    locale_dir = next((p for p in candidates if p.exists()), candidates[-1])
    return Translator(locale_dir=locale_dir, language=language)
`,
  },
];
