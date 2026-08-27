# 길드 API — **API만 담는다.**
#
# `worker`·`scheduler`는 여기 없다. 그 둘을 띄우면 감시 스케줄이 돌기 시작하고
# **계량 과금 탐지 공급자를 부른다**(`MeteredDetectionProvider`). 채널에 카드를
# 띄우자고 과금을 켤 이유가 없다 — 카드는 읽기이고 읽기에는 그것들이 필요 없다.
#
# `apps/web`도 없다. 자체 세션으로 잠긴 화면이라 채널에 들이지 않기로 했고
# (사다리 3칸), 그러면 이번 배포에 그것을 세울 이유가 남지 않는다.
FROM node:24-alpine AS build
WORKDIR /app

RUN corepack enable

# **의존성 해석에 필요한 것만 먼저 넣는다.** 소스가 바뀌어도 이 층은 그대로라
# `pnpm install`을 다시 돌지 않는다.
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY apps/api/package.json apps/api/
COPY packages/contracts/package.json packages/contracts/
COPY packages/domain/package.json packages/domain/
COPY packages/infrastructure/package.json packages/infrastructure/

# `--filter ...`(점 셋)은 **그 패키지와 그 의존 사슬**을 뜻한다 — web·worker·
# scheduler·샌드박스의 의존성을 받지 않는다. `next`와 `sharp`가 통째로 빠진다.
RUN pnpm install --frozen-lockfile --filter "@artist-guild/api..."

COPY tsconfig.base.json ./
COPY packages packages
COPY apps/api apps/api

RUN pnpm --filter "@artist-guild/api..." build

# 실행에 필요 없는 것을 털어낸다. `--prod`가 devDependencies(tsc·vitest)를 뺀다.
#
# `CI=true`가 필요하다 — pnpm이 `node_modules`를 갈아엎기 전에 TTY로 확인을
# 받으려 하고, 빌드에는 TTY가 없어 그 자리에서 멈춘다.
RUN CI=true pnpm install --frozen-lockfile --prod --filter "@artist-guild/api..."

FROM node:24-alpine
WORKDIR /app
ENV NODE_ENV=production

RUN corepack enable

# 심볼릭 링크로 엮인 워크스페이스라 통째로 옮긴다 — 조각내면 링크가 끊긴다.
COPY --from=build /app /app

# **루트로 돌지 않는다.** node 이미지의 비특권 사용자를 그대로 쓴다.
USER node

EXPOSE 3000

# 카드가 **인증 없이** 열리는 것이 살아 있음의 정의다 — ANS 프로브가 보는 자리다.
HEALTHCHECK --interval=30s --timeout=5s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:3000/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

CMD ["node", "apps/api/dist/main.js"]
