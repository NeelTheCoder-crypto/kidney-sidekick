Kidney Sidekick – Product Requirements Document (PRD)
Slogan: Kidney-safe meals, wherever you eat.
 Format: Technical / Markdown (developer friendly)
 Platforms: iOS + Android
 Business Model: Free
 Tone: Simple, friendly, medically trustworthy

1. Executive Summary
Kidney Sidekick is a mobile application that helps Chronic Kidney Disease (CKD) patients make safer food choices using AI-powered food evaluations, personalized nutrient thresholds, meal planning, restaurant menu analysis, and simplified lab report interpretation.
The app adapts recommendations based on CKD stage, dialysis type, comorbidities, age, preferences, exclusions, and user-specific nutrient thresholds.

2. Product Goals & Success Metrics
Goals
Provide personalized CKD-safe guidance for everyday food decisions.


Reduce dietary confusion among patients and caregivers.


Improve adherence to kidney-friendly nutrition.


Provide accessible, senior-friendly, voice-first interactions.


Offer simple explanations of lab results.


Success Metrics
DAU for Food Checker & Meal Planner


% of users completing onboarding


AI safety accuracy (clinically validated)


Reduction in unsafe nutrient overages


CSAT ≥ 4.6



3. Target Users
CKD Stage 1–5 patients


Dialysis patients (hemodialysis, peritoneal, home dialysis)


Older adults needing simplified UI or voice-first access


Patients with comorbidities: diabetes, hypertension, heart disease, gout


Caregivers assisting CKD patients



4. User Personas
Linda – Stage 4 CKD, Age 68
Unsure what she can eat


Eats out often


Needs voice interaction due to arthritis


Samir – Stage 3b CKD + Diabetes, Age 55
Tech comfortable


Needs structured meal planning


Wants a weekly shopping list


Carmen – Dialysis, Age 72
Needs fluid tracking


Wants simple lab-report explanations


Raj – Stage 2 CKD, Age 45 (High Potassium Needs Example)
Needs more potassium due to low serum potassium (hypokalemia)


Works out regularly and eats higher-potassium foods (bananas, spinach)


Wants alerts if foods are below his daily potassium target


Uses the app to ensure CKD-safe potassium intake while meeting his higher dietary needs



5. User Onboarding & Personalization
5.1 Personalization Inputs (Updated)
CKD stage (required)


Dialysis type (optional, nullable)


Comorbidities (array, optional)


Age / gender / height / weight (required)


Top 3 preferred cuisines (optional) → allows AI to suggest tasty CKD-safe meals from user’s favorite cuisines; stored as JSON array with ranking:


[
 {"cuisine_name": "Italian", "priority_rank": 1},
 {"cuisine_name": "Indian", "priority_rank": 2},
 {"cuisine_name": "Mexican", "priority_rank": 3}
]
Diet requirements (high/normal/low, default = normal)


Nutrient thresholds (defaults from NKF/KDOQI guidelines, user-adjustable)


Food exclusions (array, optional)


Username (required)



6. Core Features
6.1 Food Checker (Flagship)
Users ask “Can I eat ___?”


AI evaluates nutrients, exclusions, CKD stage rules, comorbidities


Traffic-light system: Green / Yellow / Red


Portion guidance + reasoning


Restaurant Mode: Evaluates entire menu automatically


6.2 Meal Planner (Updated)
Daily / weekly CKD-safe meals


3 meals + snacks


Ingredient lists


Meal swap feature


Auto-generated shopping list


Interactive Recipe Q&A:
Users can ask questions about any recipe via typing or voice, including:


How to make the recipe


Ingredient substitutions


How to lower spice, sodium, or other nutrients


AI provides CKD-safe, personalized guidance based on nutrient thresholds, dietary restrictions, and comorbidities


Responses include step-by-step instructions, safe substitutions, or recipe modifications


Notes: meal_id can be nullable for generic recipe questions


Meal Preference Features:
Users can like or dislike meals


Liked meals saved in Favorites / Liked Meals history


AI uses liked meals to learn preferences and recommend similar meals


Users can regenerate a meal:


