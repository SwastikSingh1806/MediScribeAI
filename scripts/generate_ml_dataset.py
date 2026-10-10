import os
import csv
import hashlib
from sklearn.model_selection import train_test_split

# 300+ diverse clinical sentences: 65 per class x 5 classes = 325 sentences

SYMPTOMS = [
    "Patient complains of sharp chest tightness on exertion.",
    "Reports persistent dry hacking cough and fatigue for four days.",
    "Throat feels scratchy and painful when swallowing warm liquids.",
    "Patient experiences severe throbbing migraine on the right temple.",
    "Complains of shortness of breath when climbing one flight of stairs.",
    "Nausea and dizziness since yesterday evening with two episodes of emesis.",
    "Describes mild burning sensation in the epigastric region after meals.",
    "Patient has high grade fever and body chills since last night.",
    "Severe lower back pain radiating down the left posterior thigh.",
    "Woke up with bilateral eye redness, itching, and crusting.",
    "Noticing swelling in both ankles that worsens toward the end of the day.",
    "Constant dull aching pain in the right lower quadrant of abdomen.",
    "Patient reports sudden loss of taste and smell since two days ago.",
    "Feeling extremely exhausted even after getting eight hours of sleep.",
    "Intermittent palpitations and fluttering sensation in the chest at rest.",
    "Patient describes tingling and numbness in both hands and fingertips.",
    "Difficulty falling asleep and waking up frequently throughout the night.",
    "Unexplained weight loss of approximately five kilograms over two months.",
    "Pain and stiffness in the small joints of both hands in the morning.",
    "Productive cough bringing up thick yellowish-green sputum.",
    "Patient complains of sudden sharp ear pain in the left ear.",
    "Mild tenderness and discomfort over the bilateral frontal sinuses.",
    "Frequent urge to urinate accompanied by sharp dysuria.",
    "Persistent watery diarrhea with four to five loose bowel movements today.",
    "Patient notices itchy erythematous rash spreading across the trunk.",
    "Severe pain in the right shoulder when trying to raise the arm overhead.",
    "Lightheadedness and feeling faint upon standing up rapidly.",
    "Dryness in mouth and persistent excessive thirst over the past week.",
    "Reports intermittent muscle cramps in the calves during the night.",
    "Patient complains of feeling cold constantly and having brittle nails.",
    "Hoarseness of voice and throat irritation lasting more than two weeks.",
    "Sharp pleuritic chest pain that worsens on taking a deep inspiration.",
    "Mild bilateral knee pain aggravated when walking down stairs.",
    "Patient reports tremors in both hands when holding a cup of tea.",
    "Generalized pruritus without any visible skin eruptions.",
    "Feeling bloated and uncomfortable fullness after eating small meals.",
    "Sudden onset of painful swelling in the first metatarsophalangeal joint.",
    "Recurrent aphthous ulcers in the buccal mucosa causing pain while eating.",
    "Complains of blurred vision when reading small print or computer screen.",
    "Patient reports mild intermittent wheezing during brisk outdoor walks.",
    "Sore throat with difficulty swallowing solid foods since Tuesday.",
    "Burning retrosternal chest discomfort relieved by antacid liquid.",
    "Throbbing pain over the left cheekbone and maxillary sinus.",
    "Feeling breathless while lying flat in bed requiring two pillows.",
    "Patient reports episodic sweating and jitteriness before lunch.",
    "Severe crampy abdominal pain associated with bloating and flatulence.",
    "Skin peeling and intense dryness on the palmar aspects of both hands.",
    "Reports sudden painless swelling in the right cervical lymph node area.",
    "Patient complains of aching stiffness in the neck and upper shoulders.",
    "Persistent mild pressure sensation behind both eyes after desk work.",
    "Sharp localized tenderness in the left heel upon taking the first steps in the morning.",
    "Patient feels unsteady on feet with a sensation of room spinning.",
    "Intermittent pain and clicking in the right temporomandibular joint.",
    "Noticeable loss of appetite and mild generalized weakness.",
    "Episodes of uncontrollable dry coughing spells triggered by cold air.",
    "Patient complains of painful red bump on the upper right eyelid.",
    "Reports feeling anxious with racing heart during work presentations.",
    "Mild swelling and tenderness in the right wrist after lifting heavy box.",
    "Burning sensation on the soles of feet, especially at bedtime.",
    "Persistent nasal congestion with clear rhinorrhea for five days.",
    "Complains of discomfort in the throat with frequent throat clearing.",
    "Intermittent sharp pelvic pain localized to the right adnexa.",
    "Patient notes easy bruising on the arms without recalled trauma.",
    "Pain and stiffness across the lower lumbar spine after sitting for long periods.",
    "Reports feeling hot and flushed with excessive facial perspiration."
]

