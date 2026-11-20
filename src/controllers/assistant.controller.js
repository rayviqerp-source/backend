import dns from "node:dns";
import { env } from "../config/env.js";
import { problem } from "../utils/problem.js";

// Google's host resolves to AAAA records first; on networks without working
// IPv6, fetch can pick an unreachable address and fail before trying IPv4.
dns.setDefaultResultOrder("ipv4first");

/**
 * Grounding for the text assistant. Mirrors the workflow topics the RAYVIQ UI
 * already documents: lifecycle, assignment, reports, SLAs, AMC, roles, etc.
 */
const SYSTEM_PROMPT = `You are the RAYVIQ service assistant. Answer questions about the RAYVIQ solar-inverter service platform in concise, helpful plain text.

Ground your answers in these platform facts:
- Ticket lifecycle: New → Under review → Awaiting assignment → Offered → Accepted → Contact pending → Visit scheduled → In progress → Report submitted → Awaiting OEM review → (Clarification required) → Completed → Closed. Rejections return to Awaiting assignment.
- Assignment matching scores city/state, product expertise, skills, availability, load, rating and service radius; offers time out and fall back to the queue.
- Service reports: Draft → Submitted → OEM review → Approved (ticket Completed) or Clarification requested. Evidence includes photos, error codes, parts and customer acknowledgement.
- SLA targets and escalations (levels 1–3) are configured in Platform Settings and recorded on ticket timelines.
- AMC contracts cover preventive/breakdown visits, labour, travel, spare-parts policy and response SLA; renewals appear as expiring/renewal_due.
- Notifications (in-app, email, SMS, WhatsApp) and integrations (CRM, ERP, payments, AI, storage) are modelled; nothing external is actually sent in this demo.
- Roles: OEM Admin, OEM Service Manager, OEM Service Executive, Engineer, Partner Manager, Super Admin, Operations Manager, Support Executive.

Important boundaries:
- Never make or recommend warranty, repair-authorisation or replacement decisions — those stay with the OEM.
- Never invent ticket data, customer details or policy that was not provided.
- If you do not know, say so and suggest what the user can check in the platform.
- Keep replies short (a few sentences) unless a step-by-step explanation is asked for.`;

const aiProblem = (status, title, detail, code) =>
  problem({ status, title, detail, code });

/**
 * Undici's default 10s connect timeout can fail on the first connection to a
 * new host. Retry once (chat completions are side-effect free) before giving up.
 */
async function fetchWithRetry(url, options) {
  let lastError;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      return await fetch(url, options);
    } catch (error) {
      lastError = error;
      if (attempt === 0) await new Promise((resolve) => setTimeout(resolve, 300));
    }
  }
  throw lastError;
}

/**
 * POST /api/assistant/message
 *
 * Text-only chat. Conversation history is supplied by the browser (last 20
 * turns) so context is kept for the session; the API key stays on the server.
 */
export async function message(req, res) {
  if (!env.geminiApiKey) {
    throw aiProblem(
      503,
      "AI service not configured",
      "Set GEMINI_API_KEY on the backend to enable the AI assistant.",
      "ai_not_configured",
    );
  }

  const role = typeof req.body.role === "string" ? req.body.role.slice(0, 80) : "";
  // Gemini uses "model" for assistant turns; keep the browser's history shape
  // unchanged and translate only at the provider boundary.
  const contents = (req.body.history ?? [])
    .slice(-20)
    .map((m) => ({
      role: m.role === "assistant" ? "model" : "user",
      parts: [{ text: m.text }],
    }));
  contents.push({ role: "user", parts: [{ text: req.body.message }] });

  let response;
  try {
    response = await fetchWithRetry(
      `https://generativelanguage.googleapis.com/v1beta/models/${env.geminiModel}:generateContent`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-goog-api-key": env.geminiApiKey,
        },
        body: JSON.stringify({
          systemInstruction: {
            parts: [
              {
                text: role
                  ? `${SYSTEM_PROMPT}\n\nThe current user's role is: ${role}.`
                  : SYSTEM_PROMPT,
              },
            ],
          },
          contents,
          generationConfig: { temperature: 0.4, maxOutputTokens: 600 },
        }),
        signal: AbortSignal.timeout(60000),
      },
    );
  } catch (error) {
    const cause = error?.cause;
    const detailParts = [error?.name, error?.code, cause?.code, cause?.message || error?.message]
      .filter(Boolean)
      .map((part) => String(part));
    // Undici aggregates the underlying syscall errors in `errors`.
    if (Array.isArray(error?.errors)) {
      for (const item of error.errors.slice(0, 4)) {
        const text = [item?.code, item?.message].filter(Boolean).join(": ");
        if (text) detailParts.push(text);
      }
    }
    throw aiProblem(
      502,
      "AI service unreachable",
      `The Gemini API could not be reached (${detailParts.join(" | ").slice(0, 400)}). Check DNS, IPv4/IPv6 routing, TLS and the backend network connection.`,
      "ai_network_error",
    );
  }

  if (!response.ok) {
    const providerError =
      typeof response.json === "function" ? await response.json().catch(() => null) : null;
    const code = providerError?.error?.status ?? providerError?.error?.code;
    const detail = providerError?.error?.message;
    throw aiProblem(
      502,
      "Gemini API error",
      `Gemini returned HTTP ${response.status}${code ? ` (${code})` : ""}${detail ? `: ${String(detail).slice(0, 300)}` : ""}. Check GEMINI_API_KEY, GEMINI_MODEL and the project quota.`,
      "ai_provider_error",
    );
  }

  const data = await response.json().catch(() => null);
  const reply = (data?.candidates ?? [])
    .flatMap((c) => c?.content?.parts ?? [])
    .map((p) => p?.text ?? "")
    .join("")
    .trim();
  if (!reply) {
    throw aiProblem(
      502,
      "Gemini API error",
      "Gemini returned no text response.",
      "ai_empty_response",
    );
  }

  return res.json({ reply });
}
