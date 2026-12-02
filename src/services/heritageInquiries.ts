import type {
  AssistantAnswer,
  AssistantConversationContext,
  AssistantSelection,
  AssistantStatus,
  FamilyAssistantRecords,
} from '../utils/assistantEngine';
import { answerFamilyQuestionFromRecords } from '../utils/assistantEngine';
import { getSupabase, isSupabaseConfigured } from './supabase';

const VALID_STATUSES: ReadonlySet<AssistantStatus> = new Set([
  'verified',
  'calculated',
  'incomplete',
  'not_found',
  'invalid',
  'clarification',
  'info',
  'error',
]);

/**
 * Builds the immediate, fully grounded answer from the records already loaded
 * in the app. This is the fallback whenever the secure AI endpoint is
 * unavailable, slow, or not configured.
 */
export function createLocalHeritageAnswer(
  question: string,
  records: FamilyAssistantRecords,
  context: AssistantConversationContext = {},
  selections: AssistantSelection[] = [],
): AssistantAnswer {
  return answerFamilyQuestionFromRecords(
    question,
    records,
    context,
    selections,
  );
}

interface ServerAnswerPayload {
  text?: unknown;
  status?: unknown;
  statusLabel?: unknown;
  citedIds?: unknown;
  relationship?: unknown;
  actions?: unknown;
  suggestions?: unknown;
  options?: unknown;
  context?: unknown;
  aiAvailable?: unknown;
  aiNote?: unknown;
}

/**
 * Calls the secure serverless endpoint. The endpoint re-authenticates the
 * caller, reloads records through Supabase RLS, runs the same deterministic
 * engine, and optionally adds a Groq historian's summary.
 */
export async function enhanceHeritageAnswer(
  question: string,
  records: FamilyAssistantRecords,
  context: AssistantConversationContext,
  selections: AssistantSelection[],
  localAnswer: AssistantAnswer,
): Promise<AssistantAnswer | null> {
  if (!isSupabaseConfigured) return null;
  if (localAnswer.status === 'clarification' || localAnswer.status === 'invalid') {
    return null;
  }

  let accessToken = '';
  try {
    const supabase = getSupabase();
    const { data } = await supabase.auth.getSession();
    accessToken = data.session?.access_token ?? '';
  } catch {
    return null;
  }
  if (!accessToken) return null;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 12_000);
  try {
    const response = await fetch('/api/family-inquiries', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${accessToken}`,
      },
      body: JSON.stringify({
        question,
        familyId: records.family.id,
        context,
        selections,
      }),
      signal: controller.signal,
    });

    if (!response.ok) return null;
    const payload = (await response.json()) as ServerAnswerPayload;
    if (typeof payload.text !== 'string' || !payload.text.trim()) return null;

    const status = VALID_STATUSES.has(payload.status as AssistantStatus)
      ? (payload.status as AssistantStatus)
      : localAnswer.status;

    const citedIds = Array.isArray(payload.citedIds)
      ? payload.citedIds.filter((id): id is string => typeof id === 'string')
      : [];
    const citedPeople = citedIds
      .map((id) => records.people.find((person) => person.id === id))
      .filter((person): person is NonNullable<typeof person> => Boolean(person));

    return {
      text: payload.text,
      status,
      statusLabel:
        typeof payload.statusLabel === 'string'
          ? payload.statusLabel
          : localAnswer.statusLabel,
      citedPeople,
      relationship:
        payload.relationship && typeof payload.relationship === 'object'
          ? (payload.relationship as AssistantAnswer['relationship'])
          : localAnswer.relationship,
      actions: Array.isArray(payload.actions)
        ? (payload.actions as AssistantAnswer['actions'])
        : localAnswer.actions,
      suggestions: Array.isArray(payload.suggestions)
        ? payload.suggestions.filter(
            (suggestion): suggestion is string => typeof suggestion === 'string',
          )
        : localAnswer.suggestions,
      options: Array.isArray(payload.options)
        ? (payload.options as AssistantAnswer['options'])
        : localAnswer.options,
      context:
        payload.context && typeof payload.context === 'object'
          ? (payload.context as AssistantConversationContext)
          : localAnswer.context,
      aiAvailable: Boolean(payload.aiAvailable),
      aiNote: typeof payload.aiNote === 'string' ? payload.aiNote : undefined,
    };
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/** Exported for tests and callers that need the prompt/retrieval split. */
export { answerFamilyQuestionFromRecords };
