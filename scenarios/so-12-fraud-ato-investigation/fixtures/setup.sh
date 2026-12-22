#!/bin/bash
# Before each SO-12 take: the story must be seeded and recent on the MDL stack, and no demo_fraud_investigation dashboard
# may be left from an earlier take (remove it with the command below).
set -euo pipefail
cd "$(dirname "$0")/../../.."
python3 scripts/stack_profile.py check mdl >/dev/null
python3 scripts/seed_fraud_ato.py check | tail -1 | grep -qx "story present" \
  || { echo "the fraud story is missing or too old: see fixtures/SETUP.md"; exit 1; }
shown=$(python3 scripts/with_stack.py mdl splunkctl --insecure dashboard show demo_fraud_investigation --app search -o json 2>&1 || true)
if ! grep -q NOT_FOUND <<<"$shown"; then
  echo "demo_fraud_investigation exists from an earlier take; remove it first:"
  echo "  python3 scripts/with_stack.py mdl splunkctl --insecure --yes dashboard remove demo_fraud_investigation --app search"
  exit 1
fi
echo "SO-12 ready: story present, no dashboard yet"
