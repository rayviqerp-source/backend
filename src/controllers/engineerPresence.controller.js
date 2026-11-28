import { EngineerPresence } from "../models/engineerPresence.model.js";

/** Never expose internals — only presence fields are returned. */
function toView(doc) {
  return {
    engineerUserId: doc.engineerUserId,
    latitude: doc.latitude ?? null,
    longitude: doc.longitude ?? null,
    locationUpdatedAt: doc.locationUpdatedAt ?? null,
    availability: doc.availability,
    updatedAt: doc.updatedAt,
  };
}

/**
 * PATCH /api/engineers/me/location — authenticated engineer only.
 * The engineer id comes from the JWT, so another engineer cannot be updated.
 */
export async function updateMyLocation(req, res) {
  const engineerUserId = req.auth.subject;
  const latitude = Number(req.body.latitude);
  const longitude = Number(req.body.longitude);

  const presence = await EngineerPresence.findOneAndUpdate(
    { engineerUserId },
    {
      $set: {
        latitude,
        longitude,
        /* Only a fresh reading moves this timestamp. */
        locationUpdatedAt: new Date(),
      },
      $setOnInsert: { availability: "offline", engineerUserId },
    },
    { new: true, upsert: true, runValidators: true },
  );

  return res.json(toView(presence));
}

/** PATCH /api/engineers/me/availability — independent of location. */
export async function updateMyAvailability(req, res) {
  const engineerUserId = req.auth.subject;
  const availability = String(req.body.availability).trim();

  const presence = await EngineerPresence.findOneAndUpdate(
    { engineerUserId },
    { $set: { availability }, $setOnInsert: { engineerUserId } },
    { new: true, upsert: true, runValidators: true },
  );

  return res.json(toView(presence));
}

/** GET /api/engineers/locations — Admin only (router guard). */
export async function listEngineerLocations(_req, res) {
  const docs = await EngineerPresence.find().sort({ engineerUserId: 1 }).lean();
  return res.json({ count: docs.length, engineers: docs.map(toView) });
}

/** GET /api/engineers/me/location — the signed-in engineer's own presence. */
export async function getMyPresence(req, res) {
  const doc = await EngineerPresence.findOne({ engineerUserId: req.auth.subject }).lean();
  if (!doc) return res.json(toView({ engineerUserId: req.auth.subject, availability: "offline" }));
  return res.json(toView(doc));
}
