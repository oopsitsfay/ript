# Static build of the Ript app, served by nginx. Build from the repo root:
#   docker build -f app/Dockerfile --build-arg NEXT_PUBLIC_SEQUENCER_URL=http://localhost:8080 .
FROM node:22-slim AS build
WORKDIR /app
RUN corepack enable && corepack prepare pnpm@10.28.0 --activate
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml tsconfig.base.json ./
COPY packages/shares/package.json packages/shares/
COPY packages/vault-client/package.json packages/vault-client/
COPY app/package.json app/
RUN pnpm install --frozen-lockfile --filter @ript/shares --filter @ript/vault-client --filter @ript/app
COPY packages/shares packages/shares
COPY packages/vault-client packages/vault-client
COPY app app
RUN pnpm --filter @ript/shares --filter @ript/vault-client build
ARG NEXT_PUBLIC_SEQUENCER_URL=http://localhost:8080
ARG NEXT_PUBLIC_RPC_URL=
ENV NEXT_PUBLIC_SEQUENCER_URL=$NEXT_PUBLIC_SEQUENCER_URL NEXT_PUBLIC_RPC_URL=$NEXT_PUBLIC_RPC_URL NEXT_TELEMETRY_DISABLED=1
RUN cd app && pnpm exec next build

FROM nginx:1.27-alpine
COPY --from=build /app/app/out /usr/share/nginx/html
EXPOSE 80
