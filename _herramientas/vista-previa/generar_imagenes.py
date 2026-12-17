"""Genera las imágenes de vista previa (1200x630) con Oki.

Uso, desde la raíz del repositorio:
    python3 _herramientas/vista-previa/generar_imagenes.py

Necesita Pillow. Escribe en assets/img/og/og-<tipo>.png.
Para un tipo nuevo, agrégalo a TIPOS y a aplicar.py.
"""
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont

RAIZ = Path(__file__).resolve().parents[2]
W, H = 1200, 630
X, ANCHO_TEXTO = 580, 580

# tipo: (línea 1, línea 2 en azul, subtítulo en dos líneas)
TIPOS = {
    "oki": ("El cerebro", "también se entrena", ("Niños, colegios, adultos", "y adultos mayores")),
    "familias": ("Bienvenidos,", "familias", ("Registro, clases y avances", "de su hijo en un solo lugar")),
    "equipo": ("Espacio del", "equipo", ("Clases, reservas y fichas", "en un solo lugar")),
    "oki-colegios": ("Neurociencia", "para colegios", ("Atención, memoria de trabajo", "y autocontrol en el aula")),
}


def fuente(peso, tam):
    return ImageFont.truetype(str(RAIZ / f"assets/fonts/poppins-{peso}.woff"), tam)


def titular(d, textos, tam=62):
    # Baja el tamaño hasta que ambas líneas quepan.
    while tam > 30 and max(d.textlength(t, font=fuente(800, tam)) for t in textos) > ANCHO_TEXTO:
        tam -= 2
    return fuente(800, tam), tam


def generar(tipo, l1, l2, sub):
    img = Image.new("RGB", (W, H), "#F0F4F8")
    d = ImageDraw.Draw(img)
    d.rectangle([0, H - 18, W, H], fill="#145389")
    logo = Image.open(RAIZ / "assets/img/logo/logo-aro-oki-1024.png").convert("RGBA")
    logo = logo.resize((440, 440), Image.LANCZOS)
    img.paste(logo, (70, (H - 18 - 440) // 2), logo)
    d.rectangle([X, 150, X + 70, 158], fill="#F57C00")
    d.text((X, 185), "EL GIMNASIO DEL CEREBRO", font=fuente(600, 26), fill="#2C5F7C")
    f, tam = titular(d, (l1, l2))
    d.text((X, 230), l1, font=f, fill="#1D2733")
    d.text((X, 230 + int(tam * 1.2)), l2, font=f, fill="#145389")
    d.text((X, 400), sub[0], font=fuente(500, 30), fill="#4B5A68")
    d.text((X, 440), sub[1], font=fuente(500, 30), fill="#4B5A68")
    d.text((X, 520), "gimnasiodelcerebro.co", font=fuente(600, 26), fill="#145389")
    img.save(RAIZ / f"assets/img/og/og-{tipo}.png")


if __name__ == "__main__":
    for tipo, (l1, l2, sub) in TIPOS.items():
        generar(tipo, l1, l2, sub)
        print("ok", tipo)
    icono = Image.open(RAIZ / "assets/img/logo/logo-aro-oki-512.png").convert("RGBA")
    icono.save(RAIZ / "favicon.ico", sizes=[(16, 16), (32, 32), (48, 48)])
    icono.resize((180, 180), Image.LANCZOS).save(RAIZ / "assets/img/logo/apple-touch-icon.png")
