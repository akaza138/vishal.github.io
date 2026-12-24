"""Update the ?v= stamps for ask-me.js and ask-me.css in every page. Run after editing either file."""
import hashlib
import re
from pathlib import Path

SITE = Path(__file__).resolve().parent.parent
stamps = {f: hashlib.sha1((SITE / f).read_bytes()).hexdigest()[:8] for f in ("ask-me.js", "ask-me.css")}
for page in sorted(SITE.glob("*.html")):
    old = page.read_text(encoding="utf-8")
    new = re.sub(r"(ask-me\.(?:js|css))\?v=\w+", lambda m: f"{m[1]}?v={stamps[m[1]]}", old)
    if new != old:
        page.write_text(new, encoding="utf-8")
        print("stamped", page.name)
