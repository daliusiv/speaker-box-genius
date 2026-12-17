"""Edge diffraction (Biot-Tolstoy-Medwin edge sources, all orders) for a driver on the front of a
closed rigid box W x H x D, far field in any direction, relative to a free monopole of equal
volume velocity at the driver's centre.

Same model as btm_thick.py (twelve 90-degree wedges, nu = 2/3, every hop along a shared face
carrying 1/2), with two changes: the listener is at infinity in direction u (not only +z), and
there is no rear source (a closed box). Phase is referred to the driver's centre.

  F(u) = direct(u) + sum over edge paths (as btm_thick.py, listener factor e^{+jk (P - S0) . u})

direct(u): 2 on the front side (u.z > 0; the front face is a half-space wall for its own
source), 1 at grazing (u.z = 0, the zone boundary), 0 behind; a finite cone sums its points
with phase e^{+jk (S - S0) . u}. A listener in the plane of a face of an edge (grazing) gets
weight 1/2 for that edge's own path, as in btm_thick.py. Nothing is fitted.

  python btm_box.py check     # low-frequency limit (F -> 1 everywhere) and 0-degree sanity
"""
import numpy as np
from btm_thick import slab_edges, angle, snap, beta, face_angle, disc, graded, TWO_PI


def direction(theta_deg, plane):
    """Unit vector: angle from the front axis (+z) in the horizontal (x-z) or vertical (y-z) plane.
    Horizontal: + towards +x. Vertical: + towards +y (up, y measured from the bottom)."""
    t = np.radians(theta_deg)
    s, c = np.sin(t), np.cos(t)
    return np.array([s, 0.0, c]) if plane == "hor" else np.array([0.0, s, c])


