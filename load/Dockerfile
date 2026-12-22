FROM node:22-alpine@sha256:83d923b3c7447fd998cbada9d918d67f64efc7375a104f4ce681f0e8cd496400
WORKDIR /app
COPY cli.mjs client.mjs input.mjs protocol.mjs http2.mjs ./
ENV LOAD_HTTP2=1
USER node
ENTRYPOINT ["node", "cli.mjs"]
