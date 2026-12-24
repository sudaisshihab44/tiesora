/**
 * AI Extraction Engine
 * 
 * Transforms processed PDF content into structured family data using AI.
 * Handles person extraction, relationship inference, conflict detection,
 * and confidence scoring.
 * 
 * Key Features:
 * - Multi-generation family tree parsing
 * - Multiple spouse detection
 * - Adoption relationship identification
 * - Generation label preservation (A, B, C or I, II, III)
 * - Duplicate person detection
 * - Confidence scoring for all extractions
 * - Historical context preservation
 */

import type { 
  ProcessedPage 
} from './pdfProcessor';
import type { 
  ExtractedFamilyMember, 
  ExtractedRelationship,
  ImportConflict,
  Gender,
  LivingStatus
} from '../types';
import { supabase } from './supabase';

// â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
// TYPES
// â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

interface RawExtractedPerson {
  full_name: string;
  display_name?: string;
  generation_label?: string; // 'A', 'B', 'C' or 'I', 'II', 'III'
  generation_level?: number;
  gender?: Gender;
  birth_year?: number;
  birth_date?: string;
  birth_place?: string;
  death_year?: number;
  death_date?: string;
  death_place?: string;
  living_status?: LivingStatus;
  child_number?: number; // Position among siblings
  branch?: string; // e.g., 'Kunigal', 'Maternal'
  biography?: string;
  source_pages: number[];
  confidence: number; // 0.0 to 1.0
}

interface RawExtractedRelationship {
  source_name: string;
  target_name: string;
  type:
    | 'parent' | 'spouse' | 'child' | 'sibling' | 'adoptive_parent' | 'adopted_child'
    | 'step_parent' | 'partner' | 'guardian';
  marriage_year?: number;
  marriage_date?: string;
  marriage_place?: string;
  divorce_date?: string;
  is_adoptive?: boolean;
  spouse_number?: number; // 1st wife, 2nd wife, etc.
  source_pages: number[];
  confidence: number;
  notes?: string;
}

interface ExtractionResult {
  people: RawExtractedPerson[];
  relationships: RawExtractedRelationship[];
  generation_structure: {
    label: string;
    level: number;
    count: number;
  }[];
  branches: string[];
  document_notes: string;
}

// â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
// AI EXTRACTION PROMPT ENGINEERING
// â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

// The database refuses a whole batch over one odd value, so anything it would
// not accept is cleaned or left empty here.

