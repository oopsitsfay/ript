# One image for the off-chain services: share nodes (NODE_ID=a|b|c) and the sequencer.
# Keys are never baked in: mount ./keys read-only at /app/keys.
FROM node:22-slim
WORKDIR /app
RUN corepack enable && corepack prepare pnpm@10.28.0 --activate

COPY package.json pnpm-lock.yaml pnpm-workspace.yaml tsconfig.base.json ./
COPY packages/shares/package.json packages/shares/
COPY packages/runtime/package.json packages/runtime/
COPY packages/vault-client/package.json packages/vault-client/
COPY services/node/package.json services/node/
COPY services/sequencer/package.json services/sequencer/
RUN pnpm install --frozen-lockfile \
      --filter @ript/shares --filter @ript/runtime --filter @ript/vault-client \
      --filter @ript/node --filter @ript/sequencer

COPY packages packages
COPY services services
COPY deployments deployments
RUN pnpm --filter @ript/shares --filter @ript/runtime --filter @ript/vault-client build

ENV RIPT_ROOT=/app KEYS_DIR=/app/keys DATA_DIR=/data NODE_ENV=production
VOLUME ["/data"]
# SERVICE=node|sequencer
CMD ["sh", "-c", "cd services/${SERVICE:-node} && exec node --import tsx src/main.ts"]