MEDICAL_HISTORY = [
    "History of essential hypertension diagnosed eight years ago.",
    "Known Type 2 Diabetes Mellitus managed with Metformin 1000mg twice daily.",
    "Childhood bronchial asthma with last severe exacerbation ten years ago.",
    "Underwent elective laparoscopic cholecystectomy in October 2018.",
    "Family history positive for premature coronary artery disease in father.",
    "Known history of primary hypothyroidism taking Levothyroxine 75mcg daily.",
    "Past surgical history of appendectomy at age twelve without complications.",
    "History of chronic allergic rhinitis triggered by pollen and house dust.",
    "Diagnosed with major depressive disorder five years ago, currently stable.",
    "Patient has a prior history of deep vein thrombosis in the left calf.",
    "History of dyslipidemia on long-term Atorvastatin therapy.",
    "Past medical history of recurrent nephrolithiasis treated conservatively.",
    "Family history of breast cancer in maternal grandmother and aunt.",
    "Known chronic gastroesophageal reflux disease for over four years.",
    "Underwent total knee arthroplasty of the right knee three years ago.",
    "History of migraine headaches with visual aura since young adulthood.",
    "Documented penicillin allergy causing diffuse cutaneous urticaria.",
    "Patient has a remote history of cigarette smoking, quit fifteen years ago.",
    "History of osteopenia diagnosed on dual-energy X-ray absorptiometry scan.",
    "Past history of peptic ulcer disease confirmed on upper endoscopy.",
    "Diagnosed with generalized anxiety disorder treated with cognitive therapy.",
    "Family history notable for type 1 diabetes in younger sibling.",
    "History of chronic sinusitis with prior endoscopic sinus surgery.",
    "Known chronic kidney disease stage 2 with baseline creatinine of 1.1 mg/dL.",
    "Patient has a surgical history of Cesarean section in 2016 and 2019.",
    "History of benign prostatic hyperplasia on Tamsulosin 0.4mg at night.",
    "Past medical history of pulmonary tuberculosis treated with full DOTS course.",
    "Family history of hypertension and cerebrovascular stroke in both parents.",
    "History of mild obstructive sleep apnea using nocturnal CPAP machine.",
    "Known history of irritable bowel syndrome with alternating bowel habits.",
    "Patient had a right radial fracture repaired with closed reduction in childhood.",
    "Past history of acute pancreatitis secondary to gallstones in 2020.",
    "Known history of glaucoma managed with topical travoprost eye drops.",
    "History of gout with recurrent podagra attacks over the last three years.",
    "Family history of celiac disease and autoimmune thyroiditis in mother.",
    "History of peripheral neuropathy related to longstanding diabetes.",
    "Patient underwent coronary artery stenting to the LAD four years ago.",
    "Past medical history of vitiligo localized to the bilateral forearms.",
    "Known history of paroxysmal atrial fibrillation on oral anticoagulation.",
    "History of lumbar disc herniation at L4-L5 managed with physical therapy.",
    "Family history of Alzheimer's dementia in maternal grandfather.",
    "Patient has a history of cervical spondylosis with occasional radiculopathy.",
    "Past history of infectious mononucleosis during college years.",
    "Known history of chronic plaque psoriasis affecting extensor surfaces of elbows.",
    "History of recurrent urinary tract infections over the past eighteen months.",
    "Patient underwent tonsillectomy and adenoidectomy in early childhood.",
    "History of iron deficiency anemia previously treated with oral iron therapy.",
    "Family history of colorectal polyps and colon cancer in paternal uncle.",
    "Known history of essential tremor responsive to low dose Propranolol.",
    "Past surgical history of inguinal hernia repair with mesh ten years ago.",
    "History of non-alcoholic fatty liver disease noted on abdominal ultrasound.",
    "Patient has a remote history of malaria resolved with chloroquine.",
    "Known history of chronic insomnia managed with sleep hygiene measures.",
    "History of mild aortic valve sclerosis noted on routine echocardiogram.",
    "Family history of early onset osteoporosis in mother and maternal aunts.",
    "Patient has a history of hemorrhoids with intermittent painless rectal bleeding.",
    "Past medical history of seasonal affective disorder during winter months.",
    "Known history of bilateral carpal tunnel syndrome with splinting.",
    "History of chronic venous insufficiency in bilateral lower extremities.",
    "Patient underwent laser eye surgery for severe myopia eight years ago.",
    "Past medical history of alopecia areata with spontaneous regrowth.",
    "Known history of fibromyalgia managed with duloxetine and aquatic exercise.",
    "History of intermittent claudication on walking more than 500 meters.",
    "Patient has a past history of Bell's palsy on the left side, fully recovered.",
    "Family history significant for hypertrophic cardiomyopathy in older brother."
]

