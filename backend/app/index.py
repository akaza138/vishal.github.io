"""The vector index: ChromaDB on disk, rebuilt safely.

    python -m app.index            build if the knowledge changed
    python -m app.index --force    rebuild anyway

Each build goes into a new collection. Only when it is complete does the pointer file switch to it,
so a failed or interrupted build leaves the live index untouched.
"""
import argparse
import hashlib
import json
import logging
import os
import threading
from pathlib import Path

from .chunking import Chunk, load_knowledge
from .config import Settings, get_settings
from .embeddings import MODEL, Embedder

log = logging.getLogger("askme.index")


class Index:
    def __init__(self, settings: Settings, embed=None):
        import chromadb
        from chromadb.config import Settings as ChromaSettings

        self.settings = settings
        self.embed = embed or Embedder(settings.data_dir / "model")
        self.path = settings.data_dir / "index"
        self.path.mkdir(parents=True, exist_ok=True)
        self.pointer = self.path / "live.json"
        self.client = chromadb.PersistentClient(str(self.path), ChromaSettings(anonymized_telemetry=False))
        self.lock = threading.Lock()
        self.collection = None
        self.live: dict = {}
        self._open()

    def _open(self) -> None:
        try:
            live = json.loads(self.pointer.read_text())
            self.collection = self.client.get_collection(live["collection"], embedding_function=None)
            self.live = live
        except Exception:  # no index yet, or one that cannot be read: the next build replaces it
            self.collection, self.live = None, {}

    @property
    def count(self) -> int:
        return self.live.get("chunks", 0) if self.collection else 0

    def build(self, force: bool = False) -> dict:
        """Index the knowledge folder. Returns what happened; raises without touching the live index."""
        if not self.lock.acquire(blocking=False):
            raise RuntimeError("An index build is already running.")
        try:
            chunks = load_knowledge(self.settings.knowledge_dir)
            if not chunks:
                raise RuntimeError("No knowledge files found.")
            version = version_of(chunks)
            if self.collection and self.live.get("version") == version and not force:
                return {"status": "unchanged", "version": version, "chunks": self.count}
            name = f"askme-{version}-{os.urandom(3).hex()}"
            fresh = self.client.create_collection(name, embedding_function=None, metadata={"hnsw:space": "cosine"})
            try:
                fresh.add(
                    ids=[c.chunk_id for c in chunks],
                    embeddings=self.embed([c.text for c in chunks]),
                    documents=[c.text for c in chunks],
                    metadatas=[c.metadata() for c in chunks],
                )
                if fresh.count() != len(chunks):
                    raise RuntimeError("The new index is incomplete.")
            except Exception:
                self.client.delete_collection(name)
                raise
            live = {"collection": name, "version": version, "chunks": len(chunks)}
            tmp = self.pointer.with_suffix(".tmp")
            tmp.write_text(json.dumps(live))
            tmp.replace(self.pointer)
            self.collection, self.live = fresh, live
            for old in self.client.list_collections():
                if old.name != name:
                    self.client.delete_collection(old.name)
            log.info("indexed %d chunks, version %s", len(chunks), version)
            return {"status": "indexed", "version": version, "chunks": len(chunks)}
        finally:
            self.lock.release()

    def search(self, query: str, profiles: list[str], n: int) -> list[tuple[dict, float]]:
        """Nearest chunks from the given profiles, as (metadata + text, cosine similarity)."""
        found = self.collection.query(
            query_embeddings=self.embed([query]),
            n_results=min(n, self.count),
            where={"profile_type": {"$in": profiles}},
            include=["documents", "metadatas", "distances"],
        )
        rows = zip(found["documents"][0], found["metadatas"][0], found["distances"][0])
        return [({**meta, "text": doc}, 1 - dist) for doc, meta, dist in rows]


def version_of(chunks: list[Chunk]) -> str:
    parts = [MODEL, *sorted(c.chunk_id + c.source_version + c.section for c in chunks)]
    return hashlib.sha256("|".join(parts).encode()).hexdigest()[:12]


def main() -> None:
    parser = argparse.ArgumentParser(description="Build the vector index from the knowledge folder.")
    parser.add_argument("--force", action="store_true")
    print(json.dumps(Index(get_settings()).build(parser.parse_args().force)))


if __name__ == "__main__":
    main()