Same meal type with new variation of recipe steps


Optional: maintain cuisine type or allow cuisine swap


Cuisine-Based Recommendations:
Meal Planner leverages Top 3 preferred cuisines to prioritize recipes that are both tasty and CKD-safe


Offline & Performance Considerations:
Cache last used meals / recommendations for offline mode


Meal preference & cuisine updates scale to 50k concurrent users with <1s latency


6.3 Diet Logger
Log food, snacks, and fluids


Voice logging


Calculates daily totals


Warnings when approaching limits


6.4 Shopping List
Auto-generated from Meal Planner


Manual additions


“Check-off” mode


Organized by category


6.5 Report Card Analyzer
OCR extracts labs


Simple explanations


Trend comparisons


Optional updates to personalization



7. Descriptive Wireframes (Text-Based)
Home Screen: Greeting, navigation to core features


Food Checker: Input + microphone, result card, safety color, portion guidance


Restaurant Mode: Search restaurant, menu categories, item safety ratings


Meal Planner: Weekly calendar, daily meals, recipe details, swap meals, interactive recipe Q&A box, like/dislike buttons, Favorites view, regenerate meal button, cuisine-based suggested recipes


Diet Logger: Progress rings, quick-add, voice logging


Report Card Analyzer: Upload, preview, AI insights, trend chart



8. Non-Functional Requirements
8.1 Performance
AI responses < 2.5 seconds


OCR < 5 seconds


Recipe Q&A responses < 2.5 seconds


Meal preference & cuisine update responses < 1 second


Scaling: 50k concurrent users


8.2 Security
Cloud storage


Encrypted storage for sensitive data (labs, thresholds)


Future HIPAA compliance


8.3 Accessibility
Large text


High contrast


Voice input/output


Senior-friendly navigation


Screen-reader friendly buttons (like/dislike, regenerate, swap)



9. Technical Architecture Overview
9.1 Architecture Components
Personalization Engine


Nutrient Evaluator


Restaurant Menu Evaluator


Meal Planning Engine


Diet Logging Engine


Lab OCR + Interpretation


Voice Interface Layer


Database Layer


Meal Preference Learning Module (weighted by recency)


Cuisine Recommendation Engine


9.2 High-Level Data Model
Users


Preferences


Nutrient thresholds


Exclusions


Daily logs


Meals / ingredients


Restaurant menus


Lab reports


AI insights


Liked / Disliked Meals history


Top 3 Cuisines



10. Database Schema (Complete & Final)
Changes / clarifications highlighted:
top_cuisines JSON format includes priority_rank


Recipe Q&A Logs.meal_id nullable for generic questions


Meal regeneration clarified in notes


10.1 Users
Field
Type
Null
Key
Description
user_id
UUID
NO
PK
Unique user identifier
username
VARCHAR(50)
NO


Display name
email
VARCHAR(100)
NO


User email
password_hash
VARCHAR(256)
NO


Hashed password
date_of_birth
DATE
NO


User DOB
gender
ENUM('male','female','other')
NO


Gender
height_cm
FLOAT
NO


Height in cm
weight_kg
FLOAT
NO


Weight in kg
ckd_stage
INT
NO


CKD stage 1–5
dialysis_type
ENUM('hemodialysis','peritoneal','home','none')
YES


Nullable
created_at
TIMESTAMP
NO


Account creation time
updated_at
TIMESTAMP
NO


Last updated


10.2 Comorbidities
Field
Type
Null
Key
Description
comorbidity_id
UUID
NO
PK
Unique ID
user_id
UUID
NO
FK → Users(user_id)
Owner user
comorbidity_name
VARCHAR(50)
NO


e.g., Diabetes, Hypertension
severity
ENUM('mild','moderate','severe')
YES


Optional
created_at
TIMESTAMP
NO


Record creation
updated_at
TIMESTAMP
NO


Last updated


10.3 Preferences
Field
Type
Null
Key
Description
preference_id
UUID
NO
PK
Unique ID
user_id
UUID
NO
FK → Users(user_id)
Owner user
diet_type
ENUM('high','normal','low')
NO


