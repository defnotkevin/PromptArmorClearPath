FROM public.ecr.aws/docker/library/node:22-bookworm-slim AS ui
WORKDIR /ui
ENV NEXT_TELEMETRY_DISABLED=1
COPY frontend/package*.json ./
RUN npm ci --no-fund --no-audit
COPY frontend/ ./
RUN npm run build

FROM public.ecr.aws/docker/library/python:3.12-slim
WORKDIR /app
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt
COPY backend/ backend/
COPY knowledge_bank/ knowledge_bank/
COPY --from=ui /ui/out frontend/out
ENV DATABASE_URL=sqlite:////tmp/clearpath.db UPLOADS=/tmp/clearpath-uploads PYTHONDONTWRITEBYTECODE=1
USER 10001
CMD ["uvicorn","backend.app.main:app","--host","0.0.0.0","--port","8000"]
