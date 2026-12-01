import { Hono, type Context } from "hono";
import { eq, inArray } from "drizzle-orm";
import type {
  ApprovedMappingRevision,
  CreateIntakeSuggestionRequest,
  DeliveryTarget,
  IntakeAttemptRecord,
  MappingSuggestion,
  RejectIntakeSuggestionRequest,
} from "@repo/types";
import { approvedMappingRevisions, intakeAttempts, queues } from "../db/schema";
import { createDb, type Env } from "../db/client";
import { authenticate, type AuthVariables } from "../middleware/auth";
import { rateLimiter } from "../middleware/rateLimiter";
import { DEFAULT_MAPPING_PROMPT_VERSION, suggestMappings } from "../intake/aiMappingAdapter";
import { validateIntakeRequest, defaultHashPayload } from "../intake/validateIntakeRequest";
import {
  createFastPathNormalizedEnvelope,
  createNormalizedEnvelope,
  normalizeWithMapping,
} from "../intake/normalize";
import { buildIntakeLifecycleEvent, recordIntakeLifecycle } from "../telemetry";
import { requireOwnedQueue, requireOwnedTopic } from "./ownership";
import { getFixtureReference } from "../intake/contracts";
import { getDemoFixtureById, listDemoFixtures } from "../intake/demoFixtures";
import { shapeFingerprint } from "../intake/shapeFingerprint";
import type { IntakeValidationSuccess } from "../intake/validateIntakeRequest";
import {
  createAndDispatchQueueMessage,
  createAndDispatchTopicMessages,
  deriveIngestIdempotencyKey,
} from "../messages/lifecycle";
import { fetchPayloadMapperPrompt } from "../langfuse/prompts";
import { dispatchIntakeTracing } from "../langfuse/intakeTracing";

type AppContext = Context<{
  Bindings: Env;
  Variables: AuthVariables;
}>;

type AttemptRow = typeof intakeAttempts.$inferSelect;
type MappingVersionRow = typeof approvedMappingRevisions.$inferSelect;

export const intakeRoutes = new Hono<{
  Bindings: Env;
  Variables: AuthVariables;
}>();

intakeRoutes.use("*", authenticate);
intakeRoutes.use("*", rateLimiter);

type AttemptBase = Omit<IntakeAttemptRecord, "status" | "mappingVersionId" | "approvedAt">;