Protein/calories target
fluid_limit_ml
INT
YES


Daily fluid allowance
top_cuisines
JSON
YES


Stores top 1–3 cuisine choices (e.g., Italian, Indian)
created_at
TIMESTAMP
NO


Record creation
updated_at
TIMESTAMP
NO


Last updated


10.4 Food Exclusions
Field
Type
Null
Key
Description
exclusion_id
UUID
NO
PK
Unique ID
user_id
UUID
NO
FK → Users(user_id)
Owner user
food_item
VARCHAR(100)
NO


Excluded food
reason
VARCHAR(255)
YES


Allergy, taste, etc.
created_at
TIMESTAMP
NO


Record creation
updated_at
TIMESTAMP
NO


Last updated


10.5 Daily Logs
Field
Type
Null
Key
Description
log_id
UUID
NO
PK
Unique log ID
user_id
UUID
NO
FK → Users(user_id)
Owner user
log_date
DATE
NO


Day of log
total_calories
FLOAT
YES


Daily calories
total_protein_g
FLOAT
YES


Daily protein
total_potassium_mg
FLOAT
YES


Daily potassium
total_sodium_mg
FLOAT
YES


Daily sodium
total_phosphorus_mg
FLOAT
YES


Daily phosphorus
total_fluid_ml
FLOAT
YES


Daily fluid intake
created_at
TIMESTAMP
NO


Record creation
updated_at
TIMESTAMP
NO


Last updated


10.6 Logged Foods
Field
Type
Null
Key
Description
logged_food_id
UUID
NO
PK
Unique entry ID
log_id
UUID
NO
FK → Daily Logs(log_id)
Parent daily log
meal_type
ENUM('breakfast','lunch','dinner','snack')
NO


Meal category
food_name
VARCHAR(100)
NO


Name of food
quantity
FLOAT
YES


Quantity in grams/ml
calories
FLOAT
YES


Energy
protein_g
FLOAT
YES


Protein
potassium_mg
FLOAT
YES


Potassium
sodium_mg
FLOAT
YES


Sodium
phosphorus_mg
FLOAT
YES


Phosphorus
fluid_ml
FLOAT
YES


Fluid content
created_at
TIMESTAMP
NO


Record creation
updated_at
TIMESTAMP
NO


Last updated


10.7 Meals
Field
Type
Null
Key
Description
meal_id
UUID
NO
PK
Unique meal ID
meal_name
VARCHAR(100)
NO


Meal title
meal_type
ENUM('breakfast','lunch','dinner','snack')
NO


Meal type
cuisine_type
VARCHAR(50)
YES


Cuisine type
calories
FLOAT
YES


Total calories
protein_g
FLOAT
YES


Total protein
potassium_mg
FLOAT
YES


Total potassium
sodium_mg
FLOAT
YES


Total sodium
phosphorus_mg
FLOAT
YES


Total phosphorus
fluid_ml
FLOAT
YES


Fluid
ingredients
JSON
YES


Array of ingredients with quantities/nutrients
recipe_steps
JSON
YES


Step-by-step instructions
created_at
TIMESTAMP
NO


Record creation
updated_at
TIMESTAMP
NO


Last updated


10.8 Ingredients (Optional Normalized Table)
Field
Type
Null
Key
Description
ingredient_id
UUID
NO
PK
Unique ID
meal_id
UUID
NO
FK → Meals(meal_id)
Parent meal
ingredient_name
VARCHAR(100)
NO


Name
quantity
FLOAT
YES


Quantity in grams/ml
unit
VARCHAR(20)
YES


e.g., grams, tsp
nutrient_info
JSON
YES


Nutrient breakdown


10.9 Shopping List
Field
Type
Null
Key
Description
shopping_list_id
UUID
NO
PK
Unique ID
user_id
UUID
NO
FK → Users(user_id)
Owner
list_date
DATE
NO


Date of list
items
JSON
YES


Array of items with name, quantity, category, checked flag
created_at
TIMESTAMP
NO


Record creation
updated_at
TIMESTAMP
NO


Last updated


