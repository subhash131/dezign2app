FROM node:20-alpine AS base
ENV PNPM_HOME="/pnpm"
ENV PATH="$PNPM_HOME:$PATH"
RUN npm install -g pnpm@10.4.1

FROM base AS pruner
WORKDIR /app
RUN npm install -g turbo@2.6.3
COPY . .
RUN turbo prune system-design-engine --docker

FROM base AS builder
WORKDIR /app
COPY --from=pruner /app/out/json/ .
RUN pnpm install --frozen-lockfile
COPY --from=pruner /app/out/full/ .
RUN pnpm --filter system-design-engine build && pnpm --filter system-design-engine run build:desktop

FROM base AS runner
WORKDIR /app
COPY --from=pruner /app/out/json/ .
RUN pnpm install --frozen-lockfile --prod
COPY --from=builder /app/apps/system-design-engine/dist ./apps/system-design-engine/dist

ENV NODE_ENV=production
EXPOSE 3002
CMD ["node", "apps/system-design-engine/dist/index.js"]
