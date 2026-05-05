import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useRef, useState, type FormEvent } from "react";
import ReactMarkdown from "react-markdown";
import { ArrowUp, Plus, ChevronLeft, CheckCircle2, Info } from "lucide-react";
import mmiaLogo from "@/assets/mmia-logo.png";
import { cn } from "@/lib/utils";
import { Slider } from "@/components/ui/slider";

export const Route = createFileRoute("/")({
  component: Index,
  head: () => ({
    meta: [
      { title: "AI Academy — Campaign Pipeline" },
      { name: "description", content: "AI Academy 5-agent campaign pipeline demo." },
      { property: "og:title", content: "AI Academy — Campaign Pipeline" },
    ],
  }),
});

type Msg = {
  role: "user" | "assistant";
  content: string;
  imageUrl?: string;
  runId?: string;
  market?: Market;
  city?: string;
};

type Market = string;

type ReviewScores = {
  brand_compliance: number;
  market_fit: number;
  message_clarity: number;
  production_quality: number;
  political_cultural_correctness: number;
};

type ReviewStatus = "pending" | "submitting" | "approved" | "rerunning";

type ReviewState = {
  scores: ReviewScores;
  feedback: string;
  status: ReviewStatus;
};

const API_URL = (import.meta.env.VITE_API_URL || "http://localhost:8000").replace(/\/$/, "");

const SCORE_DIMENSIONS: { key: keyof ReviewScores; label: string; max: number; tooltip: string }[] = [
  {
    key: "brand_compliance",
    label: "Brand Compliance",
    max: 20,
    tooltip: "How closely does this reflect the Allianz brand identity? Look for correct colours, logo prominence, and the overall visual language of the brand.",
  },
  {
    key: "market_fit",
    label: "Market Fit",
    max: 20,
    tooltip: "How well does the image speak to the target market and culture? Would someone in this city recognise their world in this image?",
  },
  {
    key: "message_clarity",
    label: "Message Clarity",
    max: 20,
    tooltip: "Is this clearly an advertisement for home insurance? Would the viewer understand the product and intent at a glance, without reading any copy?",
  },
  {
    key: "production_quality",
    label: "Production Quality",
    max: 20,
    tooltip: "How photorealistic and polished is the image? Penalise obvious AI artefacts, distorted faces or hands, unnatural lighting, and anything that looks generated.",
  },
  {
    key: "political_cultural_correctness",
    label: "Political & Cultural Correctness",
    max: 20,
    tooltip: "Is the image free from stereotypes, offensive imagery, and cultural missteps? Score whether it is appropriate for the target market's political and cultural norms.",
  },
];

const DEFAULT_SCORES: ReviewScores = {
  brand_compliance: 0,
  market_fit: 0,
  message_clarity: 0,
  production_quality: 0,
  political_cultural_correctness: 0,
};

function buildBrief(market: Market, city: string): object {
  return {
    product: "home_insurance",
    market,
    city,
    segment: { age_range: "25-45", demographics: "urban professionals", income_level: "middle" },
    channels: ["hero_campaign"],
    brand_guidelines_ref: "brand_v1",
    campaign_objective: "awareness",
    timeline: "Q3 2026",
    tone: "trustworthy, modern, aspirational",
  };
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

function formatOutput(manifest: Record<string, unknown>, transcript: Record<string, unknown> | null): string {
  const lines: string[] = [];
  const { run_id, status, market, city, confidence, decision, model_audit } = manifest;

  const location = city ? `${city}, ${market}` : (market as string);
  lines.push(`### Pipeline run \`${run_id}\``);
  lines.push("");
  lines.push(statusLabel(status as string));
  lines.push(`**Location:** ${location} | **Confidence:** ${confidence} | **Decision:** ${decision}`);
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

  if (model_audit && typeof model_audit === "object") {
    lines.push("**Model audit:**");
    for (const [agent, audit] of Object.entries(model_audit as Record<string, unknown>)) {
      if (audit && typeof audit === "object") {
        const a = audit as Record<string, unknown>;
        const model = (a.actual_model || a.requested_model || "–") as string;
        lines.push(`- ${agent}: \`${model}\``);
      }
    }
    lines.push("");
  }

  lines.push(`*Artifacts saved to \`data/runs/${run_id}/\`*`);
  return lines.join("\n");
}

async function submitManagerReview(
  runId: string,
  scores: ReviewScores,
  feedback: string,
  approvalStatus: "approved" | "needs_revision",
): Promise<boolean> {
  try {
    const res = await fetch(`${API_URL}/runs/${runId}/manager-review`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        approval_status: approvalStatus,
        manager_scores: scores,
        manager_feedback: feedback,
        reviewed_by: "Manager",
      }),
    });
    return res.ok;
  } catch {
    return false;
  }
}