/** A real date as YYYY-MM-DD (a bare year becomes 1 January), or null. */
function isoDateOrNull(value?: unknown): string | null {
  const match = /^(\d{4})(?:-(\d{1,2})-(\d{1,2}))?$/.exec(String(value ?? '').trim());
  if (!match) return null;
  const [, year, month = '1', day = '1'] = match;
  const date = `${year}-${month.padStart(2, '0')}-${day.padStart(2, '0')}`;
  const parsed = new Date(`${date}T00:00:00Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().startsWith(date) ? date : null;
}

/** The AI wrote something in a date field that is not a date. */
const unreadableDate = (value: unknown) =>
  Boolean(value) && !/^(null|unknown|n\/?a|-)$/i.test(String(value).trim()) && !isoDateOrNull(value);

const wholeNumber = (value: unknown): number | null =>
  Number.isInteger(Number(value)) && Number(value) > 0 ? Number(value) : null;

const confidenceScore = (value: unknown): number =>
  Number(value) > 0 ? Math.min(1, Number(value)) : 0.7;

const pageNumbers = (value: unknown): number[] =>
  (Array.isArray(value) ? value : []).map(Number).filter(n => Number.isInteger(n) && n > 0);

const word = (value: unknown) => String(value ?? '').trim().toLowerCase();

const GENDERS: Record<string, Gender> = {
  male: 'male', m: 'male', female: 'female', f: 'female', other: 'other', unspecified: 'unspecified',
};

const LIVING: Record<string, LivingStatus> = {
  living: 'living', alive: 'living', deceased: 'deceased', dead: 'deceased', unknown: 'unknown',
};

/** "A.1"/"A" -> 1, "B.2" -> 2, etc. */
function generationLevelFromLabel(label?: string | null): number | undefined {
  if (!label) return undefined;
  const match = String(label).trim().match(/^([A-Za-z])/);
  if (!match) return undefined;
  const level = match[1].toUpperCase().charCodeAt(0) - 64;
  return level >= 1 && level <= 26 ? level : undefined;
}

function buildExtractionPrompt(pages: ProcessedPage[], documentType: 'text' | 'diagram' | 'mixed'): string {
  const combinedText = pages
    .map(p => {
      const content = p.extractedText || p.ocrText || '';
      const diagramInfo = p.diagramAnalysis ? `\n[DIAGRAM ANALYSIS]\n${p.diagramAnalysis}` : '';
      return `=== PAGE ${p.pageNumber} ===\n${content}${diagramInfo}`;
    })
    .join('\n\n');


  return `You are an expert genealogist analyzing a family tree document. Your task is to extract ALL family members and their relationships with high accuracy.

DOCUMENT CONTENT:
${combinedText}

EXTRACTION RULES:

1. **People Extraction**:
   - Extract EVERY person mentioned with their full name
   - Preserve generation labels EXACTLY as written (e.g., "A", "B", "C" or "I", "II", "III", or "Gen 1", "Gen 2")
   - Extract birth/death years when visible (be conservative, mark as null if uncertain)
   - Infer gender ONLY when clearly indicated (names, relationships, pronouns)
   - Note child position if numbered (e.g., "eldest", "2nd child", "youngest")
   - Preserve branch labels (e.g., "Kunigal Branch", "Maternal Line")
   - Mark living status based on death date presence

2. **Relationship Extraction**:
   - Extract parent-child relationships explicitly stated
   - Identify spouse/marriage relationships
   - Note multiple marriages with spouse numbering (1st wife, 2nd wife)
   - Mark adoptive relationships distinctly
   - Infer sibling relationships from shared parents
   - Note relationship context (e.g., "married in 1950", "divorced")

3. **Special Cases**:
   - **Multiple Spouses**: List separately with spouse_number (1, 2, 3...)
   - **Adoptions**: Set is_adoptive = true and type = 'adoptive_parent' or 'adopted_child'
   - **Missing Information**: Use null, never guess
   - **Ambiguous Names**: Include variations in notes
   - **Contradictions**: Flag with lower confidence scores

4. **Confidence Scoring**:
   - 0.95-1.0: Explicitly stated, clear, no ambiguity
   - 0.80-0.94: Strong inference, consistent with context
   - 0.60-0.79: Reasonable inference, some uncertainty
   - 0.40-0.59: Weak inference, significant uncertainty
   - <0.40: Highly uncertain, needs manual review

5. **Page Tracking**:
   - Record ALL page numbers where each person/relationship appears
   - This helps admins verify information against source

RESPONSE FORMAT:

Return valid JSON with this EXACT structure (no markdown, no code blocks, just JSON):

{
  "people": [
    {
      "full_name": "string (REQUIRED)",
      "display_name": "string or null",
      "generation_label": "string or null (e.g., 'A', 'I', 'Gen 1')",
      "generation_level": number or null (1 for oldest generation),
      "gender": "male" | "female" | "unspecified" | null,
      "birth_year": number or null,
      "birth_date": "YYYY-MM-DD or null",
      "birth_place": "string or null",
      "death_year": number or null,
      "death_date": "YYYY-MM-DD or null",
      "death_place": "string or null",
      "living_status": "living" | "deceased" | "unknown",
      "child_number": number or null (position among siblings),
      "branch": "string or null (e.g., 'Kunigal')",
      "biography": "string or null (brief notes)",
      "source_pages": [array of page numbers],
      "confidence": 0.0 to 1.0
    }
  ],
  "relationships": [
    {
      "source_name": "string (parent or spouse A)",
      "target_name": "string (child or spouse B)",
      "type": "parent" | "spouse" | "child" | "sibling" | "adoptive_parent" | "adopted_child",
      "marriage_year": number or null,
      "marriage_date": "YYYY-MM-DD or null",
      "marriage_place": "string or null",
      "divorce_date": "YYYY-MM-DD or null",
      "is_adoptive": boolean,
      "spouse_number": number or null (1 for 1st wife, 2 for 2nd wife),
      "source_pages": [array of page numbers],
      "confidence": 0.0 to 1.0,
      "notes": "string or null"
    }
  ],
  "generation_structure": [
    {
      "label": "A",
      "level": 1,
      "count": 2
    }
  ],
  "branches": ["Kunigal", "Kempanhalli"],
  "document_notes": "Brief summary of document structure and any notable patterns"
}

CRITICAL: Return ONLY the JSON object. No additional text, no explanations, no markdown formatting.`;
}

// â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
// AI API INTEGRATION (Placeholder for Google Gemini)
// â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

async function callAIExtractionAPI(
  prompt: string,
  familyId: string,
  attempt = 1,
): Promise<ExtractionResult> {
  if (!supabase) {
    throw new Error('Supabase is not configured.');
  }

  const { data, error } = await supabase.functions.invoke('extract-family-pdf', {
    body: { familyId, prompt },
  });

  if (error) {
    let message = error.message;
    const context = (error as { context?: Response }).context;
    if (context && typeof context.text === 'function') {
      try {
        const bodyText = await context.text();
        if (bodyText) {
          try {
            const body = JSON.parse(bodyText);
            message = body?.error || bodyText;
          } catch {
            message = bodyText;
          }
        }
      } catch {
        // keep the original message
      }
    }

    // Gemini can return 429 (RPM) or 503 (high demand). Retry those instead
    // of losing the whole batch. Do not retry a Groq payload-size error.
    const isTransientRateLimit =
      /gemini[\s\S]*?(429|503|unavailable)/i.test(message) ||
      /groq[\s\S]*?(429|too many requests|rate limit)/i.test(message) ||
      /AI provider unavailable/i.test(message);

    if (isTransientRateLimit && attempt < 4) {
      const waitMs = attempt * 15_000;
      await new Promise((resolve) => setTimeout(resolve, waitMs));
      return callAIExtractionAPI(prompt, familyId, attempt + 1);
    }

    throw new Error(message);
  }

  const text = typeof data?.text === 'string' ? data.text : '';
  if (!text.trim()) {
    throw new Error('AI proxy returned an empty response.');
  }

  return parseExtractionResponse(text);
}

/**
 * Parse AI response into ExtractionResult.
 */
function parseExtractionResponse(text: string): ExtractionResult {
  
  // Try to extract JSON from the response
  // AI sometimes wraps JSON in markdown code blocks
  let jsonText = text.trim();
  
  // Remove markdown code blocks if present
  if (jsonText.startsWith('```json')) {
    jsonText = jsonText.substring(7);
  } else if (jsonText.startsWith('```')) {
    jsonText = jsonText.substring(3);
  }

  if (jsonText.endsWith('```')) {
    jsonText = jsonText.substring(0, jsonText.length - 3);
  }

  jsonText = jsonText.trim();

  // Parse JSON response
  let parsed;
  try {
    parsed = JSON.parse(jsonText);
  } catch {
    // The parser's own message quotes the text, which holds people's names.
    throw new Error('Failed to parse AI response as JSON');
  }

  const extractionResult: ExtractionResult = {
    people: parsed.people || [],
    relationships: parsed.relationships || [],
    generation_structure: parsed.generation_structure || [],
    branches: parsed.branches || [],
    document_notes: parsed.document_notes || '',
  };
  
  if (!Array.isArray(extractionResult.people)) {
    console.error(`âŒ [Parser] 'people' field is not an array:`, typeof extractionResult.people);
    extractionResult.people = [];
  }
  
  if (!Array.isArray(extractionResult.relationships)) {
    console.error(`âŒ [Parser] 'relationships' field is not an array:`, typeof extractionResult.relationships);
    extractionResult.relationships = [];
  }

  
  return extractionResult;
}

