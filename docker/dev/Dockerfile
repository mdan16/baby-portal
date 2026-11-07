# ローカル開発用（compose.yaml）。ソースはマウントし、node_modules だけをイメージに入れる
FROM docker.io/library/node:22-slim
WORKDIR /app
COPY package.json package-lock.json .npmrc ./
RUN npm ci
