#!/bin/bash
# Double-click in Finder: recreates the demo data (fresh dates for today) and starts the stand.
cd "$(dirname "$0")" && exec /bin/bash scripts/demo.sh up --reset
