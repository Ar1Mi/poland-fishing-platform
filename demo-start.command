#!/bin/bash
# Double-click in Finder: starts the Łowisko demo stand (docs/manual-testing.md).
cd "$(dirname "$0")" && exec /bin/bash scripts/demo.sh up