// â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
// POST-PROCESSING & VALIDATION
// â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

/**
 * Validate and normalize extracted person data
 */
function validatePerson(person: RawExtractedPerson): {
  valid: boolean;
  errors: string[];
  normalized: RawExtractedPerson;
} {
  const errors: string[] = [];
  const normalized = { ...person };

  // Required fields - ONLY full_name is truly required
  if (!person.full_name || person.full_name.trim().length < 2) {
    errors.push('Full name is required and must be at least 2 characters');
    return { valid: false, errors, normalized }; // Hard reject if no name
  }

  // Normalize name
  normalized.full_name = person.full_name.trim();
  normalized.display_name = person.display_name?.trim() || normalized.full_name;

  // Validate dates (but don't reject if invalid, just warn and fix)
  if (person.birth_year && (person.birth_year < 1000 || person.birth_year > new Date().getFullYear())) {
    normalized.birth_year = undefined;
  }

  if (person.death_year && (person.death_year < 1000 || person.death_year > new Date().getFullYear())) {
    normalized.death_year = undefined;
  }

  // Validate death after birth (reduce confidence but don't reject)
  if (person.birth_year && person.death_year && person.death_year < person.birth_year) {
    normalized.confidence = Math.max(0, person.confidence - 0.2);
  }

  // Infer living status if not set
  if (!normalized.living_status) {
    normalized.living_status = person.death_year || person.death_date ? 'deceased' : 'unknown';
  }

  // Validate confidence score
  if (person.confidence < 0 || person.confidence > 1) {
    normalized.confidence = Math.max(0, Math.min(1, person.confidence));
  }

  // Ensure source pages exist
  if (!normalized.source_pages || normalized.source_pages.length === 0) {
    normalized.source_pages = [1]; // Default to page 1 if missing
  }

  // Person is valid as long as they have a name
  return {
    valid: true,
    errors,
    normalized,
  };
}

/**
 * Validate extracted relationship
 */
function validateRelationship(
  relationship: RawExtractedRelationship,
  people: RawExtractedPerson[]
): {
  valid: boolean;
  errors: string[];
  normalized: RawExtractedRelationship;
} {
  const errors: string[] = [];
  const normalized = { ...relationship };

  // Validate names exist
  if (!relationship.source_name || !relationship.target_name) {
    errors.push('Both source and target names are required');
    return { valid: false, errors, normalized }; // Hard reject if missing names
  }

  // Check if people exist (fuzzy match)
  const sourceExists = people.some(p => 
    p.full_name.toLowerCase().includes(relationship.source_name.toLowerCase()) ||
    relationship.source_name.toLowerCase().includes(p.full_name.toLowerCase())
  );
  const targetExists = people.some(p => 
    p.full_name.toLowerCase().includes(relationship.target_name.toLowerCase()) ||
    relationship.target_name.toLowerCase().includes(p.full_name.toLowerCase())
  );

  if (!sourceExists) {
    errors.push(`Source person not found: ${relationship.source_name}`);
  }
  if (!targetExists) {
    errors.push(`Target person not found: ${relationship.target_name}`);
  }

  // Reject if both people don't exist (can't create orphan relationships)
  if (!sourceExists || !targetExists) {
    return { valid: false, errors, normalized };
  }

  // Validate relationship type
  const validTypes = [
    'parent', 'spouse', 'child', 'sibling', 'adoptive_parent', 'adopted_child',
    'step_parent', 'partner', 'guardian',
  ];
  if (!validTypes.includes(relationship.type)) {
    normalized.type = 'parent';
  }

  // Normalize confidence
  if (relationship.confidence < 0 || relationship.confidence > 1) {
    normalized.confidence = Math.max(0, Math.min(1, relationship.confidence));
  }

  // Ensure source pages
  if (!normalized.source_pages || normalized.source_pages.length === 0) {
    normalized.source_pages = [1];
  }

  return {
    valid: true, // Valid if both people exist
    errors,
    normalized,
  };
}

