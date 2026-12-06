from pathlib import Path

from PIL import Image, ImageDraw, ImageFont


DESTINATION = Path(__file__).parent
DOCUMENTS = {
    "school-registration.png": "Certificat d'enregistrement - TEST",
    "school-operation-authorization.png": "Autorisation de fonctionnement - TEST",
    "school-representative-letter.png": "Lettre de designation du representant - TEST",
    "pupil-enrollment-proof.png": "Attestation de scolarite - TEST",
}

for filename, title in DOCUMENTS.items():
    image = Image.new("RGB", (1200, 800), "#ffffff")
    draw = ImageDraw.Draw(image)
    font = ImageFont.truetype("C:/Windows/Fonts/arial.ttf", 32)
    title_font = ImageFont.truetype("C:/Windows/Fonts/arialbd.ttf", 48)
    warning_font = ImageFont.truetype("C:/Windows/Fonts/arialbd.ttf", 56)
    draw.rectangle((28, 28, 1172, 772), outline="#b42318", width=8)
    draw.text((70, 76), "HERITIA - VALIDATION FONCTIONNELLE", font=font, fill="#101828")
    draw.text((70, 165), title, font=title_font, fill="#101828")
    draw.text((70, 310), "DOCUMENT FICTIF DE TEST", font=warning_font, fill="#b42318")
    draw.text((70, 390), "Aucune valeur administrative ou juridique.", font=font, fill="#b42318")
    if filename == "pupil-enrollment-proof.png":
        draw.text((70, 460), "Eleve: Gabriel Mwamba (identite fictive)", font=font, fill="#101828")
    draw.text((70, 500), "Ecole Gardien de la Memoire Congolaise - Test", font=font, fill="#101828")
    draw.text((70, 550), "Goma, Republique democratique du Congo", font=font, fill="#101828")
    image.save(DESTINATION / filename)