10.10 Restaurant Menus / Menu Items
Field
Type
Null
Key
Description
restaurant_id
UUID
NO
PK
Restaurant ID
restaurant_name
VARCHAR(100)
NO


Name
menu_item_id
UUID
NO
PK
Menu item ID
menu_item_name
VARCHAR(100)
NO


Name
meal_type
ENUM('breakfast','lunch','dinner','snack')
YES


Category
nutrient_info
JSON
YES


Calories, protein, potassium, sodium, phosphorus, fluid
ckd_safe_rating
ENUM('Green','Yellow','Red')
YES


Safety rating
created_at
TIMESTAMP
NO


Record creation
updated_at
TIMESTAMP
NO


Last updated


10.11 Lab Reports
Field
Type
Null
Key
Description
lab_report_id
UUID
NO
PK
Unique ID
user_id
UUID
NO
FK → Users(user_id)
Owner
upload_date
TIMESTAMP
NO


Upload timestamp
lab_date
DATE
NO


Actual lab test date
lab_type
VARCHAR(50)
NO


e.g., potassium, creatinine
value
FLOAT
NO


Lab value
unit
VARCHAR(20)
YES


Unit of measurement
reference_range
VARCHAR(50)
YES


Normal range
trend_analysis
JSON
YES


Previous values and trend
ocr_text
TEXT
YES


OCR extracted raw text
created_at
TIMESTAMP
NO


Record creation
updated_at
TIMESTAMP
NO


Last updated


10.12 AI Insights
Field
Type
Null
Key
Description
insight_id
UUID
NO
PK
Unique ID
user_id
UUID
NO
FK → Users(user_id)
Owner
insight_type
ENUM('food_check','meal_plan','lab_analysis','recipe_QA')
NO


Type
content
JSON
NO


Detailed AI output
created_at
TIMESTAMP
NO


Timestamp
updated_at
TIMESTAMP
NO


Last updated


10.13 Maker-Checker Audit Logs
Field
Type
Null
Key
Description
audit_id
UUID
NO
PK
Unique ID
maker_output
JSON
NO


AI-generated suggestion
checker_output
JSON
NO


Validated result
action_taken
ENUM('displayed','adjusted','flagged')
NO


Resolution
timestamp
TIMESTAMP
NO


Action time
user_id
UUID
NO
FK → Users(user_id)
User owner


10.14 Recipe Q&A Logs
Field
Type
Null
Key
Description
qa_id
UUID
NO
PK
Unique ID
user_id
UUID
NO
FK → Users(user_id)
Owner
meal_id
UUID
NO
FK → Meals(meal_id)
Linked meal
question_text
TEXT
NO


User question
answer_text
TEXT
NO


AI answer
timestamp
TIMESTAMP
NO


Creation timestamp


10.15 Meal Preference Logs
Field
Type
Null
Key
Description
preference_log_id
UUID
NO
PK
Unique ID
user_id
UUID
NO
FK → Users(user_id)
Owner
meal_id
UUID
NO
FK → Meals(meal_id)
Liked/Disliked meal
liked
BOOLEAN
NO


True = like, False = dislike
timestamp
TIMESTAMP
NO


Action timestamp


10.16 Cuisine Preferences
Field
Type
Null
Key
Description
cuisine_pref_id
UUID
NO
PK
Unique ID
user_id
UUID
NO
FK → Users(user_id)
Owner
cuisine_name
VARCHAR(50)
NO


Cuisine name
priority_rank
INT
NO


1 = top, 3 = lowest among top 3
timestamp
TIMESTAMP
NO


Creation timestamp




11. NKF/KDOQI Dietary Guideline Logic & Personalization Engine
11.1 Purpose
Automatically set default nutrient thresholds based on CKD stage, dialysis type, comorbidities, and weight


Allow users to select high / normal / low for protein, calories, potassium, phosphorus, sodium, and fluid


Ensure AI Food Checker evaluates foods safely and gives correct traffic-light feedback


Leverage cuisine preferences to suggest tasty CKD-safe meals