// â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
// DUPLICATE DETECTION
// â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

/**
 * Calculate similarity between two names
 */
function calculateNameSimilarity(name1: string, name2: string): number {
  const n1 = name1.toLowerCase().trim();
  const n2 = name2.toLowerCase().trim();

  // Exact match
  if (n1 === n2) return 1.0;

  // One contains the other
  if (n1.includes(n2) || n2.includes(n1)) return 0.85;

  // Levenshtein distance (simplified)
  const maxLength = Math.max(n1.length, n2.length);
  if (maxLength === 0) return 1.0;

  let distance = 0;
  for (let i = 0; i < Math.min(n1.length, n2.length); i++) {
    if (n1[i] !== n2[i]) distance++;
  }
  distance += Math.abs(n1.length - n2.length);

  return Math.max(0, 1 - distance / maxLength);
}

/**
 * Detect duplicate persons within extracted data
 */
function detectInternalDuplicates(
  people: RawExtractedPerson[]
): Array<{
  person1: RawExtractedPerson;
  person2: RawExtractedPerson;
  similarity: number;
}> {
  const duplicates: Array<{
    person1: RawExtractedPerson;
    person2: RawExtractedPerson;
    similarity: number;
  }> = [];

  for (let i = 0; i < people.length; i++) {
    for (let j = i + 1; j < people.length; j++) {
      const similarity = calculateNameSimilarity(people[i].full_name, people[j].full_name);
      
      if (similarity > 0.75) {
        // High similarity - likely duplicate
        duplicates.push({
          person1: people[i],
          person2: people[j],
          similarity,
        });
      }
    }
  }

  return duplicates;
}

// â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
// CONFLICT DETECTION
// â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

/**
 * Detect conflicts in extracted data
 */
function detectConflicts(
  people: RawExtractedPerson[],
  relationships: RawExtractedRelationship[]
): Partial<ImportConflict>[] {
  const conflicts: Partial<ImportConflict>[] = [];

  // Detect contradictory dates
  people.forEach((person, idx) => {
    if (person.birth_year && person.death_year && person.death_year < person.birth_year) {
      conflicts.push({
        conflict_type: 'contradictory_dates',
        description: `${person.full_name} has death year (${person.death_year}) before birth year (${person.birth_year})`,
        evidence_pages: person.source_pages,
        extracted_member_ids: [], // Will be filled after DB insertion
      });
    }
  });

  // Detect circular relationships (person is their own ancestor)
  // This requires graph traversal - simplified check for direct cycles
  relationships.forEach(rel => {
    if (rel.source_name === rel.target_name) {
      conflicts.push({
        conflict_type: 'circular_relationship',
        description: `${rel.source_name} has a relationship with themselves`,
        evidence_pages: rel.source_pages,
      });
    }
  });

  // Detect multiple parent assignments without clear indication
  const childParentMap = new Map<string, string[]>();
  relationships
    .filter(r => r.type === 'parent')
    .forEach(r => {
      if (!childParentMap.has(r.target_name)) {
        childParentMap.set(r.target_name, []);
      }
      childParentMap.get(r.target_name)!.push(r.source_name);
    });

  childParentMap.forEach((parents, child) => {
    if (parents.length > 2) {
      conflicts.push({
        conflict_type: 'contradictory_parentage',
        description: `${child} has more than 2 parents listed: ${parents.join(', ')}`,
        evidence_pages: [],
      });
    }
  });

  return conflicts;
}

// â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
// MAIN EXTRACTION ORCHESTRATOR
// â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

// ─── Deduplication across overlapping page batches ───────────────────────────

function normalizedPersonKey(name?: string | null): string {
  return (name || '').trim().toLowerCase().replace(/\s+/g, ' ');
}

/** What the admin should check, gathered while the extraction is cleaned up. */
interface ExtractionNotes {
  /** People of one name whose details disagree, now combined into one. */
  combined: Set<string>;
  /** Links between two people of one name, who cannot be told apart. */
  sameName: Set<string>;
  unmatched: number;
  unknownType: number;
}

/** Details that one person cannot have two of. */
function detailsDisagree(a: RawExtractedPerson, b: RawExtractedPerson): boolean {
  const differ = (x: unknown, y: unknown) =>
    [x, y].every(v => v && v !== 'unspecified') && word(x) !== word(y);
  // "B.2" is generation B.
  const generation = (label?: string) => label && String(label).split('.')[0];
  return (
    differ(a.birth_year, b.birth_year) ||
    differ(a.death_year, b.death_year) ||
    differ(a.gender, b.gender) ||
    differ(generation(a.generation_label), generation(b.generation_label))
  );
}