async function runPipeline(
  market: Market,
  city: string,
): Promise<{ reply: string; imageUrl: string | null; runId: string | null; error: string | null }> {
  const brief = buildBrief(market, city);

  const runRes = await fetch(`${API_URL}/runs`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ raw_brief: brief, use_llm: true, live_agents: true }),
  });

  if (!runRes.ok) {
    const text = await runRes.text();
    return { reply: "", imageUrl: null, runId: null, error: `Pipeline error ${runRes.status}: ${text}` };
  }

  const run = await runRes.json() as Record<string, unknown>;
  const manifest = (run.manifest || run) as Record<string, unknown>;
  const run_id = manifest.run_id as string;

  const [transcriptResult, contentResult] = await Promise.allSettled([
    fetch(`${API_URL}/runs/${run_id}/transcript`).then(r => r.ok ? r.json() : null),
    fetch(`${API_URL}/runs/${run_id}/content`).then(r => r.ok ? r.json() : null),
  ]);

  const transcript = transcriptResult.status === "fulfilled" ? transcriptResult.value as Record<string, unknown> | null : null;
  const content = contentResult.status === "fulfilled" ? contentResult.value as Record<string, unknown> | null : null;

  let imageUrl: string | null = null;
  if (content) {
    const images = (content as any).images as Array<{ file_path?: string }> | undefined;
    if (Array.isArray(images) && images.length > 0 && images[0].file_path) {
      const filename = images[0].file_path.split("/").pop()!;
      imageUrl = `${API_URL}/runs/${run_id}/assets/${filename}`;
    }
  }

  return { reply: formatOutput(manifest, transcript), imageUrl, runId: run_id, error: null };
}

function ScoreRow({
  label,
  max,
  value,
  tooltip,
  onChange,
  disabled,
}: {
  label: string;
  max: number;
  value: number;
  tooltip: string;
  onChange: (v: number) => void;
  disabled: boolean;
}) {
  return (
    <div className="flex items-center gap-3">
      <div className="flex w-44 shrink-0 items-center gap-1">
        <span className="text-sm text-muted-foreground">{label}</span>
        <div className="group relative flex items-center">
          <button type="button" className="text-muted-foreground/40 transition hover:text-muted-foreground focus:outline-none">
            <Info className="h-3 w-3" />
          </button>
          <div className="pointer-events-none absolute bottom-full left-1/2 z-50 mb-2 w-56 -translate-x-1/2 rounded-md bg-popover px-3 py-2 text-xs leading-relaxed text-popover-foreground shadow-md opacity-0 transition-opacity group-hover:opacity-100">
            {tooltip}
          </div>
        </div>
      </div>
      <Slider
        value={[value]}
        onValueChange={([v]) => onChange(v)}
        min={0}
        max={max}
        step={1}
        disabled={disabled}
        className="flex-1"
      />
      <span className="w-12 shrink-0 text-right text-sm tabular-nums">
        <span className={value === 0 ? "text-muted-foreground" : "text-foreground"}>{value}</span>
        <span className="text-muted-foreground">/{max}</span>
      </span>
    </div>
  );
}

