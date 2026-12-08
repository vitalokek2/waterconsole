FROM node:24-slim

WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev

COPY server.mjs store.mjs wac.mjs ./
COPY public ./public
COPY docs ./docs

ENV NODE_ENV=production
ENV WATERCONSOLE_PORT=4872
EXPOSE 4872

VOLUME ["/app/data"]
CMD ["node", "server.mjs"]
