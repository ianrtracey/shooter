#!/bin/sh
# usage: shoot.sh out.png "shot=night&seed=7"   (needs: python3 -m http.server 8765 in this folder)
google-chrome --headless=new --no-sandbox --hide-scrollbars --use-angle=swiftshader --enable-unsafe-swiftshader --ignore-gpu-blocklist \
  --window-size=1440,810 --virtual-time-budget=8000 --screenshot="$1" "http://localhost:8765/index.html?$2" 2>&1 | grep -iE "error|written" | head -5
