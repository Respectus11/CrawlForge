FROM node:22-alpine AS base
RUN corepack enable
WORKDIR /app

COPY package.json pnpm-lock.yaml pnpm-workspace.yaml tsconfig.base.json ./
COPY packages/shared/package.json packages/shared/
COPY apps/web/package.json apps/web/
RUN pnpm install --frozen-lockfile

COPY packages/shared packages/shared
COPY apps/web apps/web

ENV NEXT_TELEMETRY_DISABLED=1
RUN pnpm --filter @crawlforge/shared build \
 && pnpm --filter @crawlforge/web build

EXPOSE 3000
CMD ["pnpm", "--filter", "@crawlforge/web", "start"]
