"""Composite representative transparent sprites onto the current courtroom art."""

from pathlib import Path

from PIL import Image


ROOT = Path(__file__).resolve().parents[1]
PREVIEW_DIR = ROOT / "角色" / "预览"

PREVIEWS = (
    (
        "律师",
        ROOT / "场景" / "辩护席.png",
        ROOT / "角色" / "差分" / "律师" / "律师_常态.png",
        430,
        75,
    ),
    (
        "检察官",
        ROOT / "场景" / "原告席.png",
        ROOT / "角色" / "差分" / "检察官" / "检察官_进攻.png",
        430,
        75,
    ),
    (
        "法官",
        ROOT / "场景" / "裁判席.png",
        ROOT / "角色" / "差分" / "法官" / "法官_常态.png",
        370,
        92,
    ),
)


def main() -> None:
    PREVIEW_DIR.mkdir(parents=True, exist_ok=True)
    for character, background_path, sprite_path, size, top in PREVIEWS:
        background = Image.open(background_path).convert("RGBA")
        sprite = Image.open(sprite_path).convert("RGBA")
        sprite = sprite.resize((size, size), Image.Resampling.LANCZOS)
        left = (background.width - sprite.width) // 2
        background.alpha_composite(sprite, (left, top))
        background.convert("RGB").save(
            PREVIEW_DIR / f"{character}_场景嵌入预览.jpg",
            quality=94,
            subsampling=0,
        )


if __name__ == "__main__":
    main()
