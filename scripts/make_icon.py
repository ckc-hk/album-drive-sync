"""產生 App 圖示（assets/icon.png、icon-dark.png、icon-tinted.png）。用法：python scripts/make_icon.py assets"""
import sys
from PIL import Image, ImageDraw, ImageFilter

S = 4096  # 先畫大圖再縮小，邊緣比較平滑
OUT = 1024


def lerp(a, b, t):
    return tuple(round(a[i] + (b[i] - a[i]) * t) for i in range(3))


def gradient(c1, c2):
    """左上到右下的斜向漸層"""
    small = Image.new('RGB', (256, 256))
    px = small.load()
    for y in range(256):
        for x in range(256):
            px[x, y] = lerp(c1, c2, (x + y) / 510)
    return small.resize((S, S), Image.BICUBIC)


def rounded_mask(size, box, radius, angle=0):
    m = Image.new('L', size, 0)
    ImageDraw.Draw(m).rounded_rectangle(box, radius, fill=255)
    if angle:
        m = m.rotate(angle, resample=Image.BICUBIC, center=((box[0] + box[2]) / 2, (box[1] + box[3]) / 2))
    return m


def shadow(mask, offset, blur, opacity):
    sh = Image.new('L', mask.size, 0)
    sh.paste(mask, offset)
    sh = sh.filter(ImageFilter.GaussianBlur(blur))
    return sh.point(lambda v: int(v * opacity))


def fill(img, color, mask):
    """用遮罩把一種顏色疊上去（顏色的透明度也算進去）"""
    alpha = color[3] if len(color) == 4 else 255
    layer = Image.new('RGBA', img.size, tuple(color[:3]) + (0,))
    layer.putalpha(mask.point(lambda v: v * alpha // 255))
    img.alpha_composite(layer)


SHIFT = (-230, -230)  # 整組圖案（含右下徽章）往左上移，讓視覺置中


def draw_icon(bg1, bg2, card_back, card_front, sky1, sky2, mountain1, mountain2, sun, badge, arrow, mono=False):
    bg = gradient(bg1, bg2).convert('RGBA')
    img = Image.new('RGBA', (S, S), (0, 0, 0, 0))

    # 後面那張卡片（斜放）
    back_box = (1000, 900, 2950, 2900)
    back = rounded_mask((S, S), back_box, 260, angle=10)
    fill(img, (0, 0, 0, 255), shadow(back, (0, 60), 90, 0.25))
    fill(img, card_back, back)

    # 前面那張照片卡片：白框 + 天空、太陽、山
    front_box = (1050, 1150, 3050, 3150)
    front = rounded_mask((S, S), front_box, 260)
    fill(img, (0, 0, 0, 255), shadow(front, (0, 80), 110, 0.35))
    fill(img, card_front, front)

    inner = (1210, 1310, 2890, 2990)
    photo = Image.new('RGBA', (S, S), (0, 0, 0, 0))
    sky = Image.new('RGBA', (S, S))
    sp = ImageDraw.Draw(sky)
    for y in range(inner[1], inner[3] + 1, 8):
        t = (y - inner[1]) / (inner[3] - inner[1])
        sp.rectangle((0, y, S, y + 8), fill=lerp(sky1, sky2, t) + (255,))
    photo.paste(sky, (0, 0), rounded_mask((S, S), inner, 150))
    pd = ImageDraw.Draw(photo)
    pd.ellipse((2380, 1560, 2700, 1880), fill=sun + (255,))
    scene = Image.new('RGBA', (S, S), (0, 0, 0, 0))
    sd = ImageDraw.Draw(scene)
    sd.polygon([(1100, 3100), (1850, 1950), (2550, 3100)], fill=mountain1 + (255,))
    sd.polygon([(1900, 3100), (2450, 2350), (3100, 3100)], fill=mountain2 + (255,))
    photo.paste(scene, (0, 0), Image.composite(scene.getchannel('A'), Image.new('L', (S, S), 0), rounded_mask((S, S), inner, 150)))
    img.alpha_composite(photo)

    # 右下角的上傳徽章：圓 + 往上的箭頭
    cx, cy, r = 2950, 3050, 560
    ring = Image.new('L', (S, S), 0)
    ImageDraw.Draw(ring).ellipse((cx - r - 70, cy - r - 70, cx + r + 70, cy + r + 70), fill=255)
    fill(img, (0, 0, 0, 255), shadow(ring, (0, 60), 90, 0.3))
    fill(img, card_front, ring)
    dot = Image.new('L', (S, S), 0)
    ImageDraw.Draw(dot).ellipse((cx - r, cy - r, cx + r, cy + r), fill=255)
    fill(img, badge, dot)
    ad = ImageDraw.Draw(img)
    w = 130
    ad.rounded_rectangle((cx - w / 2, cy - 160, cx + w / 2, cy + 300), 60, fill=arrow)
    ad.line([(cx - 230, cy + 10), (cx, cy - 240), (cx + 230, cy + 10)], fill=arrow, width=w, joint='curve')
    for px_, py_ in [(cx - 230, cy + 10), (cx + 230, cy + 10), (cx, cy - 240)]:
        ad.ellipse((px_ - w / 2, py_ - w / 2, px_ + w / 2, py_ + w / 2), fill=arrow)

    shifted = Image.new('RGBA', (S, S), (0, 0, 0, 0))
    shifted.paste(img, SHIFT)
    bg.alpha_composite(shifted)
    out = bg.convert('RGB').resize((OUT, OUT), Image.LANCZOS)
    return out.convert('L') if mono else out


def main(out_dir):
    white = (255, 255, 255, 255)
    light = draw_icon(
        bg1=(92, 177, 255), bg2=(88, 86, 214),
        card_back=(255, 255, 255, 150), card_front=white,
        sky1=(120, 200, 255), sky2=(190, 230, 255),
        mountain1=(52, 168, 120), mountain2=(34, 130, 96), sun=(255, 204, 0),
        badge=(255, 149, 0, 255), arrow=white,
    )
    dark = draw_icon(
        bg1=(44, 44, 52), bg2=(16, 16, 22),
        card_back=(255, 255, 255, 70), card_front=(58, 58, 66, 255),
        sky1=(60, 110, 200), sky2=(110, 160, 235),
        mountain1=(48, 150, 110), mountain2=(30, 112, 86), sun=(255, 204, 0),
        badge=(255, 149, 0, 255), arrow=white,
    )
    # tinted：iOS 會用灰階的亮度上色，背景要黑
    tinted = draw_icon(
        bg1=(0, 0, 0), bg2=(0, 0, 0),
        card_back=(255, 255, 255, 90), card_front=(235, 235, 235, 255),
        sky1=(150, 150, 150), sky2=(200, 200, 200),
        mountain1=(90, 90, 90), mountain2=(60, 60, 60), sun=(250, 250, 250),
        badge=(255, 255, 255, 255), arrow=(0, 0, 0, 255), mono=True,
    )
    light.save(f'{out_dir}/icon.png')
    dark.save(f'{out_dir}/icon-dark.png')
    tinted.save(f'{out_dir}/icon-tinted.png')
    preview = Image.new('RGB', (OUT * 3 + 80, OUT + 40), (128, 128, 128))
    for i, im in enumerate([light, dark, tinted.convert('RGB')]):
        m = Image.new('L', (OUT, OUT), 0)
        ImageDraw.Draw(m).rounded_rectangle((0, 0, OUT, OUT), 225, fill=255)
        preview.paste(im, (20 + i * (OUT + 20), 20), m)
    preview.save(f'{out_dir}/preview.png')


if __name__ == '__main__':
    main(sys.argv[1])
