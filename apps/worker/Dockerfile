FROM node:22-alpine AS base
RUN corepack enable
WORKDIR /app

COPY package.json pnpm-lock.yaml pnpm-workspace.yaml tsconfig.base.json ./
COPY packages/shared/package.json packages/shared/
COPY packages/db/package.json packages/db/
COPY apps/worker/package.json apps/worker/
RUN pnpm install --frozen-lockfile

COPY packages/shared packages/shared
COPY packages/db packages/db
COPY apps/worker apps/worker

RUN pnpm --filter @crawlforge/shared build \
 && pnpm --filter @crawlforge/db build \
 && pnpm --filter @crawlforge/worker build

CMD ["node", "apps/worker/dist/index.js"]
