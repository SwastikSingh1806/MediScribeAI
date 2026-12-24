import { describe, it, expect } from "vitest";
import { getStatusMeta } from "../utils/statusMapping";

describe("Status Mapping Module (Humanize Raw Values & Context-Aware Actions)", () => {
  it("maps pending consent to 'Awaiting consent' and 'Record consent' action", () => {
    const meta = getStatusMeta("ready_to_record", "pending");
    expect(meta.label).toBe("Awaiting consent");
    expect(meta.actionLabel).toBe("Record consent");
    expect(meta.ariaDescription).toContain("awaiting mandatory patient consent");
  });

  it("maps awaiting_consent status to 'Awaiting consent'", () => {
    const meta = getStatusMeta("awaiting_consent", "pending");
    expect(meta.label).toBe("Awaiting consent");
    expect(meta.actionLabel).toBe("Record consent");
  });

  it("maps ready_to_record with granted consent to 'Ready to record' and 'Start recording'", () => {
    const meta = getStatusMeta("ready_to_record", "granted");
    expect(meta.label).toBe("Ready to record");
    expect(meta.actionLabel).toBe("Start recording");
  });

  it("maps recording status to 'Recording' and 'Resume' action", () => {
    const meta = getStatusMeta("recording", "granted");
    expect(meta.label).toBe("Recording");
    expect(meta.actionLabel).toBe("Resume");
  });

  it("maps processing and transcribing status to 'Processing' and 'View progress'", () => {
    const meta = getStatusMeta("processing", "granted");
    expect(meta.label).toBe("Processing");
    expect(meta.actionLabel).toBe("View progress");

    const meta2 = getStatusMeta("transcribing", "granted");
    expect(meta2.label).toBe("Processing");
    expect(meta2.actionLabel).toBe("View progress");
  });

  it("maps needs_review and draft notes to 'Needs review' and 'Review draft'", () => {
    const meta = getStatusMeta("in_progress", "granted", "needs_review");
    expect(meta.label).toBe("Needs review");
    expect(meta.actionLabel).toBe("Review draft");
  });

  it("maps completed or approved to 'Approved' and 'View record'", () => {
    const meta1 = getStatusMeta("completed", "granted");
    expect(meta1.label).toBe("Approved");
    expect(meta1.actionLabel).toBe("View record");

    const meta2 = getStatusMeta("in_progress", "granted", "approved");
    expect(meta2.label).toBe("Approved");
    expect(meta2.actionLabel).toBe("View record");
  });

  it("maps cancelled status to 'Cancelled'", () => {
    const meta = getStatusMeta("cancelled", "granted");
    expect(meta.label).toBe("Cancelled");
  });

  it("maps failed status to 'Failed' and 'Retry'", () => {
    const meta = getStatusMeta("failed", "granted");
    expect(meta.label).toBe("Failed");
    expect(meta.actionLabel).toBe("Retry");
  });
});
