FROM node:24-bookworm-slim AS build

ENV PNPM_HOME=/pnpm
ENV PATH=${PNPM_HOME}:${PATH}

RUN corepack enable

WORKDIR /app

COPY package.json pnpm-lock.yaml pnpm-workspace.yaml tsconfig.base.json ./
COPY apps/browser-sandbox/package.json apps/browser-sandbox/package.json
COPY packages/contracts/package.json packages/contracts/package.json
COPY packages/domain/package.json packages/domain/package.json

RUN pnpm install --frozen-lockfile

COPY apps/browser-sandbox/src apps/browser-sandbox/src
COPY apps/browser-sandbox/tsconfig.json apps/browser-sandbox/tsconfig.json
COPY packages/contracts/src packages/contracts/src
COPY packages/contracts/tsconfig.json packages/contracts/tsconfig.json
COPY packages/domain/src packages/domain/src
COPY packages/domain/tsconfig.json packages/domain/tsconfig.json

RUN pnpm --filter @artist-guild/contracts build \
  && pnpm --filter @artist-guild/domain build \
  && pnpm --filter @artist-guild/browser-sandbox build \
  && pnpm --filter @artist-guild/browser-sandbox deploy \
    --prod \
    --legacy \
    /prod/browser-sandbox

FROM mcr.microsoft.com/playwright:v1.61.1-noble AS runtime

ENV NODE_ENV=production
ENV PLAYWRIGHT_BROWSERS_PATH=/ms-playwright
WORKDIR /app

COPY --from=build /prod/browser-sandbox ./

USER pwuser

EXPOSE 4300

CMD ["node", "dist/main.js"]
