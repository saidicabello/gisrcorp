#!/usr/bin/env bash
set -euo pipefail
umask 077

readonly comfy_commit=96489a738aa2b10cf8505d63348543d5d9e0595a
readonly uv_version=0.13.9
readonly sourcedir="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
readonly pod_root="$(realpath -m -- "${GISRCORP_POD_ROOT:-/workspace/gisrcorp}")"
readonly comfy_dir="$pod_root/ComfyUI"
readonly venv="$pod_root/.venv"

[[ "$pod_root" == /workspace/* ]] || { echo 'El destino debe estar bajo /workspace.' >&2; exit 2; }
awk '$5 == "/workspace" { found = 1 } END { exit !found }' /proc/self/mountinfo ||
  { echo 'Monta primero el volumen persistente del Pod en /workspace.' >&2; exit 2; }
[[ "$(uname -m)" == x86_64 ]] || { echo 'El entorno fijado requiere Linux x86_64.' >&2; exit 2; }
[[ "$(uv --version)" == "uv $uv_version "* || "$(uv --version)" == "uv $uv_version" ]] || {
  echo "Instala uv $uv_version por el mecanismo oficial de tu entorno." >&2; exit 2;
}
python3.12 -c 'import sys; assert sys.version_info[:2] == (3, 12)'
node -e 'if (+process.versions.node.split(".")[0] !== 24) process.exit(2)'
command -v ffprobe >/dev/null

install -d -m 700 "$pod_root" "$pod_root/models" "$pod_root/comfy-output" "$pod_root/temp" "$pod_root/state"
case "$(realpath "$pod_root")" in
  /workspace/*) ;;
  *) echo 'El destino real debe permanecer bajo /workspace.' >&2; exit 2 ;;
esac

if [[ ! -d "$comfy_dir" ]]; then
  tmpdir="$(mktemp -d "$pod_root/.comfy-install-XXXXXX")"
  trap 'rm -rf -- "$tmpdir"' EXIT
  git -C "$tmpdir" init --quiet
  git -C "$tmpdir" fetch --quiet --depth=1 https://github.com/Comfy-Org/ComfyUI.git "$comfy_commit"
  git -C "$tmpdir" checkout --quiet --detach FETCH_HEAD
  mv -T -- "$tmpdir" "$comfy_dir"
fi

[[ "$(git -C "$comfy_dir" rev-parse HEAD)" == "$comfy_commit" && -z "$(git -C "$comfy_dir" status --porcelain --untracked-files=no)" ]] || {
  echo 'La instalación existente no coincide con la revisión fijada. Consérvala y usa otro directorio en /workspace.' >&2
  exit 2
}

if [[ ! -x "$venv/bin/python" ]]; then
  uv --no-config venv --python "$(command -v python3.12)" "$venv"
fi
export UV_CACHE_DIR="$pod_root/.uv-cache"
uv --no-config pip sync --python "$venv/bin/python" --require-hashes --torch-backend cu128 \
  --default-index https://pypi.org/simple "$sourcedir/requirements.lock"
"$venv/bin/python" -c 'import torch, torchvision; assert torch.__version__ == "2.9.1+cu128"; assert torchvision.__version__ == "0.24.1+cu128"'
echo "ComfyUI $comfy_commit y sus dependencias están instalados. Los modelos se preparan por separado."
