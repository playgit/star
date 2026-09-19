export interface PageEntity {
  kind: "project" | "session" | "day" | "node";
  id: number | string;
  name: string;
}

/** An entity registered by a detail page, keyed to the pathname it was registered on. */
export interface RegisteredEntity extends PageEntity {
  pathname: string;
}

/** A tool-activity row shown inside a streaming assistant bubble. */
export interface Activity {
  name: string;
  label: string;
  done: boolean;
  ok?: boolean;
  summary?: string;
}

/** A capped tool result kept client-side and echoed back on follow-up turns. */
export interface Evidence {
  name: string;
  data: string;
}

export interface CopilotMessage {
  role: "user" | "assistant";
  content: string;
  activities?: Activity[];
  evidence?: Evidence[];
  error?: string;
  stopped?: boolean;
}

export interface Conversation {
  id: string;
  title: string;
  updatedAt: number;
  messages: CopilotMessage[];
}
