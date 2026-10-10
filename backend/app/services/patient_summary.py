import re
import uuid
from datetime import datetime, timezone, timedelta
from typing import Dict, Any, List, Optional
from sqlalchemy.orm import Session

from app.db.models import ClinicalNote, Prescription, FollowUpReminder, Patient


# Clinical translations dictionary for patient-facing summaries & schedules
TRANSLATIONS = {
    "hi": {
        "title": "मरीज़ देखभाल सारांश एवं दवा अनुसूची",
        "doctor_review_banner": "डॉक्टर समीक्षा के लिए (साझा करने से पहले डॉक्टर की अनुमति अनिवार्य है)",
        "chief_complaint_header": "आपके आने का मुख्य कारण (लक्षण):",
        "assessment_header": "डॉक्टर का चिकित्सकीय मूल्यांकन:",
        "treatment_plan_header": "आपकी उपचार योजना:",
        "follow_up_header": "पुनः जांच और परामर्श निर्देश:",
        "medicine_schedule_header": "दवा लेने का समय और निर्देश:",
        "disclaimer": "यह सारांश केवल डॉक्टर द्वारा स्वीकृत रिकॉर्ड से तैयार किया गया है। किसी भी बदलाव के लिए अपने डॉक्टर से संपर्क करें।",
        "timing_morning": "सुबह (नाश्ते के बाद)",
        "timing_afternoon": "दोपहर (भोजन के बाद)",
        "timing_evening": "शाम (चाय के समय)",
        "timing_night": "रात (भोजन के बाद सोने से पहले)",
        "timing_as_needed": "आवश्यकतानुसार",
        "with_water": "पर्याप्त पानी के साथ लें।",
        "with_food": "भोजन के बाद लें।"
    },
    "kn": {
        "title": "ರೋಗಿಯ ಆರೈಕೆ ಸಾರಾಂಶ ಮತ್ತು ಔಷಧಿ ವೇಳಾಪಟ್ಟಿ",
        "doctor_review_banner": "ವೈದ್ಯರ ಪರಿಶೀಲನೆಗಾಗಿ (ಹಂಚಿಕೊಳ್ಳುವ ಮೊದಲು ವೈದ್ಯರ ಅನುಮೋದನೆ ಕಡ್ಡಾಯ)",
        "chief_complaint_header": "ನಿಮ್ಮ ಭೇಟಿಯ ಮುಖ್ಯ ಕಾರಣ (ರೋಗಲಕ್ಷಣಗಳು):",
        "assessment_header": "ವೈದ್ಯರ ವೈದ್ಯಕೀಯ ಮೌಲ್ಯಮಾಪನ:",
        "treatment_plan_header": "ನಿಮ್ಮ ಚಿಕಿತ್ಸಾ ಯೋಜನೆ:",
        "follow_up_header": "ಮರು ತಪಾಸಣೆ ಮತ್ತು ಮುಂದಿನ ಭೇಟಿಯ ಸೂಚನೆಗಳು:",
        "medicine_schedule_header": "ಔಷಧಿ ಸೇವನೆಯ ವೇಳಾಪಟ್ಟಿ ಮತ್ತು ಸೂಚನೆಗಳು:",
        "disclaimer": "ಈ ಸಾರಾಂಶವನ್ನು ವೈದ್ಯರು ಅನುಮೋದಿಸಿದ ದಾಖಲೆಗಳಿಂದ ಮಾತ್ರ ತಯಾರಿಸಲಾಗಿದೆ. ಯಾವುದೇ ಬದಲಾವಣೆಗೆ ನಿಮ್ಮ ವೈದ್ಯರನ್ನು ಸಂಪರ್ಕಿಸಿ.",
        "timing_morning": "ಬೆಳಿಗ್ಗೆ (ಉಪಾಹಾರದ ನಂತರ)",
        "timing_afternoon": "ಮಧ್ಯಾಹ್ನ (ಊಟದ ನಂತರ)",
        "timing_evening": "ಸಂಜೆ",
        "timing_night": "ರಾತ್ರಿ (ಊಟದ ನಂತರ ಮಲಗುವ ಮುನ್ನ)",
        "timing_as_needed": "ಅಗತ್ಯವಿದ್ದಾಗ ಮಾತ್ರ",
        "with_water": "ಸಾಕಷ್ಟು ನೀರಿನೊಂದಿಗೆ ತೆಗೆದುಕೊಳ್ಳಿ.",
        "with_food": "ಊಟದ ನಂತರ ಸೇವಿಸಿ."
    },
    "en": {
        "title": "Patient Care Summary & Medication Schedule",
        "doctor_review_banner": "FOR DOCTOR REVIEW BEFORE SHARING - NOT FINAL UNTIL CLINICIAN SIGNOFF",
        "chief_complaint_header": "Reason for Today's Visit (Symptoms):",
        "assessment_header": "Doctor's Assessment & Diagnosis:",
        "treatment_plan_header": "Your Care & Treatment Plan:",
        "follow_up_header": "Follow-Up & Safety-Net Instructions:",
        "medicine_schedule_header": "Prescribed Medication Schedule:",
        "disclaimer": "This summary was generated strictly from approved clinical records. Contact your physician for any discrepancies.",
        "timing_morning": "Morning (After breakfast)",
        "timing_afternoon": "Afternoon (After lunch)",
        "timing_evening": "Evening",
        "timing_night": "Night (After dinner before bed)",
        "timing_as_needed": "As needed (PRN)",
        "with_water": "Take with a full glass of water.",
        "with_food": "Take after meals."
    }
}