def setup(W, H, D, x, y, u, a=0.0, h=0.05, hD=None, napex=40):
    """Kernels for one listener direction u (unit, 3-vector). Box: x in [0, W], y in [0, H],
    z in [-D, 0]; driver centre (x, y) on the front face, cone radius a."""
    E = slab_edges(W, H, D)
    hD = hD or min(h, max(D, 1e-3) / 2)       # long edges: hops front -> rear along a side face are ~D wide
    hF = min(hD, max(D, 1e-3) / 6)            # front edges finer still: behind a 15 cm deep box D/2 left ~3 dB
    P, w, eid = [], [], []
    for k, e in enumerate(E):
        corner = e["faces"][0] not in ("F", "R") and e["faces"][1] not in ("F", "R")
        n = max(6, int(np.ceil(e["L"] / (h if corner else hF if "F" in e["faces"] else hD))))
        s, ws = graded(e["L"], n)
        P.append(e["p0"] + np.outer(s, e["t"])); w.append(ws); eid.append(np.full(n, k))
    P = np.vstack(P); w = np.concatenate(w); eid = np.concatenate(eid)
    N = len(P)
    nu = np.array([E[k]["nu"] for k in eid])
    faces = [set(E[k]["faces"]) for k in range(len(E))]
    share = np.full((len(E), len(E)), None, object)
    for i in range(len(E)):
        for j in range(len(E)):
            if i != j:
                f = faces[i] & faces[j]
                share[i, j] = next(iter(f)) if f else None
    vis = np.array([[share[eid[i], eid[j]] is not None for j in range(N)] for i in range(N)])
    d = np.linalg.norm(P[:, None] - P[None], axis=-1)
    invd = np.where(vis, 0.5 / np.where(vis, d, 1.0), 0.0)

    u = np.asarray(u, float) / np.linalg.norm(u)
    thR_rcv = np.empty(N); wr = np.zeros(N); st = np.empty(N)
    for k, e in enumerate(E):
        idx = eid == k
        st[idx] = u @ e["t"]
        if abs(st[idx][0]) > 1 - 1e-12:
            thR_rcv[idx] = 0.0; wr[idx] = 0.0; continue
        v = u - (u @ e["t"]) * e["t"]
        th = snap(np.array([np.arctan2(v @ e["nA"], v @ e["a"]) % TWO_PI]))[0]
        thR_rcv[idx] = th
        if th > e["thw"] + 1e-12:      # inside the box's solid angle: the edge can't see it
            wr[idx] = 0.0
        else:
            wr[idx] = 0.5 if th in (0.0, e["thw"]) else 1.0
    S0 = np.array([x, y, 0.0])
    pr = (P - S0) @ u                                         # path gain towards u, per node

    th_e = np.empty((N, N)); r_e = np.empty((N, N)); c_e = np.empty((N, N))
    for k, e in enumerate(E):
        idx = eid == k
        th, r, c = angle(e, P)
        th_e[idx] = snap(th)[None]; r_e[idx] = r[None]; c_e[idx] = c[None]
    c_self = c_e[np.arange(N), np.arange(N)]
    fang = np.zeros((N, N)); fout = np.zeros((N, N))
    for i in range(len(E)):
        for j in range(len(E)):
            if share[i, j] is not None:
                fang[np.ix_(eid == i, eid == j)] = face_angle(E[j], share[i, j])
                fout[np.ix_(eid == i, eid == j)] = face_angle(E[i], share[i, j])

    # last: node i -> node j -> listener at infinity in direction u
    with np.errstate(divide="ignore", invalid="ignore"):
        ch_last = (d - (c_self[None, :] - c_e.T) * st[None, :]) / (r_e.T * np.sqrt(np.maximum(1 - st[None, :] ** 2, 1e-30)))
    b_last = beta(nu[None, :], fang, thR_rcv[None, :], ch_last)
    last = np.where(vis, (-nu[None, :] / (4 * np.pi)) * b_last * (w * wr)[None, :], 0.0)

    mid = np.zeros((N, N, N))
    for jn in range(N):
        e = E[eid[jn]]
        rs = r_e[jn]; cs = c_e[jn]
        with np.errstate(divide="ignore", invalid="ignore"):
            ch = (d[:, jn][:, None] * d[jn][None, :] + (c_self[jn] - cs)[:, None] * (c_self[jn] - cs)[None, :]) / (rs[:, None] * rs[None, :])
        b = beta(e["nu"], fang[:, jn][:, None], fout[jn][None, :], ch)
        mask = vis[:, jn][:, None] & vis[jn][None, :]
        mid[:, jn, :] = np.where(mask, (-e["nu"] / (4 * np.pi)) * b * w[jn], 0.0)

    # front source (cone points on z = 0)
    pts, ws = disc(x, y, a)
    S = np.column_stack([pts, np.zeros(len(pts))])
    m = np.linalg.norm(P[None] - S[:, None], axis=-1)
    ok = np.array(["F" in faces[k] for k in eid])
    thS = np.array([face_angle(E[k], "F") if "F" in faces[k] else 0.0 for k in eid])
    k1 = np.zeros((len(S), N)); first = np.zeros((len(S), N, N))
    for q in range(len(S)):
        cS = np.empty(N); rS = np.empty(N)
        for kk, e in enumerate(E):
            idx = eid == kk
            _, rr, cc = angle(e, S[q])
            cS[idx] = cc; rS[idx] = rr
        with np.errstate(divide="ignore", invalid="ignore"):
            ch1 = (m[q] - (c_self - cS) * st) / (rS * np.sqrt(np.maximum(1 - st ** 2, 1e-30)))
        b1 = beta(nu, thS, thR_rcv, ch1)
        k1[q] = np.where(ok, ws[q] * (-nu / (4 * np.pi)) * b1 * w * wr / m[q], 0.0)
        with np.errstate(divide="ignore", invalid="ignore"):
            ch2 = (m[q][:, None] * d + (c_self - cS)[:, None] * (c_self[:, None] - c_e)) / (rS[:, None] * r_e)
        b2 = beta(nu[:, None], thS[:, None], fout, ch2)
        first[q] = np.where(ok[:, None] & vis, ws[q] * (-nu[:, None] / (4 * np.pi)) * b2 * w[:, None] / m[q][:, None], 0.0)

    # First order on its own quadrature: each lit edge split at its apex point (shortest path
    # cone -> edge -> listener), graded towards both ends of each piece. Near a shadow or
    # reflection boundary the integrand has a narrow peak at the apex that the shared nodes miss.
    k1x = []
    for kk, e in enumerate(E):
        if "F" not in e["faces"]:
            continue
        sv = u @ e["t"]
        if abs(sv) > 1 - 1e-12:
            continue
        v = u - sv * e["t"]
        th = snap(np.array([np.arctan2(v @ e["nA"], v @ e["a"]) % TWO_PI]))[0]
        if th > e["thw"] + 1e-12:
            continue
        wre = 0.5 if th in (0.0, e["thw"]) else 1.0
        for q in range(len(S)):
            _, rS0, cS0 = angle(e, S[q])
            cstar = np.clip(cS0 + rS0 * sv / np.sqrt(1 - sv * sv), 0, e["L"])
            for lo_, hi_ in ((0.0, cstar), (cstar, e["L"])):
                if hi_ - lo_ < 1e-9:
                    continue
                tq, wq = graded(hi_ - lo_, napex)
                cc = lo_ + tq
                Q = e["p0"] + np.outer(cc, e["t"])
                mq = np.linalg.norm(Q - S[q], axis=-1)
                with np.errstate(divide="ignore", invalid="ignore"):
                    ch = (mq - (cc - cS0) * sv) / (rS0 * np.sqrt(1 - sv * sv))
                b = beta(e["nu"], face_angle(e, "F"), th, ch)
                k1x.append((ws[q] * (-e["nu"] / (4 * np.pi)) * b * wq * wre / mq, mq, (Q - S0) @ u))
    uz = u[2]
    dir_w = 2.0 if uz > 1e-12 else (1.0 if abs(uz) <= 1e-12 else 0.0)
    return dict(d=d, invd=invd, last=last, mid=mid, pr=pr, m=m, k1=k1, first=first,
                srcpr=(S - S0) @ u, ws=ws, dir_w=dir_w, k1x=k1x)


