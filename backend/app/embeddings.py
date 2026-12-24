"""all-MiniLM-L6-v2 sentence embeddings on ONNX Runtime (no PyTorch, about 90 MB on disk)."""
import hashlib
import os
import tarfile
import tempfile
from pathlib import Path

import httpx
import numpy as np

MODEL = "all-MiniLM-L6-v2"
URL = "https://chroma-onnx-models.s3.amazonaws.com/all-MiniLM-L6-v2/onnx.tar.gz"
SHA256 = "913d7300ceae3b2dbc2c50d1de4baacab4be7b9380491c27fab7418616a16ec3"


def download(folder: Path) -> Path:
    """Fetch the model once, check its hash, and unpack it."""
    target = folder / "onnx"
    if (target / "model.onnx").exists():
        return target
    folder.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(dir=folder) as tmp:
        archive = Path(tmp) / "model.tar.gz"
        digest = hashlib.sha256()
        with httpx.stream("GET", URL, timeout=120, follow_redirects=True) as r, archive.open("wb") as f:
            r.raise_for_status()
            for block in r.iter_bytes(1 << 20):
                digest.update(block)
                f.write(block)
        if digest.hexdigest() != SHA256:
            raise RuntimeError("The embedding model download did not match its expected hash.")
        with tarfile.open(archive) as tar:
            tar.extractall(tmp, filter="data")
        os.replace(Path(tmp) / "onnx", target)
    return target


class Embedder:
    def __init__(self, folder: Path):
        import onnxruntime as ort
        from tokenizers import Tokenizer

        path = download(folder)
        self.tokenizer = Tokenizer.from_file(str(path / "tokenizer.json"))
        self.tokenizer.enable_truncation(max_length=256)
        self.tokenizer.no_padding()
        options = ort.SessionOptions()
        options.enable_cpu_mem_arena = False  # keeps memory flat on a 512 MB server
        options.intra_op_num_threads = 1
        self.session = ort.InferenceSession(str(path / "model.onnx"), options, providers=["CPUExecutionProvider"])

    def __call__(self, texts: list[str]) -> list[list[float]]:
        return [self._one(t) for t in texts]

    def _one(self, text: str) -> list[float]:
        enc = self.tokenizer.encode(text)
        ids = np.array([enc.ids], dtype=np.int64)
        mask = np.array([enc.attention_mask], dtype=np.int64)
        hidden = self.session.run(None, {"input_ids": ids, "attention_mask": mask, "token_type_ids": np.zeros_like(ids)})[0]
        weights = mask[..., None].astype(np.float32)
        vector = (hidden * weights).sum(1) / weights.sum(1)
        return (vector / np.linalg.norm(vector, axis=1, keepdims=True))[0].tolist()
