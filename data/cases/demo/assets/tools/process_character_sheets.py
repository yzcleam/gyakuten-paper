"""Turn generated 3x2 character sheets into transparent game sprites.

The image generator sometimes renders its transparency preview checkerboard into
the RGB pixels.  This script removes only large, near-neutral bright regions
connected to a cell edge (plus enclosed checkerboard regions), preserving the
cream paper, skin, and costume colors inside the character artwork.
"""

from __future__ import annotations

from collections import deque
from pathlib import Path

from PIL import Image, ImageFilter


ROOT = Path(__file__).resolve().parents[1]
MASTER_DIR = ROOT / "角色" / "母版"
OUTPUT_DIR = ROOT / "角色" / "差分"

SHEETS = {
    "律师": MASTER_DIR / "律师_六动作母版.png",
    "检察官": MASTER_DIR / "检察官_六动作母版.png",
    "法官": MASTER_DIR / "法官_六动作母版.png",
}

POSES = (
    ("常态", 0, 0),
    ("慌张", 1, 0),
    ("思考", 2, 0),
    ("反驳", 0, 1),
    ("进攻", 1, 1),
    ("震惊", 2, 1),
)


def is_background_candidate(pixel: tuple[int, int, int]) -> bool:
    red, green, blue = pixel
    return min(pixel) >= 224 and max(pixel) - min(pixel) <= 5


def connected_components(mask: bytearray, width: int, height: int):
    seen = bytearray(width * height)
    for start, value in enumerate(mask):
        if not value or seen[start]:
            continue
        queue = deque([start])
        seen[start] = 1
        component: list[int] = []
        touches_edge = False
        while queue:
            index = queue.popleft()
            component.append(index)
            x = index % width
            y = index // width
            touches_edge = touches_edge or x == 0 or y == 0 or x == width - 1 or y == height - 1
            if x > 0:
                neighbor = index - 1
                if mask[neighbor] and not seen[neighbor]:
                    seen[neighbor] = 1
                    queue.append(neighbor)
            if x + 1 < width:
                neighbor = index + 1
                if mask[neighbor] and not seen[neighbor]:
                    seen[neighbor] = 1
                    queue.append(neighbor)
            if y > 0:
                neighbor = index - width
                if mask[neighbor] and not seen[neighbor]:
                    seen[neighbor] = 1
                    queue.append(neighbor)
            if y + 1 < height:
                neighbor = index + width
                if mask[neighbor] and not seen[neighbor]:
                    seen[neighbor] = 1
                    queue.append(neighbor)
        yield component, touches_edge


def remove_checkerboard(cell: Image.Image) -> Image.Image:
    rgb = cell.convert("RGB")
    width, height = rgb.size
    candidates = bytearray(is_background_candidate(pixel) for pixel in rgb.getdata())
    background = bytearray(width * height)

    for component, touches_edge in connected_components(candidates, width, height):
        # Edge-connected components are background. Enclosed neutral regions of
        # 100+ pixels are checkerboard trapped between arms, hair, or papers.
        # Costume whites are warm-toned and therefore fail the neutral-color
        # candidate test above, so this tighter threshold is safe for the art.
        if touches_edge or len(component) >= 100:
            for index in component:
                background[index] = 1

    # A tiny dilation followed by a soft blur suppresses the baked checker halo.
    alpha = Image.new("L", (width, height), 255)
    alpha.putdata([0 if value else 255 for value in background])
    transparent = alpha.point(lambda value: 255 - value).filter(ImageFilter.MaxFilter(3))
    alpha = transparent.point(lambda value: 255 - value).filter(ImageFilter.GaussianBlur(0.45))

    rgba = rgb.convert("RGBA")
    rgba.putalpha(alpha)
    return rgba


def trim_and_pad(sprite: Image.Image, canvas_size: tuple[int, int] = (640, 640)) -> Image.Image:
    alpha = sprite.getchannel("A")
    bounds = alpha.getbbox()
    if not bounds:
        raise ValueError("Sprite became fully transparent")
    trimmed = sprite.crop(bounds)
    max_width, max_height = 590, 610
    scale = min(max_width / trimmed.width, max_height / trimmed.height, 1.0)
    if scale < 1.0:
        trimmed = trimmed.resize(
            (round(trimmed.width * scale), round(trimmed.height * scale)),
            Image.Resampling.LANCZOS,
        )
    canvas = Image.new("RGBA", canvas_size, (0, 0, 0, 0))
    x = (canvas_size[0] - trimmed.width) // 2
    y = canvas_size[1] - trimmed.height
    canvas.alpha_composite(trimmed, (x, y))
    return canvas


def process_sheet(character: str, source: Path) -> None:
    sheet = Image.open(source).convert("RGB")
    width, height = sheet.size
    if width % 3 or height % 2:
        raise ValueError(f"Unexpected sheet size for {source}: {sheet.size}")

    cell_width = width // 3
    cell_height = height // 2
    character_dir = OUTPUT_DIR / character
    character_dir.mkdir(parents=True, exist_ok=True)

    transparent_sheet = Image.new("RGBA", sheet.size, (0, 0, 0, 0))
    for pose, column, row in POSES:
        box = (
            column * cell_width,
            row * cell_height,
            (column + 1) * cell_width,
            (row + 1) * cell_height,
        )
        transparent_cell = remove_checkerboard(sheet.crop(box))
        transparent_sheet.alpha_composite(transparent_cell, (box[0], box[1]))
        game_sprite = trim_and_pad(transparent_cell)
        game_sprite.save(character_dir / f"{character}_{pose}.png", optimize=True)

    transparent_sheet.save(MASTER_DIR / f"{character}_六动作母版_透明.png", optimize=True)


def main() -> None:
    OUTPUT_DIR.mkdir(parents=True, exist_ok=True)
    for character, source in SHEETS.items():
        process_sheet(character, source)


if __name__ == "__main__":
    main()
