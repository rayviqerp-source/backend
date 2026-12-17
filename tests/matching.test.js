import test from "node:test";
import assert from "node:assert/strict";
import {
  MATCH_WEIGHTS,
  profileExpertise,
  requestExpertise,
  scoreEngineer,
} from "../src/modules/service-management/services/matching.js";

const request = {
  inverterBrand: "Voltrix",
  latitude: 26.9124,
  longitude: 75.7873,
};

test("expertise tokens are normalised and de-duplicated", () => {
  assert.deepEqual(profileExpertise({
    brandsServiced: [" Voltrix ", "Helios"],
    skills: ["voltrix", "String Inverter"],
    productExpertise: [],
  }), ["voltrix", "helios", "string inverter"]);

  assert.deepEqual(requestExpertise(request), ["voltrix"]);
  assert.deepEqual(requestExpertise(request, [" string_inverter "]), ["voltrix", "string_inverter"]);
});

test("a nearby, available, skilled engineer with free capacity scores maximum", () => {
  const result = scoreEngineer({
    engineer: {
      engineerUserId: "E1",
      latitude: 26.9124,
      longitude: 75.7873,
      availability: "available",
    },
    profile: {
      brandsServiced: ["Voltrix"],
      skills: [],
      productExpertise: [],
      serviceRadiusKm: 50,
      maxConcurrentJobs: 3,
      verificationStatus: "verified",
    },
    request,
    activeJobs: 0,
  });

  assert.equal(result.skillMatch, "matched");
  assert.equal(result.withinRadius, true);
  assert.equal(result.score, Object.values(MATCH_WEIGHTS).reduce((a, b) => a + b, 0));
  assert.equal(result.atCapacity, false);
  assert.equal(result.verificationStatus, "verified");
});

test("distance, workload and availability reduce the score predictably", () => {
  const base = {
    engineer: {
      engineerUserId: "E2",
      latitude: 26.9124,
      longitude: 75.7873,
      availability: "available",
    },
    profile: {
      brandsServiced: ["Helios"],
      skills: [],
      productExpertise: [],
      serviceRadiusKm: 50,
      maxConcurrentJobs: 4,
      verificationStatus: "verified",
    },
    request,
  };

  const free = scoreEngineer({ ...base, activeJobs: 0 });
  const busy = scoreEngineer({ ...base, activeJobs: 3 });
  const offline = scoreEngineer({
    ...base,
    engineer: { ...base.engineer, availability: "offline" },
    activeJobs: 0,
  });

  assert.equal(free.skillMatch, "no_match");
  assert.ok(busy.score < free.score, "more active jobs must score lower");
  assert.ok(offline.score < free.score, "unavailable engineers must score lower");

  const far = scoreEngineer({
    ...base,
    engineer: { ...base.engineer, latitude: 28.6139, longitude: 77.209 },
    activeJobs: 0,
  });
  assert.equal(far.withinRadius, false, "Delhi must be outside a 50 km Jaipur radius");
});

test("engineers at capacity are flagged and score zero workload", () => {
  const result = scoreEngineer({
    engineer: {
      engineerUserId: "E3",
      latitude: 26.9124,
      longitude: 75.7873,
      availability: "available",
    },
    profile: {
      brandsServiced: ["Voltrix"],
      serviceRadiusKm: 50,
      maxConcurrentJobs: 2,
    },
    request,
    activeJobs: 2,
  });
  assert.equal(result.atCapacity, true);
  assert.ok(result.score < 100);
  assert.ok(result.reasons.some((reason) => reason.includes("active jobs")));
});

test("legacy engineers without a profile stay neutral", () => {
  const result = scoreEngineer({
    engineer: {
      engineerUserId: "E4",
      latitude: 26.9124,
      longitude: 75.7873,
      availability: "available",
    },
    profile: null,
    request,
    activeJobs: 0,
  });
  assert.equal(result.skillMatch, "unknown");
  assert.equal(result.verificationStatus, "unverified");
  assert.equal(result.maxConcurrentJobs, 3, "default capacity is used");
});
