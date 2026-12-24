import "@testing-library/jest-dom";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { ConsultationsTable, type EncounterRowData } from "../components/ConsultationsTable";


const mockEncounters: EncounterRowData[] = [
  {
    id: "enc-1",
    patient_id: "pat-1",
    patient_name: "Alice Smith",
    mrn: "MRN-101",
    patient_age: 34,
    patient_gender: "Female",
    reason_for_visit: "Persistent cough & fever",
    doctor_name: "Dr. John Doe",
    encounter_date: "2026-10-10T10:00:00Z",
    consent_status: "granted",
    status: "in_progress",
    effective_status: "needs_review"
  },
  {
    id: "enc-2",
    patient_id: "pat-2",
    patient_name: "Bob Jones",
    mrn: "MRN-102",
    patient_age: 58,
    patient_gender: "Male",
    reason_for_visit: "Hypertension medication check",
    doctor_name: "Dr. John Doe",
    encounter_date: "2026-10-10T09:00:00Z",
    consent_status: "pending",
    status: "awaiting_consent",
    effective_status: "awaiting_consent"
  },
  {
    id: "enc-3",
    patient_id: "pat-3",
    patient_name: "Charlie Brown",
    mrn: "MRN-103",
    patient_age: 45,
    patient_gender: "Male",
    reason_for_visit: "Annual physical exam",
    doctor_name: "Dr. John Doe",
    encounter_date: "2026-10-09T14:30:00Z",
    consent_status: "granted",
    status: "completed",
    effective_status: "approved"
  }
];

describe("ConsultationsTable Component", () => {
  beforeEach(() => {
    // Reset window.location.search
    window.history.replaceState(null, "", "/");
  });

  it("renders consultations list with patient context (name, MRN, age, sex, reason, doctor)", () => {
    render(
      <ConsultationsTable
        encounters={mockEncounters}
        isLoading={false}
        onSelectEncounter={vi.fn()}
        onNewConsultation={vi.fn()}
      />
    );

    // Verify patient details in document
    expect(screen.getAllByText("Alice Smith").length).toBeGreaterThan(0);
    expect(screen.getAllByText("Bob Jones").length).toBeGreaterThan(0);
    expect(screen.getAllByText("Charlie Brown").length).toBeGreaterThan(0);

    expect(screen.getAllByText("MRN-101").length).toBeGreaterThan(0);
    expect(screen.getAllByText(/Persistent cough & fever/).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/34 yrs/).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/Female/).length).toBeGreaterThan(0);
  });

  it("filters encounters by text search query", () => {
    render(
      <ConsultationsTable
        encounters={mockEncounters}
        isLoading={false}
        onSelectEncounter={vi.fn()}
        onNewConsultation={vi.fn()}
      />
    );

    const searchInput = screen.getByPlaceholderText(/Filter by patient, MRN, reason.../i);
    fireEvent.change(searchInput, { target: { value: "Hypertension" } });

    // Only Bob Jones should match
    expect(screen.queryByText("Alice Smith")).toBeNull();
    expect(screen.getAllByText("Bob Jones").length).toBeGreaterThan(0);
    expect(screen.queryByText("Charlie Brown")).toBeNull();
  });

  it("filters encounters by status", () => {
    render(
      <ConsultationsTable
        encounters={mockEncounters}
        isLoading={false}
        onSelectEncounter={vi.fn()}
        onNewConsultation={vi.fn()}
      />
    );

    const statusSelect = screen.getByLabelText(/Filter by encounter status/i);
    fireEvent.change(statusSelect, { target: { value: "needs_review" } });

    // Only Alice Smith has needs_review
    expect(screen.getAllByText("Alice Smith").length).toBeGreaterThan(0);
    expect(screen.queryByText("Bob Jones")).toBeNull();
    expect(screen.queryByText("Charlie Brown")).toBeNull();
  });

  it("persists filter state into URL query string", () => {
    render(
      <ConsultationsTable
        encounters={mockEncounters}
        isLoading={false}
        onSelectEncounter={vi.fn()}
        onNewConsultation={vi.fn()}
      />
    );

    const searchInput = screen.getByPlaceholderText(/Filter by patient, MRN, reason.../i);
    fireEvent.change(searchInput, { target: { value: "Charlie" } });

    expect(window.location.search).toContain("search=Charlie");
  });

  it("renders empty state with clear call to action when no records match", () => {
    render(
      <ConsultationsTable
        encounters={mockEncounters}
        isLoading={false}
        onSelectEncounter={vi.fn()}
        onNewConsultation={vi.fn()}
      />
    );

    const searchInput = screen.getByPlaceholderText(/Filter by patient, MRN, reason.../i);
    fireEvent.change(searchInput, { target: { value: "NonExistentPatient123" } });

    expect(screen.getByText("No consultations found")).toBeDefined();
    expect(screen.getByText("Clear all filters")).toBeDefined();
  });

  it("renders error state with retry button when error prop is provided", () => {
    const retryFn = vi.fn();
    render(
      <ConsultationsTable
        encounters={[]}
        isLoading={false}
        error="Network timeout connecting to database"
        onRetry={retryFn}
        onSelectEncounter={vi.fn()}
        onNewConsultation={vi.fn()}
      />
    );

    expect(screen.getByText("Failed to load consultations")).toBeDefined();
    expect(screen.getByText("Network timeout connecting to database")).toBeDefined();


    const retryButton = screen.getByText("Retry");
    fireEvent.click(retryButton);
    expect(retryFn).toHaveBeenCalledTimes(1);
  });
});