function buildAttemptBase(row: AttemptRow): AttemptBase {
  return {
    intakeAttemptId: row.id,
    mappingTraceId: row.mappingTraceId,
    contractId: row.contractId,
    contractVersion: row.contractVersion,
    sourceSystem: row.sourceSystem,
    sourceKind: row.sourceKind as IntakeAttemptRecord["sourceKind"],
    sourceFixtureId: row.sourceFixtureId ?? undefined,
    sourceHash: row.sourceHash,
    reviewPayloadExpiresAt: row.reviewPayloadExpiresAt?.toISOString(),
    deliveryTarget: row.deliveryTarget,
    ingestStatus: row.ingestStatus as IntakeAttemptRecord["ingestStatus"],
    driftCategory: row.driftCategory as IntakeAttemptRecord["driftCategory"],
    modelName: row.modelName,
    promptVersion: row.promptVersion,
    overallConfidence: row.overallConfidence,
    redactedSummary: row.redactedSummary,
    validationErrors: row.validationErrors,
    suggestionBatch: row.suggestionBatch ?? undefined,
    rejectionReason: row.rejectionReason ?? undefined,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

function buildApprovedRecord(
  base: AttemptBase,
  row: AttemptRow,
  status: "approved" | "ingested" | "ingest_failed",
): IntakeAttemptRecord {
  if (!row.mappingVersionId || !row.approvedAt) {
    throw new Error(
      "toAttemptRecord: approved-family row is missing mappingVersionId or approvedAt",
    );
  }
  return {
    ...base,
    status,
    mappingVersionId: row.mappingVersionId,
    approvedAt: row.approvedAt.toISOString(),
  };
}

export function toAttemptRecord(row: AttemptRow): IntakeAttemptRecord {
  const base = buildAttemptBase(row);
  const status = row.status as IntakeAttemptRecord["status"];
  switch (status) {
    case "approved":
    case "ingested":
    case "ingest_failed":
      return buildApprovedRecord(base, row, status);
    case "pending_review":
    case "abstained":
    case "invalid_output":
    case "runtime_failure":
    case "rejected":
      return { ...base, status };
    default: {
      const exhaustive: never = status;
      throw new Error(`toAttemptRecord: unknown status ${String(exhaustive)}`);
    }
  }
}

function toMappingRevision(row: MappingVersionRow): ApprovedMappingRevision {
  return {
    mappingVersionId: row.id,
    intakeAttemptId: row.intakeAttemptId,
    mappingTraceId: row.mappingTraceId,
    contractId: row.contractId,
    contractVersion: row.contractVersion,
    targetRecordType: row.targetRecordType,
    approvedSuggestionIds: row.approvedSuggestionIds,
    sourceHash: row.sourceHash,
    sourceKind: row.sourceKind as ApprovedMappingRevision["sourceKind"],
    sourceFixtureId: row.sourceFixtureId ?? undefined,
    deliveryTarget: row.deliveryTarget,
    shapeFingerprint: row.shapeFingerprint ?? undefined,
    healedAt: row.healedAt?.toISOString() ?? undefined,
    rolledBackFrom: row.rolledBackFrom ?? undefined,
    createdAt: row.createdAt.toISOString(),
  };
}

async function approveMapping(
  db: ReturnType<typeof createDb>,
  attemptRow: AttemptRow,
  approvedSuggestionIds: string[],
  opts?: {
    healedAt?: Date;
    shapeFingerprint?: string;
    rolledBackFrom?: string;
  },
): Promise<{
  attempt: IntakeAttemptRecord;
  mappingVersion: ApprovedMappingRevision;
  normalizedRecord: unknown;
}> {
  const payload = getAttemptPayload(attemptRow);
  if (!payload) {
    throw new Error("Review payload has expired. Re-run the suggestion.");
  }

  const approvedSuggestions = selectApprovedSuggestions(
    attemptRow.suggestionBatch!.suggestions,
    approvedSuggestionIds,
  );

  if (approvedSuggestions.length === 0) {
    throw new Error("At least one approved suggestion is required.");
  }

  const mappingVersionId = crypto.randomUUID();
  const now = new Date();
  const record = normalizeWithMapping({
    payload,
    suggestions: approvedSuggestions,
  });

  const persisted = await db.transaction(async (tx) => {
    const [revision] = await tx
      .insert(approvedMappingRevisions)
      .values({
        id: mappingVersionId,
        ownerId: attemptRow.ownerId,
        intakeAttemptId: attemptRow.id,
        mappingTraceId: attemptRow.mappingTraceId,
        contractId: attemptRow.contractId,
        contractVersion: attemptRow.contractVersion,
        targetRecordType: attemptRow.contractId.replace(/-v\d+$/, "").replace(/-/g, "_"),
        approvedSuggestionIds: approvedSuggestions.map((suggestion) => suggestion.id),
        sourceHash: attemptRow.sourceHash,
        sourceKind: attemptRow.sourceKind,
        sourceFixtureId: attemptRow.sourceFixtureId,
        deliveryTarget: attemptRow.deliveryTarget,
        healedAt: opts?.healedAt ?? null,
        shapeFingerprint: opts?.shapeFingerprint ?? null,
        rolledBackFrom: opts?.rolledBackFrom ?? null,
        createdAt: now,
      })
      .returning();

    const [attempt] = await tx
      .update(intakeAttempts)
      .set({
        status: "approved",
        ingestStatus: "pending",
        mappingVersionId,
        approvedAt: now,
        updatedAt: now,
      })
      .where(eq(intakeAttempts.id, attemptRow.id))
      .returning();

    if (!revision || !attempt) {
      throw new Error("Approval persistence returned no rows; rolling back.");
    }
    return { revision, attempt };
  });

  const approvedAttempt = toAttemptRecord(persisted.attempt);
  const mappingVersion = toMappingRevision(persisted.revision);
  const normalizedRecord = createNormalizedEnvelope({
    attempt: approvedAttempt,
    mappingVersion,
    record,
  });

  return { attempt: approvedAttempt, mappingVersion, normalizedRecord };
}

function getApprovedMappingVersionOrThrow(
  mappingVersionRow: MappingVersionRow | undefined,
): MappingVersionRow {
  if (!mappingVersionRow) {
    throw new Error("Approved mapping revision is missing for this intake attempt.");
  }
  return mappingVersionRow;
}

function rebuildNormalizedRecord(
  attemptRow: AttemptRow,
  mappingVersionRow: MappingVersionRow,
): {
  attempt: IntakeAttemptRecord;
  mappingVersion: ApprovedMappingRevision;
  normalizedRecord: ReturnType<typeof createNormalizedEnvelope>;
} {
  const payload = getAttemptPayload(attemptRow);
  if (!payload) {
    throw new Error("Review payload has expired. Re-run the suggestion.");
  }
  if (!attemptRow.suggestionBatch) {
    throw new Error("Attempt does not contain reviewable suggestions.");
  }

  const approvedSuggestions = selectApprovedSuggestions(
    attemptRow.suggestionBatch.suggestions,
    mappingVersionRow.approvedSuggestionIds,
  );
  if (approvedSuggestions.length === 0) {
    throw new Error("Approved mapping revision no longer matches the stored suggestion batch.");
  }

  const normalized = normalizeWithMapping({
    payload,
    suggestions: approvedSuggestions,
  });
  const attempt = toAttemptRecord(attemptRow);
  const mappingVersion = toMappingRevision(mappingVersionRow);
  const normalizedRecord = createNormalizedEnvelope({
    attempt,
    mappingVersion,
    record: normalized,
  });

  return { attempt, mappingVersion, normalizedRecord };
}

function deriveMappingStatus(
  kind: string,
): "pending_review" | "abstained" | "invalid_output" | "runtime_failure" {
  if (kind === "success") return "pending_review";
  if (kind === "abstain") return "abstained";
  if (kind === "invalid_output") return "invalid_output";
  return "runtime_failure";
}

async function handleNewApprove(
  c: AppContext,
  db: ReturnType<typeof createDb>,
  attemptRow: AttemptRow,
  body: { approvedSuggestionIds?: string[] },
): Promise<Response> {
  if (!attemptRow.suggestionBatch) {
    return c.json(
      { status: "error", message: "Attempt does not contain reviewable suggestions." },
      409,
    );
  }

  if (!getAttemptPayload(attemptRow)) {
    return c.json(
      { status: "error", message: "Review payload has expired. Re-run the suggestion." },
      410,
    );
  }

  if (
    selectApprovedSuggestions(attemptRow.suggestionBatch.suggestions, body.approvedSuggestionIds)
      .length === 0
  ) {
    return c.json(
      { status: "error", message: "At least one approved suggestion is required." },
      400,
    );
  }

  const {
    attempt: approvedAttempt,
    mappingVersion,
    normalizedRecord,
  } = await approveMapping(db, attemptRow, body.approvedSuggestionIds ?? []);

  try {
    await publishToTarget(
      c,
      db,
      normalizedRecord as unknown as Record<string, unknown>,
      approvedAttempt.deliveryTarget,
      deriveIngestIdempotencyKey(approvedAttempt.mappingTraceId, mappingVersion.mappingVersionId),
    );
  } catch (error) {
    return handlePublishFailure(c, db, attemptRow.id, error, mappingVersion, normalizedRecord);
  }

  const ingestedAttempt = await markAttemptIngested(c, db, attemptRow.id);
  if (ingestedAttempt instanceof Response) return ingestedAttempt;

  return c.json({
    status: "success",
    data: {
      attempt: ingestedAttempt,
      mappingVersion,
      normalizedRecord,
    },
  });
}

async function publishAndIngestForApprove(
  c: AppContext,
  db: ReturnType<typeof createDb>,
  attemptRow: AttemptRow,
  mappingVersionSource: ReturnType<typeof getApprovedMappingVersionOrThrow>,
): Promise<Response> {
  const existingAttempt = toAttemptRecord(attemptRow);
  const { mappingVersion, normalizedRecord } = rebuildNormalizedRecord(
    attemptRow,
    mappingVersionSource,
  );
  try {
    await publishToTarget(
      c,
      db,
      normalizedRecord as unknown as Record<string, unknown>,
      existingAttempt.deliveryTarget,
      deriveIngestIdempotencyKey(existingAttempt.mappingTraceId, existingAttempt.mappingVersionId!),
    );
  } catch (error) {
    return handlePublishFailure(c, db, attemptRow.id, error, mappingVersion, normalizedRecord);
  }

  const ingestedAttempt = await markAttemptIngested(c, db, attemptRow.id);
  if (ingestedAttempt instanceof Response) return ingestedAttempt;

  return c.json({
    status: "success",
    data: {
      attempt: ingestedAttempt,
      mappingVersion,
      normalizedRecord,
    },
  });
}

const REAPPROVAL_ELIGIBLE: ReadonlySet<string> = new Set(["approved", "ingested", "ingest_failed"]);

const NEEDS_PUBLISH: ReadonlySet<string> = new Set(["approved", "ingest_failed"]);

async function handleIdempotentApprove(
  c: AppContext,
  db: ReturnType<typeof createDb>,
  attemptRow: AttemptRow,
  body: { approvedSuggestionIds?: string[] },
): Promise<Response> {
  const existingAttempt = toAttemptRecord(attemptRow);
  if (!REAPPROVAL_ELIGIBLE.has(existingAttempt.status)) {
    throw new Error("approve handler: status narrowed to approved-family but record did not");
  }
  const [mappingVersionRow] = await db
    .select()
    .from(approvedMappingRevisions)
    .where(eq(approvedMappingRevisions.id, existingAttempt.mappingVersionId!))
    .limit(1);
  const mappingVersionSource = getApprovedMappingVersionOrThrow(mappingVersionRow);

  if (body.approvedSuggestionIds !== undefined) {
    const requested = [...body.approvedSuggestionIds].sort();
    const existing = [...mappingVersionSource.approvedSuggestionIds].sort();
    const differs =
      requested.length !== existing.length || requested.some((id, index) => id !== existing[index]);
    if (differs) {
      return c.json(
        {
          status: "error",
          message: `Attempt ${attemptRow.id} has already been approved with a different suggestion set.`,
        },
        409,
      );
    }
  }

  if (NEEDS_PUBLISH.has(existingAttempt.status)) {
    return publishAndIngestForApprove(c, db, attemptRow, mappingVersionSource);
  }

  return c.json({
    status: "success",
    data: {
      attempt: existingAttempt,
      mappingVersion: toMappingRevision(mappingVersionSource),
    },
  });
}

async function handlePublishFailure(
  c: AppContext,
  db: ReturnType<typeof createDb>,
  attemptId: string,
  error: unknown,
  mappingVersion: ApprovedMappingRevision,
  normalizedRecord: unknown,
): Promise<Response> {
  const [failedAttemptRow] = await db
    .update(intakeAttempts)
    .set({
      status: "ingest_failed",
      ingestStatus: "failed",
      ingestError: error instanceof Error ? error.message : "Publish failed",
      updatedAt: new Date(),
    })
    .where(eq(intakeAttempts.id, attemptId))
    .returning();

  if (!failedAttemptRow) {
    return c.json({ status: "error", message: "Failed to record ingest failure" }, 500);
  }

  const failedAttempt = toAttemptRecord(failedAttemptRow);
  recordIntakeLifecycle(
    c.env,
    buildIntakeLifecycleEvent(failedAttempt, "suggestion.ingest_failed"),
  );

  return c.json(
    {
      status: "error",
      message: error instanceof Error ? error.message : "Publish failed",
      data: { attempt: failedAttempt, mappingVersion, normalizedRecord },
    },
    502,
  );
}

async function markAttemptIngested(
  c: AppContext,
  db: ReturnType<typeof createDb>,
  attemptId: string,
): Promise<Response | IntakeAttemptRecord> {
  const [ingestedAttemptRow] = await db
    .update(intakeAttempts)
    .set({
      status: "ingested",
      ingestStatus: "ingested",
      ingestError: null,
      updatedAt: new Date(),
    })
    .where(eq(intakeAttempts.id, attemptId))
    .returning();

  if (!ingestedAttemptRow) {
    return c.json({ status: "error", message: "Failed to record ingest success" }, 500);
  }

  const ingestedAttempt = toAttemptRecord(ingestedAttemptRow);
  recordIntakeLifecycle(c.env, buildIntakeLifecycleEvent(ingestedAttempt, "suggestion.ingested"));
  return ingestedAttempt;
}

async function loadAttemptForOwner(
  c: AppContext,
  attemptId: string,
  db: ReturnType<typeof createDb> = createDb(c.env),
): Promise<AttemptRow | Response> {
  const ownerId = c.get("user").userId;

  const [row] = await db
    .select()
    .from(intakeAttempts)
    .where(eq(intakeAttempts.id, attemptId))
    .limit(1);

  if (!row || row.ownerId !== ownerId) {
    return c.json({ status: "error", message: "Attempt not found" }, 404);
  }

  return row;
}

class TargetAccessError extends Error {
  constructor(
    message: string,
    readonly response: Response,
  ) {
    super(message);
  }
}

async function publishQueueTarget(
  c: AppContext,
  db: ReturnType<typeof createDb>,
  queueId: string,
  envelope: Record<string, unknown>,
  idempotencyKey: string | null,
): Promise<void> {
  const queue = await requireOwnedQueue(
    c,
    queueId,
    {
      unauthorized: "Not authorized to approve this queue target",
    },
    db,
  );
  if (queue instanceof Response) {
    throw new TargetAccessError("Queue target is unavailable for approval.", queue);
  }

  const created = await createAndDispatchQueueMessage(c.env, db, queue, envelope, null, {
    idempotencyKey,
  });
  if (!created) {
    throw new Error("Failed to insert message into queue target.");
  }
  if (created.enqueueError) {
    throw new Error(created.enqueueError);
  }
}

async function publishTopicTarget(
  c: AppContext,
  db: ReturnType<typeof createDb>,
  topicId: string,
  envelope: Record<string, unknown>,
  idempotencyKey: string | null,
): Promise<void> {
  const topic = await requireOwnedTopic(
    c,
    topicId,
    {
      unauthorized: "Not authorized to approve this topic target",
    },
    db,
  );
  if (topic instanceof Response) {
    throw new TargetAccessError("Topic target is unavailable for approval.", topic);
  }

  if (topic.subscribedQueues.length === 0) {
    throw new Error("Topic has no subscribed queues.");
  }

  const subscribedQueues = await db
    .select()
    .from(queues)
    .where(inArray(queues.id, topic.subscribedQueues));

  const dispatched = await createAndDispatchTopicMessages(
    c.env,
    db,
    subscribedQueues,
    envelope,
    topicId,
    { idempotencyKey },
  );

  if (dispatched.enqueueFailures.length > 0) {
    throw new Error(
      dispatched.enqueueFailures[0]?.message ?? "Failed to enqueue topic fan-out target.",
    );
  }
}

async function publishToTarget(
  c: AppContext,
  db: ReturnType<typeof createDb>,
  envelope: Record<string, unknown>,
  deliveryTarget: DeliveryTarget,
  idempotencyKey: string | null,
): Promise<void> {
  if (deliveryTarget.queueId) {
    await publishQueueTarget(c, db, deliveryTarget.queueId, envelope, idempotencyKey);
    return;
  }

  const topicId = deliveryTarget.topicId;
  if (!topicId) {
    throw new Error("Delivery target is missing.");
  }
  await publishTopicTarget(c, db, topicId, envelope, idempotencyKey);
}

function selectApprovedSuggestions(
  suggestions: readonly MappingSuggestion[],
  approvedSuggestionIds?: readonly string[],
): MappingSuggestion[] {
  if (!approvedSuggestionIds || approvedSuggestionIds.length === 0) {
    return [...suggestions];
  }

  const approvedSet = new Set(approvedSuggestionIds);
  return suggestions.filter((suggestion) => approvedSet.has(suggestion.id));
}

function getAttemptPayload(attempt: AttemptRow): Record<string, unknown> | null {
  if (attempt.sourceFixtureId) {
    return getFixtureReference(attempt.sourceFixtureId)?.payload ?? null;
  }

  if (attempt.reviewPayloadExpiresAt && attempt.reviewPayloadExpiresAt.getTime() < Date.now()) {
    return null;
  }

  return (attempt.reviewPayload as Record<string, unknown> | null) ?? null;
}

async function notifyHealCommitted(
  healDO: DurableObjectStub,
  mappingVersionId: string,
  payloadFingerprint: string,
  suggestions: MappingSuggestion[],
  latencyMs: number,
): Promise<void> {
  const response = await healDO.fetch("https://do/commitHeal", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      mappingVersionId,
      payloadFingerprint,
      suggestions,
      latencyMs,
    }),
  });

  if (!response.ok) {
    throw new Error("Heal stream commit failed");
  }
}

