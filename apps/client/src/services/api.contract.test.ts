import { beforeEach, describe, expect, it, vi } from "vitest";
import type { IMessage, IntakeAttemptRecord, IntakeApprovalData } from "@repo/types";

const toastMocks = vi.hoisted(() => ({
  error: vi.fn(),
}));

const axiosMocks = vi.hoisted(() => {
  const get = vi.fn();
  const post = vi.fn();
  const del = vi.fn();
  const responseUse = vi.fn();
  const client = {
    get,
    post,
    delete: del,
    interceptors: {
      response: { use: responseUse },
    },
  };

  return {
    get,
    post,
    del,
    responseUse,
    create: vi.fn(() => client),
  };
});

vi.mock("axios", () => ({
  default: {
    create: axiosMocks.create,
  },
  create: axiosMocks.create,
}));

vi.mock("sonner", () => ({
  toast: toastMocks,
}));

import apiService, { createApiService } from "./api";

describe("api service contracts", () => {
  beforeEach(() => {
    axiosMocks.get.mockReset();
    axiosMocks.post.mockReset();
    axiosMocks.del.mockReset();
    toastMocks.error.mockReset();
    localStorage.clear();
  });

  it("supports caller-owned error handling instead of hard-coded UI coupling", async () => {
    const onError = vi.fn();
    createApiService({ onError });

    const onRejected = axiosMocks.responseUse.mock.calls.at(-1)?.[1];
    const error = {
      response: {
        data: {
          message: "Queue is already subscribed to this topic",
        },
      },
    };

    expect(onRejected).toBeTypeOf("function");
    await expect(onRejected?.(error)).rejects.toBe(error);
    expect(onError).toHaveBeenCalledWith("Queue is already subscribed to this topic", error);
  });

  it("keeps toast ownership in the default app-facing service wrapper", async () => {
    vi.resetModules();
    await import("./api");

    const onRejected = axiosMocks.responseUse.mock.calls.at(-1)?.[1];
    const error = {
      response: {
        data: {
          message: "Topic has no subscribers",
        },
      },
    };

    expect(onRejected).toBeTypeOf("function");
    await expect(onRejected?.(error)).rejects.toBe(error);
    expect(toastMocks.error).toHaveBeenCalledWith("Topic has no subscribers");
  });

  it("reads queue metrics from the shared queueMetrics key", async () => {
    const queueMetrics = {
      queueId: "queue-1",
      messageCount: 2,
      messagesSent: 2,
      messagesReceived: 1,
      avgWaitTime: 0,
    };

    axiosMocks.get.mockResolvedValueOnce({
      data: {
        status: "success",
        data: {
          queueMetrics,
          stats: {
            totalMessages: 2,
            activeMessages: 1,
            oldestMessageAge: 0,
          },
        },
      },
    });

    await expect(apiService.getQueueMetrics("queue-1")).resolves.toEqual(queueMetrics);
    expect(axiosMocks.get).toHaveBeenCalledWith("/api/dashboard/queues/queue-1");
  });

  it("reads server activity history from the existing worker route", async () => {
    const activityHistory = [{ time: "10:00", requests: 5, messages: 2, errors: 0 }];

    axiosMocks.get.mockResolvedValueOnce({
      data: {
        status: "success",
        data: { activityHistory },
      },
    });

    await expect(apiService.getServerActivityHistory()).resolves.toEqual(activityHistory);
    expect(axiosMocks.get).toHaveBeenCalledWith("/api/dashboard/server/activity");
  });

  it("reads received messages from the shared messages payload", async () => {
    const messages: IMessage[] = [
      {
        id: "msg-1",
        data: { key: "value" },
        queueId: "queue-1",
        received: false,
        receivedAt: new Date("2026-01-01T00:00:30Z"),
        receivedCount: 0,
        createdAt: new Date("2026-01-01T00:00:00Z"),
        updatedAt: new Date("2026-01-01T00:00:00Z"),
        visibilityExpiresAt: new Date("2026-01-01T00:00:30Z"),
        expiresAt: new Date("2030-01-01T00:00:00Z"),
      },
    ];

    axiosMocks.get.mockResolvedValueOnce({
      data: {
        status: "success",
        data: {
          messages,
          visibilityTimeout: 30,
        },
      },
    });

    await expect(apiService.receiveMessages("queue-1", { maxMessages: 1 })).resolves.toEqual(
      messages,
    );
    expect(axiosMocks.get).toHaveBeenCalledWith("/api/messages/queue-1", {
      params: { maxMessages: 1 },
    });
  });

  it("reads single-message payloads from the shared message key", async () => {
    const message: IMessage = {
      id: "msg-1",
      data: { key: "value" },
      queueId: "queue-1",
      received: false,
      receivedAt: null,
      receivedCount: 0,
      createdAt: new Date("2026-01-01T00:00:00Z"),
      updatedAt: new Date("2026-01-01T00:00:00Z"),
      visibilityExpiresAt: null,
      expiresAt: new Date("2030-01-01T00:00:00Z"),
    };

    axiosMocks.get.mockResolvedValueOnce({
      data: {
        status: "success",
        data: { message },
      },
    });

    await expect(apiService.getMessage("queue-1", "msg-1")).resolves.toEqual(message);
    expect(axiosMocks.get).toHaveBeenCalledWith("/api/messages/queue-1/msg-1");
  });

  it("reads delete acknowledgements from the shared deletedMessageId key", async () => {
    axiosMocks.del.mockResolvedValueOnce({
      data: {
        status: "success",
        data: { deletedMessageId: "msg-1" },
      },
    });

    await expect(apiService.deleteMessage("queue-1", "msg-1")).resolves.toBe("msg-1");
    expect(axiosMocks.del).toHaveBeenCalledWith("/api/messages/queue-1/msg-1");
  });

  it("creates mapping-suggestion attempts from the intake helper", async () => {
    const attempt: IntakeAttemptRecord = {
      intakeAttemptId: "attempt-1",
      mappingTraceId: "trace-1",
      contractId: "order-created-v1",
      contractVersion: "1.0.0",
      sourceSystem: "webhook-provider-a",
      sourceKind: "inline_payload",
      sourceHash: "hash-1",
      deliveryTarget: { queueId: "q-1" },
      status: "pending_review",
      ingestStatus: "not_started",
      driftCategory: "renamed_field",
      modelName: "gpt-test",
      promptVersion: "payload-mapper-v1",
      overallConfidence: 0.81,
      redactedSummary: "Sanitized payload preview",
      validationErrors: [],
      createdAt: new Date("2026-04-01T00:00:00Z").toISOString(),
      updatedAt: new Date("2026-04-01T00:00:00Z").toISOString(),
    };

    axiosMocks.post.mockResolvedValueOnce({
      data: {
        status: "success",
        data: {
          attempt,
        },
      },
    });

    await expect(
      apiService.createIntakeSuggestion({
        sourceSystem: "webhook-provider-a",
        contractId: "order-created-v1",
        payload: { id: "x" },
      }),
    ).resolves.toEqual(attempt);
    expect(axiosMocks.post).toHaveBeenCalledWith("/api/intake/mapping-suggestions", {
      sourceSystem: "webhook-provider-a",
      contractId: "order-created-v1",
      payload: { id: "x" },
    });
  });

  it("reads pending intake attempts from the list helper", async () => {
    const attempts = [
      {
        intakeAttemptId: "attempt-1",
        mappingTraceId: "trace-1",
        contractId: "order-created-v1",
        contractVersion: "1.0.0",
        sourceSystem: "webhook-provider-a",
        sourceKind: "inline_payload",
        sourceHash: "hash-1",
        deliveryTarget: { queueId: "q-1" },
        status: "pending_review",
        ingestStatus: "not_started",
        driftCategory: "renamed_field",
        modelName: "gpt-test",
        promptVersion: "payload-mapper-v1",
        overallConfidence: 0.8,
        redactedSummary: "Sanitized payload preview",
        validationErrors: [],
        createdAt: new Date("2026-04-01T00:00:00Z").toISOString(),
        updatedAt: new Date("2026-04-01T00:00:00Z").toISOString(),
      } as IntakeAttemptRecord,
    ];

    axiosMocks.get.mockResolvedValueOnce({
      data: {
        status: "success",
        data: {
          attempts,
          results: 1,
        },
      },
    });

    await expect(apiService.getIntakeSuggestions("pending_review")).resolves.toEqual(attempts);
    expect(axiosMocks.get).toHaveBeenCalledWith("/api/intake/mapping-suggestions", {
      params: { status: "pending_review" },
    });
  });

  it("approves a mapping attempt and returns mapping metadata", async () => {
    const response: IntakeApprovalData = {
      attempt: {
        intakeAttemptId: "attempt-1",
        mappingTraceId: "trace-1",
        contractId: "order-created-v1",
        contractVersion: "1.0.0",
        sourceSystem: "webhook-provider-a",
        sourceKind: "inline_payload",
        sourceHash: "hash-1",
        deliveryTarget: { queueId: "q-1" },
        status: "ingested",
        ingestStatus: "ingested",
        driftCategory: "renamed_field",
        modelName: "gpt-test",
        promptVersion: "payload-mapper-v1",
        overallConfidence: 0.9,
        redactedSummary: "Sanitized payload preview",
        validationErrors: [],
        createdAt: new Date("2026-04-01T00:00:00Z").toISOString(),
        updatedAt: new Date("2026-04-01T00:00:00Z").toISOString(),
        mappingVersionId: "mapping-v1",
        approvedAt: new Date("2026-04-01T00:00:00Z").toISOString(),
      },
      mappingVersion: {
        mappingVersionId: "mapping-v1",
        intakeAttemptId: "attempt-1",
        mappingTraceId: "trace-1",
        contractId: "order-created-v1",
        contractVersion: "1.0.0",
        targetRecordType: "order_created",
        approvedSuggestionIds: ["s-1"],
        sourceHash: "hash-1",
        sourceKind: "inline_payload",
        deliveryTarget: { queueId: "q-1" },
        createdAt: new Date("2026-04-01T00:00:00Z").toISOString(),
      },
    };

    axiosMocks.post.mockResolvedValueOnce({
      data: {
        status: "success",
        data: response,
      },
    });

    await expect(
      apiService.approveIntakeSuggestion("attempt-1", { approvedSuggestionIds: ["s-1"] }),
    ).resolves.toEqual(response);
    expect(axiosMocks.post).toHaveBeenCalledWith(
      "/api/intake/mapping-suggestions/attempt-1/approve",
      { approvedSuggestionIds: ["s-1"] },
    );
  });

  it("rejects a mapping attempt with reason", async () => {
    const attempt: IntakeAttemptRecord = {
      intakeAttemptId: "attempt-1",
      mappingTraceId: "trace-1",
      contractId: "order-created-v1",
      contractVersion: "1.0.0",
      sourceSystem: "webhook-provider-a",
      sourceKind: "inline_payload",
      sourceHash: "hash-1",
      deliveryTarget: { queueId: "q-1" },
      status: "rejected",
      ingestStatus: "not_started",
      driftCategory: "renamed_field",
      modelName: "gpt-test",
      promptVersion: "payload-mapper-v1",
      overallConfidence: 0.4,
      redactedSummary: "Sanitized payload preview",
      validationErrors: [],
      rejectionReason: "Bad mapping",
      createdAt: new Date("2026-04-01T00:00:00Z").toISOString(),
      updatedAt: new Date("2026-04-01T00:00:00Z").toISOString(),
    };

    axiosMocks.post.mockResolvedValueOnce({
      data: {
        status: "success",
        data: {
          attempt,
        },
      },
    });

    await expect(
      apiService.rejectIntakeSuggestion("attempt-1", { reason: "Bad mapping" }),
    ).resolves.toEqual(attempt);
    expect(axiosMocks.post).toHaveBeenCalledWith(
      "/api/intake/mapping-suggestions/attempt-1/reject",
      { reason: "Bad mapping" },
    );
  });

  it("loads public fixture metadata catalog from intake fixture endpoint", async () => {
    axiosMocks.get.mockResolvedValueOnce({
      data: {
        status: "success",
        data: {
          fixtures: [
            {
              id: "ashby-job-001",
              sourceSystem: "ashby",
              sourceUrl: "https://example.com/ashby",
              summary: "Staff Software Engineer sample",
              contractHint: "job-posting-v1",
            },
          ],
        },
      },
    });

    await expect(apiService.getPublicFixtures()).resolves.toEqual([
      {
        id: "ashby-job-001",
        sourceSystem: "ashby",
        sourceUrl: "https://example.com/ashby",
        summary: "Staff Software Engineer sample",
        contractHint: "job-posting-v1",
      },
    ]);

    expect(axiosMocks.get).toHaveBeenCalledWith("/api/intake/public-fixtures");
  });

  it("loads a public fixture payload by id from intake fixture endpoint", async () => {
    axiosMocks.get.mockResolvedValueOnce({
      data: {
        status: "success",
        data: {
          fixture: {
            id: "ashby-job-001",
            sourceSystem: "ashby",
            sourceUrl: "https://example.com/ashby",
            contractHint: "job-posting-v1",
            payload: {
              title: "Staff Engineer",
            },
          },
        },
      },
    });

    await expect(apiService.getPublicFixtureById("ashby-job-001")).resolves.toEqual({
      id: "ashby-job-001",
      sourceSystem: "ashby",
      sourceUrl: "https://example.com/ashby",
      contractHint: "job-posting-v1",
      payload: {
        title: "Staff Engineer",
      },
    });

    expect(axiosMocks.get).toHaveBeenCalledWith("/api/intake/public-fixtures/ashby-job-001");
  });
});
