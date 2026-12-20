#!/usr/bin/env bash
set -euo pipefail
npm ci --no-audit --no-fund
npm run build
node --experimental-strip-types --test tests/*.mjs
python -m pip install -r backend/requirements.txt
(cd backend && python -m unittest test_release)