11.2 Protein Guidelines (NKF)
CKD Stage
NKF Recommendation
Daily Protein Level
1–3
0.6–0.8 g/kg/day
Low / Normal / High relative to 0.6–0.8
4
~0.6 g/kg/day
Low / Normal / High relative to 0.6
5 (no dialysis)
0.55–0.60 g/kg/day
Low / Normal / High relative to 0.55–0.60
Dialysis
1.0–1.2 g/kg/day
Low / Normal / High relative to 1.0–1.2


App calculates user-specific limit using weight (kg × g/kg/day). Default = median value.

11.3 Sodium Guidelines
NKF: ≤ 2,300 mg/day for all CKD stages


Default tracking relative to 2,300 mg cap


11.4 Potassium Guidelines
Individualized based on labs


Hyperkalemia risk → 2,000–3,000 mg/day


Normal potassium → 2,000–4,000 mg/day


Dialysis → 2,000–3,000 mg/day


AI adjusts traffic-light based on daily intake + lab trends


11.5 Phosphorus Guidelines
Non-dialysis CKD → 800–1,000 mg/day


Dialysis → individualized, modified by serum PTH and labs


11.6 Fluid Guidelines
CKD (no dialysis): unrestricted unless edema, HF, or labs indicate


Hemodialysis: 500–1,000 mL/day + urine output


Peritoneal dialysis: more flexible


App calculates remaining allowance based on logged intake


11.7 Logic Engine Behavior
Default Assignment: thresholds from NKF guidelines


High/Normal/Low Mapping:


High = +20% above median NKF value


Normal = median


Low = –20% below median


User Overrides: allowed


Comorbidity Adjustments: stricter carb/protein/sodium handling


Lab-Driven Adjustments: AI updates thresholds if safe (requires consent)


Food Checker Integration: evaluates items against daily intake, thresholds, exclusions, comorbidities


Traffic-light logic: Green <80%, Yellow 80–100%, Red >100%


Recipe Q&A Integration: AI evaluates recipe questions against nutrient thresholds, dietary restrictions, comorbidities


Meal Preference Learning: AI tracks liked/disliked meals, recommends similar CKD-safe meals, and updates Meal Planner suggestions dynamically


11.8 Maker-Checker Validation Model
Purpose: ensures all AI-generated recommendations are verified before display


Scope: Food Checker evaluations, Meal Planner recommendations, Lab Analyzer interpretations, Recipe Q&A suggestions


Implementation: Maker generates recommendations; Checker validates against thresholds, user-specific settings, lab adjustments, comorbidity modifications; flags unsafe outputs


Resolution Workflow: pass → display; flagged → auto-adjust or mark “Review Needed”


Integration: embedded in Logic Engine workflow; validation <500ms; audit logs maintained


Benefits: minimizes risk, supports safe overrides, adds layer for future HIPAA compliance


11.9 Example Scenarios
CKD Stage 4, weight 70kg, Normal Protein → 0.6 × 70 = 42g/day


Logs breakfast → AI tracks remaining protein


Orders at restaurant → menu items flagged green/yellow/red


Lab potassium slightly high → AI reduces daily potassium limit


Raj (Stage 2, high potassium needs) → AI ensures foods meet higher potassium target safely


User asks Recipe Q&A: “Can I substitute almond milk for dairy?” → AI provides CKD-safe substitution recommendation


User likes a meal → AI remembers preferences and recommends similar meals


User regenerates a meal → new CKD-safe variation is provided


Additional Notes:
Meal Preference Learning: weighted by recent likes


Food Checker & Recipe Q&A: integrate thresholds, exclusions, comorbidities


Maker-Checker ensures AI suggestions are verified


Offline caching included for Food Checker & Meal Planner


Security: encrypted storage for labs, thresholds
12. AI Integration Details
12.1 AI Models & Tasks
Task
Model / API
Notes
Nutrient Evaluation
Custom ML classifier / rule-based + AI API
Evaluates food items against CKD thresholds, exclusions, comorbidities. Outputs safety color, portion guidance.
Recipe Suggestions
GPT-like or transformer model
Generates CKD-safe recipe steps, substitutions, and modifications.
Lab Trend Analysis
Time-series ML / regression model
Evaluates lab OCR results for trends; adjusts nutrient limits.