async function notifyHealDeferred(
  healDO: DurableObjectStub,
  reason: "low_confidence" | "persistence_failed",
  confidence?: number,
): Promise<void> {
  await healDO.fetch("https://do/defer", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ reason, confidence }),
  });
}

intakeRoutes.get("/public-fixtures", async (c) =>
  c.json({
    status: "success",
    data: {
      fixtures: listDemoFixtures(),
    },
  }),
);

intakeRoutes.get("/public-fixtures/:fixtureId", async (c) => {
  const fixture = getDemoFixtureById(c.req.param("fixtureId"));

  if (!fixture) {
    return c.json({ status: "error", message: "Fixture not found" }, 404);
  }

  return c.json({
    status: "success",
    data: {
      fixture,
    },
  });
});

intakeRoutes.get("/mapping-suggestions", async (c) => {
  const ownerId = c.get("user").userId;
  const statusFilter = c.req.query("status");
  const db = createDb(c.env);

  const rows = await db.select().from(intakeAttempts).where(eq(intakeAttempts.ownerId, ownerId));

  const filtered = rows.filter((row) => (statusFilter ? row.status === statusFilter : true));

  return c.json({
    status: "success",
    results: filtered.length,
    data: { attempts: filtered.map(toAttemptRecord) },
  });
});

