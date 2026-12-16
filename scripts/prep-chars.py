"""Copies the CC0 Quaternius characters + head-rigged hair into public/assets/chars,
shrinking 2048px PNG textures to 1024px JPG (colour) / PNG (normal) and fixing the
references inside each .gltf. Run: python -I scripts/prep-chars.py"""
import json, os, shutil, sys
from PIL import Image

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SRC = os.path.join(ROOT, '.downloads', 'ubc', 'Universal Base Characters[Standard]')
OUT = os.path.join(ROOT, 'public', 'assets', 'chars')
os.makedirs(OUT, exist_ok=True)

TEX_DIRS = [os.path.join(SRC, 'Base Characters', 'Textures'), os.path.join(SRC, 'Base Characters', 'Godot - UE'),
            os.path.join(SRC, 'Hairstyles', 'Textures')]


def find_tex(name):
    for d in TEX_DIRS:
        p = os.path.join(d, name)
        if os.path.exists(p):
            return p
    # "T_Hair_1_Normal_png.png" style duplicates
    alt = name.replace('_png.png', '.png')
    if alt != name:
        return find_tex(alt)
    raise FileNotFoundError(name)


def convert(name):
    src = find_tex(name)
    base = os.path.splitext(name.replace('_png.png', '.png'))[0]
    normal = 'Normal' in base
    out_name = base + ('.png' if normal else '.jpg')
    dst = os.path.join(OUT, out_name)
    if not os.path.exists(dst):
        im = Image.open(src)
        im = im.convert('RGB') if not normal and 'Hair' not in base else im
        if 'Hair' in base and not normal:
            out_name = base + '.png'
            dst = os.path.join(OUT, out_name)
        im = im.resize((1024, 1024), Image.LANCZOS)
        if dst.endswith('.jpg'):
            im.save(dst, quality=86)
        else:
            im.save(dst, optimize=True)
    return out_name


def copy_gltf(path, out_name):
    j = json.load(open(path))
    d = os.path.dirname(path)
    for b in j['buffers']:
        shutil.copy(os.path.join(d, b['uri']), os.path.join(OUT, out_name + '.bin'))
        b['uri'] = out_name + '.bin'
    for im in j.get('images', []):
        im['uri'] = convert(im['uri'])
        im.pop('mimeType', None)
    json.dump(j, open(os.path.join(OUT, out_name + '.gltf'), 'w'))
    print('wrote', out_name, [im['uri'] for im in j.get('images', [])])


copy_gltf(os.path.join(SRC, 'Base Characters', 'Godot - UE', 'Superhero_Male_FullBody.gltf'), 'male')
copy_gltf(os.path.join(SRC, 'Base Characters', 'Godot - UE', 'Superhero_Female_FullBody.gltf'), 'female')
HAIR = os.path.join(SRC, 'Hairstyles', 'Rigged to Head Bone', 'glTF (Godot -Unreal)')
for f in sorted(os.listdir(HAIR)):
    if f.endswith('.gltf'):
        copy_gltf(os.path.join(HAIR, f), f[:-5].lower())
# light skin variants, for variety
for n in ['T_Superhero_Male_Ligh.png', 'T_Superhero_Female_Light_BaseColor.png']:
    print('extra', convert(n))
