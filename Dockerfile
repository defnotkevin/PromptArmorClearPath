FROM public.ecr.aws/docker/library/python:3.12-slim
WORKDIR /app
COPY requirements.txt .
RUN pip install --no-cache-dir --retries 8 -r requirements.txt
COPY *.py ./
COPY static static
USER 10001
CMD ["uvicorn","app:app","--host","0.0.0.0","--port","8000"]