function dedupeExtractedPeople(
  people: RawExtractedPerson[],
  notes: ExtractionNotes,
): RawExtractedPerson[] {
  const byName = new Map<string, RawExtractedPerson>();

  for (const person of people) {
    const key = normalizedPersonKey(person.full_name);
    if (!key) continue;

    const existing = byName.get(key);
    if (!existing) {
      byName.set(key, {
        ...person,
        source_pages: [...(person.source_pages || [])],
      });
      continue;
    }

    if (detailsDisagree(existing, person)) notes.combined.add(existing.full_name.trim());

    existing.source_pages = Array.from(
      new Set([...existing.source_pages, ...(person.source_pages || [])]),
    ).sort((a, b) => a - b);
    existing.confidence = Math.max(
      existing.confidence || 0,
      person.confidence || 0,
    );
    existing.generation_level =
      existing.generation_level ?? person.generation_level;
    existing.generation_label =
      existing.generation_label ?? person.generation_label;
    existing.branch = existing.branch ?? person.branch;
    existing.birth_year = existing.birth_year ?? person.birth_year;
    existing.birth_date = existing.birth_date ?? person.birth_date;
    existing.birth_place = existing.birth_place ?? person.birth_place;
    existing.death_year = existing.death_year ?? person.death_year;
    existing.death_date = existing.death_date ?? person.death_date;
    existing.death_place = existing.death_place ?? person.death_place;
    existing.biography = existing.biography ?? person.biography;

    if (person.living_status === 'deceased') {
      existing.living_status = 'deceased';
    } else if (
      !existing.living_status ||
      existing.living_status === 'unknown'
    ) {
      existing.living_status = person.living_status;
    }
  }

  return Array.from(byName.values());
}

/** Words the AI may use for a link, as the types the database knows. */
const LINK_WORDS: Record<string, RawExtractedRelationship['type']> = {
  parent: 'parent', father: 'parent', mother: 'parent',
  child: 'child', son: 'child', daughter: 'child',
  spouse: 'spouse', husband: 'spouse', wife: 'spouse', married: 'spouse',
  sibling: 'sibling', brother: 'sibling', sister: 'sibling',
  adoptive_parent: 'adoptive_parent', adopted_child: 'adopted_child',
  step_parent: 'step_parent', partner: 'partner', guardian: 'guardian',
};

const linkWord = (type: unknown) => LINK_WORDS[word(type).replace(/[\s-]+/g, '_')];
const saysChild = (rel: RawExtractedRelationship) =>
  ['child', 'adopted_child'].includes(linkWord(rel.type));
const PARENTAL = ['parent', 'adoptive_parent', 'step_parent'];

/**
 * Every link once, with the parent as the source: the database stores
 * "B is child of A" and "A is parent of B" as the same row, and a couple once.
 */
function dedupeExtractedRelationships(
  relationships: RawExtractedRelationship[],
  people: RawExtractedPerson[],
  notes: ExtractionNotes,
): RawExtractedRelationship[] {
  const canonicalName = new Map<string, string>();
  people.forEach((person) => {
    canonicalName.set(normalizedPersonKey(person.full_name), person.full_name);
  });

  const byKey = new Map<string, RawExtractedRelationship>();

  // "parent" links are read first, so they win over a "child" that disagrees.
  const ordered = [...relationships].sort((a, b) => Number(saysChild(a)) - Number(saysChild(b)));

  for (const rel of ordered) {
    let type = linkWord(rel.type);
    let sourceKey = normalizedPersonKey(rel.source_name);
    let targetKey = normalizedPersonKey(rel.target_name);
    if (!type) {
      notes.unknownType++;
      continue;
    }
    if (!canonicalName.has(sourceKey) || !canonicalName.has(targetKey)) {
      notes.unmatched++;
      continue;
    }
    if (sourceKey === targetKey) {
      notes.sameName.add(canonicalName.get(sourceKey)!.trim());
      continue;
    }

    if (type === 'child' || type === 'adopted_child') {
      type = type === 'child' ? 'parent' : 'adoptive_parent';
      // The pair is already linked the other way: the AI listed the parent
      // first here, as it does for a "parent" link.
      if (byKey.has(`parent|${sourceKey}|${targetKey}`)) continue;
      [sourceKey, targetKey] = [targetKey, sourceKey];
    }

    const pair = [sourceKey, targetKey].sort().join('|');
    const key = PARENTAL.includes(type)
      ? `parent|${sourceKey}|${targetKey}`
      : `${type === 'partner' ? 'spouse' : type}|${type === 'guardian' ? `${sourceKey}|${targetKey}` : pair}`;
    const existing = byKey.get(key);

    if (!existing) {
      byKey.set(key, {
        ...rel,
        type,
        source_name: canonicalName.get(sourceKey)!,
        target_name: canonicalName.get(targetKey)!,
        source_pages: [...(rel.source_pages || [])],
      });
      continue;
    }

    // "adoptive" and "step" say more than "parent".
    if (existing.type === 'parent') existing.type = type;
    existing.source_pages = Array.from(
      new Set([...existing.source_pages, ...(rel.source_pages || [])]),
    ).sort((a, b) => a - b);
    existing.confidence = Math.max(
      existing.confidence || 0,
      rel.confidence || 0,
    );
    existing.notes = existing.notes ?? rel.notes;
    existing.marriage_year = existing.marriage_year ?? rel.marriage_year;
    existing.marriage_date = existing.marriage_date ?? rel.marriage_date;
    existing.marriage_place = existing.marriage_place ?? rel.marriage_place;
    existing.divorce_date = existing.divorce_date ?? rel.divorce_date;
    existing.spouse_number = existing.spouse_number ?? rel.spouse_number;
  }

  return Array.from(byKey.values());
}

