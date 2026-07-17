/**
 * Route-aware prompt starters. Always includes "What can you do?". Full set shows on an empty
 * thread; a compact 2 show after each answer.
 */
import type { PageEntity } from "./types";

export interface Suggestion {
  label: string;
  prompt: string;
}

const WHAT_CAN_YOU_DO: Suggestion = { label: "What can you do?", prompt: "What can you do?" };

export function suggestionsFor(pathname: string, entity: PageEntity | null): Suggestion[] {
  const out: Suggestion[] = [];

  if (/^\/projects\/[^/]+$/.test(pathname)) {
    const name = entity?.kind === "project" ? entity.name : "this project";
    out.push(
      { label: "Summarise this project", prompt: `Summarise ${name}.` },
      { label: "Most recent work", prompt: `What was the most recent work on ${name}?` },
      { label: "Tech used", prompt: `What technologies does ${name} use?` }
    );
  } else if (/^\/sessions\/\d+$/.test(pathname)) {
    out.push(
      { label: "Summarise this session", prompt: "Summarise this session." },
      { label: "What was decided?", prompt: "What was decided in this session?" }
    );
  } else if (/^\/day\/\d{4}-\d{2}-\d{2}$/.test(pathname)) {
    out.push({ label: "What did I work on?", prompt: "What did I work on this day?" });
  } else if (pathname === "/tech") {
    out.push(
      { label: "Top technologies", prompt: "What technologies do I use most?" },
      { label: "Projects using TypeScript", prompt: "Which projects use TypeScript?" }
    );
  } else if (pathname === "/projects") {
    out.push(
      { label: "Most active projects", prompt: "Which projects have the most sessions?" },
      { label: "AI projects", prompt: "Which projects are in the AI Platform category?" }
    );
  } else {
    out.push(
      { label: "Summarise my portfolio", prompt: "Give me a high-level summary of my portfolio." },
      { label: "Recent work", prompt: "What did I ship most recently?" },
      { label: "Top technologies", prompt: "What are my top technologies?" }
    );
  }

  out.push(WHAT_CAN_YOU_DO);
  return out;
}