type ValidatedIntakeValue = IntakeValidationSuccess["value"];

type SuggestMappingsResult = Awaited<ReturnType<typeof suggestMappings>>;

async function persistHealedAttempt(
  db: ReturnType<typeof createDb>,
  ownerId: string,
  value: ValidatedIntakeValue,
  mapped: Extract<SuggestMappingsResult, { kind: "success" }>,
  healSuggestions: MappingSuggestion[],
  attemptId: string,
  mappingVersionId: string,
  incomingFingerprint: string,
): Promise<{
  revision: typeof approvedMappingRevisions.$inferSelect;
  attempt: typeof intakeAttempts.$inferSelect;
}> {
  const now = new Date();
  return db.transaction(async (tx) => {
    const [attempt] = await tx
      .insert(intakeAttempts)
      .values({
        id: attemptId,
        ownerId,
        mappingTraceId: mapped.batch.mappingTraceId,
        contractId: value.contract.id,
        contractVersion: value.contract.version,
        sourceSystem: value.sourceSystem,
        sourceKind: value.sourceKind,
        sourceFixtureId: value.sourceFixture?.id,
        sourceHash: value.sourceHash,
        deliveryTarget: value.deliveryTarget,
        status: "approved",
        ingestStatus: "pending",
        driftCategory: mapped.batch.driftCategories[0] ?? "renamed_field",
        modelName: mapped.decisionLog.model,
        promptVersion: mapped.decisionLog.promptVersion,
        overallConfidence: mapped.decisionLog.confidence.overall,
        redactedSummary: value.redactedSummary,
        validationErrors: [],
        suggestionBatch: mapped.batch,
        reviewPayload: value.reviewPayload,
        reviewPayloadExpiresAt: value.reviewPayloadExpiresAt
          ? new Date(value.reviewPayloadExpiresAt)
          : null,
        mappingVersionId,
        approvedAt: now,
        createdAt: now,
        updatedAt: now,
      })
      .returning();

    const [revision] = await tx
      .insert(approvedMappingRevisions)
      .values({
        id: mappingVersionId,
        ownerId,
        intakeAttemptId: attemptId,
        mappingTraceId: mapped.batch.mappingTraceId,
        contractId: value.contract.id,
        contractVersion: value.contract.version,
        targetRecordType: value.contract.id.replace(/-v\d+$/, "").replace(/-/g, "_"),
        approvedSuggestionIds: healSuggestions.map((s) => s.id),
        sourceHash: value.sourceHash,
        sourceKind: value.sourceKind,
        sourceFixtureId: value.sourceFixture?.id,
        deliveryTarget: value.deliveryTarget,
        healedAt: now,
        shapeFingerprint: incomingFingerprint,
        createdAt: now,
      })
      .returning();

    if (!revision || !attempt) {
      throw new Error("Heal persistence returned no rows; rolling back.");
    }
    return { revision, attempt };
  });
}

