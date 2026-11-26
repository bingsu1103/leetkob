FROM gcc:14-bookworm@sha256:5e927c284bf55a7dc796262e311a0703344f62f41f5621eb56843111b1d37e15

COPY gcc-hard-rules.plugin.cc /tmp/gcc-hard-rules.plugin.cc
RUN --network=none g++ -std=c++17 -O2 -Wall -Wextra -fPIC -fno-rtti -shared \
    -isystem "$(g++ -print-file-name=plugin)/include" \
    /tmp/gcc-hard-rules.plugin.cc -o /opt/leetkob-hard-rules.so && rm /tmp/gcc-hard-rules.plugin.cc

COPY --chmod=0555 entrypoint.sh /opt/leetkob/entrypoint.sh
WORKDIR /work
USER 65532:65532
ENTRYPOINT ["/usr/bin/env", "-i", "PATH=/usr/local/bin:/usr/bin:/bin", "LC_ALL=C", "TMPDIR=/work", "/usr/bin/timeout", "--signal=KILL"]
