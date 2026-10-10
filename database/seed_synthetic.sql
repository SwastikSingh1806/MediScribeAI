-- MediScribe AI - Synthetic Seed Data
-- STRICTLY SYNTHETIC DATA FOR DEMO & TESTING ONLY

SET search_path TO mediscribe, public;

-- Clean existing data for deterministic seeding
TRUNCATE TABLE audit_logs, documents, prescription_items, prescriptions, clinical_notes, transcripts, audio_assets, encounters, patients, users CASCADE;

-- Insert Users
-- Password for all doctors: Doctor123!
-- Password for admin: Admin123!
INSERT INTO users (id, email, hashed_password, full_name, role, license_number, is_active)
VALUES 
    ('a0000000-0000-0000-0000-000000000001', 'doctor@mediscribe.local', '$2b$12$scOAv5em7hpwrViOv8yrR.eVH7qxFF5VO12pALG/suh9xpNvKr5Ku', 'Dr. Sarah Chen, MD', 'doctor', 'MD-94821', true),
    ('a0000000-0000-0000-0000-000000000002', 'dr.smith@mediscribe.local', '$2b$12$scOAv5em7hpwrViOv8yrR.eVH7qxFF5VO12pALG/suh9xpNvKr5Ku', 'Dr. James Smith, MD', 'doctor', 'MD-77124', true),
    ('a0000000-0000-0000-0000-000000000099', 'admin@mediscribe.local', '$2b$12$Z4REx2Xdi0zQXgTM9RUeu.ooZf7Iq2grt2LLDoDwkda73lpT/lIzG', 'Clinical Admin', 'admin', 'ADM-001', true);

-- Insert 5 Synthetic Patients for Dr. Sarah Chen
INSERT INTO patients (id, assigned_doctor_id, mrn, first_name, last_name, date_of_birth, gender, phone, emergency_contact, known_allergies)
VALUES
    ('b0000000-0000-0000-0000-000000000001', 'a0000000-0000-0000-0000-000000000001', 'MRN-1001', 'Johnathan', 'Doe', '1982-04-12', 'Male', '+1-555-0101', 'Jane Doe (Wife) +1-555-0102', 'Reported penicillin (needs verification)'),
    ('b0000000-0000-0000-0000-000000000002', 'a0000000-0000-0000-0000-000000000001', 'MRN-1002', 'Elena', 'Rostova', '1990-11-23', 'Female', '+1-555-0201', 'Alex Rostova (Brother) +1-555-0202', 'None documented'),
    ('b0000000-0000-0000-0000-000000000003', 'a0000000-0000-0000-0000-000000000001', 'MRN-1003', 'Rajesh', 'Kumar', '1975-08-30', 'Male', '+1-555-0301', 'Priya Kumar (Spouse) +1-555-0302', 'Sulfa drugs (confirmed anaphylaxis)'),
    ('b0000000-0000-0000-0000-000000000004', 'a0000000-0000-0000-0000-000000000001', 'MRN-1004', 'Maria', 'Gonzalez', '1988-01-15', 'Female', '+1-555-0401', 'Carlos Gonzalez (Father) +1-555-0402', 'Reported mild aspirin rash'),
    ('b0000000-0000-0000-0000-000000000005', 'a0000000-0000-0000-0000-000000000001', 'MRN-1005', 'David', 'Miller', '1963-06-05', 'Male', '+1-555-0501', 'Mary Miller (Daughter) +1-555-0502', 'Latex (reported contact dermatitis)');

-- Insert 1 Patient for Dr. James Smith (for isolation testing)
INSERT INTO patients (id, assigned_doctor_id, mrn, first_name, last_name, date_of_birth, gender, phone, emergency_contact, known_allergies)
VALUES
    ('b0000000-0000-0000-0000-000000000006', 'a0000000-0000-0000-0000-000000000002', 'MRN-2001', 'Arthur', 'Pendelton', '1955-03-14', 'Male', '+1-555-0601', 'Emily Pendelton +1-555-0602', 'None reported');

-- Insert Initial Consultation Encounters
INSERT INTO encounters (id, patient_id, doctor_id, encounter_date, consent_status, consent_timestamp, status)
VALUES
    ('c0000000-0000-0000-0000-000000000001', 'b0000000-0000-0000-0000-000000000001', 'a0000000-0000-0000-0000-000000000001', NOW() - INTERVAL '2 days', 'granted', NOW() - INTERVAL '2 days', 'completed'),
    ('c0000000-0000-0000-0000-000000000002', 'b0000000-0000-0000-0000-000000000002', 'a0000000-0000-0000-0000-000000000001', NOW() - INTERVAL '1 day', 'granted', NOW() - INTERVAL '1 day', 'in_progress'),
    ('c0000000-0000-0000-0000-000000000003', 'b0000000-0000-0000-0000-000000000003', 'a0000000-0000-0000-0000-000000000001', NOW() - INTERVAL '3 hours', 'pending', NULL, 'scheduled');

-- Insert Sample Clinical Note Draft for Encounter 1
INSERT INTO clinical_notes (id, encounter_id, version, status, chief_complaint, history_of_present_illness, assessment, treatment_plan, summary_json)
VALUES (
    'd0000000-0000-0000-0000-000000000001',
    'c0000000-0000-0000-0000-000000000001',
    1,
    'draft',
    'Persistent dry cough and mild fatigue for 4 days',
    'Patient reports gradual onset of dry non-productive cough, no high fever. Reports penicillin sensitivity.',
    'Upper respiratory viral infection with reactive bronchospasm.',
    'Supportive hydration, honey-lemon tea, follow-up if symptoms persist past day 7.',
    '{"chief_complaint": "Persistent dry cough", "allergies": [{"substance": "Penicillin", "status": "reported, needs verification"}]}'::jsonb
);

-- Insert Sample Draft Prescription
INSERT INTO prescriptions (id, encounter_id, version, status, notes)
VALUES (
    'e0000000-0000-0000-0000-000000000001',
    'c0000000-0000-0000-0000-000000000001',
    1,
    'draft',
    'Symptomatic cough suppression'
);

INSERT INTO prescription_items (id, prescription_id, medicine_name, strength, dose, route, frequency, duration, quantity, instructions, has_missing_fields)
VALUES (
    'f0000000-0000-0000-0000-000000000001',
    'e0000000-0000-0000-0000-000000000001',
    'Dextromethorphan Syrup',
    '15mg/5mL',
    '10mL',
    'Oral',
    'Every 8 hours as needed',
    '5 days',
    '1 bottle (100mL)',
    'Take with warm water. Do not exceed 40mL per 24 hours.',
    false
);

-- Initial Audit Log entry
INSERT INTO audit_logs (id, user_id, action, resource_type, resource_id, ip_address, details_json)
VALUES (
    '00000000-0000-0000-0000-000000000001',
    'a0000000-0000-0000-0000-000000000001',
    'SEED_INIT',
    'SYSTEM',
    'SYSTEM',
    '127.0.0.1',
    '{"message": "Synthetic clinical seed data loaded successfully"}'::jsonb
);
