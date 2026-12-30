#!/usr/bin/env bash
# Installer for Nextcloud Deck Kanban Applet on Linux Mint >= 22.3
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
APPLET_UUID="deck-kanban@mint"
APPLET_DEST="${HOME}/.local/share/cinnamon/applets/${APPLET_UUID}"
LOCALE_DEST="${HOME}/.local/share/locale"
DBUS_DEST="${HOME}/.local/share/dbus-1/services"

echo "Installing Nextcloud Deck Kanban Applet v0.8.7..."
echo "[1/4] Checking Linux Mint system GI/GTK3/GOA/WebKit2 packages..."
MISSING=()
for pkg in python3-gi gir1.2-gtk-3.0 gir1.2-goa-1.0 gir1.2-soup-3.0 gnome-online-accounts gettext; do
    if ! dpkg -s "${pkg}" >/dev/null 2>&1; then
        MISSING+=("${pkg}")
    fi
done

if ! dpkg -s gir1.2-webkit2-4.1 >/dev/null 2>&1; then
    if apt-cache show gir1.2-webkit2-4.1 >/dev/null 2>&1; then
        MISSING+=("gir1.2-webkit2-4.1")
    fi
fi

if [ "${#MISSING[@]}" -gt 0 ]; then
    echo "Installing missing APT dependencies: ${MISSING[*]}"
    sudo apt-get update
    sudo apt-get install -y "${MISSING[@]}"
fi

echo "[2/4] Compiling DE/EN GNU gettext catalogs..."
for lang in de en; do
    mkdir -p "${LOCALE_DEST}/${lang}/LC_MESSAGES"
    msgfmt "${ROOT_DIR}/locale/${lang}/LC_MESSAGES/deck-kanban.po" \
        -o "${LOCALE_DEST}/${lang}/LC_MESSAGES/deck-kanban.mo"
done

echo "[3/4] Installing Python package into user prefix..."
python3 -m pip install --user --no-build-isolation --no-deps --break-system-packages "${ROOT_DIR}"

echo "[4/4] Installing Cinnamon panel applet & D-Bus activation service..."
mkdir -p "${APPLET_DEST}" "${DBUS_DEST}"
cp -r "${ROOT_DIR}/cinnamon-applet/${APPLET_UUID}/." "${APPLET_DEST}/"

cat > "${DBUS_DEST}/org.mint.DeckKanban.service" <<EOF
[D-BUS Service]
Name=org.mint.DeckKanban
Exec=${HOME}/.local/bin/deck-kanban --background
EOF

# Stop any previously running background instance and reload the Cinnamon panel applet.
gdbus call --session --dest org.mint.DeckKanban \
    --object-path /org/mint/DeckKanban \
    --method org.gtk.Actions.Activate "quit" "[]" "{}" >/dev/null 2>&1 || true
gdbus call --session --dest org.Cinnamon \
    --object-path /org/Cinnamon \
    --method org.Cinnamon.ReloadXlet "${APPLET_UUID}" "APPLET" >/dev/null 2>&1 || true

echo "Installation complete. Right-click the Cinnamon panel -> Applets -> enable 'Nextcloud Deck Kanban'."
