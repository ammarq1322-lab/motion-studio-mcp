#!/bin/bash
# starts the mock model + app server, runs the given command, then stops them
cd "$(dirname "$0")/.."
node test/mock-llm.js >/tmp/mock.log 2>&1 & M=$!
DEEPSEEK_BASE_URL=http://localhost:9911 DEEPSEEK_API_KEY=test DEEPSEEK_MODEL=mock-model PORT=3000 node server.js >/tmp/server.log 2>&1 & S=$!
sleep 1.5
"$@"; RC=$?
kill $M $S 2>/dev/null; exit $RC
