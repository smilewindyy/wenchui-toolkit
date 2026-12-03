"""生成扩展图标（纯 Python 标准库，无第三方依赖）。"""
import math
import os
import struct
import zlib

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
ICON_DIR = os.path.join(ROOT, "icons")
ACCENT = (79, 70, 229)
WHITE = (255, 255, 255)


class Canvas:
    def __init__(self, size):
        self.size = size
        self.pixels = bytearray(size * size * 4)

    def set(self, x, y, color, alpha=255):
        if 0 <= x < self.size and 0 <= y < self.size:
            i = (y * self.size + x) * 4
            self.pixels[i:i + 4] = bytes((color[0], color[1], color[2], alpha))

    def rounded_rect(self, color, radius_ratio=0.22):
        s = self.size
        r = s * radius_ratio
        for y in range(s):
            for x in range(s):
                inside = True
                cx = min(max(x, r), s - r)
                cy = min(max(y, r), s - r)
                if (x < r or x > s - r) and (y < r or y > s - r):
                    inside = (x - cx) ** 2 + (y - cy) ** 2 <= r * r
                if inside:
                    self.set(x, y, color)

    def line(self, x1, y1, x2, y2, width, color):
        s = self.size
        x1, y1, x2, y2 = (v * s for v in (x1, y1, x2, y2))
        half = max(width * s / 2.0, 0.8)
        pad = int(half) + 2
        min_x = max(0, int(min(x1, x2) - pad))
        max_x = min(s - 1, int(max(x1, x2) + pad))
        min_y = max(0, int(min(y1, y2) - pad))
        max_y = min(s - 1, int(max(y1, y2) + pad))
        dx, dy = x2 - x1, y2 - y1
        denom = dx * dx + dy * dy or 1.0
        for y in range(min_y, max_y + 1):
            for x in range(min_x, max_x + 1):
                t = max(0.0, min(1.0, ((x - x1) * dx + (y - y1) * dy) / denom))
                px, py = x1 + t * dx, y1 + t * dy
                if (x - px) ** 2 + (y - py) ** 2 <= half * half:
                    self.set(x, y, color)

    def dot(self, cx, cy, radius, color):
        s = self.size
        cx, cy, radius = cx * s, cy * s, radius * s
        for y in range(max(0, int(cy - radius) - 1), min(s, int(cy + radius) + 2)):
            for x in range(max(0, int(cx - radius) - 1), min(s, int(cx + radius) + 2)):
                if (x - cx) ** 2 + (y - cy) ** 2 <= radius * radius:
                    self.set(x, y, color)

    def write_png(self, path):
        s = self.size
        raw = bytearray()
        for y in range(s):
            raw.append(0)
            raw.extend(self.pixels[y * s * 4:(y + 1) * s * 4])

        def chunk(tag, data):
            return (struct.pack(">I", len(data)) + tag + data
                    + struct.pack(">I", zlib.crc32(tag + data) & 0xFFFFFFFF))

        ihdr = struct.pack(">IIBBBBB", s, s, 8, 6, 0, 0, 0)
        png = (b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", ihdr)
               + chunk(b"IDAT", zlib.compress(bytes(raw), 9)) + chunk(b"IEND", b""))
        with open(path, "wb") as fh:
            fh.write(png)


def make(size):
    c = Canvas(size)
    c.rounded_rect(ACCENT)
    stroke = 0.075
    c.dot(0.50, 0.22, 0.055, WHITE)
    c.line(0.27, 0.38, 0.73, 0.38, stroke, WHITE)
    c.line(0.51, 0.35, 0.30, 0.77, stroke, WHITE)
    c.line(0.49, 0.35, 0.71, 0.77, stroke, WHITE)
    c.write_png(os.path.join(ICON_DIR, "icon%d.png" % size))


if __name__ == "__main__":
    os.makedirs(ICON_DIR, exist_ok=True)
    for s in (16, 48, 128):
        make(s)
    print("icons written:", ", ".join(str(s) for s in (16, 48, 128)))
