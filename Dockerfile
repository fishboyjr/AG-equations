FROM node:22-alpine
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev
COPY server server
COPY shared shared
COPY public public
USER node
ENV PORT=3000
EXPOSE 3000
CMD ["node", "server/index.js"]