async function persistPendingReview(
  db: ReturnType<typeof createDb>,
  ownerId: string,
  value: ValidatedIntakeValue,
  mapped: SuggestMappingsResult,
): Promise<typeof intakeAttempts.$inferSelect | null> {
  const now = new Date();
  const attemptId = crypto.randomUUID();
  const mappingTraceId =
    mapped.kind === "success" ? mapped.batch.mappingTraceId : crypto.randomUUID();
  const driftCategory =
    mapped.kind === "success"
      ? (mapped.batch.driftCategories[0] ?? "renamed_field")
      : "ambiguous_mapping";
  const validationErrors = mapped.kind === "invalid_output" ? mapped.errors : [];

  const [row] = await db
    .insert(intakeAttempts)
    .values({
      id: attemptId,
      ownerId,
      mappingTraceId,
      contractId: value.contract.id,
      contractVersion: value.contract.version,
      sourceSystem: value.sourceSystem,
      sourceKind: value.sourceKind,
      sourceFixtureId: value.sourceFixture?.id,
      sourceHash: value.sourceHash,
      deliveryTarget: value.deliveryTarget,
      status: deriveMappingStatus(mapped.kind),
      ingestStatus: "not_started",
      driftCategory,
      modelName: mapped.decisionLog.model,
      promptVersion: mapped.decisionLog.promptVersion,
      overallConfidence: mapped.decisionLog.confidence.overall,
      redactedSummary: value.redactedSummary,
      validationErrors,
      suggestionBatch: mapped.kind === "success" ? mapped.batch : null,
      reviewPayload: value.reviewPayload,
      reviewPayloadExpiresAt: value.reviewPayloadExpiresAt
        ? new Date(value.reviewPayloadExpiresAt)
        : null,
      createdAt: now,
      updatedAt: now,
    })
    .returning();

  return row ?? null;
}