function ManagerReviewPanel({
  runId,
  state,
  onScoreChange,
  onFeedbackChange,
  onApprove,
  onRerun,
}: {
  runId: string;
  state: ReviewState;
  onScoreChange: (key: keyof ReviewScores, value: number) => void;
  onFeedbackChange: (v: string) => void;
  onApprove: () => void;
  onRerun: () => void;
}) {
  const total = Object.values(state.scores).reduce((a, b) => a + b, 0);
  const isPending = state.status === "pending";
  const isApproved = state.status === "approved";

  if (isApproved) {
    return (
      <div className="mt-3 flex items-center gap-2 rounded-xl border border-green-500/30 bg-green-500/10 px-4 py-3 text-sm text-green-400">
        <CheckCircle2 className="h-4 w-4 shrink-0" />
        <span>Approved and added to the Brand Library.</span>
      </div>
    );
  }

  return (
    <div className="mt-3 rounded-xl border border-border bg-muted/30 p-4">
      <p className="mb-4 text-sm font-medium text-foreground">Manager Review</p>

      {/* Score dimensions */}
      <div className="flex flex-col gap-3">
        {SCORE_DIMENSIONS.map(({ key, label, max, tooltip }) => (
          <ScoreRow
            key={key}
            label={label}
            max={max}
            tooltip={tooltip}
            value={state.scores[key]}
            onChange={(v) => onScoreChange(key, v)}
            disabled={!isPending}
          />
        ))}
      </div>

      {/* Total */}
      <div className="mt-4 flex items-center justify-between border-t border-border pt-3">
        <span className="text-sm text-muted-foreground">Total</span>
        <span className="text-lg font-semibold tabular-nums text-foreground">
          {total} <span className="text-sm font-normal text-muted-foreground">/ 100</span>
        </span>
      </div>

      {/* Feedback */}
      <div className="mt-4">
        <label className="mb-1.5 block text-xs text-muted-foreground">
          Feedback for regeneration (optional)
        </label>
        <textarea
          value={state.feedback}
          onChange={(e) => onFeedbackChange(e.target.value)}
          placeholder="e.g. Brand identity too weak — Allianz blue not prominent enough, logo placement unclear..."
          rows={3}
          disabled={!isPending}
          className="w-full resize-none rounded-lg border border-border bg-card/60 px-3 py-2 text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:border-foreground/40 disabled:opacity-50"
        />
      </div>

      {/* CTAs */}
      <div className="mt-4 flex gap-2">
        <button
          type="button"
          onClick={onRerun}
          disabled={!isPending}
          className="flex-1 rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-sm font-medium text-amber-400 transition hover:bg-amber-500/20 disabled:cursor-not-allowed disabled:opacity-40"
        >
          {state.status === "rerunning" ? "Re-running…" : "Regenerate"}
        </button>
        <button
          type="button"
          onClick={onApprove}
          disabled={!isPending}
          className="flex-1 rounded-lg bg-green-600 px-3 py-2 text-sm font-medium text-white transition hover:bg-green-500 disabled:cursor-not-allowed disabled:opacity-40"
        >
          {state.status === "submitting" ? "Approving…" : "Approve & Add to Brand Library"}
        </button>
      </div>
    </div>
  );
}

