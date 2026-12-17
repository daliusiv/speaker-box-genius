import { useMemo } from "react";
import { LogChart, type Series } from "./LogChart.tsx";
import { PackCrossover } from "./PartsTab.tsx";
import { BuildFront, SideSection } from "./SpeakerBuild.tsx";
import { IbFront, IbSide, ObFront, ObSide, TlFront, TlSide } from "./BuildOther.tsx";
import { builtSizeText, buildKind } from "./buildKind.ts";
import { canonical, wayName } from "./speaker.ts";
import type { SpeakerResult } from "./speakerSim.ts";
import type { AppState } from "./state.ts";
import { WAY_COLOR } from "./wayStyle.ts";

const dB = (c: { re: number; im: number }) => 20 * Math.log10(Math.max(Math.hypot(c.re, c.im), 1e-12));

/**
 * A multi-way speaker's workshop pack, printed before the cut list (Build › Cut list › Workshop pack):
 * the front with every hole's position and the side section, each way's schematic and parts to buy,
 * and the speaker's response and impedance. Rendered hidden; the print copies it.
 */
export function WorkshopPack(props: { project: AppState; result: SpeakerResult | null }) {
  const s = canonical(props.project);
  const { result } = props;
  const v = s.volume;
  const freq = useMemo(() => (result ? Float64Array.from(result.f) : null), [result]);
  const series: Series[] = [];
  if (result) {
    result.ways.forEach((w) => w.h && series.push({ label: w.name, color: WAY_COLOR[w.role], y: Float64Array.from(w.h, dB), thin: true }));
    if (result.sum) series.push({ label: "Speaker", color: "#111", y: Float64Array.from(result.sum, dB) });
  }
  const top = series.length ? Math.max(...series.flatMap((x) => [...x.y!].filter((y, k) => Number.isFinite(y) && result!.f[k]! > 50 && result!.f[k]! < 20000))) : 90;
  const z = result?.zin ? Float64Array.from(result.zin, (c) => Math.hypot(c.re, c.im)) : null;
  const ways = s.speaker.ways ?? [];
  // What's built (#874): the woofer's folded line, or the calculator's box.
  const built = buildKind(s);
  return (
    <div className="workshop-pack">
      <div className="build-title">
        <div>
          <h2>Speaker Box Genius: workshop pack</h2>
          <p>
            {ways.map((_, i) => wayName(s, i)).join(" · ")} · {built.kind !== "box" ? (builtSizeText(s) ?? "").toLowerCase() : `cabinet ${v.width_cm} × ${v.height_cm} × ${v.depth_cm} cm`} · {new Date().toLocaleDateString()}
          </p>
        </div>
        <div className="build-qr" />
      </div>
      <section className="pack-page">
        <h2>Front and side</h2>
        <div className="pack-views">
          {built.kind === "ib" ? (
            <>
              <IbFront project={props.project} pick={-1} onPick={() => {}} />
              <IbSide project={props.project} ib={built.ib} />
            </>
          ) : built.kind === "ob" ? (
            <>
              <ObFront project={props.project} ob={built.ob} pick={-1} onPick={() => {}} />
              <ObSide project={props.project} ob={built.ob} />
            </>
          ) : built.kind === "line" ? (
            <>
              <TlFront project={props.project} line={built.line} pick={-1} onPick={() => {}} />
              <TlSide project={props.project} line={built.line} />
            </>
          ) : (
            <>
              <BuildFront project={props.project} pick={-1} onPick={() => {}} onWay={() => {}} />
              <SideSection project={props.project} />
            </>
          )}
        </div>
        <p className="hint">Hole centres are measured from the cabinet's left edge and top. Check every cutout against your drivers before cutting.</p>
      </section>
      {result && (
        <section className="pack-page">
          <h2>Crossover</h2>
          <PackCrossover project={s} result={result} />
        </section>
      )}
      {result && freq && (
        <section className="pack-page">
          <h2>Response and impedance</h2>
          <LogChart
            title="Speaker response"
            shortTitle="Response"
            unit="dB"
            freq={freq}
            series={series}
            yMin={Math.round(top / 6) * 6 - 42}
            yMax={Math.round(top / 6) * 6 + 6}
            yStep={6}
            detail={`2.83 V, on the listening axis at ${result.listening.distance_m} m (scaled to 1 m)`}
            rowHeading="Way"
            chartId="pack-spl"
          />
          {z && <LogChart title="What the amplifier sees" shortTitle="Impedance" unit="Ω" freq={freq} series={[{ label: "Speaker", color: "#111", y: z }]} yMin={0} rowHeading="Curve" noPeak chartId="pack-z" />}
          <p className="hint">Simulated: check the finished speaker with a measurement.</p>
        </section>
      )}
    </div>
  );
}
