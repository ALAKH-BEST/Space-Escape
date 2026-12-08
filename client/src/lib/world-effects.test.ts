import assert from "node:assert/strict";
import { test } from "node:test";

import {
  dangerLevel, easeLevel, makeDepthStars, makePlanet, paceFor, starAlpha, stepDepthStars, stepPlanet, stepStreaks, type Streak,
} from "./world-effects";

function seeded(seed: number) {
  let state = seed >>> 0 || 1;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 4294967296;
  };
}

test("stars come in three depths, nearer ones bigger, brighter and faster, all on screen", () => {
  const stars = makeDepthStars(200, 800, 400, seeded(1));
  const by = (layer: number) => stars.filter((s) => s.layer === layer);
  assert.ok(by(0).length > by(1).length && by(1).length > by(2).length);
  assert.ok(Math.abs(stars.length - 200) <= 2);
  const max = (xs: number[]) => Math.max(...xs);
  const min = (xs: number[]) => Math.min(...xs);
  assert.ok(max(by(0).map((s) => s.speed)) < min(by(2).map((s) => s.speed)));
  assert.ok(max(by(0).map((s) => s.size)) <= min(by(2).map((s) => s.size)));
  assert.ok(stars.every((s) => s.x >= 0 && s.x < 800 && s.y >= 0 && s.y < 400));
  assert.deepEqual(makeDepthStars(50, 800, 400, seeded(3)), makeDepthStars(50, 800, 400, seeded(3)));
});

test("stars drift left, faster when the pace is up or the world is hurried, slower in time warp, and wrap", () => {
  const stars = makeDepthStars(60, 800, 400, seeded(2));
  const copy = (pace: number, world = 1) => {
    const c = stars.map((s) => ({ ...s }));
    stepDepthStars(c, 800, 1, pace, world);
    return c;
  };
  const rest = copy(0);
  const fast = copy(1);
  const slow = copy(0, 0.5);
  stars.forEach((s, i) => {
    assert.ok(s.x - rest[i].x > 0 || rest[i].x > 700, "moves left or wraps");
    if (s.x > 5) {
      assert.ok(s.x - fast[i].x > s.x - rest[i].x);
      assert.ok(s.x - slow[i].x < s.x - rest[i].x);
    }
  });
  const edge = [{ x: 0.01, y: 5, size: 1, speed: 1, layer: 2 as const, phase: 0 }];
  stepDepthStars(edge, 800, 1, 0);
  assert.ok(edge[0].x > 790 && edge[0].x < 800);
});

test("the pace measure is clamped to 0 to 1", () => {
  assert.equal(paceFor(-5), 0);
  assert.equal(paceFor(0), 0);
  assert.equal(paceFor(750), 0.5);
  assert.equal(paceFor(99999), 1);
});

test("a star's brightness follows its depth and only twinkles a little", () => {
  const base = { x: 0, y: 0, size: 1, speed: 1, phase: 0 };
  for (let t = 0; t < 5000; t += 137) {
    const far = starAlpha({ ...base, layer: 0 }, t);
    const near = starAlpha({ ...base, layer: 2 }, t);
    assert.ok(near > far && far > 0.2 && near <= 0.9001);
  }
});

test("streaks appear only when the game is fast, stay under the cap, stay off the middle mostly, and leave the screen", () => {
  const streaks: Streak[] = [];
  const random = seeded(5);
  for (let i = 0; i < 400; i++) stepStreaks(streaks, 800, 400, 1, 0, random);
  assert.equal(streaks.length, 0, "none while the game is slow");
  for (let i = 0; i < 400; i++) stepStreaks(streaks, 800, 400, 1, 1, random);
  assert.ok(streaks.length > 0 && streaks.length <= 16);
  assert.ok(streaks.every((s) => s.y < 400 * 0.3 || s.y > 400 * 0.7));
  for (let i = 0; i < 400; i++) stepStreaks(streaks, 800, 400, 1, 0, random);
  assert.equal(streaks.length, 0, "they fly off when the pace drops");
  const weak: Streak[] = [];
  for (let i = 0; i < 600; i++) stepStreaks(weak, 800, 400, 1, 1, random, 6);
  assert.ok(weak.length <= 6);
});

test("a planet crawls left and a new one rises on the right once it is long gone", () => {
  const planet = makePlanet(800, 400, seeded(7));
  const x = planet.x;
  stepPlanet(planet, 800, 400, 1, 1, seeded(8));
  assert.ok(planet.x < x);
  planet.x = -planet.radius * 2 - 1;
  stepPlanet(planet, 800, 400, 1, 1, seeded(9));
  assert.ok(planet.x > 800, "it came back in off the right edge");
  assert.ok(planet.y > 0 && planet.y < 400);
});

test("danger grows as an obstacle closes in and ignores ones already passed", () => {
  const player = { x: 100, y: 200 };
  const at = (x: number, y = 200) => dangerLevel(player, 30, [{ x, y, size: 25 }]);
  assert.equal(at(600), 0);
  assert.equal(at(400, 50), 0);
  assert.ok(at(250) > 0);
  assert.ok(at(200) > at(250));
  assert.ok(at(150) > at(200));
  assert.equal(at(100), 1);
  assert.equal(at(20), 0, "behind the ship");
  assert.equal(dangerLevel(player, 30, []), 0);
  assert.equal(dangerLevel(player, 30, [{ x: 600, y: 200, size: 25 }, { x: 140, y: 200, size: 25 }]), at(140));
});

test("the shown level rises quickly and falls slowly, and a long frame moves it further", () => {
  const up = easeLevel(0, 1, 1);
  const down = 1 - easeLevel(1, 0, 1);
  assert.ok(up > down * 3);
  assert.ok(easeLevel(0, 1, 4) > up);
  assert.ok(easeLevel(0.5, 0.5, 1) === 0.5);
  let level = 0;
  for (let i = 0; i < 60; i++) level = easeLevel(level, 1, 1);
  assert.ok(level > 0.99 && level <= 1);
});
