"""Build a self-contained synthetic trial using the current player app and engine."""
import base64
import io
import sys
from pathlib import Path
from PIL import Image

root = Path(__file__).resolve().parents[1]
def read(path):
    return (root / path).read_text()

def webp(data):
    return "data:image/webp;base64," + base64.b64encode(data).decode("ascii")

hero = (root / "art/party-hero.webp").read_bytes()
with Image.open(io.BytesIO(hero)) as image:
    gift = io.BytesIO()
    image.crop((0, 606, 242, 788)).save(gift, "WEBP")

html = read("index.html").split('<script src="game-config.js">')[0]
css = read("styles.css")
font = root / "art/huninn-party.ttf"
css = css.replace("art/huninn-party.ttf", "data:font/ttf;base64," + base64.b64encode(font.read_bytes()).decode("ascii"))
html = html.replace('<link rel="stylesheet" href="styles.css">', '<style>' + css + '</style>')
html = html.replace('<meta charset="UTF-8">', '''<meta charset="UTF-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; font-src data:; style-src 'unsafe-inline'; script-src 'unsafe-inline'; connect-src 'none'; form-action 'none'">''')
for file in ("party-entry-full", "entry-letter-heading", "entry-letter-join"):
    image_path = "art/" + file + ".webp"
    html = html.replace(image_path, webp((root / image_path).read_bytes()))
engine = read("supabase/functions/plate-game/engine.mjs").replace("export ", "")
adapter = read("solo/adapter.js").replace('"GIFT_IMAGE"', '"' + webp(gift.getvalue()) + '"')
app = read("app.js").replace("art/party-reveal.webp", webp((root / "art/party-reveal.webp").read_bytes()))
sticker_src = '{' + ','.join(f'{pet}:"{webp((root / ("art/peek-" + pet + ".webp")).read_bytes())}"' for pet in ("zaizai", "chow")) + '}'
app = app.replace('"art/peek-"+animal+".webp"', f'({sticker_src})[animal]')
app = app.replace("art/gift-bow.webp", webp((root / "art/gift-bow.webp").read_bytes()))
# Only the isolated document receives a local transport and scoped storage facade.
script = engine + '\n' + adapter + '\n(function(fetch,sessionStorage){\n' + app + '\n' + read("solo/controls.js") + '\n})(soloRequest, appSession);'
out = Path(sys.argv[1])
out.write_text(html + "<script>(()=>{\n" + script + "\n})();</script></body></html>")
