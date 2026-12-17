import { test } from "node:test";
import assert from "node:assert/strict";
import { coneMaterial, frameMaterial, materialsOf, surroundMaterial, weightKg } from "../src/mechanical.ts";

test("cone and dome materials as the schema names them", () => {
  assert.equal(coneMaterial("Black Anodized Aluminum Cone"), "aluminium");
  assert.equal(coneMaterial("CerAMIC"), "ceramic");
  assert.equal(coneMaterial("Hand-scooped paper cone"), "paper");
  assert.equal(coneMaterial("Polypropylene"), "polypropylene");
  assert.equal(coneMaterial("Glass loaded cellulose"), "composite", "two materials named");
  assert.equal(coneMaterial("Diamond"), "other");
  assert.equal(coneMaterial(""), undefined);
  assert.equal(coneMaterial(undefined), undefined);
});

test("surround and frame materials", () => {
  assert.equal(surroundMaterial("Rubber"), "rubber");
  assert.equal(surroundMaterial("NBR"), "rubber");
  assert.equal(surroundMaterial("Triple roll, cloth sealed"), "cloth");
  assert.equal(surroundMaterial("Polyurethane foam"), "foam");
  assert.equal(frameMaterial("Steel"), "stamped");
  assert.equal(frameMaterial("Cast aluminium"), "cast");
  assert.equal(frameMaterial("Painted Diecast Aluminium"), "cast");
  assert.equal(frameMaterial("Aluminum"), "other", "an aluminium basket may be cast or pressed: the sheet doesn't say");
  assert.equal(frameMaterial("ABS plastic"), "plastic");
  assert.deepEqual(materialsOf("Paper", undefined, "Steel"), { cone: "paper", frame: "stamped" });
  assert.equal(materialsOf(undefined, undefined, undefined), undefined);
});

test("weights in kg", () => {
  assert.equal(weightKg("25 lbs."), 11.34);
  assert.equal(weightKg("4.9kg / 10.8lb"), 4.9);
  assert.equal(weightKg("8.65Kg"), 8.65);
  assert.equal(weightKg("70 g"), 0.07);
  assert.equal(weightKg("150 oz."), 4.252);
  assert.equal(weightKg("1,5 kg"), 1.5);
  assert.equal(weightKg("n/a"), undefined);
  assert.equal(weightKg("0 kg"), undefined);
});