12.2 Input / Output JSON Schemas
Food Checker Request
{
 "user_id": "UUID",
 "food_name": "string",
 "quantity": "float",
 "meal_type": "breakfast|lunch|dinner|snack"
}
Food Checker Response
{
 "food_name": "string",
 "safety_rating": "Green|Yellow|Red",
 "nutrient_breakdown": {
   "calories": "float",
   "protein_g": "float",
   "potassium_mg": "float",
   "sodium_mg": "float",
   "phosphorus_mg": "float",
   "fluid_ml": "float"
 },
 "portion_guidance": "string",
 "explanation": "string"
}
Recipe QA Request / Response – similar structure, includes meal_id optional.
Lab Trend Analysis Response
{
 "lab_type": "potassium|creatinine|phosphorus|sodium",
 "current_value": "float",
 "unit": "string",
 "trend": "increasing|decreasing|stable",
 "recommendation": "string",
 "alert_level": "normal|warning|critical"
}
12.3 On-device vs Cloud
Food Checker & Meal Planner: Cloud-first for AI model, lightweight caching for offline use.


Recipe QA: Cloud AI.


Lab OCR: On-device for speed, cloud for verification & trend analysis.



13. Lab OCR & Trend Analysis
OCR Pipeline
Input: uploaded lab report image (PNG, JPEG, PDF).


Steps:


Preprocess image (grayscale, deskew, denoise).


OCR text extraction (Tesseract / ML OCR model).


Lab value parsing (regex + ML entity recognition).


Unit normalization (mg/dL, mmol/L, mEq/L).


Trend computation over previous values.


Edge Cases
Handwritten lab notes → flag low-confidence OCR results.


Multiple units → normalize to standard units.


Unreadable scans → return ocr_status: "failed" and prompt user to retry.


Output JSON Example
{
 "lab_report_id": "UUID",
 "user_id": "UUID",
 "lab_values": [
   {"lab_type": "potassium", "value": 4.8, "unit": "mmol/L"},
   {"lab_type": "creatinine", "value": 1.2, "unit": "mg/dL"}
 ],
 "trend_analysis": [
   {"lab_type": "potassium", "trend": "increasing", "alert_level": "warning"}
 ],
 "ocr_status": "success|failed",
 "recommendations": "Adjust potassium intake to avoid hyperkalemia."
}

14. API / Backend Design
14.1 Core Endpoints
Endpoint
Method
Description
/auth/register
POST
Register new user
/auth/login
POST
Login / JWT token
/logs/daily
GET / POST
Retrieve or submit daily diet log
/meals
GET / POST
Fetch meal planner / save meal
/food/check
POST
Food Checker evaluation
/recipe/qa
POST
Recipe Q&A
/labs/upload
POST
Upload lab report image
/labs/trends
GET
Return lab trend analysis
/ai/insights
GET
Fetch AI-generated insights for user
/preferences
GET / POST
Get or update user preferences
/shopping/list
GET / POST
Fetch / update shopping list

Authentication: JWT tokens, TLS enforced.
 Rate limiting: 100 requests/min per user.

15. Testing & Validation
15.1 AI Thresholds & Nutrient Calculations
Verify correct traffic-light evaluation for borderline nutrient values.


Validate meal suggestions against NKF/KDOQI thresholds.


Ensure user overrides are respected.


15.2 Maker-Checker Validation
Test cases:


High potassium user with borderline food → AI flags Yellow, Checker confirms.


Dialysis patient with fluid restrictions → AI calculates remaining allowance correctly.


Recipe QA substitution does not violate exclusions.


15.3 Lab OCR & Trend Analysis
Test edge cases: unreadable scans, handwritten notes, mixed units.


Validate trend computations over multiple lab entries.


Confirm alert levels match clinical thresholds.


15.4 Performance / Load Testing
AI responses < 2.5s


OCR < 5s


Meal planner / preference updates < 1s


15.5 Security / Compliance Testing
Ensure sensitive data encrypted in transit & at rest.


Audit logs for Maker-Checker maintained for future HIPAA compliance.



