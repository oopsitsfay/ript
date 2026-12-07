# One image for the off-chain services: share nodes, sequencer and the demo market maker.
#   SERVICE=node (with NODE_ID=a|b|c) | sequencer | mm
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
COPY scripts/package.json scripts/
RUN pnpm install --frozen-lockfile \
      --filter @ript/shares --filter @ript/runtime --filter @ript/vault-client \
      --filter @ript/node --filter @ript/sequencer --filter @ript/scripts

COPY packages packages
COPY services services
COPY scripts scripts
COPY deployments deployments
RUN pnpm --filter @ript/shares --filter @ript/runtime --filter @ript/vault-client build

ENV RIPT_ROOT=/app KEYS_DIR=/app/keys DATA_DIR=/data NODE_ENV=production
VOLUME ["/data"]
CMD ["sh", "-c", "case \"${SERVICE:-node}\" in mm) cd scripts && exec node --import tsx src/mm-bot.ts ;; *) cd services/${SERVICE:-node} && exec node --import tsx src/main.ts ;; esac"]