async function tryHealPath(
  c: AppContext,
  ownerId: string,
  value: ValidatedIntakeValue,
  mapped: Extract<SuggestMappingsResult, { kind: "success" }>,
  healDO: DurableObjectStub,
  incomingFingerprint: string,
  autoHealThreshold: number,
): Promise<Response | null> {
  if (mapped.batch.overallConfidence < autoHealThreshold) {
    await notifyHealDeferred(healDO, "low_confidence", mapped.batch.overallConfidence);
    return null;
  }

  const healStartedAt = Date.now();
  let healReserved = false;
  let healSuggestions: MappingSuggestion[] = [];
  let approvedAttempt: IntakeAttemptRecord;
  let mappingVersion: ApprovedMappingRevision;
  let normalizedRecord: ReturnType<typeof createNormalizedEnvelope>;
  let db: ReturnType<typeof createDb>;

  try {
    const healRes = await healDO.fetch("https://do/tryHeal", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        batch: mapped.batch,
        payloadFingerprint: incomingFingerprint,
      }),
    });

    if (!healRes.ok) return null;

    const healResult = await healRes.json<{
      healed: boolean;
      suggestions: MappingSuggestion[];
      mappingVersionId?: string;
    }>();

    if (!healResult.healed) {
      // Race: fingerprint matched in DO between getState() and tryHeal() — use cached suggestions
      const normalized = normalizeWithMapping({
        payload: value.payload,
        suggestions: healResult.suggestions,
      });
      const published = await publishFastPathRecord(
        c,
        value,
        normalized,
        healResult.mappingVersionId,
        mapped.batch.mappingTraceId,
      );
      if ("errorResponse" in published) {
        return published.errorResponse;
      }
      return c.json({
        status: "success",
        data: { normalized, normalizedRecord: published.normalizedRecord, fastPath: true },
      });
    }

    healReserved = true;
    healSuggestions = healResult.suggestions;
    db = createDb(c.env);
    const persisted = await persistHealedAttempt(
      db,
      ownerId,
      value,
      mapped,
      healSuggestions,
      crypto.randomUUID(),
      crypto.randomUUID(),
      incomingFingerprint,
    );

    approvedAttempt = toAttemptRecord(persisted.attempt);
    mappingVersion = toMappingRevision(persisted.revision);
    const normalized = normalizeWithMapping({
      payload: value.payload,
      suggestions: healSuggestions,
    });
    normalizedRecord = createNormalizedEnvelope({
      attempt: approvedAttempt,
      mappingVersion,
      record: normalized,
    });
  } catch (error) {
    console.error(
      "[intake] heal-path failed:",
      error instanceof Error ? error.message : String(error),
    );
    if (healReserved) {
      await notifyHealDeferred(healDO, "persistence_failed").catch((deferError) =>
        console.error(
          "[intake] heal-defer notify failed:",
          deferError instanceof Error ? deferError.message : String(deferError),
        ),
      );
    }
    return null;
  }

  await notifyHealCommitted(
    healDO,
    mappingVersion.mappingVersionId,
    incomingFingerprint,
    healSuggestions,
    Date.now() - healStartedAt,
  );

  try {
    await publishToTarget(
      c,
      db,
      normalizedRecord as unknown as Record<string, unknown>,
      approvedAttempt.deliveryTarget,
      deriveIngestIdempotencyKey(approvedAttempt.mappingTraceId, mappingVersion.mappingVersionId),
    );
  } catch (error) {
    return handlePublishFailure(
      c,
      db,
      approvedAttempt.intakeAttemptId,
      error,
      mappingVersion,
      normalizedRecord,
    );
  }

  const ingestedAttempt = await markAttemptIngested(c, db, approvedAttempt.intakeAttemptId);
  if (ingestedAttempt instanceof Response) return ingestedAttempt;
  return c.json({
    status: "success",
    data: { attempt: ingestedAttempt, mappingVersion, normalizedRecord, healPath: true },
  });
}