/** Lines for the "Check the PDF" notice on the review screen. */
function extractionWarnings(
  notes: ExtractionNotes,
  links: RawExtractedRelationship[],
): string[] {
  const list = (names: Iterable<string>) => {
    const all = [...names];
    return all.slice(0, 5).join(', ') + (all.length > 5 ? ` and ${all.length - 5} more` : '');
  };

  const parents = new Map<string, string[]>();
  for (const link of links) {
    if (link.type !== 'parent') continue;
    parents.set(link.target_name, [...(parents.get(link.target_name) ?? []), link.source_name]);
  }
  const crowded = [...parents].filter(([, of]) => of.length > 2).map(([child]) => child);
  const circular = [...parents].flatMap(([child, of]) =>
    of.filter(parent => child < parent && parents.get(parent)?.includes(child))
      .map(parent => `${child} and ${parent}`),
  );

  return [
    notes.combined.size &&
      `Same name with different details, combined into one person (check): ${list(notes.combined)}.`,
    notes.sameName.size &&
      `Links between two people of the same name were left out: ${list(notes.sameName)}.`,
    crowded.length &&
      `More than two parents listed (two people of one name?): ${list(crowded)}.`,
    circular.length && `Listed as each other's parent: ${list(circular)}.`,
    notes.unmatched &&
      `Links naming someone not in the list of people, left out: ${notes.unmatched}.`,
    notes.unknownType && `Links of an unknown kind, left out: ${notes.unknownType}.`,
  ].filter((line): line is string => Boolean(line));
}

export interface ExtractionProgress {
  stage: 'preparing' | 'extracting' | 'validating' | 'saving' | 'complete';
  message: string;
  progress: number; // 0-100
}

/**
 * Main extraction function - orchestrates the entire AI analysis process
 */
