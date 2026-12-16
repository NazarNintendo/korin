"""Typeset the original oak engraving as the 2:1 korin README plate."""

import argparse
import random
from pathlib import Path

from fontTools.ttLib import TTFont
from PIL import Image, ImageDraw, ImageFont

HERE = Path(__file__).resolve().parent
SIZE = (2560, 1280)


def checked_font(path: Path, size: int, text: str) -> ImageFont.FreeTypeFont:
    with TTFont(path) as source:
        missing = set(map(ord, text)) - set(source.getBestCmap())
    if missing:
        raise ValueError(f"{path.name} lacks glyphs for {''.join(map(chr, sorted(missing)))}")
    return ImageFont.truetype(str(path), size)


def gild(
    image: Image.Image, text: str, path: Path, size: int, height: int, spacing: int = 0
) -> None:
    font = checked_font(path, size, text)
    if not spacing:
        left, top, right, bottom = font.getbbox(text)
        mask = Image.new("L", (right - left, bottom - top))
        ImageDraw.Draw(mask).text((-left, -top), text, font=font, fill=255)
    else:
        positions = [0.0]
        for character in text:
            positions.append(positions[-1] + font.getlength(character) + spacing)
        top = min(font.getbbox(character)[1] for character in text)
        bottom = max(font.getbbox(character)[3] for character in text)
        mask = Image.new("L", (int(positions[-1] - spacing) + 12, bottom - top))
        draw = ImageDraw.Draw(mask)
        for x, character in zip(positions, text, strict=False):
            draw.text((x + 3, -top), character, font=font, fill=255)
    gold = Image.new("RGB", mask.size)
    rng = random.Random(861)
    pixels = gold.load()
    for y in range(gold.height):
        shade = round(19 * (1 - y / gold.height))
        for x in range(gold.width):
            texture = rng.randint(-11, 11)
            pixels[x, y] = (219 + shade + texture, 165 + shade + texture, 94 + shade + texture)
    image.paste(gold, ((SIZE[0] - mask.width) // 2, height - mask.height // 2), mask)


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--serif", type=Path, required=True)
    parser.add_argument("--italic", type=Path, required=True)
    parser.add_argument("--ipa", type=Path, required=True)
    args = parser.parse_args()

    with Image.open(HERE / "oak-engraving.png") as original:
        image = original.convert("RGB").resize(SIZE, Image.Resampling.LANCZOS)
    gild(image, "корінь", args.serif, 307, 543)
    gild(image, "korin", args.italic, 131, 786, 28)
    gild(image, "[ˈkɔrʲinʲ]", args.ipa, 82, 939, 1)
    image.save(HERE / "korin-banner.jpg", quality=94, subsampling=0, optimize=True)


if __name__ == "__main__":
    main()
