#!/bin/sh
set -eu
umask 077

case "$1" in
  compile)
    cat > main.cpp
    g++ -std=c++17 -O2 main.cpp -o program >&2
    exec cat program
    ;;
  analyze)
    cat > main.cpp
    exec g++ -std=c++17 -O2 -fsyntax-only -fplugin=/opt/leetkob-hard-rules.so main.cpp
    ;;
  run)
    head -c "$2" > program
    chmod 0700 program
    exec ./program
    ;;
  *) exit 125 ;;
esac
