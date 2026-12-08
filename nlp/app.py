from contextlib import asynccontextmanager

import spacy
from fastapi import FastAPI
from pydantic import BaseModel


@asynccontextmanager
async def lifespan(app: FastAPI):
    app.state.nlp = spacy.load("fr_core_news_lg")
    yield


app = FastAPI(lifespan=lifespan)


class EntityRequest(BaseModel):
    text: str


@app.post("/entities")
def entities(request: EntityRequest) -> dict[str, list[str]]:
    document = app.state.nlp(request.text[:5000])
    return {"entities": [entity.text for entity in document.ents if entity.label_ == "LOC"]}


@app.get("/health")
def health() -> dict[str, bool]:
    return {"ok": True}
