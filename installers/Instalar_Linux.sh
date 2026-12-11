#!/usr/bin/env bash
set -euo pipefail
src=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)
data=${XDG_DATA_HOME:-"$HOME/.local/share"}
dest="$data/siriustemp"
apps="$data/applications"
mkdir -p -- "$dest" "$apps"
icon=applications-internet
for ext in svg png; do
  if [ -f "$src/SiriusTemp.$ext" ]; then
    cp -- "$src/SiriusTemp.$ext" "$dest/SiriusTemp.$ext"
    icon="$dest/SiriusTemp.$ext"
    break
  fi
done
if [ "$icon" = applications-internet ] && [ -f "$src/SiriusTemp.ico" ]; then
  if command -v convert >/dev/null 2>&1 && convert "$src/SiriusTemp.ico[0]" "$dest/SiriusTemp.png"; then
    icon="$dest/SiriusTemp.png"
  fi
fi
if [ "$icon" = applications-internet ]; then
  echo 'Aviso: sem SVG ou PNG utilizavel; sera usado o icone generico.'
fi
cat > "$dest/abrir.sh" <<'LAUNCHER'

cat > "$dest/abrir.sh" <<'LAUNCHER'
#!/usr/bin/env bash

url='http://10.20.31.21:8050'

# Firefox e Firefox ESR
for browser in firefox firefox-esr; do
    if command -v "$browser" >/dev/null 2>&1; then
        exec "$browser" -new-window "$url"
    fi
done

# Navegadores com suporte ao modo aplicativo
for browser in google-chrome google-chrome-stable \
               chromium chromium-browser \
               microsoft-edge microsoft-edge-stable; do
    if command -v "$browser" >/dev/null 2>&1; then
        exec "$browser" --app="$url"
    fi
done

# Navegador padrao do sistema
if command -v xdg-open >/dev/null 2>&1; then
    exec xdg-open "$url"
fi

printf '%s\n' "ERRO: Nenhum navegador compativel encontrado." >&2
printf '%s\n' "Abra no navegador: $url" >&2
exit 1
LAUNCHER
chmod +x "$dest/abrir.sh"
# Escape Desktop Entry string values and quoted Exec argument.
entry_escape() { printf '%s' "$1" | sed 's/\\/\\\\/g'; }
exec_arg=$(printf '%s' "$dest/abrir.sh" | sed 's/[%]/%%/g; s/[\\"`$]/\\&/g')
launcher="$apps/siriustemp.desktop"
cat > "$launcher" <<ENTRY
[Desktop Entry]
Version=1.0
Type=Application
Name=SiriusTemp
Comment=Monitoramento de temperaturas em tempo real
Exec="$(entry_escape "$exec_arg")"
Icon=$(entry_escape "$icon")
Terminal=false
Categories=Utility;
ENTRY
chmod +x "$launcher"
if command -v xdg-user-dir >/dev/null 2>&1; then
  desktop=$(xdg-user-dir DESKTOP)
else
  desktop="$HOME/Desktop"
  [ ! -d "$HOME/Área de Trabalho" ] || desktop="$HOME/Área de Trabalho"
fi
if [ -n "$desktop" ] && [ "$desktop" != "$HOME" ]; then
  mkdir -p -- "$desktop"
  cp -- "$launcher" "$desktop/SiriusTemp.desktop"
  chmod +x "$desktop/SiriusTemp.desktop"
  if command -v gio >/dev/null 2>&1; then
    gio set "$desktop/SiriusTemp.desktop" metadata::trusted true 2>/dev/null || true
  fi
  echo "Atalho criado em: $desktop/SiriusTemp.desktop"
else
  echo 'Pasta de area de trabalho desativada; use o menu de aplicativos.'
fi
printf '%s\n' 'SiriusTemp instalado no menu de aplicativos.'
