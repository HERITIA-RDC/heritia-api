from pathlib import Path

from PIL import Image, ImageDraw, ImageFont


DESTINATION = Path(__file__).parent
TITLES = [
    ("treasure-kongo-test.png", "Le Royaume du Kongo", "#143f57", "#d8b269"),
    ("treasure-kuba-test.png", "Les traditions du peuple Kuba", "#633b2f", "#e8c990"),
    ("treasure-languages-test.png", "Les langues de notre patrimoine", "#1a594b", "#c7dbad"),
]
font = ImageFont.truetype("C:/Windows/Fonts/arialbd.ttf", 56)
small_font = ImageFont.truetype("C:/Windows/Fonts/arial.ttf", 31)

for filename, title, background, accent in TITLES:
    image = Image.new("RGB", (1280, 720), background)
    draw = ImageDraw.Draw(image)
    for index in range(7):
        offset = index * 115
        draw.arc((offset - 200, -210, offset + 580, 570), 20, 310, fill=accent, width=5)
    draw.rectangle((55, 485, 1225, 665), fill=background, outline=accent, width=4)
    draw.text((88, 510), title, font=font, fill="white")
    draw.text((90, 598), "HERITIA · VISUEL FICTIF DE TEST", font=small_font, fill=accent)
    image.save(DESTINATION / filename)
