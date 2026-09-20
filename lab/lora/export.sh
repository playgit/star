#!/usr/bin/env bash
# Fuse a trained LoRA adapter into its base model and hand the result to LM Studio.
#
#   ./export.sh [adapter_dir] [name]
#   ./export.sh adapters/qwen3-4b star-copilot-4b        # the defaults
#
# What it does:
#   1. mlx_lm.fuse  — folds the adapter's low-rank deltas into the base weights, writing a
#      normal MLX model folder (config.json + safetensors + tokenizer) to export/<name>/.
#      Nothing at inference time knows a LoRA was ever involved.
#   2. copies that folder to ~/.lmstudio/models/star/<name>/ — LM Studio's MLX engine loads an
#      MLX folder directly, so there is no conversion and no quantisation step.
#   3. prints the `lms load` line and the COPILOT_* env the dashboard needs.
#
# GGUF is NOT produced and is not needed: LM Studio on Apple silicon runs MLX natively.
# `mlx_lm.fuse --export-gguf` only supports Llama-family architectures (Qwen3 is not one), so the
# GGUF route would be llama.cpp's convert_hf_to_gguf.py + llama-quantize on the fused folder.
# See README.md § Export to LM Studio.
set -euo pipefail

cd "$(dirname "$0")"

ADAPTER="${1:-adapters/qwen3-4b}"
NAME="${2:-star-copilot-4b}"
EXPORT_DIR="export/$NAME"
LMS_DIR="$HOME/.lmstudio/models/star/$NAME"

# The base comes out of the adapter's own config, so the fused model can never be built on a
# different base than it was trained against.
BASE="$(python3 -c "import json,sys; print(json.load(open(sys.argv[1]))['model'])" "$ADAPTER/adapter_config.json")"

echo "==> adapter : $ADAPTER"
echo "==> base    : $BASE"
echo "==> export  : $EXPORT_DIR"

if [ ! -f "$ADAPTER/adapters.safetensors" ]; then
  echo "!! $ADAPTER/adapters.safetensors not found — train first (see README § Training)" >&2
  exit 1
fi

# --dequantize is only for a quantised base (e.g. a -4bit repo): fusing into packed weights
# otherwise leaves a model LM Studio can load but that carries the quantisation error twice.
# Qwen3-4B-bf16 has no `quantization` block, so this is normally a no-op.
DEQUANT=""   # bash 3.2 on macOS trips over an empty array under `set -u`, so keep it a string
if uv run python - "$BASE" <<'PY'
import json, sys
from pathlib import Path
from huggingface_hub import hf_hub_download
name = sys.argv[1]
p = Path(name) / "config.json" if Path(name).is_dir() else Path(hf_hub_download(name, "config.json"))
sys.exit(0 if "quantization" in json.loads(p.read_text()) else 1)
PY
then
  echo "==> quantised base detected — fusing with --dequantize"
  DEQUANT="--dequantize"
fi

rm -rf "$EXPORT_DIR"
mkdir -p export
uv run mlx_lm.fuse \
  --model "$BASE" \
  --adapter-path "$ADAPTER" \
  --save-path "$EXPORT_DIR" \
  $DEQUANT

echo "==> fused ($(du -sh "$EXPORT_DIR" | cut -f1))"

# LM Studio indexes ~/.lmstudio/models/<publisher>/<model>/. `lms import` is for single GGUF
# files; an MLX model is a folder, so it is a copy.
mkdir -p "$(dirname "$LMS_DIR")"
rm -rf "$LMS_DIR"
cp -R "$EXPORT_DIR" "$LMS_DIR"
echo "==> installed at $LMS_DIR"

cat <<EOF

Next:
  lms load $NAME --identifier $NAME           # LM Studio must be on :1235 (OrbStack owns :1234)
  lms ls | grep $NAME                         # \`lms ls --json\` shows path star/$NAME, key $NAME

Then point the dashboard's copilot at it, from the repo root:
  COPILOT_LLM_URL=http://localhost:1235/v1 COPILOT_MODEL=$NAME COPILOT_DISABLE_THINKING=1 npm run dev
EOF
