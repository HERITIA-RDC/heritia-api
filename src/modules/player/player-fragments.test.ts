import assert from "node:assert/strict";
import test from "node:test";
import { summarizeFragments } from "./player-journey.service.js";

const first = {
  id: "expedition-first",
  title: "Première expédition",
  steps: [{ id: "step-one" }, { id: "step-two" }],
  reward: { passportStamp: "fragment-first" },
  prerequisites: {},
};
const next = {
  id: "expedition-next",
  title: "Expédition suivante",
  steps: [{ id: "step-next" }],
  reward: { passportStamp: "fragment-next" },
  prerequisites: { previousExpedition: first.id },
};
const withoutReward = {
  id: "expedition-without-fragment",
  title: "Expédition sans fragment",
  steps: [{ id: "step-without-reward" }],
  reward: {},
  prerequisites: {},
};
const at = new Date("2026-12-07T10:00:00.000Z");

test("les états des fragments suivent les expéditions publiées et les étapes enregistrées", () => {
  const unpublishedHistory = { type: "start", expeditionId: "old-expedition", stepId: null, createdAt: at };
  const initial = summarizeFragments([first, next, withoutReward], [unpublishedHistory]).items;
  assert.deepEqual(initial.map((item) => item.status), ["AVAILABLE", "LOCKED", "UNAVAILABLE", "UNAVAILABLE"]);
  assert.equal(initial[2]?.fragmentId, null);
  assert.equal(initial[3]?.fragmentId, null);

  const completed = summarizeFragments([first, next, withoutReward], [
    unpublishedHistory,
    { type: "start", expeditionId: first.id, stepId: null, createdAt: at },
    { type: "step", expeditionId: first.id, stepId: "step-one", createdAt: at },
    { type: "step", expeditionId: first.id, stepId: "step-two", createdAt: at },
  ]).items;
  assert.deepEqual(completed.map((item) => item.status), ["FOUND", "AVAILABLE", "UNAVAILABLE", "UNAVAILABLE"]);
  assert.equal(completed[0]?.fragmentId, "fragment-first");
  assert.equal(completed[0]?.completedSteps, 2);
  assert.equal(completed[0]?.foundAt, at.toISOString());
});
