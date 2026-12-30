"""Desenha os temas ilustrados do Hmail em interface/public/temas/*.svg.
Os desenhos são próprios (os do Gmail pertencem ao Google); os nomes seguem a lista de temas dele.
Uso: python3 ferramentas/temas.py. Alguns mudam com a hora: manha, dia, tarde e noite."""
import math, os, random

W, H, SAIDA = 1920, 1200, os.path.join(os.path.dirname(__file__), "..", "interface", "public", "temas")
n1 = lambda v: f"{v:.0f}"
def grad(id, *cores, x=0, y=1): return f'<linearGradient id="{id}" x2="{x}" y2="{y}">' + "".join(f'<stop offset="{i / (len(cores) - 1):.2f}" stop-color="{c}"/>' for i, c in enumerate(cores)) + "</linearGradient>"
def ret(x, y, w, h, c, r=0, m=""): return f'<rect x="{n1(x)}" y="{n1(y)}" width="{n1(w)}" height="{n1(h)}" fill="{c}"' + (f' rx="{r}"' if r else "") + f"{m}/>"
def cir(x, y, r, c, m=""): return f'<circle cx="{n1(x)}" cy="{n1(y)}" r="{r:.1f}" fill="{c}"{m}/>'
def eli(x, y, a, b, c, m=""): return f'<ellipse cx="{n1(x)}" cy="{n1(y)}" rx="{n1(a)}" ry="{n1(b)}" fill="{c}"{m}/>'
def cam(d, c, m=""): return f'<path d="{d}" fill="{c}"{m}/>'
def tra(d, c, w, m=""): return f'<path d="{d}" fill="none" stroke="{c}" stroke-width="{w}" stroke-linecap="round" stroke-linejoin="round"{m}/>'
def op(v): return f' opacity="{v}"'
def onda(r, y, alt, passo, c, m="", fundo=H):
    """Um morro ou uma onda: curva suave de ponta a ponta, preenchida até embaixo."""
    p = [(x, y + r.uniform(-alt, alt)) for x in range(-passo, W + 2 * passo, passo)]; d = f"M{n1(p[0][0])} {n1(p[0][1])}"
    for (a, b), (e, f) in zip(p, p[1:]): d += f"C{n1(a + passo / 2)} {n1(b)} {n1(e - passo / 2)} {n1(f)} {n1(e)} {n1(f)}"
    return cam(d + f"V{fundo}H{-passo}z", c, m)
def pico(r, y, alt, passo, c, neve=None):
    p, x = [], -passo
    while x < W + passo: p.append((x, y + r.uniform(0, alt * .35))); x += passo * r.uniform(.45, .7); p.append((x, y - r.uniform(alt * .5, alt))); x += passo * r.uniform(.45, .7)
    s = cam("M" + "L".join(f"{n1(a)} {n1(b)}" for a, b in p) + f"V{H}H{-passo}z", c)
    if neve:
        for (ax, ay), (bx, by), (cx, cy) in zip(p[0::2], p[1::2], p[2::2]):
            t = .32; e, d = (bx + (ax - bx) * t, by + (ay - by) * t), (bx + (cx - bx) * t, by + (cy - by) * t); m = (e[0] + d[0]) / 2
            s += cam(f"M{n1(bx)} {n1(by)}L{n1(d[0])} {n1(d[1])}L{n1((m + d[0]) / 2)} {n1(d[1] - 18)}L{n1(m)} {n1(d[1] + 14)}L{n1((m + e[0]) / 2)} {n1(e[1] - 14)}L{n1(e[0])} {n1(e[1])}z", neve)
    return s
