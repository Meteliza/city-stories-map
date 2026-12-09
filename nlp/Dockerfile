FROM python:3.12-slim

ARG SPACY_MODELS=fr_core_news_lg

WORKDIR /app

COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt \
    && for model in $(echo "${SPACY_MODELS}" | tr ',' ' '); do \
      pip install --no-cache-dir "https://github.com/explosion/spacy-models/releases/download/${model}-3.8.0/${model}-3.8.0-py3-none-any.whl"; \
    done

ENV SPACY_MODELS=${SPACY_MODELS}

COPY app.py .

EXPOSE 8000

CMD ["uvicorn", "app:app", "--host", "0.0.0.0", "--port", "8000"]
