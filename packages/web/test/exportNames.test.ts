// T-086 (#1258): a multi-way speaker's exports are named for the project, not its lowest way's driver.
import { test } from "node:test";
import assert from "node:assert/strict";
import { hornrespFormat } from "../src/formats/hornresp.ts";
import { projectName } from "../src/formats/project.ts";
import { spiceFormat } from "../src/formats/spice.ts";
import { wprFormat } from "../src/formats/winisd.ts";
import { addWay, newWay } from "../src/speaker.ts";
import { DEFAULT_STATE } from "../src/state.ts";
import { safeName } from "../src/formats/types.ts";

test("T-086: WinISD, Hornresp and LTspice files carry the project's name", () => {
  const r = addWay(DEFAULT_STATE, "tweeter", newWay());
  assert.ok(typeof r !== "string");
  const s = r.state;
  const stem = safeName(projectName(s));
  assert.notEqual(projectName(s), s.driverName);
  const ids = s.designs.map((d) => d.id);
  for (const f of [wprFormat, hornrespFormat, spiceFormat]) {
    const out = f.run({ state: s, designs: [], shareUrl: "https://example.test/" } as never, ids, {} as never);
    assert.ok(typeof out !== "string" && "files" in out, `${f.id}: ${String(out)}`);
    for (const file of out.files) assert.ok(file.name.startsWith(stem), `${f.id}: ${file.name}`);
  }
});