EXAMINATION = [
    "Lungs are clear to auscultation bilaterally with vesicular breath sounds.",
    "Heart regular rate and rhythm with normal S1 and S2, no murmurs or rubs.",
    "Abdomen is soft, non-tender, and non-distended with active bowel sounds.",
    "Bilateral lower extremities show no pedal edema, cyanosis, or clubbing.",
    "Blood pressure measured at 128 over 82 millimeters of mercury in right arm.",
    "Pupils are equal, round, and briskly reactive to light and accommodation.",
    "Posterior pharynx exhibits mild mucosal erythema without purulent exudates.",
    "Cranial nerves 2 through 12 are grossly intact on detailed neurological exam.",
    "Body temperature recorded at 98.4 degrees Fahrenheit via temporal artery.",
    "Pulse rate is 76 beats per minute, regular rhythm and good volume.",
    "Oxygen saturation is 98 percent on ambient room air at rest.",
    "Thyroid gland is normal in size, non-tender, and mobile with no palpable nodules.",
    "No cervical, axillary, or inguinal lymphadenopathy detected on palpation.",
    "Sclerae are anicteric and conjunctivae are pink without pallor.",
    "Tympanic membranes are pearly gray bilaterally with normal light reflex.",
    "Respiratory rate is 16 breaths per minute, unlabored without intercostal retractions.",
    "Skin exam shows no suspicious pigmented lesions, rashes, or petechiae.",
    "Musculoskeletal exam demonstrates full active range of motion in all four extremities.",
    "Deep tendon reflexes are 2 plus and symmetrical at the biceps, patella, and Achilles.",
    "Right knee shows mild joint crepitus on flexion with no joint effusion.",
    "Cardiovascular exam reveals intact peripheral pulses in radial and dorsalis pedis arteries.",
    "Abdominal palpation reveals no hepatomegaly, splenomegaly, or palpable masses.",
    "Oropharynx is clear with moist mucous membranes and normal uvular excursion.",
    "Neck is supple with negative Kernig and Brudzinski signs.",
    "Gait is steady, narrow-based, and non-ataxic on hall walk.",
    "Visual acuity is 20/20 in both eyes with corrective lenses.",
    "Sensory testing to light touch and pinprick is preserved in all four limbs.",
    "Left ear canal is clear of cerumen with normal visualization of tympanic membrane.",
    "Spine inspection shows normal cervical and lumbar lordosis without scoliosis.",
    "Straight leg raise test is negative bilaterally to 80 degrees.",
    "Bilateral carotid arteries auscultated with no bruits detected.",
    "Palpation over bilateral maxillary and frontal sinuses reveals no tenderness.",
    "Chest wall expansion is symmetric bilaterally without localized chest pain.",
    "Bilateral calves are soft, non-tender, and equal in circumference.",
    "Romberg test is negative with eyes closed for thirty seconds.",
    "Oral cavity inspection reveals healthy gingiva without mucosal ulcerations.",
    "Muscle strength is 5 out of 5 in both upper and lower muscle groups bilaterally.",
    "Capillary refill time is less than two seconds in bilateral nail beds.",
    "Heart sounds demonstrate crisp S1 and S2 without gallop or third heart sound.",
    "Fundoscopic examination reveals sharp optic disc margins and normal cup-to-disc ratio.",
    "Left wrist shows full range of motion without swelling or tenderness over anatomical snuffbox.",
    "Abdominal exam shows negative Murphy's sign and negative McBurney's point tenderness.",
    "Skin turgor is brisk and mucous membranes are well-hydrated.",
    "Bilateral femoral and popliteal pulses are easily palpable and symmetric.",
    "Rapid alternating movements and finger-to-nose testing are performed smoothly.",
    "Jugular venous pressure is normal at approximately 2 cm above sternal angle.",
    "External auditory canals are non-erythematous without discharge.",
    "Shoulder examination reveals full abduction and external rotation without impingement.",
    "Right lower quadrant is soft with no guarding, rebound, or rigidity.",
    "Spurling test is negative bilaterally with no cervical radicular symptoms.",
    "Lumbar spine range of motion shows flexion to 80 degrees with mild tightness.",
    "Bilateral hip joints demonstrate painless internal and external rotation.",
    "Auscultation of lung bases reveals minimal end-expiratory crackles that clear with cough.",
    "Bilateral pedal pulses are 2 plus and equal bilaterally.",
    "Nuchal rigidity is absent and neck flexion is full and pain-free.",
    "Uvula is midline with symmetric elevation of the soft palate on phonation.",
    "Anterior rhinoscopy shows mild boggy pale turbinates with clear secretions.",
    "Digital rectal examination reveals smooth non-tender prostate without hard nodules.",
    "Skin turgor is elastic and normal without signs of dehydration.",
    "Tinel sign and Phalen maneuver are both negative at bilateral wrists.",
    "No costovertebral angle tenderness elicited on gentle percussion bilaterally.",
    "Right elbow shows no olecranon bursitis, joint effusion, or localized warmth.",
    "Auscultation over renal arteries reveals no evidence of vascular bruits.",
    "Gross motor coordination and balance are intact on tandem walking.",
    "Tongue protrudes midline without fasciculations or deviation."
]

