FROM node:22-slim
ENV NODE_ENV=production PORT=8080 DB_PATH=/data/app.sqlite
WORKDIR /app
COPY package.json ./
COPY src ./src
COPY public ./public
RUN mkdir -p /data
EXPOSE 8080
CMD ["npm","start"]
