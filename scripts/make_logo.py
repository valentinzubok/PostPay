"""Draws assets/logo.png (512x512): a post card with a check mark on a coin. Run: python3 scripts/make_logo.py"""

from pathlib import Path

from PIL import Image, ImageDraw

S = 4  # supersample, then downscale for smooth edges
W = 512 * S
img = Image.new("RGBA", (W, W), (0, 0, 0, 0))
d = ImageDraw.Draw(img)

# background: rounded square, vertical gradient from deep violet to near black
bg = Image.new("RGBA", (W, W))
bd = ImageDraw.Draw(bg)
for y in range(W):
    t = y / W
    bd.line([(0, y), (W, y)], fill=(int(40 - 22 * t), int(20 - 10 * t), int(70 - 40 * t), 255))
mask = Image.new("L", (W, W), 0)
ImageDraw.Draw(mask).rounded_rectangle([0, 0, W - 1, W - 1], radius=110 * S, fill=255)
img.paste(bg, (0, 0), mask)

# the post card
card = [96 * S, 104 * S, 356 * S, 388 * S]
d.rounded_rectangle(card, radius=34 * S, fill=(248, 246, 255, 255))
# avatar dot and text lines
d.ellipse([128 * S, 136 * S, 176 * S, 184 * S], fill=(244, 114, 182, 255))
d.rounded_rectangle([192 * S, 146 * S, 320 * S, 164 * S], radius=9 * S, fill=(196, 190, 220, 255))
for i, w in enumerate((196, 168, 184, 120)):
    y = (212 + i * 40) * S
    d.rounded_rectangle([128 * S, y, (128 + w) * S, y + 18 * S], radius=9 * S, fill=(214, 209, 233, 255))

# the coin with a check mark, overlapping the card corner
cx, cy, r = 352 * S, 352 * S, 104 * S
d.ellipse([cx - r - 14 * S, cy - r - 14 * S, cx + r + 14 * S, cy + r + 14 * S], fill=(24, 14, 42, 255))
d.ellipse([cx - r, cy - r, cx + r, cy + r], fill=(52, 211, 153, 255))
d.ellipse([cx - r + 16 * S, cy - r + 16 * S, cx + r - 16 * S, cy + r - 16 * S], outline=(16, 150, 105, 255), width=7 * S)
d.line([(cx - 44 * S, cy + 2 * S), (cx - 12 * S, cy + 34 * S), (cx + 48 * S, cy - 32 * S)], fill=(255, 255, 255, 255), width=22 * S, joint="curve")
for x, y in ((cx - 44 * S, cy + 2 * S), (cx - 12 * S, cy + 34 * S), (cx + 48 * S, cy - 32 * S)):
    d.ellipse([x - 11 * S, y - 11 * S, x + 11 * S, y + 11 * S], fill=(255, 255, 255, 255))

out = Path(__file__).resolve().parents[1] / "assets" / "logo.png"
img.resize((512, 512), Image.LANCZOS).save(out)
print(out)
