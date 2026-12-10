import { Badge, type BadgeTone } from "@/components/ui/badge";
import { AUDIT_STATUS_LABELS, onboardingLabel, TASK_STATUS_LABELS } from "@/lib/domain/constants";
import { AGENT_STATUS_LABELS, type AgentStatus } from "@/lib/domain/agents";
import type { Enums } from "@/types/database";

const onboardingTone: Record<Enums<"onboarding_status">, BadgeTone> = {
  not_started: "neutral",
  in_progress: "blue",
  completed: "green",
  on_hold: "amber",
};

export function OnboardingBadge({ status }: { status: Enums<"onboarding_status"> }) {
  return <Badge tone={onboardingTone[status]}>{onboardingLabel(status)}</Badge>;
}

const auditTone: Record<Enums<"audit_job_status">, BadgeTone> = {
  queued: "neutral",
  running: "blue",
  completed: "green",
  failed: "red",
  cancelled: "amber",
};

export function AuditStatusBadge({ status }: { status: Enums<"audit_job_status"> }) {
  return <Badge tone={auditTone[status]}>{AUDIT_STATUS_LABELS[status]}</Badge>;
}

const taskTone: Record<Enums<"task_status">, BadgeTone> = { open: "neutral", in_progress: "blue", done: "green" };

export function TaskStatusBadge({ status }: { status: Enums<"task_status"> }) {
  return <Badge tone={taskTone[status]}>{TASK_STATUS_LABELS[status]}</Badge>;
}

const agentTone: Record<AgentStatus, BadgeTone> = { planned: "neutral", in_development: "orange", beta: "blue", live: "green" };

export function AgentStatusBadge({ status }: { status: AgentStatus }) {
  return <Badge tone={agentTone[status]}>{AGENT_STATUS_LABELS[status]}</Badge>;
}