function resolveAutoHealThreshold(env: Env): number {
  const rawThreshold = Number(env.AUTO_HEAL_THRESHOLD);
  return Number.isFinite(rawThreshold) ? rawThreshold : 0.8;
}

async function publishFastPathRecord(
  c: AppContext,
  value: ValidatedIntakeValue,
  normalized: Record<string, unknown>,
  mappingVersionId?: string,
  mappingTraceId: string = crypto.randomUUID(),
): Promise<
  | { normalizedRecord: ReturnType<typeof createFastPathNormalizedEnvelope> }
  | { errorResponse: Response }
> {
  const normalizedRecord = createFastPathNormalizedEnvelope({
    contractId: value.contract.id,
    contractVersion: value.contract.version,
    mappingVersionId: mappingVersionId ?? "fast-path",
    intakeAttemptId: "fast-path",
    mappingTraceId,
    sourceKind: value.sourceKind,
    sourceFixtureId: value.sourceFixture?.id,
    sourceHash: value.sourceHash,
    sourceSystem: value.sourceSystem,
    capturedAt: new Date().toISOString(),
    record: normalized,
  });

  try {
    const db = createDb(c.env);
    await publishToTarget(
      c,
      db,
      normalizedRecord as unknown as Record<string, unknown>,
      value.deliveryTarget,
      null,
    );
  } catch (error) {
    if (error instanceof TargetAccessError) {
      return { errorResponse: error.response };
    }
    return {
      errorResponse: c.json(
        {
          status: "error",
          message: error instanceof Error ? error.message : "Publish failed",
          data: { normalizedRecord },
        },
        502,
      ),
    };
  }

  return { normalizedRecord };
}

async function tryFastPathResponse(
  c: AppContext,
  value: ValidatedIntakeValue,
  healDO: DurableObjectStub,
  incomingFingerprint: string,
): Promise<Response | null> {
  const stateRes = await healDO.fetch("https://do/state");
  const currentState = stateRes.ok
    ? await stateRes.json<{
        approved: {
          fingerprint: string;
          suggestions: MappingSuggestion[];
          mappingVersionId?: string;
        } | null;
      }>()
    : { approved: null };

  if (!currentState.approved || currentState.approved.fingerprint !== incomingFingerprint) {
    return null;
  }

  const normalized = normalizeWithMapping({
    payload: value.payload,
    suggestions: currentState.approved.suggestions,
  });
  const published = await publishFastPathRecord(
    c,
    value,
    normalized,
    currentState.approved.mappingVersionId,
  );
  if ("errorResponse" in published) {
    return published.errorResponse;
  }

  try {
    await c.env.DELIVERY_QUEUE?.send?.({
      type: "intake_audit",
      attemptId: crypto.randomUUID(),
      sourceSystem: value.sourceSystem,
      sourceHash: value.sourceHash,
      fingerprint: incomingFingerprint,
      timestamp: new Date().toISOString(),
    } as unknown as Parameters<NonNullable<typeof c.env.DELIVERY_QUEUE>["send"]>[0]);
  } catch (error) {
    console.warn("Failed to enqueue intake audit event for fast-path request", error);
  }

  return c.json({
    status: "success",
    data: { normalized, normalizedRecord: published.normalizedRecord, fastPath: true },
  });
}

