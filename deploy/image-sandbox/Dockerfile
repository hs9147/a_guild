FROM node:24-bookworm-slim AS build

ENV PNPM_HOME=/pnpm
ENV PATH=${PNPM_HOME}:${PATH}

RUN corepack enable

WORKDIR /app

COPY package.json pnpm-lock.yaml pnpm-workspace.yaml tsconfig.base.json ./
COPY apps/image-sandbox/package.json apps/image-sandbox/package.json
COPY packages/contracts/package.json packages/contracts/package.json
COPY packages/domain/package.json packages/domain/package.json
COPY packages/infrastructure/package.json packages/infrastructure/package.json

RUN pnpm install --frozen-lockfile

COPY apps/image-sandbox/src apps/image-sandbox/src
COPY apps/image-sandbox/tsconfig.json apps/image-sandbox/tsconfig.json
COPY packages/contracts/src packages/contracts/src
COPY packages/contracts/tsconfig.json packages/contracts/tsconfig.json
COPY packages/domain/src packages/domain/src
COPY packages/domain/tsconfig.json packages/domain/tsconfig.json
COPY packages/infrastructure/src packages/infrastructure/src
COPY packages/infrastructure/tsconfig.json packages/infrastructure/tsconfig.json

RUN pnpm --filter @artist-guild/contracts build \
  && pnpm --filter @artist-guild/domain build \
  && pnpm --filter @artist-guild/infrastructure build \
  && pnpm --filter @artist-guild/image-sandbox build \
  && pnpm --filter @artist-guild/image-sandbox deploy \
    --prod \
    --legacy \
    /prod/image-sandbox

FROM node:24-bookworm-slim AS runtime

ENV NODE_ENV=production
WORKDIR /app

COPY --from=build /prod/image-sandbox ./

USER node

EXPOSE 4200

CMD ["node", "dist/main.js"]