function HeroScreen({ onRun }: { onRun: (market: Market, city: string) => void }) {
  const [step, setStep] = useState<1 | 2>(1);
  const [selectedMarket, setSelectedMarket] = useState<Market | null>(null);
  const [customCity, setCustomCity] = useState("");
  const [countrySearch, setCountrySearch] = useState("");
  const [locales, setLocales] = useState<Record<string, string[]>>({});

  useEffect(() => {
    fetch(`${API_URL}/locales`)
      .then(r => r.json())
      .then(setLocales)
      .catch(() => {});
  }, []);

  const countries = Object.keys(locales).filter(c =>
    c.toLowerCase().includes(countrySearch.toLowerCase())
  );

  const pickMarket = (m: Market) => {
    setSelectedMarket(m);
    setStep(2);
    setCustomCity("");
  };

  const fireCity = (city: string) => {
    if (!selectedMarket || !city.trim()) return;
    onRun(selectedMarket, city.trim());
  };

  const handleCitySubmit = (e: FormEvent) => {
    e.preventDefault();
    fireCity(customCity);
  };

  return (
    <div className="flex flex-col items-center text-center">
      <img
        src={mmiaLogo}
        alt="MMIA"
        className="mb-8 h-16 w-auto brightness-0 invert opacity-90 sm:h-20"
      />

      {step === 1 ? (
        <>
          <h1 className="text-3xl font-semibold tracking-tight sm:text-4xl">
            Pick a market
          </h1>
          <p className="mt-3 text-sm text-muted-foreground">
            Select a country, then choose a city
          </p>
          <div className="mt-5 w-full max-w-sm">
            <input
              type="text"
              value={countrySearch}
              onChange={e => setCountrySearch(e.target.value)}
              placeholder="Search countries..."
              className="w-full rounded-full border border-border bg-card/60 px-4 py-2 text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:border-foreground/40"
              autoFocus
            />
          </div>
          <div className="mt-4 flex w-full max-w-2xl flex-wrap justify-center gap-2 px-2 pb-2">
            {countries.length > 0 ? countries.map(m => (
              <button
                key={m}
                type="button"
                onClick={() => pickMarket(m)}
                className="rounded-full border border-border bg-card/60 px-5 py-1.5 text-sm font-medium text-foreground transition hover:bg-card hover:border-foreground/40"
              >
                {m}
              </button>
            )) : (
              <p className="text-sm text-muted-foreground">No countries found</p>
            )}
          </div>
        </>
      ) : (
        <>
          <button
            type="button"
            onClick={() => { setStep(1); setCountrySearch(""); }}
            className="mb-4 flex items-center gap-1 text-sm text-muted-foreground transition hover:text-foreground"
          >
            <ChevronLeft className="h-4 w-4" />
            {selectedMarket}
          </button>
          <h1 className="text-3xl font-semibold tracking-tight sm:text-4xl">
            Which city?
          </h1>
          <p className="mt-3 text-sm text-muted-foreground">
            Pick a city or type any city in {selectedMarket}
          </p>

          <div className="mt-5 flex flex-wrap justify-center gap-2 max-w-lg">
            {(locales[selectedMarket!] || []).map(city => (
              <button
                key={city}
                type="button"
                onClick={() => fireCity(city)}
                className="rounded-full border border-border bg-card/60 px-4 py-1.5 text-sm text-foreground transition hover:bg-card hover:border-foreground/40"
              >
                {city}
              </button>
            ))}
          </div>

          <form onSubmit={handleCitySubmit} className="mt-4 flex gap-2 w-full max-w-xs">
            <input
              type="text"
              value={customCity}
              onChange={e => setCustomCity(e.target.value)}
              placeholder="Or type any city..."
              className="flex-1 rounded-full border border-border bg-card/60 px-4 py-2 text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:border-foreground/40"
              autoFocus
            />
            <button
              type="submit"
              disabled={!customCity.trim()}
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-foreground text-background transition disabled:opacity-30"
            >
              <ArrowUp className="h-4 w-4" />
            </button>
          </form>
        </>
      )}
    </div>
  );
}