export async function extractFamilyDataFromPDF(
  pages: ProcessedPage[],
  jobId: string,
  familyId: string,
  onProgress?: (progress: ExtractionProgress) => void
): Promise<{
  success: boolean;
  extractedPeopleCount: number;
  extractedRelationshipsCount: number;
  conflictsCount: number;
  error?: string;
}> {
  try {
    const { supabase } = await import('./supabase');
    
    if (!supabase) {
      throw new Error('Supabase client not initialized');
    }

    // Stage 1: Prepare extraction
    if (onProgress) {
      onProgress({
        stage: 'preparing',
        message: 'Analyzing document structure...',
        progress: 5,
      });
    }

    // Determine document type
    const hasText = pages.some(p => p.extractedText && p.extractedText.length > 100);
    const documentType: 'text' | 'diagram' | 'mixed' = hasText ? 'text' : 'diagram';


    // Stage 2: Process in batches (5 pages at a time for manageable API calls)
    const BATCH_SIZE = 3;
    const batches = [];
    for (let i = 0; i < pages.length; i += BATCH_SIZE) {
      batches.push(pages.slice(i, i + BATCH_SIZE));
    }

    
    if (batches.length === 0) {
      console.error(`ðŸ¤– [Extractor] ERROR: No batches created! This should not happen.`);
      throw new Error('No pages to process');
    }

    let allPeople: RawExtractedPerson[] = [];
    let allRelationships: RawExtractedRelationship[] = [];
    // Told to the admin on the review screen: these pages are not in the result.
    const failedPages: string[] = [];

    for (let batchIndex = 0; batchIndex < batches.length; batchIndex++) {
      const batch = batches[batchIndex];
      const batchStart = batchIndex * BATCH_SIZE + 1;
      const batchEnd = Math.min(batchStart + BATCH_SIZE - 1, pages.length);

      if (onProgress) {
        onProgress({
          stage: 'extracting',
          message: `Analyzing pages ${batchStart}-${batchEnd} of ${pages.length}...`,
          progress: 10 + (batchIndex / batches.length) * 50,
        });
      }

      try {
        const prompt = buildExtractionPrompt(batch, documentType);
        const batchResult = await callAIExtractionAPI(prompt, familyId);

        allPeople.push(...batchResult.people);
        allRelationships.push(...batchResult.relationships);

      } catch (batchError: any) {
        console.error(`[Extractor] Batch ${batchIndex + 1} failed:`, batchError.message);
        
        // If ALL batches fail, we need to know
        if (batchIndex === batches.length - 1 && allPeople.length === 0) {
          console.error(`âŒ [Extractor] CRITICAL: All batches failed or returned empty!`);
        }
        
        // Continue with other batches
        failedPages.push(`${batchStart}-${batchEnd}`);
      }
    }

    // Stage 3: Validation
    if (onProgress) {
      onProgress({
        stage: 'validating',
        message: 'Validating extracted data...',
        progress: 65,
      });
    }

    const notes: ExtractionNotes = {
      combined: new Set(),
      sameName: new Set(),
      unmatched: 0,
      unknownType: 0,
    };
    allPeople = dedupeExtractedPeople(allPeople, notes);
    allRelationships = dedupeExtractedRelationships(
      allRelationships,
      allPeople,
      notes,
    );

    const inferredLevels = assignGenerationLevels(
      allPeople,
      allRelationships,
    );
    allPeople = allPeople.map((person) => ({
      ...person,
      generation_level:
        wholeNumber(person.generation_level) ??
        generationLevelFromLabel(person.generation_label) ??
        inferredLevels.get(person.full_name) ??
        1,
    }));


    
    if (allPeople.length === 0 && allRelationships.length === 0) {
      console.error(`âŒ [Extractor] CRITICAL: AI extraction returned ZERO results!`);
      console.error(`âŒ [Extractor] This could mean:`);
      console.error(`âŒ [Extractor]   1. PDF contains no extractable text`);
      console.error(`âŒ [Extractor]   2. AI API failed to respond`);
      console.error(`âŒ [Extractor]   3. AI response JSON parsing failed`);
      console.error(`âŒ [Extractor]   4. Document format not recognized`);
    }

    const validatedPeople: RawExtractedPerson[] = [];
    let unnamed = 0;

    allPeople.forEach((person) => {
      const validation = validatePerson(person);
      if (validation.valid) {
        validatedPeople.push(validation.normalized);
      } else {
        unnamed++;
      }
    });

    const validatedRelationships: RawExtractedRelationship[] = [];

    allRelationships.forEach(rel => {
      const validation = validateRelationship(rel, validatedPeople);
      if (validation.valid) {
        validatedRelationships.push(validation.normalized);
      } else {
        notes.unmatched++;
      }
    });


    if (validatedPeople.length === 0) {
      console.error(`âŒ [Extractor] CRITICAL: ALL PEOPLE REJECTED DURING VALIDATION!`);
      console.error(`âŒ [Extractor] Original count: ${allPeople.length}, Validated: ${validatedPeople.length}`);
      console.error(`âŒ [Extractor] Check validation rules - they may be too restrictive`);
    }

    // Stage 4: Save to database
    if (onProgress) {
      onProgress({
        stage: 'saving',
        message: 'Saving extracted data to database...',
        progress: 75,
      });
    }

    // Save extracted people
    const unreadableDates: string[] = [];
    const peopleToInsert = validatedPeople.map(person => {
      if (unreadableDate(person.birth_date) || unreadableDate(person.death_date)) {
        unreadableDates.push(person.full_name);
      }
      const died = person.death_year || person.death_date;
      return {
        import_job_id: jobId,
        family_id: familyId,
        full_name: person.full_name,
        gender: GENDERS[word(person.gender)] ?? null,
        birth_date: isoDateOrNull(person.birth_date),
        birth_year: wholeNumber(person.birth_year),
        birth_place: person.birth_place || null,
        death_date: isoDateOrNull(person.death_date),
        death_year: wholeNumber(person.death_year),
        death_place: person.death_place || null,
        child_number: wholeNumber(person.child_number),
        living_status: LIVING[word(person.living_status)] ?? (died ? 'deceased' : 'unknown'),
        biography: person.biography || null,
        generation_label: person.generation_label || null,
        generation_level: person.generation_level ?? 1,
        branch: person.branch || null,
        source_page_numbers: pageNumbers(person.source_pages),
        confidence_score: confidenceScore(person.confidence),
        verification_status: 'needs_review' as const,
      };
    });


    if (peopleToInsert.length === 0) {
      console.error(`âŒ [Extractor] ERROR: No people to insert! Extraction failed.`);
      console.error(`âŒ [Extractor] Diagnostic summary:`);
      console.error(`âŒ [Extractor]   - Total pages processed: ${pages.length}`);
      console.error(`âŒ [Extractor]   - Batches attempted: ${batches.length}`);
      console.error(`âŒ [Extractor]   - Raw people from AI: ${allPeople.length}`);
      console.error(`âŒ [Extractor]   - People after validation: ${validatedPeople.length}`);
      console.error(`âŒ [Extractor]   - People to insert: ${peopleToInsert.length}`);
      
      if (allPeople.length === 0) {
        throw new Error('AI extraction returned zero people. Check: 1) PDF contains extractable text, 2) Groq API key is valid, 3) AI response parsing succeeded. See console logs for details.');
      } else if (validatedPeople.length === 0) {
        throw new Error(`Validation rejected all ${allPeople.length} people extracted by AI. Check validation warnings in console above`);
      } else {
        throw new Error('Failed to prepare people for database insertion after validation');
      }
    }

    const { data: insertedPeople, error: peopleError } = await supabase
      .from('extracted_family_members')
      .insert(peopleToInsert)
      .select();

    if (peopleError) {
      console.error('Error inserting people:', peopleError.message);
      throw new Error(`Failed to save extracted people: ${peopleError.message}`);
    }

    
    if (!insertedPeople || insertedPeople.length === 0) {
      console.error(`âŒ [Extractor] ERROR: Database insert returned ZERO people!`);
      console.error(`âŒ [Extractor] Check Supabase RLS policies and table permissions`);
    }

    // Create mapping of names to IDs
    const nameToIdMap = new Map<string, string>();
    if (insertedPeople) {
      insertedPeople.forEach(person => {
        nameToIdMap.set(person.full_name, person.id);
      });
    }

    // Save extracted relationships
    const relationshipsToInsert = validatedRelationships
      .map(rel => {
        // Person names are saved trimmed, so look them up trimmed.
        const sourceId = nameToIdMap.get(rel.source_name.trim());
        const targetId = nameToIdMap.get(rel.target_name.trim());

        if (!sourceId || !targetId) {
          return null;
        }

        return {
          import_job_id: jobId,
          family_id: familyId,
          source_extracted_id: sourceId,
          target_extracted_id: targetId,
          relationship_type: rel.type,
          confidence_score: confidenceScore(rel.confidence),
          verification_status: 'needs_review' as const,
          source_page_numbers: pageNumbers(rel.source_pages),
          marriage_year: wholeNumber(rel.marriage_year),
          marriage_date: isoDateOrNull(rel.marriage_date),
          marriage_place: rel.marriage_place || null,
          divorce_date: isoDateOrNull(rel.divorce_date),
          is_adoptive: rel.is_adoptive === true || rel.type === 'adoptive_parent',
          spouse_number: wholeNumber(rel.spouse_number),
          relationship_notes: rel.notes || null,
        };
      })
      .filter(rel => rel !== null);


    const { data: insertedRelationships, error: relationshipsError } = await supabase
      .from('extracted_relationships')
      .insert(relationshipsToInsert)
      .select();

    if (relationshipsError) {
      console.error('Error inserting relationships:', relationshipsError.message);
      throw new Error(`Failed to save relationships: ${relationshipsError.message}`);
    }


    // Update job status
    const unreadPages = pages
      .filter(p => !(p.extractedText || p.ocrText || '').trim())
      .map(p => p.pageNumber);
    const warnings = [
      failedPages.length ? `Analysis failed for pages ${failedPages.join(', ')}.` : '',
      unreadPages.length ? `No text could be read on pages ${unreadPages.join(', ')}.` : '',
      unnamed ? `Entries without a usable name, left out: ${unnamed}.` : '',
      unreadableDates.length
        ? `Dates that could not be read were left empty for: ${unreadableDates.slice(0, 5).join(', ')}${unreadableDates.length > 5 ? ` and ${unreadableDates.length - 5} more` : ''}.`
        : '',
      ...extractionWarnings(notes, validatedRelationships),
    ].filter(Boolean);

    const { error: jobUpdateError } = await supabase
      .from('family_import_jobs')
      .update({
        status: 'processed',
        processing_error: warnings.join(' ') || null,
        processing_completed_at: new Date().toISOString(),
        extracted_person_count: insertedPeople?.length || 0,
        extracted_relationship_count: insertedRelationships?.length || 0,
      })
      .eq('id', jobId);

    if (jobUpdateError) {
      throw new Error(`Failed to finish the import job: ${jobUpdateError.message}`);
    }

    if (onProgress) {
      onProgress({
        stage: 'complete',
        message: 'Extraction complete!',
        progress: 100,
      });
    }


    return {
      success: true,
      extractedPeopleCount: insertedPeople?.length || 0,
      extractedRelationshipsCount: insertedRelationships?.length || 0,
      conflictsCount: 0,
    };

  } catch (error: any) {
    console.error('Extraction failed:', error.message);
    
    // Try to update job status to failed
    try {
      const { supabase } = await import('./supabase');
      if (supabase) {
        await supabase
          .from('family_import_jobs')
          .update({
            status: 'failed',
            processing_error: error.message,
          })
          .eq('id', jobId);
      }
    } catch (updateError) {
      console.error('Failed to update job status:', updateError);
    }

    return {
      success: false,
      extractedPeopleCount: 0,
      extractedRelationshipsCount: 0,
      conflictsCount: 0,
      error: error.message,
    };
  }
}

