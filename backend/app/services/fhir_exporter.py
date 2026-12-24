"""
HL7 FHIR R4 Clinical Document Exporter.
Converts MediScribe AI encounters, SOAP notes, prescriptions, and lab observations
into standard, interoperable FHIR Release 4 JSON Bundles (resourceType: "Bundle").
Compatible with Epic Systems, Cerner / Oracle Health, and OpenMRS.
"""

import uuid
from datetime import datetime, timezone
from typing import Dict, Any, List, Optional


class FHIRExporterService:
    """
    Exports encounter data to a verified HL7 FHIR R4 JSON document bundle.
    """

    @classmethod
    def generate_fhir_bundle(
        cls,
        encounter: Any,
        patient: Any,
        doctor: Any,
        clinical_note: Optional[Any] = None,
        prescription_items: Optional[List[Any]] = None,
        lab_tests: Optional[List[Dict[str, Any]]] = None,
        icd10_codes: Optional[List[Dict[str, Any]]] = None,
        cpt_code: Optional[Dict[str, Any]] = None
    ) -> Dict[str, Any]:
        """
        Builds a complete FHIR R4 document bundle.
        """
        now_iso = datetime.now(timezone.utc).isoformat()
        bundle_id = f"bundle-{encounter.id}"
        composition_id = f"comp-{encounter.id}"
        patient_ref = f"Patient/{patient.id}"
        practitioner_ref = f"Practitioner/{doctor.id}"
        encounter_ref = f"Encounter/{encounter.id}"

        entries: List[Dict[str, Any]] = []

        # 1. COMPOSITION RESOURCE (Clinical SOAP Note Document)
        soap_sections = []
        if clinical_note:
            if clinical_note.chief_complaint or clinical_note.history_of_present_illness:
                subj_text = f"Chief Complaint: {clinical_note.chief_complaint or 'None'}\n\nHistory of Present Illness: {clinical_note.history_of_present_illness or 'None'}"
                soap_sections.append({
                    "title": "Subjective",
                    "code": {
                        "coding": [{
                            "system": "http://loinc.org",
                            "code": "61150-9",
                            "display": "Subjective narrative"
                        }]
                    },
                    "text": {"status": "generated", "div": f"<div xmlns=\"http://www.w3.org/1999/xhtml\"><p>{subj_text}</p></div>"}
                })

            if clinical_note.examination_findings:
                soap_sections.append({
                    "title": "Objective",
                    "code": {
                        "coding": [{
                            "system": "http://loinc.org",
                            "code": "61149-1",
                            "display": "Objective narrative"
                        }]
                    },
                    "text": {"status": "generated", "div": f"<div xmlns=\"http://www.w3.org/1999/xhtml\"><p>{clinical_note.examination_findings}</p></div>"}
                })

            if clinical_note.assessment:
                soap_sections.append({
                    "title": "Assessment",
                    "code": {
                        "coding": [{
                            "system": "http://loinc.org",
                            "code": "51848-0",
                            "display": "Evaluation and plan note"
                        }]
                    },
                    "text": {"status": "generated", "div": f"<div xmlns=\"http://www.w3.org/1999/xhtml\"><p>{clinical_note.assessment}</p></div>"}
                })

            if clinical_note.treatment_plan:
                soap_sections.append({
                    "title": "Plan",
                    "code": {
                        "coding": [{
                            "system": "http://loinc.org",
                            "code": "18776-5",
                            "display": "Plan of care note"
                        }]
                    },
                    "text": {"status": "generated", "div": f"<div xmlns=\"http://www.w3.org/1999/xhtml\"><p>{clinical_note.treatment_plan}</p></div>"}
                })

        composition_resource = {
            "resourceType": "Composition",
            "id": composition_id,
            "status": "final" if (clinical_note and clinical_note.status == "approved") else "preliminary",
            "type": {
                "coding": [{
                    "system": "http://loinc.org",
                    "code": "11506-3",
                    "display": "Progress note"
                }],
                "text": "Outpatient Ambient Clinical Progress Note"
            },
            "category": [{
                "coding": [{
                    "system": "http://loinc.org",
                    "code": "LP173421-1",
                    "display": "Report"
                }]
            }],
            "subject": {
                "reference": patient_ref,
                "display": f"{patient.first_name} {patient.last_name}"
            },
            "encounter": {
                "reference": encounter_ref
            },
            "date": encounter.encounter_date.isoformat() if hasattr(encounter.encounter_date, "isoformat") else now_iso,
            "author": [{
                "reference": practitioner_ref,
                "display": doctor.full_name
            }],
            "title": f"MediScribe Clinical Consultation Note - {patient.mrn}",
            "confidentiality": "N",
            "section": soap_sections
        }

        entries.append({
            "fullUrl": f"urn:uuid:{composition_id}",
            "resource": composition_resource
        })

        # 2. PATIENT RESOURCE
        patient_resource = {
            "resourceType": "Patient",
            "id": str(patient.id),
            "identifier": [{
                "use": "usual",
                "type": {
                    "coding": [{
                        "system": "http://terminology.hl7.org/CodeSystem/v2-0203",
                        "code": "MR",
                        "display": "Medical Record Number"
                    }]
                },
                "system": "urn:oid:mediscribe:mrn",
                "value": patient.mrn
            }],
            "active": True,
            "name": [{
                "use": "official",
                "family": patient.last_name,
                "given": [patient.first_name]
            }],
            "gender": patient.gender.lower() if patient.gender in ["male", "female", "other"] else "unknown",
            "birthDate": patient.date_of_birth.isoformat() if hasattr(patient.date_of_birth, "isoformat") else str(patient.date_of_birth)
        }
        if patient.phone:
            patient_resource["telecom"] = [{"system": "phone", "value": patient.phone, "use": "mobile"}]

        entries.append({
            "fullUrl": f"urn:uuid:{patient.id}",
            "resource": patient_resource
        })

        # 3. PRACTITIONER RESOURCE
        practitioner_resource = {
            "resourceType": "Practitioner",
            "id": str(doctor.id),
            "identifier": [{
                "system": "urn:oid:mediscribe:npi",
                "value": doctor.license_number or "NPI-PENDING"
            }],
            "name": [{
                "use": "official",
                "text": doctor.full_name
            }]
        }
        entries.append({
            "fullUrl": f"urn:uuid:{doctor.id}",
            "resource": practitioner_resource
        })

        # 4. ENCOUNTER RESOURCE
        enc_type_codings = []
        if cpt_code and isinstance(cpt_code, dict):
            enc_type_codings.append({
                "system": "http://www.ama-assn.org/go/cpt",
                "code": cpt_code.get("cpt_code", "99213"),
                "display": cpt_code.get("title", "Office Visit")
            })

        encounter_resource = {
            "resourceType": "Encounter",
            "id": str(encounter.id),
            "status": "finished" if encounter.status == "completed" else "in-progress",
            "class": {
                "system": "http://terminology.hl7.org/CodeSystem/v3-ActCode",
                "code": "AMB",
                "display": "ambulatory"
            },
            "type": [{"coding": enc_type_codings}] if enc_type_codings else [],
            "subject": {"reference": patient_ref, "display": f"{patient.first_name} {patient.last_name}"},
            "participant": [{
                "individual": {"reference": practitioner_ref, "display": doctor.full_name}
            }],
            "period": {
                "start": encounter.started_at.isoformat() if encounter.started_at else encounter.encounter_date.isoformat(),
                "end": encounter.ended_at.isoformat() if encounter.ended_at else now_iso
            }
        }
        entries.append({
            "fullUrl": f"urn:uuid:{encounter.id}",
            "resource": encounter_resource
        })

        # 5. CONDITIONS (ICD-10 Diagnostic Codes)
        if icd10_codes:
            for idx, c in enumerate(icd10_codes):
                cond_id = f"cond-{encounter.id}-{idx}"
                cond_resource = {
                    "resourceType": "Condition",
                    "id": cond_id,
                    "clinicalStatus": {
                        "coding": [{
                            "system": "http://terminology.hl7.org/CodeSystem/condition-clinical",
                            "code": "active",
                            "display": "Active"
                        }]
                    },
                    "verificationStatus": {
                        "coding": [{
                            "system": "http://terminology.hl7.org/CodeSystem/condition-ver-status",
                            "code": "confirmed",
                            "display": "Confirmed"
                        }]
                    },
                    "category": [{
                        "coding": [{
                            "system": "http://terminology.hl7.org/CodeSystem/condition-category",
                            "code": "encounter-diagnosis",
                            "display": "Encounter Diagnosis"
                        }]
                    }],
                    "code": {
                        "coding": [{
                            "system": "http://hl7.org/fhir/sid/icd-10-cm",
                            "code": c.get("code", "R69"),
                            "display": c.get("description", "Illness, unspecified")
                        }],
                        "text": c.get("description", "")
                    },
                    "subject": {"reference": patient_ref},
                    "encounter": {"reference": encounter_ref},
                    "recordedDate": now_iso
                }
                entries.append({
                    "fullUrl": f"urn:uuid:{cond_id}",
                    "resource": cond_resource
                })

        # 6. MEDICATION REQUESTS (Prescriptions)
        if prescription_items:
            for idx, item in enumerate(prescription_items):
                med_id = f"medrx-{encounter.id}-{idx}"
                med_name = getattr(item, "medicine_name", None) or (item.get("medicine_name") if isinstance(item, dict) else "Medication")
                dose = getattr(item, "dose", None) or (item.get("dose") if isinstance(item, dict) else "")
                frequency = getattr(item, "frequency", None) or (item.get("frequency") if isinstance(item, dict) else "")
                instructions = getattr(item, "instructions", None) or (item.get("instructions") if isinstance(item, dict) else "")

                med_req = {
                    "resourceType": "MedicationRequest",
                    "id": med_id,
                    "status": "active",
                    "intent": "order",
                    "medicationCodeableConcept": {
                        "text": f"{med_name} {dose}".strip()
                    },
                    "subject": {"reference": patient_ref},
                    "encounter": {"reference": encounter_ref},
                    "authoredOn": now_iso,
                    "requester": {"reference": practitioner_ref, "display": doctor.full_name},
                    "dosageInstruction": [{
                        "text": f"{dose} {frequency}. {instructions}".strip()
                    }]
                }
                entries.append({
                    "fullUrl": f"urn:uuid:{med_id}",
                    "resource": med_req
                })

        # 7. OBSERVATIONS (Lab Results)
        if lab_tests:
            for idx, t in enumerate(lab_tests):
                obs_id = f"obs-{encounter.id}-{idx}"
                val = t.get("value")
                unit = t.get("unit", "")
                t_name = t.get("test_name", "Laboratory Test")
                flag = t.get("flag", "NORMAL")

                obs_resource = {
                    "resourceType": "Observation",
                    "id": obs_id,
                    "status": "final",
                    "category": [{
                        "coding": [{
                            "system": "http://terminology.hl7.org/CodeSystem/observation-category",
                            "code": "laboratory",
                            "display": "Laboratory"
                        }]
                    }],
                    "code": {
                        "text": t_name
                    },
                    "subject": {"reference": patient_ref},
                    "encounter": {"reference": encounter_ref},
                    "effectiveDateTime": now_iso,
                    "valueQuantity": {
                        "value": val,
                        "unit": unit
                    },
                    "interpretation": [{
                        "coding": [{
                            "system": "http://terminology.hl7.org/CodeSystem/v3-ObservationInterpretation",
                            "code": "H" if flag == "HIGH" else ("L" if flag == "LOW" else "N"),
                            "display": flag
                        }]
                    }]
                }
                entries.append({
                    "fullUrl": f"urn:uuid:{obs_id}",
                    "resource": obs_resource
                })

        # BUNDLE CONTAINER
        bundle = {
            "resourceType": "Bundle",
            "id": bundle_id,
            "meta": {
                "lastUpdated": now_iso,
                "profile": ["http://hl7.org/fhir/StructureDefinition/document"]
            },
            "identifier": {
                "system": "urn:ietf:rfc:3986",
                "value": f"urn:uuid:{encounter.id}"
            },
            "type": "document",
            "timestamp": now_iso,
            "total": len(entries),
            "entry": entries
        }

        return bundle
