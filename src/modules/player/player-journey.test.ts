import assert from "node:assert/strict";
import test from "node:test";
import { summarizeJourney } from "./player-journey.service.js";

test("a completed expedition synchronizes its badge and points", () => {
  const expedition = {
    id: "expedition-test",
    steps: [{ id: "orientation" }, { id: "reflection" }],
    reward: { badge: "Gardien de la mémoire", points: 100 },
  };
  const records = [
    { type: "start", expeditionId: expedition.id, stepId: null },
    { type: "step", expeditionId: expedition.id, stepId: "orientation" },
    { type: "step", expeditionId: expedition.id, stepId: "reflection" },
  ];
  assert.deepEqual(summarizeJourney(records, [expedition]), {
    expeditionsStarted: 1,
    expeditionsCompleted: 1,
    badgesEarned: 1,
    badges: ["Gardien de la mémoire"],
    rewardPoints: 100,
    activitiesCompleted: 2,
  });
  assert.equal(summarizeJourney(records.slice(0, 2), [expedition]).rewardPoints, 0);
});
