"""Pone la vista previa con Oki (og:*, twitter:card) y el favicon en TODAS las páginas .html.

Uso, desde la raíz del repositorio, cada vez que agregues una página:
    python3 _herramientas/vista-previa/aplicar.py          # aplica
    python3 _herramientas/vista-previa/aplicar.py --revisar  # solo dice qué falta (sale con error si falta algo)

- Páginas con etiquetas og escritas a mano: conserva título y descripción, y cambia la imagen por la de Oki.
- Páginas sin etiquetas: agrega un bloque entre <!-- vista-previa:inicio --> y <!-- vista-previa:fin -->,
  con el <title> de la página y su meta description (o una genérica). Volver a correrlo lo regenera.
"""
import html
import re
import sys
from pathlib import Path

RAIZ = Path(__file__).resolve().parents[2]
SITIO = "https://gimnasiodelcerebro.co"
IGNORAR = {".git", "node_modules", "_herramientas"}

# Qué imagen usa cada página. Lo que no esté aquí usa "oki".
EQUIPO = {"admin/", "profe/", "reservas/panel.html", "juegos/profe.html", "aviacion/profe.html",
          "observacion/docente.html", "mi-gimnasio/panel.html", "docentes/"}
FAMILIAS = {"registro-familias/", "familias/", "mi-gimnasio/index.html", "mi-gimnasio/registro.html",
            "informe/", "autorizacion/"}
COLEGIOS = {"colegios.html"}

DESCRIPCION = {
    "oki": "Entrenamos las funciones ejecutivas del cerebro con neurociencia aplicada. Rionegro, Antioquia.",
    "familias": "Registro, clases y avances de su hijo en El Gimnasio del Cerebro.",
    "equipo": "Herramientas del equipo de El Gimnasio del Cerebro.",
    "oki-colegios": "Neurociencia aplicada para colegios: atención, memoria de trabajo y autocontrol en el aula.",
}

FAVICON = ('  <link rel="icon" href="/favicon.ico" sizes="any" />\n'
           '  <link rel="icon" type="image/png" href="/assets/img/logo/logo-aro-oki-512.png" />\n'
           '  <link rel="apple-touch-icon" href="/assets/img/logo/apple-touch-icon.png" />\n')


def ruta_publica(f):
    r = f.relative_to(RAIZ).as_posix()
    return r[: -len("index.html")] if r.endswith("index.html") else r


def tipo_de(ruta):
    if ruta in EQUIPO:
        return "equipo"
    if ruta in FAMILIAS:
        return "familias"
    if ruta in COLEGIOS:
        return "oki-colegios"
    return "oki"


def meta(s, nombre, atr="property"):
    m = re.search(rf'<meta {atr}="{re.escape(nombre)}" content="([^"]*)"', s)
    return m.group(1) if m else None


def procesar(f, revisar):
    s = original = f.read_text(encoding="utf-8")
    ruta = ruta_publica(f)
    tipo = tipo_de(ruta)
    imagen = f"{SITIO}/assets/img/og/og-{tipo}.png"
    faltas = []

    if "</title>" not in s:
        return [f"{ruta}: sin <title>"]

    if 'rel="icon"' not in s:
        faltas.append("favicon")
        s = s.replace("</title>\n", "</title>\n" + FAVICON, 1)

    a_mano = re.search(r'<meta property="og:image"', s) and "vista-previa:inicio" not in s
    if a_mano:
        if meta(s, "og:image") != imagen:
            faltas.append("imagen sin Oki")
            s = re.sub(r'(<meta property="og:image" content=")[^"]*', rf"\g<1>{imagen}", s)
            s = re.sub(r'(<meta property="og:image:height" content=")\d+', r"\g<1>630", s)
            s = re.sub(r'(<meta property="og:image:width" content=")\d+', r"\g<1>1200", s)
    else:
        titulo = html.unescape(re.search(r"<title>(.*?)</title>", s, re.S).group(1).strip())
        desc = meta(s, "description", "name")
        desc = html.unescape(desc) if desc else DESCRIPCION[tipo]
        e = lambda t: html.escape(t, quote=True)
        bloque = (
            "  <!-- vista-previa:inicio (generado por _herramientas/vista-previa/aplicar.py) -->\n"
            '  <meta property="og:type" content="website" />\n'
            '  <meta property="og:site_name" content="El Gimnasio del Cerebro" />\n'
            f'  <meta property="og:title" content="{e(titulo)}" />\n'
            f'  <meta property="og:description" content="{e(desc)}" />\n'
            f'  <meta property="og:url" content="{SITIO}/{ruta}" />\n'
            f'  <meta property="og:image" content="{imagen}" />\n'
            '  <meta property="og:image:width" content="1200" />\n'
            '  <meta property="og:image:height" content="630" />\n'
            '  <meta property="og:locale" content="es_CO" />\n'
            '  <meta name="twitter:card" content="summary_large_image" />\n'
            "  <!-- vista-previa:fin -->\n"
        )
        if "vista-previa:inicio" in s:
            s = re.sub(r"  <!-- vista-previa:inicio.*?<!-- vista-previa:fin -->\n", lambda _: bloque, s, flags=re.S)
        else:
            faltas.append("vista previa")
            m = re.search(r"</title>\n(?:  <link rel=\"(?:icon|apple-touch-icon)\"[^\n]*\n)*", s)
            s = s[: m.end()] + bloque + s[m.end():]

    if 'name="twitter:card"' not in s:
        s = s.replace("</title>\n", '</title>\n  <meta name="twitter:card" content="summary_large_image" />\n', 1)

    if s != original:
        if not revisar:
            f.write_text(s, encoding="utf-8")
        return [f"{ruta}: {', '.join(faltas) or 'actualizada'}"]
    return []


def main():
    revisar = "--revisar" in sys.argv
    paginas = sorted(p for p in RAIZ.rglob("*.html") if not IGNORAR & set(p.relative_to(RAIZ).parts))
    cambios = [c for p in paginas for c in procesar(p, revisar)]
    for c in cambios:
        print(("falta: " if revisar else "listo: ") + c)
    print(f"{len(paginas)} páginas revisadas, {len(cambios)} {'con algo pendiente' if revisar else 'cambiadas'}.")
    if revisar and cambios:
        sys.exit(1)


if __name__ == "__main__":
    main()
