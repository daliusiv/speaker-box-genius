"""Closed rigid box with a driver on its front: boundary-element solve (bempp-cl), far field in
the horizontal and vertical planes, 0-180 degrees in 10-degree steps.

Box x in [0, W], y in [0, H], z in [-D, 0]; the cone is a flat disc of radius a on the front face
(z = 0) at (x, y), moving outward (+z). Exterior Neumann problem, Burton-Miller formulation (the
box's interior resonances would otherwise spoil the solve). Pressure at R = 100 m relative to a
free monopole of the same volume velocity at the cone centre, e^{+jwt}, propagation removed.

  python bem_box.py <name> W H D x y a fmin fmax n_per_oct   ->  box/<name>.csv + box/<name>.json
"""
import json, os, sys
import numpy as np, gmsh, bempp_cl.api as bempp

RHO, C = 1.204, 343.2
ANGLES = list(range(0, 181, 10))


def mesh(W, H, D, x, y, a, h, he, name):
    gmsh.initialize(); gmsh.option.setNumber("General.Terminal", 0); gmsh.model.add("b")
    occ = gmsh.model.occ
    box = occ.addBox(0, 0, -D, W, H, D)
    dsk = occ.addDisk(x, y, 0, a, a)
    occ.fragment([(3, box)], [(2, dsk)]); occ.synchronize()
    f = gmsh.model.mesh.field
    curves = [c for (_, c) in gmsh.model.getEntities(1)]
    f.add("Distance", 1); f.setNumbers(1, "CurvesList", curves); f.setNumber(1, "Sampling", 300)
    f.add("Threshold", 2); f.setNumber(2, "InField", 1); f.setNumber(2, "SizeMin", he); f.setNumber(2, "SizeMax", h)
    f.setNumber(2, "DistMin", he); f.setNumber(2, "DistMax", 6 * h)
    f.setAsBackgroundMesh(2)
    for k in ["MeshSizeExtendFromBoundary", "MeshSizeFromPoints", "MeshSizeFromCurvature"]:
        gmsh.option.setNumber("Mesh." + k, 0)
    gmsh.option.setNumber("Mesh.MeshSizeMax", h)
    gmsh.model.mesh.generate(2); gmsh.write(name); gmsh.finalize()
    return bempp.import_grid(name)


def solve(grid, x, y, a, freqs, R=100.0, log=None):
    V, E = grid.vertices, grid.elements
    cen = V[:, E].mean(axis=1)
    nrm = grid.normals.T                                     # element normals (3, n)
    on = (np.abs(cen[2]) < 1e-9) & (np.hypot(cen[0] - x, cen[1] - y) < a)
    P1 = bempp.function_space(grid, "P", 1)
    DP0 = bempp.function_space(grid, "DP", 0)
    Q = float(grid.volumes[on].sum())
    pts = []
    for plane in ("hor", "ver"):
        for th in ANGLES:
            t = np.radians(th)
            u = np.array([np.sin(t), 0, np.cos(t)]) if plane == "hor" else np.array([0, np.sin(t), np.cos(t)])
            pts.append(np.array([x, y, 0.0]) + R * u)
    pts = np.array(pts).T
    rows = []
    for fq in freqs:
        k = 2 * np.pi * fq / C; w = 2 * np.pi * fq; eta = 1j / k
        # dp/dn along bempp's normal: i w rho v_n (e^{-iwt}); v_n = +1 on the cone along +z
        g = bempp.GridFunction(DP0, coefficients=1j * w * RHO * np.where(on, np.sign(nrm[2]), 0.0))
        I = bempp.operators.boundary.sparse.identity(P1, P1, P1)
        K = bempp.operators.boundary.helmholtz.double_layer(P1, P1, P1, k)
        Wh = bempp.operators.boundary.helmholtz.hypersingular(P1, P1, P1, k)
        Vs = bempp.operators.boundary.helmholtz.single_layer(DP0, P1, P1, k)
        Kp = bempp.operators.boundary.helmholtz.adjoint_double_layer(DP0, P1, P1, k)
        I0 = bempp.operators.boundary.sparse.identity(DP0, P1, P1)
        lhs = 0.5 * I - K - eta * Wh
        rhs = (-1 * Vs + eta * (0.5 * I0 + Kp)) * g
        p = bempp.linalg.lu(lhs, rhs)
        far = (bempp.operators.potential.helmholtz.double_layer(P1, pts, k) * p
               - bempp.operators.potential.helmholtz.single_layer(DP0, pts, k) * g)[0]
        pm = -1j * w * RHO * Q * np.exp(1j * k * R) / (4 * np.pi * R)
        r = np.conj(far / pm)
        rows.append((fq, r))
        if log:
            print(f"{fq:8.1f} Hz  0°: {20*np.log10(abs(r[0])):+7.3f} dB  hor90: {20*np.log10(abs(r[9])):+7.3f}  hor180: {20*np.log10(abs(r[18])):+7.3f}  (dofs {P1.global_dof_count})", file=log, flush=True)
    return rows, P1.global_dof_count


def main():
    name = sys.argv[1]
    W, H, D, x, y, a, fmin, fmax, npo = map(float, sys.argv[2:11])
    nf = int(round(np.log2(fmax / fmin) * npo)) + 1
    freqs = fmin * 2 ** (np.arange(nf) / npo)
    os.makedirs("box", exist_ok=True)
    out, dofs = [], {}
    # two meshes: coarse below 1.2 kHz, fine above (about 6 elements per wavelength at the top)
    bands = [(freqs[freqs <= 1200], 0.03, 0.01), (freqs[freqs > 1200], min(0.03, C / fmax / 6), min(0.01, C / fmax / 14))]
    for fr, h, he in bands:
        if not len(fr):
            continue
        g = mesh(W, H, D, x, y, a, h, he, f"/tmp/{name}-{h:.4f}.msh")
        rows, n = solve(g, x, y, a, fr, log=sys.stdout)
        out += rows; dofs[f"{h:.4f}"] = n
    with open(f"box/{name}.csv", "w") as fh:
        fh.write("f_Hz," + ",".join(f"{p}{t}_dB,{p}{t}_deg" for p in ("hor", "ver") for t in ANGLES) + "\n")
        for fq, r in out:
            fh.write(f"{fq:.3f}," + ",".join(f"{20*np.log10(abs(v)):.4f},{np.degrees(np.angle(v)):.3f}" for v in r) + "\n")
    json.dump(dict(W=W, H=H, D=D, x=x, y=y, a=a, fmin=fmin, fmax=fmax, n_per_oct=npo, dofs=dofs), open(f"box/{name}.json", "w"), indent=1)


if __name__ == "__main__":
    main()