def estrelas(r, q, ate=H * .6): return "".join(cir(r.uniform(0, W), r.uniform(0, ate), r.choice([1.2, 1.6, 2.2, 3]), "#fff", op(round(r.uniform(.35, .95), 2))) for _ in range(q))
def nuvem(x, y, e, c, o=.9): return f'<g transform="translate({n1(x)} {n1(y)}) scale({e})" fill="{c}" opacity="{o}"><circle cx="0" cy="0" r="46"/><circle cx="58" cy="-26" r="58"/><circle cx="128" cy="-4" r="48"/><rect x="-46" y="-2" width="222" height="48" rx="24"/></g>'
def pinheiro(x, y, h, c): return cam("".join(f"M{n1(x)} {n1(y - h * (1 - i * .22))}l{n1(h * (.14 + i * .07))} {n1(h * .36)}h{n1(-h * (.28 + i * .14))}z" for i in range(3)), c) + ret(x - h * .03, y - h * .22, h * .06, h * .24, c)
def gravar(nome, defs, corpo):
    with open(os.path.join(SAIDA, nome + ".svg"), "w") as f: f.write(f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {W} {H}" width="{W}" height="{H}" preserveAspectRatio="xMidYMid slice"><defs>{defs}</defs>{corpo}</svg>')

HORAS = {  # céu de cima para baixo, sol ou lua, altura dele
    "manha": (("#6f86c9", "#f3b6a4", "#ffe3b8"), "#fff1c9", 620), "dia": (("#2f86d6", "#79bdf0", "#cfeafb"), "#fff7d6", 210),
    "tarde": (("#46307a", "#d9587a", "#ffb067"), "#ffe08a", 640), "noite": (("#070c22", "#14204a", "#2b3a72"), "#f4f1dc", 230)}
def ceu(h, r, x=1380):
    cores, astro, y = HORAS[h]; s = ret(0, 0, W, H, "url(#ceu)")
    if h == "noite": s += estrelas(r, 170) + cir(x, y, 58, astro) + cir(x - 24, y - 14, 50, cores[1], op(.9))
    else: s += cir(x, y, 150, astro, op(.25)) + cir(x, y, 82, astro)
    return grad("ceu", *cores), s
def tom(h, manha, dia, tarde, noite): return {"manha": manha, "dia": dia, "tarde": tarde, "noite": noite}[h]

def praia(h):
    r = random.Random(4); d, s = ceu(h, r)
    if h != "noite": s += nuvem(260, 210, 1.1, "#fff", tom(h, .7, .95, .35, 0)) + nuvem(900, 140, .8, "#fff", tom(h, .6, .85, .3, 0))
    mar = tom(h, ("#7fa6c9", "#4f86b3"), ("#2ea3c9", "#1579a8"), ("#8a4f86", "#4c3170"), ("#1a2a5c", "#0e183c")); d += grad("mar", *mar)
    s += ret(0, 700, W, 500, "url(#mar)") + "".join(ret(1380 - 150 + r.uniform(-60, 60), 712 + i * 22, 300 - i * 14, 5, HORAS[h][1], 2, op(.45)) for i in range(9))
    s += "".join(tra(f"M{n1(r.uniform(0, 1700))} {740 + i * 17}q40 -9 80 0t80 0", "#fff", 3, op(.25)) for i in range(12))
    s += onda(r, 960, 22, 480, "#fff", op(.75)) + onda(random.Random(9), 984, 22, 480, tom(h, "#ecd0ab", "#f3dda9", "#c98a78", "#3a3f63")) + onda(r, 1100, 16, 640, tom(h, "#e0bf97", "#e9cd90", "#b57668", "#323757"))
    folha = tom(h, "#2f5c4d", "#1f7a4c", "#2b2348", "#0a1330"); tr = tom(h, "#6b4a3c", "#8a5a34", "#2b2348", "#0a1330")
    for x, e in ((250, 1), (110, .72)):
        s += tra(f"M{x} 1130C{x + 10} 900 {x + 60 * e:.0f} 760 {x + 120 * e:.0f} {1130 - 640 * e:.0f}", tr, 26 * e); cx, cy = x + 120 * e, 1130 - 640 * e
        for a in (-172, -140, -100, -58, -20, 14, 168): b = math.radians(a); fx, fy = cx + 250 * e * math.cos(b), cy + 190 * e * math.sin(b) + 90 * e; s += cam(f"M{n1(cx)} {n1(cy)}Q{n1((cx + fx) / 2)} {n1(min(cy, fy) - 90 * e)} {n1(fx)} {n1(fy)}Q{n1((cx + fx) / 2)} {n1(min(cy, fy) - 22 * e)} {n1(cx)} {n1(cy)}z", folha)
    if h in ("dia", "manha"): s += cam("M1500 1010l170 -200l170 200z", "#e8505b") + cam("M1580 1010l90 -200l90 200z", "#fff") + ret(1666, 806, 8, 300, "#7a5638") + eli(1720, 1110, 130, 14, "#4db6c8")
    return d, s
def montanhas(h):
    r = random.Random(11); d, s = ceu(h, r, 520); c = tom(h, ("#a9a3c9", "#7f7fb0", "#565b8d", "#343a63"), ("#9cc3df", "#6a9cc4", "#3f749c", "#24506f"), ("#a5648f", "#74457e", "#4a2f67", "#2a1d47"), ("#33427a", "#25315f", "#182246", "#0d142e"))
    s += pico(r, 780, 420, 420, c[0], tom(h, "#ffe9e2", "#fff", "#ffc9b0", "#8f9ccc")) + pico(r, 880, 330, 360, c[1]) + onda(r, 930, 60, 380, c[2])
    s += "".join(pinheiro(x + r.uniform(-20, 20), 1090 + r.uniform(-30, 20), r.uniform(120, 210), c[3]) for x in range(-20, W + 60, 62)) + onda(r, 1080, 26, 420, c[3])
    return d, s
def arvore(h):
    r = random.Random(21); d, s = ceu(h, r, 420); c = tom(h, ("#c9d69a", "#8fae72"), ("#a9d873", "#6fb24a"), ("#8a5a6e", "#5c3a5c"), ("#1d2f55", "#131f40"))
    s += onda(r, 860, 60, 640, c[0]) + onda(r, 980, 40, 560, c[1]); t = tom(h, "#5a4038", "#6b4630", "#33203c", "#080e22")
    s += cam("M1330 1060C1370 940 1360 860 1352 760L1240 640L1262 626L1362 706L1372 540L1398 540L1406 690L1500 590L1522 606L1418 750C1412 860 1420 950 1466 1060z", t)
    cf = tom(h, ("#f2b8b5", "#e79aa0", "#f9d3cc"), ("#3f9a4b", "#57b35a", "#7ccc6b"), ("#e2784a", "#c9503f", "#f2a25c"), ("#1c3a4d", "#234a5a", "#2c5a68"))
    for i in range(70): a, q = r.uniform(0, 2 * math.pi), math.sqrt(r.random()); s += cir(1385 + 310 * q * math.cos(a), 450 + 230 * q * math.sin(a), r.uniform(46, 86), r.choice(cf), op(.92))
    s += "".join(eli(r.uniform(950, 1850), r.uniform(1030, 1170), 9, 5, r.choice(cf)) for _ in range(40))
    s += ret(1150, 1030, 150, 14, t, 4) + ret(1164, 1040, 10, 46, t) + ret(1276, 1040, 10, 46, t) + ret(1150, 990, 150, 10, t, 4)
    return d, s
def onibus(h):
    r = random.Random(31); d, s = ceu(h, r, 1580); p = tom(h, ("#c39aa8", "#9c7b98"), ("#a9c5da", "#86a9c4"), ("#7c4a78", "#573561"), ("#1c2850", "#131b3b")); luz = tom(h, "#ffe3a6", "#dff1fb", "#ffd27a", "#ffd766")
    for k in (0, 1):
        x = -30
        while x < W:
            w, a = r.uniform(110, 210), r.uniform(230, 520) - k * 130; s += ret(x, 960 - a, w, a + 40, p[k])
            s += "".join(ret(x + 18 + i * 34, 960 - a + 24 + j * 44, 16, 24, luz, 2, op(.8 if r.random() < tom(h, .3, .35, .5, .55) else .13)) for i in range(int((w - 24) // 34)) for j in range(int((a - 40) // 44))); x += w + r.uniform(4, 22)
    e = tom(h, "#53405a", "#4a5764", "#2c1d3a", "#0b1024")
    s += ret(0, 960, W, 60, tom(h, "#d3bfc4", "#cfd6db", "#8d6a80", "#39436b")) + ret(0, 1016, W, 200, tom(h, "#6d6076", "#5d6a76", "#3a2a48", "#151b33")) + "".join(ret(60 + i * 260, 1104, 140, 10, "#fff", 5, op(.6)) for i in range(8))
    s += ret(1280, 640, 470, 22, "#d8433b", 8) + ret(1300, 660, 12, 310, e) + ret(1718, 660, 12, 310, e) + ret(1330, 700, 360, 170, "#dff3ff", 6, op(.35)) + ret(1350, 880, 320, 18, "#d8433b", 6) + ret(1370, 896, 10, 70, e) + ret(1640, 896, 10, 70, e) + ret(1220, 560, 10, 410, e) + cir(1225, 560, 44, "#2f6fd6") + ret(1202, 540, 46, 34, "#fff", 6) + ret(1208, 546, 34, 14, "#2f6fd6", 2)
    s += cir(1470, 806, 26, "#f0bd94") + ret(1444, 830, 52, 64, "#f2b53a", 14) + ret(1448, 886, 18, 66, e, 6) + ret(1476, 886, 18, 66, e, 6) + cam("M1444 800a26 26 0 0 1 52 0l10 4h-62z", "#3a63b8")
    if h != "dia": s += cam("M1300 662h430l60 308h-550z", luz, op(tom(h, .12, 0, .16, .2)))
    return d, s
def cha(h):
    r = random.Random(41); d, s = ceu(h, r, 1500); c = tom(h, ("#c7b9c9", "#a08fae"), ("#a8d0c9", "#74aca4"), ("#9a5a7a", "#643d68"), ("#263463", "#18224a")); m = tom(h, "#5b3d3f", "#7a3d33", "#3a1f3d", "#0d1230")
    s += pico(r, 820, 300, 520, c[0]) + onda(r, 860, 50, 500, c[1]) + onda(r, 1000, 20, 620, tom(h, "#8c9f6d", "#6fa35c", "#4f3a55", "#121a38")); luz = tom(h, "#fff0cc", "#fff3d6", "#ffcf7a", "#ffc65c")
    s += ret(1170, 700, 520, 300, "#f1e4cf") + ret(1190, 720, 480, 260, luz) + "".join(ret(1190 + i * 60, 720, 7, 260, m) for i in range(9)) + "".join(ret(1190, 720 + i * 64, 480, 6, m) for i in range(5)) + ret(1150, 990, 560, 26, m, 4)
    s += cam("M1060 700C1180 690 1240 620 1290 560H1570C1620 620 1680 690 1800 700L1780 726H1080z", m) + cam("M1220 566C1290 556 1330 510 1360 470H1500C1530 510 1570 556 1640 566L1630 584H1230z", m) + ret(1350, 456, 160, 18, m, 8)
    s += "".join(ret(x - 2, 726, 4, 34, m) + eli(x, 790, 24, 32, "#e4483f") + eli(x, 790, 12, 32, "#ff8a5c", op(.6)) for x in (1120, 1740))
    # a raposa toma chá; à noite, aparecem as raposas de luz
    R = "#e8793a"; s += cam("M905 1000q-60 -14 -70 -84q54 6 84 60z", R) + cam("M835 916q6 34 26 52q8 -20 6 -44z", "#fff") + eli(960, 960, 52, 58, R) + eli(966, 976, 28, 40, "#fff") + cam("M915 900l-6 -62l34 24h40l34 -24l-6 62q-14 34 -48 36q-34 -2 -48 -36z", R) + cam("M932 906q14 -8 31 8q17 -16 31 -8q-8 28 -31 30q-23 -2 -31 -30z", "#fff") + cir(945, 892, 5, "#2a1a1a") + cir(981, 892, 5, "#2a1a1a") + cir(963, 916, 6, "#2a1a1a") + ret(1000, 958, 40, 28, "#fff", 8) + tra("M1012 944q-8 -14 0 -26M1026 944q-8 -14 0 -26", "#fff", 4, op(.7))
    if h == "noite":
        for x, y, e in ((420, 640, 1.1), (640, 470, .8), (240, 400, .6)): s += f'<g transform="translate({x} {y}) scale({e})" fill="#bfe3ff" opacity=".42"><path d="M0 0l-8 -56l34 22h40l34 -22l-8 56q26 40 -6 92q-40 40 -120 24q60 -10 40 -60q-10 -30 -6 -56z"/><circle cx="26" cy="-4" r="5" fill="#14204a"/><circle cx="66" cy="-4" r="5" fill="#14204a"/></g>'
    for i in range(26): s += eli(r.uniform(0, W), r.uniform(120, 1150), 8, 5, tom(h, "#ffd6df", "#ffc4d4", "#ff9db0", "#8f86c9"), op(.8))
    return d, s
def escrivaninha():
    r = random.Random(51); s = ret(0, 0, W, H, "#a8703f"); d = ""
    for i in range(8): s += ret(0, i * 150, W, 148, ["#ad7443", "#a36b3a", "#b27a48", "#a87041"][i % 4]) + "".join(tra(f"M{n1(r.uniform(-200, 1700))} {n1(i * 150 + r.uniform(16, 134))}q{n1(r.uniform(80, 200))} {n1(r.uniform(-9, 9))} {n1(r.uniform(240, 520))} 0", "#8a5528", 2, op(.45)) for _ in range(9))
    s += '<g transform="rotate(-6 1500 420)">' + ret(1310, 190, 420, 540, "#000", 6, op(.18)) + ret(1296, 176, 420, 540, "#fffdf4", 6) + "".join(ret(1340, 256 + i * 40, 330 if i % 4 != 3 else 190, 5, "#b9c6dd", 2) for i in range(11)) + ret(1322, 176, 3, 540, "#e79a9a") + "</g>"
    s += cir(380, 900, 150, "#000", op(.18)) + cir(368, 888, 150, "#fff") + cir(368, 888, 112, "#eadfce") + cir(368, 888, 100, "#5a321d") + tra("M330 850q20 -20 50 -14", "#8b5a3a", 8) + tra("M508 840q86 0 80 60q-10 56 -92 40", "#fff", 26)
    s += '<g transform="rotate(38 980 960)">' + ret(760, 940, 420, 30, "#f4b52c") + ret(760, 940, 420, 10, "#ffd466") + cam("M1180 940l70 15l-70 15z", "#f3d9b3") + cam("M1226 950l24 5l-24 5z", "#333") + ret(716, 940, 34, 30, "#e9808a", 6) + ret(746, 940, 18, 30, "#c9ced6") + "</g>"
    s += '<g transform="rotate(5 260 260)">' + ret(130, 140, 250, 250, "#000", 0, op(.15)) + ret(120, 128, 250, 250, "#ffe56b") + "".join(tra(f"M150 {180 + i * 44}q30 -10 60 0t60 0t{50 if i < 3 else 10} 0", "#8a7420", 5) for i in range(4)) + "</g>"
    s += "".join(f'<g transform="rotate({a} {x} {y})"><path d="M{x} {y}v70a18 18 0 0 0 36 0v-84a26 26 0 0 0 -52 0v88" fill="none" stroke="#dfe4ec" stroke-width="7" stroke-linecap="round"/></g>' for x, y, a in ((720, 180, 30), (820, 260, -40), (1180, 1080, 80)))
    s += ret(1500, 900, 300, 200, "#000", 14, op(.18)) + ret(1488, 888, 300, 200, "#3a4152", 14) + ret(1508, 906, 260, 44, "#b9d7c2", 6) + "".join(ret(1512 + i * 52, 964 + j * 38, 40, 28, "#eef1f6" if i < 4 else "#ef8a4b", 6) for i in range(5) for j in range(3))
    return d, s
def seixos():
    r = random.Random(61); cs = ["#8f979b", "#a6adb0", "#70787d", "#b9b4a9", "#99907f", "#5f686e", "#c8c6bf", "#7f8a8c"]; s = ret(0, 0, W, H, "#4a5257"); ps = []
    for q in (110, 80, 54, 34):
        for _ in range({110: 260, 80: 700, 54: 1500, 34: 1900}[q]):
            x, y, a = r.uniform(-60, W + 60), r.uniform(-60, H + 60), q * r.uniform(.8, 1.15)
            if all((x - u) ** 2 + (y - v) ** 2 > ((a + b) * .86) ** 2 for u, v, b in ps): ps.append((x, y, a)); g = n1(r.uniform(0, 180)); c = r.choice(cs); s += f'<g transform="translate({n1(x)} {n1(y)}) rotate({g})">' + eli(4, 7, a, a * .8, "#2f3539", op(.5)) + eli(0, 0, a, a * .8, c) + eli(-a * .15, -a * .22, a * .6, a * .4, "#fff", op(.13)) + "</g>"
    return "", s
def oceano():
    r = random.Random(71); d = grad("a", "#5fd3e6", "#1c9cc9", "#0c5f9c", "#08386b"); s = ret(0, 0, W, H, "url(#a)") + "".join(cam(f"M{x} -20h{w}L{x + w * 2 - 380} {H}h-{w * 2}z", "#fff", op(.07)) for x, w in ((500, 120), (820, 70), (1080, 150), (1460, 90)))
    s += onda(r, 1010, 40, 420, "#0a4a7c") + onda(r, 1090, 26, 380, "#e2c692") + onda(r, 1140, 18, 420, "#d1b27c")
    for x in (120, 210, 300, 1560, 1660, 1790): a = r.uniform(170, 330); s += tra(f"M{x} 1130q-40 {n1(-a / 4)} 0 {n1(-a / 2)}t0 {n1(-a / 2)}", r.choice(["#1f8a63", "#2ba36f"]), 22)
    for x, y, c in ((470, 1100, "#ff7a6b"), (1420, 1090, "#ff9ac0"), (960, 1120, "#ffb35c")): s += "".join(tra(f"M{x} {y}q{n1(60 * math.sin(k) * .4)} -50 {n1(110 * math.sin(k))} {n1(-110 * math.cos(k) - 10)}", c, 22) for k in (-1, -.5, 0, .5, 1))
    for i in range(24):
        x, y, e = r.uniform(120, 1800), r.uniform(180, 960), r.uniform(.5, 1.5); c, f = r.choice([("#ffb02e", "#fff"), ("#ff6f61", "#ffd1c9"), ("#ffe066", "#3b6fb5"), ("#8ce0ff", "#fff")]); v = r.choice([-1, 1])
        s += f'<g transform="translate({n1(x)} {n1(y)}) scale({e * v:.2f} {e:.2f})">' + cam("M-38 0l-34 -26v52z", c) + eli(0, 0, 46, 27, c) + cam("M-6 -26q16 26 0 52h14q14 -26 0 -52z", f) + cir(26, -6, 5, "#12263a") + "</g>"
    s += "".join(cir(r.uniform(0, W), r.uniform(60, 1000), r.uniform(4, 15), "none", ' stroke="#fff" stroke-width="2" opacity=".5"') for _ in range(46)); return d, s
def fantasia():
    r = random.Random(81); d = grad("a", "#2b1055", "#7a3fa0", "#f28bb4", "#ffd2a6"); s = ret(0, 0, W, H, "url(#a)") + estrelas(r, 120, 620) + cir(1480, 300, 130, "#fff2c9") + cir(1440, 270, 22, "#f3dfa6") + cir(1520, 340, 32, "#f3dfa6")
    s += onda(r, 900, 60, 520, "#8a4fb0") + onda(r, 980, 40, 460, "#5f3490")
    for x, y, e in ((1180, 700, 1), (560, 560, .7), (260, 760, .5)):
        s += f'<g transform="translate({x} {y}) scale({e})">' + cam("M-190 0h380q-30 90 -110 120q-40 60 -80 80q-50 -30 -80 -80q-90 -30 -110 -120z", "#6d5aa8") + eli(0, 0, 190, 34, "#6fd1a5") + ret(-60, -150, 120, 150, "#f7ebff", 4) + "".join(ret(a, -220 - b, 46, 220 + b, "#eadbff", 3) + cam(f"M{a - 10} {-218 - b}l33 -80l33 80z", "#ff7eb0") + ret(a + 15, -170 - b, 16, 30, "#7a3fa0", 8) for a, b in ((-104, 0), (58, 20), (-23, 80))) + cam("M-20 0v-46a20 20 0 0 1 40 0v46z", "#7a3fa0") + "</g>"
    s += "".join(nuvem(r.uniform(0, 1700), r.uniform(720, 1080), r.uniform(.8, 1.9), "#ffe4f1", .55) for _ in range(12))
    for i in range(8): x, h, c = 80 + i * 250 + r.uniform(-60, 60), r.uniform(60, 130), r.choice(["#ff6f91", "#ffc75f", "#5ad1c4"]); s += ret(x - 10, 1190 - h, 20, h + 20, "#fff3e6", 8) + cam(f"M{n1(x - 62)} {n1(1194 - h)}a62 54 0 0 1 124 0z", c) + cir(x - 22, 1170 - h, 9, "#fff") + cir(x + 18, 1164 - h, 11, "#fff")
    return d, s
def grafite():
    r = random.Random(91); s = ret(0, 0, W, H, "#8f4a3a")
    for j in range(31): s += "".join(ret(i * 124 - (62 if j % 2 else 0), j * 40, 118, 34, r.choice(["#a5563f", "#9c5140", "#b0604a", "#944b3b", "#a85b48"]), 3) for i in range(17))
    for x, y, a, c in ((380, 330, 250, "#22c1c3"), (1500, 860, 300, "#ff3d81"), (1420, 260, 210, "#ffd500"), (520, 930, 230, "#7b2ff7")): s += "".join(cir(x + r.gauss(0, a * .55), y + r.gauss(0, a * .4), r.uniform(6, a * .28), c, op(round(r.uniform(.25, .8), 2))) for _ in range(46)) + "".join(ret(x + r.uniform(-a, a) * .6, y, 7, r.uniform(80, 260), c, 4, op(.8)) for _ in range(5))
    zig = "M300 760l190 -330l120 210l140 -300l90 330l170 -250l60 300l210 -330l30 280l240 -260"; s += tra(zig, "#1b1b1f", 116) + tra(zig, "#fff", 88) + tra(zig, "#ff7a1a", 62) + tra(zig, "#ffd23f", 16, ' stroke-dasharray="2 40"')
    s += tra("M1510 240a90 90 0 1 0 1 0M1470 300h2M1550 300h2M1456 356q56 50 110 0", "#1b1b1f", 20) + cam("M240 220l28 58l64 8l-47 44l12 63l-57 -31l-57 31l12 -63l-47 -44l64 -8z", "#fff"); return "", s
def planetas():
    r = random.Random(101); d = '<radialGradient id="f" cx=".7" cy=".35" r=".9"><stop stop-color="#33306e"/><stop offset=".5" stop-color="#141637"/><stop offset="1" stop-color="#070818"/></radialGradient><radialGradient id="s"><stop stop-color="#fff" stop-opacity=".0"/><stop offset="1" stop-color="#000" stop-opacity=".55"/></radialGradient>'
    s = ret(0, 0, W, H, "url(#f)") + estrelas(r, 420, H)
    def pl(x, y, a, c, faixas=()): return f'<clipPath id="p{x}"><circle cx="{x}" cy="{y}" r="{a}"/></clipPath>' + cir(x, y, a, c) + f'<g clip-path="url(#p{x})">' + "".join(eli(x, y + a * f, a * 1.1, a * e, k, op(.75)) for f, e, k in faixas) + cir(x - a * .38, y - a * .38, a * 1.7, "url(#s)") + "</g>"
    s += tra("M-100 900Q900 200 2040 420M-100 1160Q1000 520 2040 760", "#8d92d8", 2, op(.25)) + pl(1400, 430, 190, "#e9b872", ((-.5, .1, "#c98a4b"), (-.1, .14, "#f6d9a4"), (.35, .12, "#b9743c"))) + tra("M1132 520C1080 560 1130 600 1290 566C1460 530 1690 430 1712 350C1722 316 1660 312 1580 336", "#f3dcae", 20, op(.85))
    s += pl(420, 820, 150, "#3f8fe0", ((-.4, .2, "#5fc27e"), (.4, .24, "#5fc27e"), (.05, .06, "#fff"))) + cir(620, 700, 30, "#cfd3dc") + pl(820, 300, 74, "#d9583f", ((.2, .16, "#a83c2c"),)) + pl(1180, 980, 96, "#8f7be8", ((-.2, .1, "#b8a8ff"), (.4, .1, "#6d58cc"))) + pl(1720, 900, 58, "#59d0c4")
    s += f'<g transform="translate(980 640) rotate(38)">' + cam("M0 -120q46 50 46 130h-92q0 -80 46 -130z", "#f4f6fb") + cam("M0 -120q22 24 34 56h-68q12 -32 34 -56z", "#ef4f5f") + cir(0, -30, 17, "#4fa8e8") + cam("M-46 -10l-34 60l34 -14zM46 -10l34 60l-34 -14z", "#ef4f5f") + cam("M-22 14h44l-22 90z", "#ffb02e") + "</g>"; return d, s
def bichinhos():
    r = random.Random(111); s = ret(0, 0, W, H, "#bfe8f5") + "".join(nuvem(x, y, e, "#fff", .85) for x, y, e in ((180, 190, 1), (860, 130, .8), (1520, 220, 1.2))) + onda(r, 800, 50, 520, "#a4dc8a") + onda(r, 940, 40, 460, "#7fc96b")
    cs = ["#ff8a5c", "#ffd166", "#9b7bea", "#4ec5c1", "#ff7fa8", "#5b9bf0"]
    for i in range(9):
        x, y, e, c = 110 + i * 215, r.uniform(930, 1080), r.uniform(.9, 1.45), cs[i % 6]; o = i % 3; g = f'<g transform="translate({n1(x)} {n1(y)}) scale({e:.2f})">' + ret(-46, 46, 24, 46, c, 10) + ret(22, 46, 24, 46, c, 10)
        g += (cam("M-60 -40l-6 -66l52 34zM60 -40l6 -66l-52 34z", c) if o == 0 else ret(-44, -150, 26, 110, c, 13) + ret(18, -150, 26, 110, c, 13) if o == 1 else tra("M-20 -60q-6 -40 -26 -52M20 -60q6 -40 26 -52", c, 9) + cir(-48, -114, 12, c) + cir(48, -114, 12, c)) + ret(-74, -74, 148, 140, c, 66) + eli(0, 26, 44, 34, "#fff", op(.55))
        s += g + cir(-26, -20, 17, "#fff") + cir(26, -20, 17, "#fff") + cir(-22, -18, 8, "#23233a") + cir(30, -18, 8, "#23233a") + tra("M-16 14q16 16 32 0", "#23233a", 6) + cir(-46, 6, 10, "#fff", op(.45)) + cir(46, 6, 10, "#fff", op(.45)) + "</g>"
    s += "".join(tra(f"M{n1(x)} {n1(y)}v34", "#3f9b52", 5) + "".join(cir(x + 11 * math.cos(k), y + 11 * math.sin(k), 8, c) for k in (0, 1.26, 2.5, 3.8, 5)) + cir(x, y, 7, "#fff4b8") for x, y, c in ((r.uniform(0, W), r.uniform(1100, 1160), r.choice(["#fff", "#ff9ec4", "#ffd166"])) for _ in range(26))); return "", s
def doces():
    r = random.Random(121); s = ret(0, 0, W, H, "#ffd9e6") + "".join(cam(f"M{x} 0h90l-420 {H}h-90z", "#ffcbdd") for x in range(0, W + 500, 180)); ps = []; cs = [("#ff5d8f", "#fff"), ("#5cc8ff", "#fff"), ("#ffc93c", "#fff3c4"), ("#8f6bff", "#e6dcff"), ("#47d18c", "#dcffe9")]
    for _ in range(900):
        x, y, a = r.uniform(0, W), r.uniform(0, H), r.uniform(46, 100)
        if any(math.hypot(x - u, y - v) < (a + b) * 1.12 for u, v, b in ps): continue
        ps.append((x, y, a)); c, f = r.choice(cs); t = len(ps) % 4; g = f'<g transform="translate({n1(x)} {n1(y)}) rotate({n1(r.uniform(-50, 50))}) scale({a / 100:.2f})">'
        if t == 0: g += ret(-7, 40, 14, 130, "#fff", 7) + cir(0, 0, 74, c) + tra("M0 0a12 12 0 0 1 24 0a30 30 0 0 1 -54 14a44 44 0 0 1 60 -58", f, 13)
        elif t == 1: g += cam("M-52 0l-46 -34v68zM52 0l46 -34v68z", c) + cir(0, 0, 56, c) + tra("M-22 -48q26 48 0 96M14 -54q26 54 0 108", f, 13)
        elif t == 2: g += cir(0, 0, 74, "#c98a4e") + cir(0, 0, 66, c) + cir(0, 0, 24, "#ffd9e6") + "".join(ret(48 * math.cos(k) - 8, 48 * math.sin(k) - 3, 16, 6, r.choice(["#fff", "#ffe066", "#5cc8ff"]), 3) for k in range(0, 7))
        else: g += cam("M-46 0h92l-14 78h-64z", "#7a4b34") + cir(-26, -10, 32, c) + cir(26, -10, 32, c) + cir(0, -38, 34, f) + cir(0, -76, 12, "#e33b4e")
        s += g + "</g>"
    return "", s
def ninja():
    r = random.Random(131); d = grad("a", "#3b1026", "#a3263a", "#ef7a4b"); s = ret(0, 0, W, H, "url(#a)") + cir(1330, 420, 250, "#ffe2b0") + pico(r, 900, 260, 460, "#6a1d38") + "".join(nuvem(x, y, 1.3, "#ffb38a", .22) for x, y in ((200, 260), (900, 180), (1600, 560)))
    p = "#1a0d1c"; s += cam("M0 940C200 930 300 860 380 800H1000C1080 860 1180 930 1380 940L1360 980H0z", p) + ret(80, 970, 1180, 240, "#260f22") + "".join(ret(140 + i * 150, 1010, 90, 130, "#ffb14a", 4, op(.8 if i % 3 else .2)) for i in range(8)) + "".join(ret(140 + i * 150, 1072, 90, 6, p) + ret(182 + i * 150, 1010, 6, 130, p) for i in range(8))
    s += f'<g transform="translate(860 660)">' + tra("M-60 134l40 -70l70 10l60 60", p, 40) + cam("M-50 80q-20 -90 40 -120q70 10 60 130z", p) + cir(16, -78, 44, p) + ret(-14, -92, 66, 22, "#f0c39b", 10) + ret(2, -86, 12, 9, "#111") + ret(30, -86, 12, 9, "#111") + tra("M-24 -70q-60 -6 -110 34M-24 -60q-50 20 -80 66", "#e63946", 13) + tra("M20 0l90 -34", p, 26) + tra("M-70 60L110 -150", "#d8dde6", 8) + tra("M-86 80l30 -36", "#5a3a22", 14) + "</g>"
    for x, y, e in ((420, 420, 1.2), (620, 260, .8), (240, 600, .7)): s += f'<g transform="translate({x} {y}) scale({e}) rotate(20)">' + cam("M0 -60l14 46l46 14l-46 14l-14 46l-14 -46l-46 -14l46 -14z", "#20121f") + cir(0, 0, 9, "#ef7a4b") + "</g>"
    for i in range(3): x = 1560 + i * 110; s += tra(f"M{x} 1210q-20 -300 {20 - i * 14} -{700 + i * 90}", p, 26) + "".join(cam(f"M{x - 4 + (i % 2) * 8} {1000 - j * 110}q70 -50 130 -20q-60 40 -130 20z", p) for j in range(6))
    return d, s

if __name__ == "__main__":
    os.makedirs(SAIDA, exist_ok=True)
    for f in (praia, montanhas, arvore, onibus, cha):
        for h in HORAS: gravar(f"{f.__name__}-{h}", *f(h))
    for f in (escrivaninha, seixos, oceano, fantasia, grafite, planetas, bichinhos, doces, ninja): gravar(f.__name__, *f())
