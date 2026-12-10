#!/usr/bin/env bash
set -euo pipefail
umask 077

readonly sourcedir="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
export GISRCORP_POD_ROOT="$(realpath -m -- "${GISRCORP_POD_ROOT:-/workspace/gisrcorp}")"
export GISRCORP_POD_PORT="${GISRCORP_POD_PORT:-3100}"
readonly comfy_dir="$GISRCORP_POD_ROOT/ComfyUI"
readonly python="$GISRCORP_POD_ROOT/.venv/bin/python"

[[ "$GISRCORP_POD_ROOT" == /workspace/* ]] || { echo 'Usa el almacenamiento persistente bajo /workspace.' >&2; exit 2; }
awk '$5 == "/workspace" { found = 1 } END { exit !found }' /proc/self/mountinfo ||
  { echo 'Monta primero el volumen persistente del Pod en /workspace.' >&2; exit 2; }
[[ -n "${RUNPOD_GATEWAY_TOKEN:-}" && -n "${GISRCORP_POD_WORKFLOW_SHA256:-}" ]] || {
  echo 'Configura el token privado del gateway y la huella del workflow aprobado.' >&2; exit 2
}
[[ "$(git -C "$comfy_dir" rev-parse HEAD)" == 96489a738aa2b10cf8505d63348543d5d9e0595a ]] || {
  echo 'Instala primero la revisión aprobada de ComfyUI.' >&2; exit 2
}
"$python" -c 'import torch; assert torch.cuda.is_available(), "CUDA no disponible"; assert torch.cuda.get_device_capability(0) == (8, 6), "Comprueba la GPU A40 y su driver"'

env -u RUNPOD_GATEWAY_TOKEN "$python" "$comfy_dir/main.py" \
  --listen 127.0.0.1 --port 8188 --disable-auto-launch --disable-all-custom-nodes \
  --base-directory "$GISRCORP_POD_ROOT" --models-directory "$GISRCORP_POD_ROOT/models" \
  --output-directory "$GISRCORP_POD_ROOT/comfy-output" --temp-directory "$GISRCORP_POD_ROOT/temp" &
comfy_pid=$!
node "$sourcedir/gateway.mjs" &
gateway_pid=$!
trap 'kill -TERM "$gateway_pid" "$comfy_pid" 2>/dev/null || true; wait "$gateway_pid" "$comfy_pid" 2>/dev/null || true' EXIT
trap 'exit 143' TERM
trap 'exit 130' INT
wait -n "$comfy_pid" "$gateway_pid"