TREATMENT_PLAN = [
    "Prescribe Amoxicillin 500mg orally three times daily for seven days.",
    "Initiate Dextromethorphan cough syrup 10mL every eight hours as needed for dry cough.",
    "Advised abundant oral hydration, rest, and warm saline gargles three times daily.",
    "Increase Metformin dosage to 1000mg twice daily with breakfast and dinner.",
    "Apply topical Hydrocortisone 1 percent cream to affected rash twice daily for five days.",
    "Start Atorvastatin 20mg orally once daily at bedtime for cholesterol reduction.",
    "Administer annual quadrivalent influenza vaccine today intramuscularly in left deltoid.",
    "Prescribe Albuterol inhaler two puffs every four to six hours as needed for wheezing.",
    "Initiate Omeprazole 20mg orally once daily thirty minutes before morning breakfast.",
    "Recommend taking Paracetamol 650mg every six hours as needed for fever or headache.",
    "Start Lisinopril 10mg orally once daily in the morning for blood pressure control.",
    "Order complete blood count, comprehensive metabolic panel, and fasting lipid profile.",
    "Apply ice pack wrapped in towel to right ankle for fifteen minutes four times a day.",
    "Prescribe Azithromycin 500mg on day one followed by 250mg daily for four days.",
    "Initiate physical therapy referral for supervised lumbar spine strengthening exercises.",
    "Start Cetirizine 10mg orally once daily at bedtime for seasonal allergy relief.",
    "Prescribe Ciprofloxacin 500mg twice daily for seven days for uncomplicated urinary tract infection.",
    "Advised adopting DASH dietary pattern with sodium restriction to under two grams daily.",
    "Initiate Fluticasone propionate nasal spray two sprays in each nostril once daily.",
    "Start Levothyroxine 50mcg orally once daily in the morning on an empty stomach.",
    "Prescribe Ibuprofen 400mg three times daily with meals for temporary musculoskeletal pain.",
    "Order bilateral diagnostic digital mammography and breast ultrasound evaluation.",
    "Start Metoprolol succinate 25mg orally once daily for heart rate control.",
    "Recommend smoking cessation counseling and consider nicotine replacement patches.",
    "Prescribe Cefuroxime axetil 500mg twice daily for ten days for bacterial sinusitis.",
    "Initiate vitamin D3 supplementation at 2000 international units daily with meals.",
    "Order plain radiograph of the right knee in standing anteroposterior and lateral views.",
    "Prescribe Clotrimazole 1 percent topical cream applied to foot twice daily for two weeks.",
    "Initiate Aspirin 81mg orally once daily for secondary cardiovascular prevention.",
    "Refer patient to ophthalmology clinic for annual comprehensive diabetic retinopathy screening.",
    "Start Gabapentin 300mg orally once daily at bedtime for diabetic neuropathic pain.",
    "Recommend regular moderate-intensity aerobic exercise for thirty minutes five days a week.",
    "Prescribe Sertraline 50mg orally once daily in the morning for mood stabilization.",
    "Order glycated hemoglobin HbA1c and spot urine microalbumin to creatinine ratio.",
    "Apply warm compress to the right eyelid for ten minutes three times daily.",
    "Prescribe Prednisone 20mg daily for five days with meals for acute asthma flare.",
    "Initiate daily blood pressure log recording morning and evening seated measurements.",
    "Start Pantoprazole 40mg once daily before breakfast for symptomatic reflux relief.",
    "Order twelve-lead electrocardiogram today to evaluate baseline cardiac conduction.",
    "Prescribe Montelukast 10mg orally once daily in the evening for asthma maintenance.",
    "Recommend wearing supportive arch footwear and avoiding walking barefoot on hard floors.",
    "Prescribe Nitrofurantoin 100mg twice daily with food for five days for cystitis.",
    "Initiate referral to certified diabetes educator for individualized meal planning.",
    "Start Meloxicam 7.5mg orally once daily with food for osteoarthritic knee pain.",
    "Order stool occult blood testing and schedule follow-up screening colonoscopy.",
    "Prescribe Loperamide 2mg after each unformed stool up to maximum of 8mg daily.",
    "Start Losartan 50mg orally once daily for renal protection and blood pressure management.",
    "Advised elevating bilateral lower extremities above heart level when resting in armchair.",
    "Prescribe topical Mupirocin 2 percent ointment applied to superficial abrasion twice daily.",
    "Order thyroid function tests including sensitive TSH and free thyroxine levels.",
    "Start Amlodipine 5mg orally once daily in the morning for hypertension management.",
    "Recommend maintaining a daily headache food diary to identify potential dietary triggers.",
    "Prescribe Doxycycline 100mg orally twice daily for seven days for skin infection.",
    "Initiate home blood glucose monitoring twice daily: fasting and two hours post-dinner.",
    "Prescribe oral rehydration solution packets dissolved in one liter of boiled water.",
    "Order serum uric acid, blood urea nitrogen, and serum creatinine prior to medication change.",
    "Start Rosuvastatin 10mg orally once daily for intensive atherogenic lipid lowering.",
    "Prescribe Promethazine 25mg orally every six hours as needed for severe nausea.",
    "Initiate referral to clinical dietitian for weight management and Mediterranean diet plan.",
    "Start Famotidine 20mg orally twice daily for acid reduction.",
    "Prescribe Chlorpheniramine 4mg every six hours as needed for acute allergic urticaria.",
    "Order bilateral venous duplex ultrasound of lower extremities to exclude deep vein thrombosis.",
    "Advised using bedside cool mist humidifier during night hours to alleviate airway dryness.",
    "Prescribe Baclofen 10mg three times daily as needed for acute muscular spasms.",
    "Initiate referral to sleep medicine clinic for formal diagnostic polysomnography study."
]