def response(st, f, c=343.2, tol=1e-7, nmax=300):
    f = np.atleast_1d(f); out = np.zeros(len(f), complex)
    d, invd, mid, last, pr = st["d"], st["invd"], st["mid"], st["last"], st["pr"]
    for qf, fq in enumerate(f):
        k = TWO_PI * fq / c
        ed = np.exp(-1j * k * d) * invd
        er = np.exp(1j * k * pr)
        tot = st["dir_w"] * np.sum(st["ws"] * np.exp(1j * k * st["srcpr"]))
        em = np.exp(-1j * k * st["m"])
        for g, mq, pq in st["k1x"]:
            tot += np.sum(g * np.exp(-1j * k * (mq - pq)))
        X = np.einsum("qij,qi->ij", st["first"], em) * ed
        n = 2
        while True:
            term = np.sum(X * last * er[None])
            tot += term
            if n >= nmax or abs(term) < tol:
                break
            X = np.einsum("ij,ijl->jl", X, mid) * ed
            n += 1
        out[qf] = tot
    return out


def _check():
    W, H, D, x, y = 0.25, 0.40, 0.30, 0.125, 0.28
    print("Low frequency (20 Hz): |F| should be ~1 (small box radiates as a free monopole)")
    for plane in ("hor", "ver"):
        row = []
        for th in (0, 45, 90, 135, 180):
            st = setup(W, H, D, x, y, direction(th, plane), h=0.05)
            row.append(f"{th:3d}°: {abs(response(st, 20.0)[0]):.3f}")
        print(f"  {plane}: " + "  ".join(row))
    print("On axis vs btm_thick (rear source removed, same box):")
    import btm_thick
    s0 = btm_thick.setup(W, H, D, x, y)
    s0 = dict(s0, src=[s0["src"][0]])
    fr = np.array([100.0, 400.0, 1000.0])
    a = btm_thick.response(s0, fr)[0]
    b = response(setup(W, H, D, x, y, direction(0, "hor")), fr)
    for fq, p, q in zip(fr, a, b):
        print(f"  {fq:6.0f} Hz  thick {20*np.log10(abs(p)):+7.3f} dB   box {20*np.log10(abs(q)):+7.3f} dB")


def _reference(path="box-btm-reference.json"):
    """The engine port's fixture (test/cabinet-diffraction.test.ts): all orders, point cone."""
    import json
    boxes = [dict(w=0.20, h=0.35, d=0.28, x=0.10, y=0.28), dict(w=0.40, h=0.60, d=0.15, x=0.12, y=0.45)]
    f = [30, 150, 400, 800, 1150]
    out = []
    for b in boxes:
        rows = []
        for plane in ("hor", "ver"):
            for deg in (-150, -90, -40, 0, 30, 60, 90, 120, 180):
                F = response(setup(b["w"], b["h"], b["d"], b["x"], b["y"], direction(deg, plane)), np.array(f, float))
                rows.append(dict(plane=plane, deg=deg, db=[round(float(20 * np.log10(abs(z))), 4) for z in F],
                                 ph=[round(float(np.degrees(np.angle(z))), 3) for z in F]))
        out.append(dict(box=b, f=f, rows=rows))
    with open(path, "w") as fh:
        json.dump(out, fh, indent=0)


if __name__ == "__main__":
    import sys
    _reference() if sys.argv[1:] == ["reference"] else _check()
