#!/bin/zsh
cd "${0:A:h}"
export PATH="$HOME/.local/bin:/opt/homebrew/bin:/usr/local/bin:$PATH"
url=http://127.0.0.1:42731
if curl -fsS "$url" 2>/dev/null | grep -q '<title>NerveBay</title>'; then
  open "$url"
else
  (for n in {1..30}; do sleep 0.2; if curl -fsS "$url" 2>/dev/null | grep -q '<title>NerveBay</title>'; then open "$url"; break; fi; done) &
  PORT=42731 node server.js
fi