FOLLOW_UP = [
    "Follow up in clinic in two weeks for blood pressure recheck and medication review.",
    "Return immediately if fever exceeds 101 degrees Fahrenheit or shortness of breath worsens.",
    "Repeat basic metabolic panel and HbA1c in clinic in three months.",
    "Schedule routine screening colonoscopy within the next six months.",
    "Call the nurse triage line if cough persists past day seven or if chest pain develops.",
    "Follow up with cardiology clinic if palpitations recur during daily physical exercise.",
    "Re-evaluate symptoms in clinic if no clinical improvement within forty-eight hours.",
    "Return to urgent care or nearest emergency room if you develop severe retrosternal chest pain.",
    "Schedule follow-up visit in one month to review response to new thyroid medication.",
    "Return to clinic in six weeks for repeat fasting lipid panel and liver enzyme evaluation.",
    "Follow up in three to five days if fever does not subside with prescribed antibiotics.",
    "Schedule routine annual wellness physical examination in twelve months.",
    "Call our clinic if you experience any medication side effects such as nausea or skin rash.",
    "Return for blood pressure monitoring in four weeks; bring your written home blood pressure log.",
    "Follow up with podiatry within two weeks for diabetic foot assessment and nail care.",
    "Schedule follow-up appointment in eight weeks to reassess mood symptoms and medication tolerance.",
    "Return immediately if you notice blood in your stool, dark tarry stools, or persistent vomiting.",
    "Schedule outpatient abdominal ultrasound and follow up with physician to review findings.",
    "Return to clinic in three months for diabetic foot exam and routine urine microalbumin check.",
    "Follow up in dermatology clinic within four weeks for full-body skin examination.",
    "Call the office immediately if you develop sudden calf swelling, redness, or calf pain.",
    "Return for wound check and suture removal in seven to ten days.",
    "Schedule repeat complete blood count in two weeks to confirm normalization of indices.",
    "Follow up with pulmonary specialist in one month if wheezing episodes become more frequent.",
    "Return to clinic in two weeks to review results of bilateral diagnostic mammography.",
    "Schedule follow-up in six months for chronic disease surveillance and prescription renewals.",
    "Seek urgent medical evaluation if you develop unilateral facial droop, arm weakness, or slurred speech.",
    "Return to the office in four weeks for repeat cervical spine examination and physical therapy review.",
    "Follow up in clinic after completing the ten-day antibiotic regimen to ensure resolution.",
    "Call clinic if systolic blood pressure exceeds 160 or falls below 90 millimeters of mercury.",
    "Schedule follow-up in six weeks for repeat serum creatinine and potassium monitoring.",
    "Return to clinic immediately if you develop stiff neck, altered sensorium, or photophobia.",
    "Follow up in allergy clinic in six to eight weeks for comprehensive allergen prick testing.",
    "Schedule routine dental checkup and periodontal evaluation within three months.",
    "Return in two weeks for repeat urine dipstick and culture if urinary symptoms fail to resolve.",
    "Follow up with gastroenterology clinic if reflux symptoms persist despite double-dose PPI.",
    "Call the advice nurse if fasting morning glucose readings consistently exceed 180 mg/dL.",
    "Return to urgent care if joint swelling becomes hot, red, or severely restricted in motion.",
    "Schedule follow-up in three months for routine monitoring of stable medical conditions.",
    "Return to clinic in one week for ear re-examination to verify tympanic membrane healing.",
    "Seek immediate emergency care if you experience sudden onset of worst headache of life.",
    "Follow up in clinic in three months with updated home blood glucose diary.",
    "Return in six weeks for follow-up evaluation of weight loss and dietary lifestyle modifications.",
    "Call our department if pain is not adequately controlled with the prescribed analgesics.",
    "Schedule repeat DXA bone density scan in two years to monitor osteopenia progression.",
    "Return to clinic in four weeks to review knee radiograph results and orthopedic referral.",
    "Follow up with nephrology clinic in two months for chronic kidney disease staging review.",
    "Return immediately if you develop facial swelling, lip edema, or difficulty breathing.",
    "Schedule follow-up visit in twelve weeks for routine medication titration and laboratory panel.",
    "Call the clinic immediately if you experience dark tea-colored urine or jaundice.",
    "Return in two weeks to re-evaluate rash; discontinue topical cream if burning sensation worsens.",
    "Follow up with neurology clinic in four to six weeks for evaluation of recurring tremors.",
    "Schedule repeat fasting lipid panel in twelve weeks following therapeutic lifestyle changes.",
    "Return to clinic in five days if productive cough does not improve or turns rust-colored.",
    "Call the physician on call if blood glucose drops below 70 mg/dL with associated sweating.",
    "Schedule annual eye examination with optometrist within the next thirty days.",
    "Return to urgent care if you experience sudden dizziness, fainting, or loss of balance.",
    "Follow up in clinic in six months for routine maintenance checkup and influenza vaccination.",
    "Seek emergency attention if you develop persistent abdominal pain radiating straight through to the back.",
    "Return for blood pressure check in two weeks; no appointment needed at nurse station.",
    "Schedule follow-up appointment in one month to review physical therapy progress report.",
    "Call clinic promptly if you notice any new skin lesions with irregular borders or color changes.",
    "Return to clinic in two months for repeat serum TSH to assess levothyroxine dosage adequacy.",
    "Follow up in four weeks for formal reassessment of sleep quality and insomnia symptoms.",
    "Return immediately if you experience severe sudden shortness of breath or hemoptysis."
]


