FROM node:22.23.5-bookworm-slim@sha256:be979e5523c76fa4d5ca4ebd3099078f220aa47ec39c48ad5b5df9314debd6eb

WORKDIR /app
COPY package.json ./
COPY dist/bootstrap/marking-constraint-dataset.bootstrap.js ./dist/bootstrap/
COPY dist/constraints/ ./dist/constraints/

USER 65532:65532
ENTRYPOINT ["/usr/bin/timeout", "--signal=KILL", "19m", "node", "--use-env-proxy", "dist/bootstrap/marking-constraint-dataset.bootstrap.js"]