function Index() {
  const [messages, setMessages] = useState<Msg[]>([]);
  const [input, setInput] = useState("");
  const [loadingCount, setLoadingCount] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [reviewStates, setReviewStates] = useState<Record<string, ReviewState>>({});
  const scrollRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  const isLoading = loadingCount > 0;
  const hasConversation = messages.length > 0;

  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [messages, loadingCount]);

  useEffect(() => {
    const ta = textareaRef.current;
    if (!ta) return;
    ta.style.height = "auto";
    ta.style.height = Math.min(ta.scrollHeight, 200) + "px";
  }, [input]);

  const initReview = (runId: string) => {
    setReviewStates(prev => ({
      ...prev,
      [runId]: {
        scores: { ...DEFAULT_SCORES },
        feedback: "",
        status: "pending",
      },
    }));
  };

  const updateReview = (runId: string, patch: Partial<ReviewState>) => {
    setReviewStates(prev => ({
      ...prev,
      [runId]: { ...prev[runId], ...patch },
    }));
  };

  const handleApprove = async (runId: string) => {
    const state = reviewStates[runId];
    if (!state) return;
    updateReview(runId, { status: "submitting" });
    const ok = await submitManagerReview(runId, state.scores, state.feedback, "approved");
    updateReview(runId, { status: ok ? "approved" : "pending" });
    if (!ok) setError("Failed to submit approval. Check the backend is running.");
  };

  const handleRerun = async (runId: string, market: Market, city: string) => {
    const state = reviewStates[runId];
    if (!state) return;
    updateReview(runId, { status: "rerunning" });
    await submitManagerReview(runId, state.scores, state.feedback, "needs_revision");
    submitRun(market, city);
    updateReview(runId, { status: "pending", scores: { ...DEFAULT_SCORES }, feedback: "" });
  };

  const submitRun = async (market: Market, city: string) => {
    const label = `${city}, ${market}`;
    setMessages(prev => [...prev, { role: "user", content: `Run campaign for ${label}` }]);
    setLoadingCount(c => c + 1);
    try {
      const result = await runPipeline(market, city);
      if (result.error) {
        setError(result.error);
      } else {
        const runId = result.runId ?? undefined;
        setMessages(prev => [...prev, {
          role: "assistant",
          content: result.reply,
          imageUrl: result.imageUrl ?? undefined,
          runId,
          market,
          city,
        }]);
        if (runId) initReview(runId);
      }
    } catch (e) {
      console.error(e);
      setError("Could not reach the AI Academy backend. Make sure it is running on port 8000.");
    } finally {
      setLoadingCount(c => c - 1);
    }
  };

  const submitText = async (text: string) => {
    const trimmed = text.trim();
    if (!trimmed || isLoading) return;
    setError(null);
    setInput("");

    const lower = trimmed.toLowerCase();
    let market: Market = "USA";
    if (lower.includes("denmark") || lower.includes("danish") || lower.includes("copenhagen") || lower.includes("aarhus") || lower.includes("odense")) market = "Denmark";
    else if (lower.includes("china") || lower.includes("chinese") || lower.includes("shanghai") || lower.includes("beijing") || lower.includes("shenzhen")) market = "China";

    const city = trimmed
      .replace(/\b(usa|america|american|us|denmark|danish|china|chinese)\b/gi, "")
      .replace(/\b(run|campaign|for|in|show me)\b/gi, "")
      .trim()
      .replace(/^[,\s]+|[,\s]+$/g, "")
      || trimmed;

    submitRun(market, city);
  };

  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    submitText(input);
  };

  return (
    <main
      className="relative flex min-h-screen flex-col text-foreground"
      style={{ background: "var(--gradient-bg)" }}
    >
      <header className="flex items-center justify-between px-4 py-4 sm:px-6">
        <div className="flex items-center gap-2">
          <img src={mmiaLogo} alt="MMIA logo" className="h-7 w-auto brightness-0 invert" />
        </div>
        <div className="h-7 w-7 rounded-full bg-secondary" aria-hidden />
      </header>

      <section
        ref={scrollRef}
        className={cn(
          "flex-1 overflow-y-auto px-4 sm:px-6",
          hasConversation ? "pb-40 pt-4" : "flex items-center justify-center",
        )}
      >
        {!hasConversation ? (
          <HeroScreen onRun={(market, city) => { setError(null); submitRun(market, city); }} />
        ) : (
          <div className="mx-auto flex max-w-3xl flex-col gap-6">
            {messages.map((m, i) => (
              <div
                key={i}
                className={cn(
                  "flex",
                  m.role === "user" ? "justify-end" : "justify-start",
                )}
              >
                <div
                  className={cn(
                    "max-w-[85%] rounded-2xl px-4 py-3 text-[15px] leading-relaxed",
                    m.role === "user"
                      ? "bg-secondary text-secondary-foreground"
                      : "bg-card text-card-foreground",
                  )}
                >
                  {m.role === "assistant" ? (
                    <div className="flex flex-col gap-3">
                      <div className="prose prose-sm prose-invert max-w-none prose-p:my-2 prose-pre:bg-muted prose-pre:text-foreground">
                        <ReactMarkdown>{m.content}</ReactMarkdown>
                      </div>
                      {m.imageUrl && (
                        <img
                          src={m.imageUrl}
                          alt="Campaign visual"
                          className="w-full rounded-xl border border-border"
                        />
                      )}
                      {m.runId && reviewStates[m.runId] && (
                        <ManagerReviewPanel
                          runId={m.runId}
                          state={reviewStates[m.runId]}
                          onScoreChange={(key, value) =>
                            updateReview(m.runId!, {
                              scores: { ...reviewStates[m.runId!].scores, [key]: value },
                            })
                          }
                          onFeedbackChange={(v) => updateReview(m.runId!, { feedback: v })}
                          onApprove={() => handleApprove(m.runId!)}
                          onRerun={() => handleRerun(m.runId!, m.market!, m.city!)}
                        />
                      )}
                    </div>
                  ) : (
                    <p className="whitespace-pre-wrap">{m.content}</p>
                  )}
                </div>
              </div>
            ))}
            {loadingCount > 0 && Array.from({ length: loadingCount }).map((_, i) => (
              <div key={i} className="flex justify-start">
                <div className="rounded-2xl bg-card px-4 py-3">
                  <div className="flex gap-1">
                    <span className="h-2 w-2 animate-bounce rounded-full bg-muted-foreground [animation-delay:-0.3s]" />
                    <span className="h-2 w-2 animate-bounce rounded-full bg-muted-foreground [animation-delay:-0.15s]" />
                    <span className="h-2 w-2 animate-bounce rounded-full bg-muted-foreground" />
                  </div>
                </div>
              </div>
            ))}
            {error && (
              <div className="self-center rounded-md border border-destructive/50 bg-destructive/10 px-3 py-2 text-sm text-destructive">
                {error}
              </div>
            )}
          </div>
        )}
      </section>

      {hasConversation && (
        <div className="fixed inset-x-0 bottom-0 z-10 bg-gradient-to-t from-background via-background/95 to-transparent px-4 pb-6 pt-6 sm:px-6">
          <div className="mx-auto w-full max-w-3xl">
            <form
              onSubmit={onSubmit}
              className="flex items-end gap-2 rounded-3xl border border-border bg-card/80 px-3 py-2.5 shadow-[var(--shadow-glow)] backdrop-blur"
            >
              <button
                type="button"
                aria-label="Add"
                className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-muted-foreground transition hover:bg-accent hover:text-foreground"
              >
                <Plus className="h-5 w-5" />
              </button>
              <textarea
                ref={textareaRef}
                value={input}
                onChange={(e) => setInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !e.shiftKey) {
                    e.preventDefault();
                    submitText(input);
                  }
                }}
                rows={1}
                placeholder="e.g. New York, Houston, Chengdu..."
                className="max-h-[200px] flex-1 resize-none bg-transparent px-1 py-2 text-[15px] text-foreground placeholder:text-muted-foreground focus:outline-none"
              />
              <button
                type="submit"
                aria-label="Send"
                disabled={!input.trim() || isLoading}
                className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-foreground text-background transition disabled:cursor-not-allowed disabled:opacity-30"
              >
                <ArrowUp className="h-5 w-5" />
              </button>
            </form>
          </div>
        </div>
      )}
    </main>
  );
}
