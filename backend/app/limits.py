"""In-memory rate limits. One server process, so no shared store is needed."""
import time
from collections import defaultdict, deque

from fastapi import HTTPException, Request

from .config import Settings


class Limiter:
    def __init__(self, settings: Settings):
        self.s = settings
        self.hits: dict[str, deque[float]] = defaultdict(deque)
        self.everyone: deque[float] = deque()

    def visitor(self, request: Request) -> str:
        forwarded = request.headers.get(self.s.client_ip_header) if self.s.client_ip_header else None
        return forwarded or (request.client.host if request.client else "unknown")

    def check(self, request: Request) -> None:
        now = time.time()
        if len(self.hits) > 5000:  # forget visitors who have been quiet for a day
            self.hits = defaultdict(deque, {k: q for k, q in self.hits.items() if q and q[-1] > now - 86400})
        mine = self.hits[self.visitor(request)]
        for queue in (mine, self.everyone):
            while queue and queue[0] < now - 86400:
                queue.popleft()
        recent = [t for t in mine if t > now - 60]
        if len(recent) >= self.s.rate_per_minute:
            raise HTTPException(429, "You're asking quickly. Please wait a moment.", {"Retry-After": str(int(recent[0] + 61 - now))})
        if len(mine) >= self.s.rate_per_day or len(self.everyone) >= self.s.global_per_day:
            raise HTTPException(429, "Ask Me has reached its limit for today. Please try again tomorrow.", {"Retry-After": "3600"})
        mine.append(now)
        self.everyone.append(now)
