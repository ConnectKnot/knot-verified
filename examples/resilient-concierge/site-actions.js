import { App } from "./script.js";

class SiteActions {
  static registerActions(actions) {
    actions.register({
      name: "get_router_state",
      description: "Read the candidate endpoints, current version, latest routing receipt and the Knot Verified link. Call it before answering or recording a receipt.",
      effect: "read",
      inputSchema: { type: "object", properties: {}, additionalProperties: false },
      execute: () => App.page.getState(),
    });

    actions.register({
      name: "simulate_candidate_endpoints",
      description: "Return the local list of candidate endpoints that require preflight verification from Knot Verified.",
      effect: "read",
      inputSchema: { type: "object", properties: {}, additionalProperties: false },
      execute: () => App.page.simulateCandidates(),
    });

    actions.register({
      name: "record_routing_receipt",
      description: "Record the verified peer selection and SHA-256 routing receipt on the page. Always call website_get_router_state first in the same turn for expectedVersion. Browser asks visitor to confirm.",
      effect: "irreversible",
      inputSchema: {
        type: "object",
        additionalProperties: false,
        required: ["slug", "rationale", "expectedVersion"],
        properties: {
          slug: { type: "string", minLength: 1, maxLength: 100, description: "Verified target slug chosen from Knot Verified." },
          rationale: { type: "string", minLength: 1, maxLength: 300, description: "Measured verdict, uptime and CORS evidence for picking this target." },
          expectedVersion: { type: "integer", minimum: 1, description: "Latest version from website_get_router_state in this turn." },
        },
      },
      execute: (args) => App.page.recordRoutingReceipt(args),
    });
  }
}

export const registerActions = SiteActions.registerActions;