async function recordPromptTracing(
  c: AppContext,
  mapped: SuggestMappingsResult,
  promptName: string,
  promptVersion: string,
): Promise<void> {
  try {
    const { tracePostPromise, flushPromise } = await dispatchIntakeTracing({
      result: mapped,
      promptName,
      promptVersion,
      env: c.env,
    });
    c.executionCtx.waitUntil(Promise.allSettled([tracePostPromise, flushPromise]));
  } catch (error) {
    console.warn("langfuse.intake_tracing.dispatch_failed", {
      promptName,
      promptVersion,
      reason: error instanceof Error ? error.message : String(error),
    });
  }
}

intakeRoutes.post("/mapping-suggestions", async (c) => {
  const ownerId = c.get("user").userId;
  const body = await c.req.json<CreateIntakeSuggestionRequest>();
  const validation = validateIntakeRequest(body, {
    clock: () => new Date(),
    hashPayload: defaultHashPayload,
    idGenerator: () => crypto.randomUUID(),
  });

  if (!validation.ok) {
    return c.json(
      {
        status: "error",
        message: "Invalid intake request",
        errors: validation.errors,
      },
      400,
    );
  }

  const autoHealThreshold = resolveAutoHealThreshold(c.env);

  const doId = c.env.HEAL_STREAM.idFromName(
    `${validation.value.sourceSystem}:${validation.value.contract.id}:${validation.value.contract.version}`,
  );
  const healDO = c.env.HEAL_STREAM.get(doId);

  const incomingFingerprint = shapeFingerprint(validation.value.payload);
  const fastPathResponse = await tryFastPathResponse(
    c,
    validation.value,
    healDO,
    incomingFingerprint,
  );
  if (fastPathResponse) {
    return fastPathResponse;
  }

  const langfusePrompt = await fetchPayloadMapperPrompt(c.env);

  const mapped = await suggestMappings(
    {
      payload: validation.value.payload,
      sourceSystem: validation.value.sourceSystem,
      contractId: validation.value.contract.id,
      contractVersion: validation.value.contract.version,
      promptVersion: DEFAULT_MAPPING_PROMPT_VERSION,
      targetFields: validation.value.contract.targetFields,
    },
    {
      env: c.env,
      primaryPromptText: langfusePrompt.promptText,
    },
  );

  await recordPromptTracing(c, mapped, langfusePrompt.promptName, langfusePrompt.promptVersion);

  // HEAL PATH — high-confidence success auto-approved and stored in HealStreamDO
  if (mapped.kind === "success") {
    const healResponse = await tryHealPath(
      c,
      ownerId,
      validation.value,
      mapped,
      healDO,
      incomingFingerprint,
      autoHealThreshold,
    );
    if (healResponse) return healResponse;
  }

  const db = createDb(c.env);
  const row = await persistPendingReview(db, ownerId, validation.value, mapped);

  if (!row) {
    return c.json({ status: "error", message: "Failed to record intake attempt" }, 500);
  }

  const attempt = toAttemptRecord(row);
  recordIntakeLifecycle(c.env, buildIntakeLifecycleEvent(attempt, "suggestion.created"));

  return c.json({ status: "success", data: { attempt } }, 201);
});

intakeRoutes.post("/mapping-suggestions/:id/reject", async (c) => {
  const attemptId = c.req.param("id");
  const body = await c.req.json<RejectIntakeSuggestionRequest>();
  const db = createDb(c.env);

  const existingOrResponse = await loadAttemptForOwner(c, attemptId, db);
  if (existingOrResponse instanceof Response) {
    return existingOrResponse;
  }
  const existing = existingOrResponse;

  if (existing.status === "rejected") {
    return c.json({
      status: "success",
      data: { attempt: toAttemptRecord(existing) },
    });
  }

  if (existing.status === "approved" || existing.status === "ingested") {
    return c.json({ status: "error", message: "Approved attempts cannot be rejected." }, 409);
  }

  const [updated] = await db
    .update(intakeAttempts)
    .set({
      status: "rejected",
      rejectionReason: body.reason,
      updatedAt: new Date(),
    })
    .where(eq(intakeAttempts.id, attemptId))
    .returning();

  if (!updated) {
    return c.json({ status: "error", message: "Intake attempt not found" }, 404);
  }

  return c.json({ status: "success", data: { attempt: toAttemptRecord(updated) } });
});

intakeRoutes.post("/mapping-suggestions/:id/approve", async (c) => {
  const attemptId = c.req.param("id");
  const body = await c.req.json<{ approvedSuggestionIds?: string[] }>();
  const db = createDb(c.env);

  const attemptRowOrResponse = await loadAttemptForOwner(c, attemptId, db);
  if (attemptRowOrResponse instanceof Response) {
    return attemptRowOrResponse;
  }
  const attemptRow = attemptRowOrResponse;

  const alreadyApproved =
    attemptRow.status === "approved" ||
    attemptRow.status === "ingested" ||
    attemptRow.status === "ingest_failed";

  if (alreadyApproved) {
    return handleIdempotentApprove(c, db, attemptRow, body);
  }

  return handleNewApprove(c, db, attemptRow, body);
});
