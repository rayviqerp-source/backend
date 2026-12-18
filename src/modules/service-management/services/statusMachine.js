/** Status machine for service requests (shared by Admin and engineer workflows). */
export const SERVICE_STATUSES = [
  "submitted",
  "under_review",
  "assigned",
  "accepted",
  "on_the_way",
  "reached_location",
  "work_in_progress",
  "in_progress",
  "report_submitted",
  "completed",
  "unable_to_complete",
  "rejected",
  "cancelled",
];

/**
 * Full allowed transition table. Admin retains the earlier intake/assignment
 * transitions; engineers drive the assigned → completed job workflow.
 * Legacy statuses (in_progress / report_submitted) remain reachable so older
 * records are not stranded.
 */
export const STATUS_TRANSITIONS = {
  submitted: ["under_review", "rejected", "cancelled"],
  under_review: ["assigned", "rejected", "cancelled"],
  assigned: ["accepted", "in_progress", "cancelled", "unable_to_complete"],
  accepted: ["on_the_way", "unable_to_complete"],
  on_the_way: ["reached_location", "unable_to_complete"],
  reached_location: ["work_in_progress", "unable_to_complete"],
  work_in_progress: ["report_submitted", "completed", "unable_to_complete"],
  in_progress: ["report_submitted", "completed", "cancelled", "unable_to_complete"],
  report_submitted: ["completed", "in_progress"],
  completed: [],
  unable_to_complete: [],
  rejected: [],
  cancelled: [],
};

/** Statuses an assigned engineer may move a job through. */
export const ENGINEER_JOB_STATUSES = [
  "accepted",
  "on_the_way",
  "reached_location",
  "work_in_progress",
  "completed",
  "unable_to_complete",
];

/** Active statuses — an engineer stays Busy while any of these remain. */
export const ACTIVE_JOB_STATUSES = [
  "assigned",
  "accepted",
  "on_the_way",
  "reached_location",
  "work_in_progress",
  "in_progress",
  "report_submitted",
];

/** Terminal outcomes that release the engineer's availability. */
export const TERMINAL_JOB_STATUSES = ["completed", "unable_to_complete"];

export function canTransition(from, to) {
  return (STATUS_TRANSITIONS[from] ?? []).includes(to);
}

/**
 * An engineer may decline an assignment only before starting it. Once the job
 * is accepted the correct outcome is `unable_to_complete`, not a silent
 * unassignment. Declining returns the request to the review queue so a Super
 * Admin can reassign it (the "fallback" path).
 */
export function canRejectOffer(from) {
  return from === "assigned";
}
