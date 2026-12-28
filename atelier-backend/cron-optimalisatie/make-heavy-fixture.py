"""Generate a deterministic, entirely synthetic RGB JPEG close to the 2 MB limit."""
from io import BytesIO
from pathlib import Path
import random
import sys
from PIL import Image

out = Path(sys.argv[1])
rng = random.Random(38)
image = Image.frombytes("RGB", (1600, 1600), rng.randbytes(1600 * 1600 * 3))
best = b""
for quality in range(75, 100):
    buf = BytesIO()
    image.save(buf, format="JPEG", quality=quality, subsampling=2)
    candidate = buf.getvalue()
    if len(best) < len(candidate) <= 2_000_000:
        best = candidate
assert len(best) > 1_900_000
with out.open("xb") as f:
    f.write(best)
print(f"{len(best)} bytes; synthetic")
