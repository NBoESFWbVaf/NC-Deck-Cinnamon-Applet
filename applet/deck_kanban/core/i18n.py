"""Multilingual gettext loader supporting German (de) and English (en)."""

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
