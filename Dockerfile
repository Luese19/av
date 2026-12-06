FROM node:24-bookworm-slim

ENV NODE_ENV=production
ENV PORT=3000
ENV DB_PATH=/data/av-inventory.sqlite
ENV UPLOAD_DIR=/data/uploads

WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev
RUN mkdir -p /data/uploads && chown -R node:node /data
COPY --chown=node:node src ./src
COPY --chown=node:node public ./public

USER node

EXPOSE 3000
CMD ["node", "src/server.js"]