// â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
// UTILITY: Generation Level Assignment
// â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

/**
 * Assign numeric generation levels based on relationships
 * Useful when document uses labels like 'A', 'B', 'C' but we need hierarchy
 */
export function assignGenerationLevels(
  people: RawExtractedPerson[],
  relationships: RawExtractedRelationship[]
): Map<string, number> {
  const levels = new Map<string, number>();
  
  // Find root ancestors (people with no parents)
  const childrenNames = new Set(
    relationships
      .filter(r => r.type === 'parent')
      .map(r => r.target_name)
  );

  const roots = people.filter(p => !childrenNames.has(p.full_name));
  
  // Assign level 1 to roots
  roots.forEach(root => levels.set(root.full_name, 1));

  // BFS to assign levels to descendants
  const queue = [...roots];
  while (queue.length > 0) {
    const current = queue.shift()!;
    const currentLevel = levels.get(current.full_name) || 1;

    // Find children
    const children = relationships
      .filter(r => r.type === 'parent' && r.source_name === current.full_name)
      .map(r => r.target_name);

    children.forEach(childName => {
      if (!levels.has(childName)) {
        levels.set(childName, currentLevel + 1);
        const childPerson = people.find(p => p.full_name === childName);
        if (childPerson) queue.push(childPerson);
      }
    });
  }

  return levels;
}
