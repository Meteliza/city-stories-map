import os
from contextlib import asynccontextmanager

import spacy
from fastapi import FastAPI
from pydantic import BaseModel


@asynccontextmanager
async def lifespan(app: FastAPI):
    model_names = os.getenv("SPACY_MODELS", "fr_core_news_lg").split(",")
    app.state.nlp = {
        model_name.split("_")[0]: spacy.load(model_name.strip())
        for model_name in model_names
        if model_name.strip()
    }
    yield


app = FastAPI(lifespan=lifespan)


class EntityRequest(BaseModel):
    text: str
    lang: str = "fr"


@app.post("/entities")
def entities(request: EntityRequest) -> dict[str, list[str]]:
    nlp = app.state.nlp.get(request.lang)
    if nlp is None:
        return {"entities": []}
    document = nlp(request.text[:5000])
    return {"entities": [entity.text for entity in document.ents if entity.label_ == "LOC"]}


@app.get("/health")
def health() -> dict[str, bool]:
    return {"ok": True}
