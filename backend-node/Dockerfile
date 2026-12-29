FROM node:22-alpine AS base
WORKDIR /app

COPY package*.json ./
RUN npm ci --omit=dev

COPY src ./src

# Non-root user for security
RUN addgroup -S casevault && adduser -S casevault -G casevault \
    && mkdir -p /app/storage/local \
    && chown -R casevault:casevault /app

USER casevault
EXPOSE 5000

CMD ["node", "src/server.js"]