class PatientSummaryService:
    """
    Generates plain-language patient summaries and medicine schedules
    strictly from APPROVED clinical records.
    Supports Hindi, Kannada, and English.
    """

    @classmethod
    def generate_summary(
        cls,
        note: ClinicalNote,
        prescription: Optional[Prescription] = None,
        language: str = "en"
    ) -> Dict[str, Any]:
        # SAFETY RULE: Must be an approved clinical note
        if note.status != "approved":
            raise ValueError(
                "SAFETY RULE ENFORCEMENT: Patient summaries can only be generated from APPROVED records. "
                f"Current note status is '{note.status}'. Drafts cannot be shared with patients."
            )

        lang = language if language in TRANSLATIONS else "en"
        tr = TRANSLATIONS[lang]

        # 1. Plain language conversion of clinical sections
        chief_complaint = note.chief_complaint or "Routine consultation and follow-up."
        assessment = note.assessment or "Clinical evaluation completed."
        treatment_plan = note.treatment_plan or "Supportive self-care, rest, and hydration as discussed."
        follow_up = note.follow_up or "Return to clinic if symptoms fail to improve or if you feel unwell."

        # 2. Build structured medicine schedule from approved prescription
        med_schedule = []
        if prescription and prescription.status == "approved":
            for item in prescription.items:
                freq = (item.frequency or "").lower()
                instructions = item.instructions or tr["with_water"]

                # Determine slot timings
                slots = []
                if "three times daily" in freq or "tid" in freq or "every 8 hours" in freq:
                    slots = [tr["timing_morning"], tr["timing_afternoon"], tr["timing_night"]]
                elif "twice daily" in freq or "bid" in freq or "every 12 hours" in freq:
                    slots = [tr["timing_morning"], tr["timing_night"]]
                elif "once daily" in freq or "qd" in freq:
                    if "bedtime" in freq or "night" in freq:
                        slots = [tr["timing_night"]]
                    else:
                        slots = [tr["timing_morning"]]
                elif "as needed" in freq or "prn" in freq:
                    slots = [tr["timing_as_needed"]]
                else:
                    slots = [tr["timing_morning"]]

                med_schedule.append({
                    "medicine_name": item.medicine_name,
                    "strength": item.strength or "",
                    "dose": item.dose or "As directed",
                    "route": item.route or "Oral",
                    "frequency": item.frequency or "As directed",
                    "duration": item.duration or "",
                    "schedule_slots": slots,
                    "instructions": instructions
                })

        return {
            "title": tr["title"],
            "doctor_review_banner": tr["doctor_review_banner"],
            "language": lang,
            "patient_mrn": str(note.encounter_id),
            "approved_at": note.approved_at.isoformat() if note.approved_at else None,
            "sections": {
                "chief_complaint": {
                    "header": tr["chief_complaint_header"],
                    "content": chief_complaint
                },
                "assessment": {
                    "header": tr["assessment_header"],
                    "content": assessment
                },
                "treatment_plan": {
                    "header": tr["treatment_plan_header"],
                    "content": treatment_plan
                },
                "follow_up": {
                    "header": tr["follow_up_header"],
                    "content": follow_up
                }
            },
            "medicine_schedule": {
                "header": tr["medicine_schedule_header"],
                "items": med_schedule
            },
            "disclaimer": tr["disclaimer"],
            "is_approved_source": True,
            "for_doctor_review_only": True
        }

    @classmethod
    def extract_and_create_reminders(
        cls,
        note: ClinicalNote,
        patient_id: uuid.UUID,
        db: Session
    ) -> List[Dict[str, Any]]:
        # SAFETY RULE: Must be approved
        if note.status != "approved":
            raise ValueError(
                "SAFETY RULE: Cannot schedule follow-up reminders from unapproved notes. Clinician approval is required."
            )

        follow_up_text = note.follow_up or ""
        if not follow_up_text:
            return []

        base_date = note.approved_at or datetime.now(timezone.utc)
        target_delta = None
        matched_timeframe = "general"

        lower = follow_up_text.lower()
        if re.search(r"\b(2 weeks|two weeks|14 days)\b", lower):
            target_delta = timedelta(days=14)
            matched_timeframe = "2 weeks"
        elif re.search(r"\b(1 week|one week|7 days)\b", lower):
            target_delta = timedelta(days=7)
            matched_timeframe = "1 week"
        elif re.search(r"\b(3 days|three days)\b", lower):
            target_delta = timedelta(days=3)
            matched_timeframe = "3 days"
        elif re.search(r"\b(5 days|five days)\b", lower):
            target_delta = timedelta(days=5)
            matched_timeframe = "5 days"
        elif re.search(r"\b(1 month|one month|4 weeks|four weeks)\b", lower):
            target_delta = timedelta(days=30)
            matched_timeframe = "1 month"
        elif re.search(r"\b(2 months|two months|8 weeks)\b", lower):
            target_delta = timedelta(days=60)
            matched_timeframe = "2 months"
        elif re.search(r"\b(3 months|three months|12 weeks)\b", lower):
            target_delta = timedelta(days=90)
            matched_timeframe = "3 months"
        elif re.search(r"\b(6 months|six months)\b", lower):
            target_delta = timedelta(days=180)
            matched_timeframe = "6 months"
        elif re.search(r"\b(48 hours|2 days)\b", lower):
            target_delta = timedelta(hours=48)
            matched_timeframe = "48 hours"
        else:
            target_delta = timedelta(days=14)  # Standard default
            matched_timeframe = "2 weeks default"

        due_date = base_date + target_delta

        reminder = FollowUpReminder(
            id=uuid.uuid4(),
            encounter_id=note.encounter_id,
            patient_id=patient_id,
            instruction=follow_up_text,
            timeframe_text=matched_timeframe,
            due_date=due_date,
            status="scheduled",
            is_completed=False
        )
        db.add(reminder)
        db.commit()
        db.refresh(reminder)

        return [{
            "id": str(reminder.id),
            "encounter_id": str(reminder.encounter_id),
            "patient_id": str(reminder.patient_id),
            "instruction": reminder.instruction,
            "timeframe": reminder.timeframe_text,
            "due_date": reminder.due_date.isoformat(),
            "status": reminder.status
        }]
