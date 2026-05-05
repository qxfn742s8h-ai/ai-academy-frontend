import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

const messageSchema = z.object({
  role: z.enum(["user", "assistant"]),
  content: z.string().min(1).max(8000),
});

const inputSchema = z.object({
  messages: z.array(messageSchema).min(1).max(50),
});

type Market = "Denmark" | "USA" | "China";

const MOCK_BRIEFS: Record<Market, object> = {
  Denmark: {
    product: "home_insurance",
    market: "Denmark",
    segment: { age_range: "25-35", demographics: "young families", income_level: "middle" },
    channels: ["hero_campaign"],
    brand_guidelines_ref: "brand_v1",
    campaign_objective: "awareness",
    timeline: "Q3 2026",
    tone: "warm, trustworthy, modern",
  },
  USA: {
    product: "home_insurance",
    market: "USA",
    segment: { age_range: "30-45", demographics: "suburban homeowners", income_level: "middle" },
    channels: ["hero_campaign"],
    brand_guidelines_ref: "brand_v1",
    campaign_objective: "awareness",
    timeline: "Q3 2026",
    tone: "confident, protective, aspirational",
  },
  China: {
    product: "home_insurance",
    market: "China",
    segment: { age_range: "28-40", demographics: "urban professionals", income_level: "middle" },
    channels: ["hero_campaign"],
    brand_guidelines_ref: "brand_v1",
    campaign_objective: "awareness",
    timeline: "Q3 2026",
    tone: "trustworthy, modern, family-oriented",
  },
};

function detectMarket(messages: Array<{ role: string; content: string }>): Market {
  const text = messages.map((m) => m.content).join(" ").toLowerCase();
  if (text.includes("china") || text.includes("chinese")) return "China";
  if (text.includes("usa") || text.includes("america") || text.includes("american")) return "USA";
  return "Denmark";
}

function statusLabel(status: string): string {
  const labels: Record<string, string> = {
    completed: "✅ Completed",
    completed_reduced: "⚠️ Completed (reduced confidence)",
    halted_brief: "🛑 Halted at Brief Parser",
    halted_research: "🛑 Halted at Market Research",
    halted_synthesis: "🛑 Halted at Synthesis",
  };
  return labels[status] || status;
}

function formatOutput(
  manifest: Record<string, unknown>,
  transcript: Record<string, unknown> | null,
): string {
  const lines: string[] = [];
  const {
    run_id,
    status,
    market,
    confidence,
    decision,
    qa_overall,
    campaign_readiness_score,
    hard_gate_status,
    requires_human_review,
    model_audit,
  } = manifest;

  lines.push(`### Pipeline run \`${run_id}\``);
  lines.push("");
  lines.push(statusLabel(status as string));
  lines.push(
    `**Market:** ${market} | **Confidence:** ${confidence} | **Decision:** ${decision}`,
  );
  lines.push("");

  const turns = (transcript as any)?.turns;
  if (Array.isArray(turns) && turns.length > 0) {
    lines.push("**Agent dialogue:**");
    lines.push("");
    for (const turn of turns) {
      const speaker: string = turn.agent || turn.role || "agent";
      const content: string = turn.content || turn.text || "";
      if (content) {
        lines.push(`> **${speaker}:** ${content}`);
        lines.push(">");
      }
    }
    lines.push("");
  }

  lines.push("**QA results:**");
  lines.push(`- Overall: ${qa_overall}`);
  if (campaign_readiness_score != null) {
    lines.push(`- Campaign readiness score: ${campaign_readiness_score}/100`);
  }
  lines.push(`- Hard gate: ${hard_gate_status}`);
  lines.push(`- Requires human review: ${requires_human_review ? "Yes" : "No"}`);

  if (model_audit && typeof model_audit === "object") {
    lines.push("");
    lines.push("**Model audit:**");
    for (const [agent, audit] of Object.entries(model_audit as Record<string, unknown>)) {
      if (audit && typeof audit === "object") {
        const a = audit as Record<string, unknown>;
        const model = (a.actual_model || a.requested_model || "–") as string;
        lines.push(`- ${agent}: \`${model}\``);
      }
    }
  }

  lines.push("");
  lines.push(`*Full artifacts saved to \`data/runs/${run_id}/\`*`);

  return lines.join("\n");
}

export const sendChat = createServerFn({ method: "POST" })
  .inputValidator((input: unknown) => inputSchema.parse(input))
  .handler(async ({ data }) => {
    const apiUrl = (process.env.AI_ACADEMY_API_URL || "http://localhost:8000").replace(/\/$/, "");
    const market = detectMarket(data.messages);
    const brief = MOCK_BRIEFS[market];

    try {
      const runRes = await fetch(`${apiUrl}/runs`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ raw_brief: brief, use_llm: false, live_agents: false }),
      });

      if (!runRes.ok) {
        const text = await runRes.text();
        console.error("Pipeline error:", runRes.status, text);
        return {
          reply: "",
          error: `Pipeline returned ${runRes.status}. Is the backend running on port 8000?`,
        };
      }

      const run = (await runRes.json()) as Record<string, unknown>;
      const manifest = (run.manifest || run) as Record<string, unknown>;
      const run_id = manifest.run_id as string;

      let transcript: Record<string, unknown> | null = null;
      try {
        const txRes = await fetch(`${apiUrl}/runs/${run_id}/transcript`);
        if (txRes.ok) transcript = (await txRes.json()) as Record<string, unknown>;
      } catch {
        // transcript is optional
      }

      const reply = formatOutput(manifest, transcript);
      return { reply, error: null as string | null };
    } catch (err) {
      console.error("sendChat failed:", err);
      return {
        reply: "",
        error:
          "Could not reach the AI Academy backend. Make sure it is running on port 8000.",
      };
    }
  });
