FROM python:3.12-slim
WORKDIR /srv
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1
COPY requirements.txt requirements-runtime.txt ./
RUN pip install --no-cache-dir -r requirements.txt && useradd -m shop
COPY . .
USER shop
CMD ["uvicorn","app.main:app","--host","0.0.0.0","--no-access-log"]


