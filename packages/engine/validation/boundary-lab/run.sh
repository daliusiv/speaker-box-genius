#!/usr/bin/env bash
# Boundary Lab reference runs for Speaker Box Genius (#1247).
#   bash blab-reference.sh setup   # once: Julia, Boundary Lab v0.5.1, BEAT Engine CPU
#   bash blab-reference.sh run     # solve the examples, write reports, pack a tarball
# Needs: git, python3 + python3-venv, curl, libglu1-mesa. No sudo except for those packages.
set -euo pipefail

ROOT="${BLAB_ROOT:-$HOME/blab-ref}"
TAG="v0.5.1"
SRC="$ROOT/boundary-lab"
VENV="$ROOT/venv"
OUT="$ROOT/out"
THREADS="${BLAB_THREADS:-$(nproc)}"

setup() {
  mkdir -p "$ROOT"
  if ! command -v julia >/dev/null 2>&1 && [ ! -x "$HOME/.juliaup/bin/julia" ]; then
    curl -fsSL https://install.julialang.org | sh -s -- --yes
  fi
  export PATH="$HOME/.juliaup/bin:$PATH"
  juliaup add 1.12 && juliaup default 1.12
  [ -d "$SRC" ] || git clone --depth 1 --branch "$TAG" https://github.com/JWSound/boundary-lab "$SRC"
  python3 -m venv "$VENV"
  "$VENV/bin/pip" install -q -U pip
  "$VENV/bin/pip" install -q -e "$SRC"
  "$VENV/bin/python" -m beat_engine instantiate --backend cpu   # downloads + precompiles Julia packages (slow, once)
  "$VENV/bin/python" -m beat_engine doctor --backend cpu
  echo "Setup done."
}

solve() { # name project sweep_min sweep_max count
  local name=$1 proj=$2 run="$OUT/runs/$1"
  printf '{"schema_version":1,"frequency_sweep":{"min_hz":%s,"max_hz":%s,"count":%s,"spacing":"log"}}\n' "$3" "$4" "$5" > "$OUT/$name.request.json"
  if [ -f "$run/manifest.json" ] && grep -q '"complete"' "$run/manifest.json" 2>/dev/null; then echo "$name: already solved"; else
    rm -rf "$run"
    echo "== $name: solving $5 points, $3–$4 Hz on $THREADS threads"
    "$VENV/bin/blab" project validate "$proj" --request "$OUT/$name.request.json" --backend beat_cpu --json > "$OUT/$name.validate.json"
    "$VENV/bin/blab" project solve "$proj" --request "$OUT/$name.request.json" --backend beat_cpu \
      --julia-threads "$THREADS" --events text --output "$run" 2>&1 | tee "$OUT/$name.solve.log"
  fi
  mkdir -p "$OUT/reports/$name"
  for m in on-axis-frequency-response electrical-impedance peak-excursion horizontal-isobar vertical-isobar spinorama; do
    "$VENV/bin/blab" results report "$run" "$m" --json > "$OUT/reports/$name/$m.json" 2>"$OUT/reports/$name/$m.err" || echo "  ($name: $m not available)"
  done
  "$VENV/bin/blab" results inspect "$run" > "$OUT/reports/$name/inspect.txt" 2>&1 || true
  cp "$proj" "$OUT/reports/$name/"
}

run() {
  export PATH="$HOME/.juliaup/bin:$PATH"
  mkdir -p "$OUT/runs"
  local start=$SECONDS
  solve simple_sealed "$SRC/examples/Simple_Sealed/simple_sealed.blab.json" 20 2000 60
  solve vented_sub    "$SRC/examples/Vented_Sub/vented_sub.blab.json"       10 500 60
  tar -czf "$ROOT/blab-reference-results.tgz" -C "$OUT" reports $(cd "$OUT" && ls *.json *.log 2>/dev/null)
  echo "Done in $(( (SECONDS - start) / 60 )) min. Send me: $ROOT/blab-reference-results.tgz"
}

case "${1:-}" in setup) setup ;; run) run ;; *) echo "usage: $0 setup|run"; exit 1 ;; esac
