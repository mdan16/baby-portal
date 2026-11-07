# アプリイメージ：portal（node build）/ migrate / poller / cli。Pod ごとに command で切り替える
FROM docker.io/library/node:22-slim AS build
WORKDIR /src
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
RUN npm run build

FROM docker.io/library/node:22-slim
LABEL org.opencontainers.image.source=https://github.com/mdan16/baby-portal
ENV NODE_ENV=production
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force
COPY --from=build /src/build ./build
COPY --from=build /src/dist ./dist
COPY drizzle ./drizzle
USER node
CMD ["node", "dist/poller.js"]
