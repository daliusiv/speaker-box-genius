import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import { IssueLine } from "./Checks.tsx";
import { isLayoutWarning } from "./layoutWarnings.ts";
import { reportedIssues } from "./checks.ts";
import { useUnits } from "./units.ts";
import type { AppState } from "./state.ts";
import { explodeForInside, meshForState, partLabel, sceneSummary, type PreviewMesh } from "./preview3d.ts";
import { withDrivers } from "./driver3d.ts";
import { trackOnce } from "./telemetry.ts";
import { useMechanics } from "./driverMechanics.ts";
import { allWays, canonical } from "./speaker.ts";
import { HOME, INSIDE_FROM, PRESETS, clampView, frame, pick, prepareScene, type DrawItem, type Preset, type View } from "./render3d.ts";
import { Button, FieldRow, Notice, Segmented, Slider, Switch } from "./ui/index.ts";

const reducedMotion = () => typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;

/**
 * 3D take-apart preview of the volume calculator's box: drag to turn it (two fingers or the
 * Ctrl or Cmd + wheel to zoom), the slider takes it apart, hover or tap a piece for its name and cut size.
 * Drawn on a canvas by render3d.ts; loaded only when opened (see Preview3D).
 */
export default function Box3D(props: { state: AppState }) {
  const s = props.state;
  const { fmt, system } = useUnits();
  const mm = (x: number) => fmt(x, "mm", system === "imperial" ? 2 : 0);
  // Each way's driver sizes (database or estimated), drawn in its hole (#836).
  const origins = allWays(canonical(s)).map((w) => w.driverOrigin);
  const mech = useMechanics(origins);
  const built = useMemo((): { mesh: PreviewMesh } | { error: string } => {
    try {
      return { mesh: withDrivers(meshForState(s), s, mech) };
    } catch (e) {
      return { error: (e as Error).message };
    }
    // Only what the drawing depends on.
  }, [s.volume, s.drivers, s.ts.sd_cm2, s.designs, s.speaker, mech]);
  const scene = useMemo(() => ("mesh" in built ? prepareScene(built.mesh) : null), [built]);
  // Is the 3D view used (#837 / decision 13): opened, and turned by hand, once each per session.
  useEffect(() => trackOnce("view_3d:opened", "view_3d", { action: "opened" }), []);

  const wrap = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const view = useRef<View>({ ...HOME });
  const items = useRef<DrawItem[]>([]);
  const raf = useRef(0);
  const anim = useRef(0);
  const [size, setSize] = useState({ w: 320, h: 240 });
  const [explode, setExplode] = useState(0);
  const [ghost, setGhost] = useState(true);
  const [hover, setHover] = useState(-1);
  const [picked, setPicked] = useState(-1);
  const active = hover >= 0 ? hover : picked;
  // The latest of everything the drawing reads, for the animation-frame callback.
  const live = useRef({ scene, explode, ghost, active, size });
  live.current = { scene, explode, ghost, active, size };

  const paint = () => {
    raf.current = 0;
    const c = canvas.current;
    const { scene, explode, ghost, active, size } = live.current;
    if (!c || !scene) return;
    const ctx = c.getContext("2d");
    if (!ctx) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const W = Math.round(size.w * dpr), H = Math.round(size.h * dpr);
    if (c.width !== W || c.height !== H) {
      c.width = W;
      c.height = H;
      c.style.width = `${size.w}px`;
      c.style.height = `${size.h}px`;
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, size.w, size.h);
    ctx.lineJoin = "round";
    ctx.lineWidth = 0.8;
    const list = frame(scene, view.current, explode, size.w, size.h, { hover: active, ghost });
    items.current = list;
    for (const it of list) {
      const p = it.pts;
      ctx.beginPath();
      ctx.moveTo(p[0]!, p[1]!);
      for (let k = 2; k < p.length; k += 2) ctx.lineTo(p[k]!, p[k + 1]!);
      ctx.closePath();
      ctx.fillStyle = it.fill;
      ctx.fill();
      if (it.stroke) {
        ctx.strokeStyle = it.stroke;
        ctx.stroke();
      }
    }
  };
  /** At most one redraw per frame, however many events come in. */
  const redraw = () => {
    if (!raf.current) raf.current = requestAnimationFrame(paint);
  };
  useEffect(redraw, [scene, explode, ghost, active, size]);
  useEffect(() => () => {
    cancelAnimationFrame(raf.current);
    cancelAnimationFrame(anim.current);
    // Cleared too, or a remount (React's dev double-run) finds a frame "pending" and never draws.
    raf.current = 0;
    anim.current = 0;
  }, []);
  // A new shape: nothing is picked any more.
  useEffect(() => {
    setPicked(-1);
    setHover(-1);
  }, [scene]);

  // Fit the canvas to its box: as wide as the card, three quarters as tall (at most 360 px).
  useEffect(() => {
    const el = wrap.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(([e]) => {
      const w = Math.max(200, Math.round(e!.contentRect.width));
      setSize({ w, h: Math.min(360, Math.round(w * 0.75)) });
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [!!scene]);

  const setView = (v: View) => {
    cancelAnimationFrame(anim.current);
    view.current = clampView(v);
    redraw();
  };
  /** Turn to a view: eased over a quarter second, or at once when motion is reduced. */
  const goTo = (to: View) => {
    cancelAnimationFrame(anim.current);
    const from = { ...view.current };
    // The short way round.
    const dy = ((((to.yaw - from.yaw + 180) % 360) + 360) % 360) - 180;
    if (reducedMotion()) return setView(to);
    const t0 = performance.now();
    const step = (now: number) => {
      const k = Math.min(1, (now - t0) / 250);
      const e = k * (2 - k);
      view.current = clampView({ yaw: from.yaw + dy * e, pitch: from.pitch + (to.pitch - from.pitch) * e, zoom: from.zoom + (to.zoom - from.zoom) * e });
      paint();
      if (k < 1) anim.current = requestAnimationFrame(step);
    };
    anim.current = requestAnimationFrame(step);
  };
  const [angle, setAngle] = useState<Preset>("front");
  const preset = (p: Preset) => {
    setAngle(p);
    goTo({ yaw: PRESETS[p].yaw, pitch: PRESETS[p].pitch, zoom: view.current.zoom });
  };

  // Wheel zoom with Ctrl / Cmd held (a trackpad pinch arrives as Ctrl + wheel); a plain wheel
  // scrolls the page, so the cut list below stays in reach (#1114). A listener of our own: React's
  // wheel handler can't stop the page scrolling.
  useEffect(() => {
    const c = canvas.current;
    if (!c) return;
    const onWheel = (e: WheelEvent) => {
      if (!e.ctrlKey && !e.metaKey) return;
      e.preventDefault();
      setView({ ...view.current, zoom: view.current.zoom * Math.exp(-e.deltaY * 0.0015) });
    };
    c.addEventListener("wheel", onWheel, { passive: false });
    return () => c.removeEventListener("wheel", onWheel);
  }, [!!scene]);

  // Pointers: one drags to turn, two pinch to zoom; a tap (no drag) picks a piece.
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const gesture = useRef({ moved: 0, pinch: 0 });
  const local = (e: PointerEvent) => {
    const r = canvas.current!.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };
  const spread = () => {
    const [a, b] = [...pointers.current.values()];
    return a && b ? Math.hypot(a.x - b.x, a.y - b.y) : 0;
  };
  const onDown = (e: PointerEvent<HTMLCanvasElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    trackOnce("view_3d:rotated", "view_3d", { action: "rotated" });
    pointers.current.set(e.pointerId, local(e));
    if (pointers.current.size === 1) gesture.current = { moved: 0, pinch: 0 };
    else gesture.current.pinch = spread();
  };
  const onMove = (e: PointerEvent<HTMLCanvasElement>) => {
    const p = local(e);
    const last = pointers.current.get(e.pointerId);
    if (!last) {
      if (e.pointerType === "mouse") {
        const k = pick(items.current, p.x, p.y);
        if (k !== hover) setHover(k);
      }
      return;
    }
    pointers.current.set(e.pointerId, p);
    if (pointers.current.size >= 2) {
      const d = spread();
      if (gesture.current.pinch > 0 && d > 0) setView({ ...view.current, zoom: view.current.zoom * (d / gesture.current.pinch) });
      gesture.current.pinch = d;
      gesture.current.moved += 10;
      return;
    }
    const dx = p.x - last.x, dy = p.y - last.y;
    gesture.current.moved += Math.abs(dx) + Math.abs(dy);
    setView({ ...view.current, yaw: view.current.yaw + dx * 0.5, pitch: view.current.pitch + dy * 0.5 });
  };
  const onUp = (e: PointerEvent<HTMLCanvasElement>) => {
    const was = pointers.current.size;
    pointers.current.delete(e.pointerId);
    if (was === 1 && gesture.current.moved < 6) {
      const p = local(e);
      const k = pick(items.current, p.x, p.y);
      setPicked(k === picked ? -1 : k);
    }
  };
  const onKey = (e: KeyboardEvent) => {
    const v = view.current;
    const step = e.shiftKey ? 2 : 10;
    const next: Partial<View> | null =
      e.key === "ArrowLeft" ? { yaw: v.yaw - step } :
      e.key === "ArrowRight" ? { yaw: v.yaw + step } :
      e.key === "ArrowUp" ? { pitch: v.pitch + step } :
      e.key === "ArrowDown" ? { pitch: v.pitch - step } :
      e.key === "+" || e.key === "=" ? { zoom: v.zoom * 1.15 } :
      e.key === "-" || e.key === "_" ? { zoom: v.zoom / 1.15 } :
      null;
    if (next) {
      e.preventDefault();
      setView({ ...v, ...next });
    } else if (e.key === "Home" || e.key === "0") {
      e.preventDefault();
      goTo(HOME);
    }
  };

  if (!scene || "error" in built) {
    return <Notice tone="warn">Can't draw this shape in 3D: {"error" in built ? built.error : ""}</Notice>;
  }
  const parts = scene.parts.map((p) => p.source);
  // App gives these to Checks (#900); a note the cut list also gives is counted there, so its line is the cut list's.
  // The cut list's layout warnings already show under the Views card's drawings: one line each, not two.
  const notes3d = built.mesh.notes.flatMap((t) => [...reportedIssues("box_3d", [t], ""), ...(isLayoutWarning(t) ? [] : reportedIssues("cut_list", [t], ""))]);
  const shown = active >= 0 ? parts[active] : undefined;
  return (
    <div className="box3d">
      <div className="box3d-stage" ref={wrap}>
        <canvas
          ref={canvas}
          className="box3d-canvas"
          role="img"
          tabIndex={0}
          aria-label={`${sceneSummary(s.volume.shape, parts)} Drag or use the arrow keys to turn it, plus and minus to zoom, Home to reset.`}
          onPointerDown={onDown}
          onPointerMove={onMove}
          onPointerUp={onUp}
          onPointerCancel={onUp}
          onPointerLeave={(e) => e.pointerType === "mouse" && !pointers.current.size && setHover(-1)}
          onKeyDown={onKey}
        />
      </div>
      {notes3d.map((i) => (
        <IssueLine key={i.id} id={i.id} />
      ))}
      {built.mesh.decided.length > 0 && (
        <Notice tone="info">
          <ul className="box3d-decided">
            {built.mesh.decided.map((t) => (
              <li key={t}>{t}</li>
            ))}
          </ul>
        </Notice>
      )}
      <p className="box3d-label" aria-live="polite">
        {shown ? partLabel(shown, mm) : "Hover or tap a piece for its size."}
      </p>
      <div className="box3d-controls">
        <FieldRow label="Angle">
          {(id) => <Segmented id={id} label="Angle" value={angle} options={(Object.keys(PRESETS) as Preset[]).map((p) => ({ value: p, label: PRESETS[p].label }))} onChange={preset} />}
        </FieldRow>
        <FieldRow label="Take apart">
          {(id) => (
            <Slider id={id} min={0} max={1} step={0.01} value={explode} onChange={(e) => setExplode(Number(e.currentTarget.value))} aria-valuetext={`${Math.round(explode * 100)}%`} />
          )}
        </FieldRow>
        <FieldRow label="Show the inside" hint={ghost && explode <= INSIDE_FROM ? "The walls are see-through." : undefined}>
          {(id) => (
            <Switch
              id={id}
              checked={ghost}
              onChange={(on) => {
                setGhost(on);
                setExplode(explodeForInside(on, explode));
              }}
            />
          )}
        </FieldRow>
        <div className="box3d-reset">
          <Button
            size="sm"
            title="Back to the starting view and zoom"
            onClick={() => {
              setAngle("front");
              goTo(HOME);
            }}
          >
            Reset view
          </Button>
        </div>
      </div>
    </div>
  );
}
