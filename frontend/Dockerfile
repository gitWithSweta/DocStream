FROM node:20-alpine AS build
WORKDIR /app
ARG VITE_COLLAB_WS=ws://localhost:1234
ENV VITE_COLLAB_WS=$VITE_COLLAB_WS
COPY frontend/package.json ./
RUN npm install
COPY frontend/ ./
RUN npm run build

FROM nginx:1.27-alpine
COPY frontend/nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /app/dist /usr/share/nginx/html
EXPOSE 80
