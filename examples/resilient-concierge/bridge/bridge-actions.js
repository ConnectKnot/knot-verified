import { App } from "../script.js";

class BridgeActions {
  static registerActions(actions) {
    actions.register({
      name: "get_router_state",
      description: "Read the public candidate endpoints and latest routing receipt summary.",
      effect: "read",
      availability: "bridge",
      // Inline literal so static Open Agentic Web crawlers detect public callers without running JS.
      callerOrigins: ["*"],
      inputSchema: { type: "object", properties: {}, additionalProperties: false },
      execute: () => App.page.getState(),
    });
  }
}

export const registerActions = BridgeActions.registerActions;
