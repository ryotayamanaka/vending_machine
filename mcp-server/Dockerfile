FROM node:20-alpine AS builder

WORKDIR /app

COPY package*.json ./

RUN npm install --ignore-scripts

COPY tsconfig.json ./
COPY src/ ./src/

RUN npx tsc

# 本番イメージ
FROM node:20-alpine

WORKDIR /app

COPY package*.json ./
RUN npm install --omit=dev --ignore-scripts

COPY --from=builder /app/dist/ ./dist/

ENV MCP_HTTP_PORT=8080
ENV NODE_ENV=production

EXPOSE 8080

CMD ["node", "dist/http-server.js"]
