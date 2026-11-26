#!/bin/sh
set -eu
umask 077

case "$1" in
  compile)
    cat > main.cpp
    g++ -std=c++17 -O2 main.cpp -o program >&2
    exec cat program
    ;;
  run)
    head -c "$2" > program
    chmod 0700 program
    exec ./program
    ;;
  *) exit 125 ;;
esac
