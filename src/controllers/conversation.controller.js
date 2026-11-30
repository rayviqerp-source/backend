import { randomUUID } from "node:crypto";
import { Conversation } from "../models/conversation.model.js";
import { notFoundProblem } from "../utils/problem.js";

const ownerFilter = (auth) => ({ ownerSubject: auth.subject });

function view(doc) {
  return {
    conversationId: doc.conversationId,
    title: doc.title,
    messages: doc.messages.map((m) => ({ role: m.role, text: m.text, at: m.at })),
    createdAt: doc.createdAt,
    updatedAt: doc.updatedAt,
  };
}

/** GET /api/conversations — the signed-in user's conversations only. */
export async function listConversations(req, res) {
  const docs = await Conversation.find(ownerFilter(req.auth))
    .sort({ updatedAt: -1 })
    .limit(50)
    .lean();
  return res.json({ count: docs.length, conversations: docs.map(view) });
}

/** GET /api/conversations/:id — ownership enforced by the query filter. */
export async function getConversation(req, res) {
  const doc = await Conversation.findOne({
    ...ownerFilter(req.auth),
    conversationId: req.params.id,
  }).lean();
  if (!doc) throw notFoundProblem("Conversation not found.", req.originalUrl);
  return res.json(view(doc));
}

/** POST /api/conversations — create a conversation for the JWT subject. */
export async function createConversation(req, res) {
  const title = String(req.body?.title ?? "New conversation").trim().slice(0, 120) || "New conversation";
  const doc = await Conversation.create({
    conversationId: `CONV-${randomUUID().slice(0, 8).toUpperCase()}`,
    ownerSubject: req.auth.subject,
    ownerRole: req.auth.role ?? "",
    oemCompanyId: req.auth.oemCompanyId ?? "",
    title,
    messages: [],
  });
  return res.status(201).json(view(doc));
}

/** PATCH /api/conversations/:id — append messages / rename, owner only. */
export async function updateConversation(req, res) {
  const doc = await Conversation.findOne({
    ...ownerFilter(req.auth),
    conversationId: req.params.id,
  });
  if (!doc) throw notFoundProblem("Conversation not found.", req.originalUrl);

  if (typeof req.body?.title === "string") {
    const title = req.body.title.trim().slice(0, 120);
    if (title) doc.title = title;
  }
  if (Array.isArray(req.body?.messages)) {
    for (const m of req.body.messages.slice(0, 50)) {
      if (m && ["user", "assistant"].includes(m.role) && typeof m.text === "string" && m.text.trim()) {
        doc.messages.push({ role: m.role, text: m.text.trim().slice(0, 4000) });
      }
    }
  }
  await doc.save();
  return res.json(view(doc));
}

/** DELETE /api/conversations/:id — owner only. */
export async function deleteConversation(req, res) {
  const result = await Conversation.deleteOne({
    ...ownerFilter(req.auth),
    conversationId: req.params.id,
  });
  if (!result.deletedCount) throw notFoundProblem("Conversation not found.", req.originalUrl);
  return res.json({ ok: true });
}
