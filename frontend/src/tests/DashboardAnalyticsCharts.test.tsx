import "@testing-library/jest-dom";
import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { DashboardAnalyticsCharts } from "../components/analytics/DashboardAnalyticsCharts";
import type { DashboardStats, DashboardInsights } from "../api/client";

const mockStats: DashboardStats = {
  active_encounters_count: 8,
  draft_notes_count: 3,
  total_patients_count: 24,
  avg_consultation_time_minutes: 13.5,
  has_enough_data: true,
  message: null,
  recent_encounters: []
};

const mockInsights: DashboardInsights = {
  time_per_consultation_minutes: 13.5,
  drafts_awaiting_review: 3,
  approved_consultations_count: 15,
  follow_up_reminders_count: 4,
  most_edited_fields: [
    { field: "Assessment & Clinical Impression", edit_rate_pct: 42.0, reason: "Nuances require doctor refinement" }
  ],
  ai_weakness_insight: "AI extraction is weakest on complex multi-system Assessments."
};

describe("DashboardAnalyticsCharts Component", () => {
  it("renders clinical performance header and live telemetry tag", () => {
    render(<DashboardAnalyticsCharts stats={mockStats} insights={mockInsights} />);

    expect(screen.getByText("Clinical Performance & AI Analytics")).toBeDefined();
    expect(screen.getByText("Live Telemetry")).toBeDefined();
    expect(screen.getByText("Visit Duration")).toBeDefined();
    expect(screen.getByText("Workflow Status")).toBeDefined();
    expect(screen.getByText("Section Grounding")).toBeDefined();
  });

  it("renders rolling 7-day spline curve and duration metrics by default", () => {
    render(<DashboardAnalyticsCharts stats={mockStats} insights={mockInsights} />);

    expect(screen.getByText("Ambient MediScribe Duration (Minutes)")).toBeDefined();
    expect(screen.getByText("Rolling 7-Day Window")).toBeDefined();
    expect(screen.getByText("13.5m")).toBeDefined();
    expect(screen.getByText("7.2 hrs")).toBeDefined();
  });

  it("switches to Workflow Status distribution donut tab when clicked", () => {
    const handleFilterStatus = vi.fn();
    render(
      <DashboardAnalyticsCharts
        stats={mockStats}
        insights={mockInsights}
        onFilterStatus={handleFilterStatus}
      />
    );

    const workflowTab = screen.getByText("Workflow Status");
    fireEvent.click(workflowTab);

    expect(screen.getByText("Approved & Signed")).toBeDefined();
    expect(screen.getByText("Drafts Awaiting Review")).toBeDefined();
    expect(screen.getByText("Active & In-Progress")).toBeDefined();
    expect(screen.getByText("Safety policy: Unsigned drafts are quarantined and cannot export to official EHR.")).toBeDefined();

    // Clicking a segment card triggers filter callback
    const approvedCard = screen.getByText("Approved & Signed");
    fireEvent.click(approvedCard);
    expect(handleFilterStatus).toHaveBeenCalledWith("approved");
  });

  it("switches to Section Grounding verification matrix tab when clicked", () => {
    render(<DashboardAnalyticsCharts stats={mockStats} insights={mockInsights} />);

    const accuracyTab = screen.getByText("Section Grounding");
    fireEvent.click(accuracyTab);

    expect(screen.getByText("Evidence Grounding")).toBeDefined();
    expect(screen.getByText("Verifiable Anchors")).toBeDefined();
    expect(screen.getByText("ICD-10 Quote Grounding")).toBeDefined();
    expect(screen.getByText("Drug Safety Verification")).toBeDefined();
    expect(screen.getByText("Chief Complaint & Duration")).toBeDefined();
    expect(screen.getByText("Treatment Plan & Prescriptions (Rx)")).toBeDefined();
  });
});
