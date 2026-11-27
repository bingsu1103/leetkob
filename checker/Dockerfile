FROM node:22.23.5-bookworm-slim@sha256:be979e5523c76fa4d5ca4ebd3099078f220aa47ec39c48ad5b5df9314debd6eb AS node-runtime

FROM gcc:14-bookworm@sha256:5e927c284bf55a7dc796262e311a0703344f62f41f5621eb56843111b1d37e15
COPY --from=node-runtime /usr/local/bin/node /usr/local/bin/node

COPY sandbox/gcc-hard-rules.plugin.cc /tmp/gcc-hard-rules.plugin.cc
RUN --network=none g++ -std=c++17 -O2 -Wall -Wextra -fPIC -fno-rtti -shared \
    -isystem "$(g++ -print-file-name=plugin)/include" \
    /tmp/gcc-hard-rules.plugin.cc -o /opt/leetkob-hard-rules.so && rm /tmp/gcc-hard-rules.plugin.cc
COPY --chmod=0555 sandbox/entrypoint.sh /opt/leetkob/entrypoint.sh

WORKDIR /app
COPY package.json ./
COPY dist/bootstrap/offline-constraint-dataset.bootstrap.js ./dist/bootstrap/
COPY dist/constraints/application/ ./dist/constraints/application/
COPY dist/constraints/domain/ ./dist/constraints/domain/
COPY dist/constraints/presentation/ ./dist/constraints/presentation/
COPY dist/judging/infrastructure/cpp-facts.parser.js dist/judging/infrastructure/offline-cpp-analysis.adapter.js ./dist/judging/infrastructure/

USER 65532:65532
ENTRYPOINT ["/usr/bin/timeout", "--signal=KILL", "9m", "node", "dist/bootstrap/offline-constraint-dataset.bootstrap.js"]