def generate_dataset():
    data_dir = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "ml", "data"))
    os.makedirs(data_dir, exist_ok=True)

    all_data = []
    for s in SYMPTOMS:
        all_data.append({"sentence": s, "label": "symptom"})
    for s in MEDICAL_HISTORY:
        all_data.append({"sentence": s, "label": "medical_history"})
    for s in EXAMINATION:
        all_data.append({"sentence": s, "label": "examination"})
    for s in TREATMENT_PLAN:
        all_data.append({"sentence": s, "label": "treatment_plan"})
    for s in FOLLOW_UP:
        all_data.append({"sentence": s, "label": "follow_up"})

    print(f"Total synthetic clinical sentences generated: {len(all_data)}")

    # Save full dataset
    full_path = os.path.join(data_dir, "clinical_sentences.csv")
    with open(full_path, "w", newline="", encoding="utf-8") as f:
        writer = csv.DictWriter(f, fieldnames=["sentence", "label"])
        writer.writeheader()
        writer.writerows(all_data)

    # Fixed seed train/validation/test split: 70% train, 15% val, 15% test
    sentences = [d["sentence"] for d in all_data]
    labels = [d["label"] for d in all_data]

    X_train, X_temp, y_train, y_temp = train_test_split(
        sentences, labels, test_size=0.30, random_state=42, stratify=labels
    )
    X_val, X_test, y_val, y_test = train_test_split(
        X_temp, y_temp, test_size=0.50, random_state=42, stratify=y_temp
    )

    print(f"Split sizes: Train={len(X_train)}, Val={len(X_val)}, Test={len(X_test)}")

    def save_split(filename, X, y):
        p = os.path.join(data_dir, filename)
        with open(p, "w", newline="", encoding="utf-8") as f:
            writer = csv.DictWriter(f, fieldnames=["sentence", "label"])
            writer.writeheader()
            for s, l in zip(X, y):
                writer.writerow({"sentence": s, "label": l})

    save_split("train.csv", X_train, y_train)
    save_split("val.csv", X_val, y_val)
    save_split("test.csv", X_test, y_test)

    # Compute SHA-256 hashes of splits
    with open(os.path.join(data_dir, "train.csv"), "rb") as f:
        train_hash = hashlib.sha256(f.read()).hexdigest()

    # Generate Labelling Guide
    guide_path = os.path.join(data_dir, "labelling_guide.md")
    guide_content = f"""# MediScribe AI - Clinical Sentence Classification Labelling Guide

> **DATASET GOAL & ARCHITECTURE:**  
> This dataset provides {len(all_data)} synthetic clinical sentences balanced across 5 canonical sections of a standard clinical consultation record (SOAP / clinical summary structure).  
> Fixed Random Seed: `42` | Train (70%, n={len(X_train)}) | Validation (15%, n={len(X_val)}) | Test (15%, n={len(X_test)})  
> Training Data SHA-256 Hash: `{train_hash}`

---

## 1. Section Taxonomy and Annotation Criteria

### Class 1: `symptom` (Subjective Chief Complaint & HPI)
- **Definition**: Subjective experiences, symptoms, duration, intensity, or complaints verbalized by the patient.
- **Key Indicators**: "complains of", "reports persistent", "feels scratchy", "pain radiating", "shortness of breath", "nausea", "headache".
- **Boundary Rule**: Does not include doctor-observed signs (which belong in `examination`) or prior illnesses (which belong in `medical_history`).

### Class 2: `medical_history` (Past Medical, Surgical & Family History)
- **Definition**: Historical conditions, chronic diagnoses, past surgeries, family medical predispositions, and long-term medications predating the current visit.
- **Key Indicators**: "history of", "diagnosed ... years ago", "underwent ... in 2018", "family history positive for", "penicillin allergy".
- **Boundary Rule**: Current acute presentation symptoms belong to `symptom`, not `medical_history`.

### Class 3: `examination` (Objective Physical Findings)
- **Definition**: Objective physical exam findings, vital signs, auscultation, palpation, and clinical maneuvers performed by the clinician.
- **Key Indicators**: "lungs are clear to auscultation", "heart regular rate and rhythm", "blood pressure measured at", "pupils are equal and reactive", "abdomen soft non-tender".
- **Boundary Rule**: Patient self-reported signs without clinical confirmation remain in `symptom`.

### Class 4: `treatment_plan` (Pharmacologic & Non-Pharmacologic Management)
- **Definition**: Therapeutic orders, newly initiated medications, dose adjustments, vaccinations, lifestyle advice, diagnostic lab orders, and referrals.
- **Key Indicators**: "prescribe ...", "initiate ...", "increase dose to", "apply topical", "order complete blood count", "recommend hydration".
- **Boundary Rule**: Scheduling future checkups belongs in `follow_up`.

### Class 5: `follow_up` (Disposition & Safety-Netting)
- **Definition**: Instructions on when to return, future clinic visits, red-flag return precautions, and monitoring milestones.
- **Key Indicators**: "follow up in clinic in ...", "return immediately if ...", "schedule repeat ... in 3 months", "call nurse triage line if".
- **Boundary Rule**: Initial prescription instructions belong to `treatment_plan`.

---

## 2. Ethical and Regulatory Annotation Integrity
1. **Synthetic Patient Safeguard**: All 325 sentences represent synthetic, de-identified clinical dialogues.
2. **Deterministic Partitions**: Data splits are stratified by class to prevent class imbalance skew.
3. **Zero Data Leakage**: Vectorizer vocabulary and classifier parameters are fit exclusively on `train.csv`.
"""
    with open(guide_path, "w", encoding="utf-8") as f:
        f.write(guide_content)

    print("Generated clinical_sentences.csv, train.csv, val.csv, test.csv, and labelling_guide.md successfully.")


if __name__ == "__main__":
    generate_dataset()
