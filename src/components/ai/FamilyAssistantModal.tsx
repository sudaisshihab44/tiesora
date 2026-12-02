import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Bot,
  CheckCircle2,
  Compass,
  HelpCircle,
  Info,
  Loader2,
  RefreshCw,
  RotateCcw,
  SearchX,
  Send,
  Sparkles,
  TreePine,
  User,
  X,
  XCircle,
} from 'lucide-react';
import type {
  Family,
  FamilyEvent,
  FamilyPerson,
  Memory,
  Relationship,
  UserProfile,
} from '../../types';
import {
  suggestFamilyQuestions,
  type AssistantAction,
  type AssistantAnswer,
  type AssistantConversationContext,
  type AssistantOption,
  type AssistantRelationshipCard,
  type AssistantStatus,
} from '../../utils/assistantEngine';
import type { AssistantSelection } from '../../utils/assistantEngine';
import type { FamilyAssistantRecords } from '../../utils/assistantEngine';
import {
  createLocalHeritageAnswer,
  enhanceHeritageAnswer,
} from '../../services/heritageInquiries';
import { isSupabaseConfigured } from '../../services/supabase';
import { MarkdownMessage } from './MarkdownMessage';

interface FamilyAssistantModalProps {
  isOpen: boolean;
  onClose: () => void;
  people: FamilyPerson[];
  relationships: Relationship[];
  memories: Memory[];
  events: FamilyEvent[];
  family: Family;
  currentUser?: UserProfile | null;
  onSelectPerson: (person: FamilyPerson) => void;
  onExploreRelationship: (person: FamilyPerson) => void;
  onExploreRelationshipPair?: (personAId: string, personBId: string) => void;
  onJumpToTreeWithHighlight?: (personIds: string[]) => void;
  onNavigate: (tab: string) => void;
}

interface ChatMessage {
  id: string;
  sender: 'user' | 'assistant';
  text: string;
  status: AssistantStatus;
  statusLabel: string;
  citedPersonIds: string[];
  relationship?: AssistantRelationshipCard;
  actions: AssistantAction[];
  suggestions: string[];
  options?: AssistantOption[];
  contextAfter?: AssistantConversationContext;
  contextBefore?: AssistantConversationContext;
  question?: string;
  aiPending?: boolean;
  aiAvailable?: boolean;
  createdAt: number;
}

const STATUS_META: Record<
  AssistantStatus,
  {
    className: string;
    icon: React.ElementType;
  }
> = {
  verified: {
    className: 'bg-emerald-50 text-emerald-800 border-emerald-200',
    icon: CheckCircle2,
  },
  calculated: {
    className: 'bg-emerald-50 text-emerald-800 border-emerald-200',
    icon: CheckCircle2,
  },
  incomplete: {
    className: 'bg-amber-50 text-amber-800 border-amber-200',
    icon: AlertTriangle,
  },
  not_found: {
    className: 'bg-stone-100 text-stone-700 border-stone-200',
    icon: SearchX,
  },
  invalid: {
    className: 'bg-rose-50 text-rose-800 border-rose-200',
    icon: XCircle,
  },
  clarification: {
    className: 'bg-sky-50 text-sky-800 border-sky-200',
    icon: HelpCircle,
  },
  info: {
    className: 'bg-stone-100 text-stone-700 border-stone-200',
    icon: Info,
  },
  error: {
    className: 'bg-rose-50 text-rose-800 border-rose-200',
    icon: XCircle,
  },
};

const RELATIONSHIP_STATUS_META: Record<
  AssistantRelationshipCard['status'],
  { className: string; icon: React.ElementType }
> = {
  verified: {
    className: 'bg-emerald-50 text-emerald-800 border-emerald-200',
    icon: CheckCircle2,
  },
  incomplete: {
    className: 'bg-amber-50 text-amber-800 border-amber-200',
    icon: AlertTriangle,
  },
  not_found: {
    className: 'bg-stone-100 text-stone-700 border-stone-200',
    icon: SearchX,
  },
  invalid: {
    className: 'bg-rose-50 text-rose-800 border-rose-200',
    icon: XCircle,
  },
};

function newId(prefix: string): string {
  const suffix =
    typeof crypto !== 'undefined' && 'randomUUID' in crypto
      ? crypto.randomUUID()
      : `${Date.now()}-${Math.random().toString(36).slice(2)}`;
  return `${prefix}_${suffix}`;
}

function storageKeyFor(familyId: string, userId?: string): string {
  return `tiesora_heritage_chat_v3:${familyId}:${userId ?? 'anonymous'}`;
}

function welcomeMessage(
  family: Family,
  peopleCount: number,
  suggestions: string[],
): ChatMessage {
  return {
    id: 'welcome',
    sender: 'assistant',
    text: `## Welcome to Heritage Inquiries\n\nI answer from the same **${peopleCount} family records** and relationship engine as the Interactive Family Tree and Relationship Explorer.\n\nAsk about a relationship, a parent or child, a generation, a common ancestor, or a follow-up such as **“Who is the eldest?”**\n\nI will not invent a person or a relationship. When records are missing, I will say exactly what is missing.`,
    status: 'info',
    statusLabel: 'Family records overview',
    citedPersonIds: [],
    actions: [],
    suggestions,
    contextAfter: {},
    createdAt: Date.now(),
    aiAvailable: false,
  };
}

function messageFromAnswer(
  answer: AssistantAnswer,
  id: string,
  question: string,
  contextBefore: AssistantConversationContext,
  aiPending = false,
): ChatMessage {
  return {
    id,
    sender: 'assistant',
    text: answer.text,
    status: answer.status,
    statusLabel: answer.statusLabel,
    citedPersonIds: answer.citedPeople.map((person) => person.id),
    relationship: answer.relationship,
    actions: answer.actions,
    suggestions: answer.suggestions,
    options: answer.options,
    contextAfter: answer.context,
    contextBefore,
    question,
    aiPending,
    aiAvailable: answer.aiAvailable,
    createdAt: Date.now(),
  };
}

function StatusBadge({
  status,
  label,
}: {
  status: AssistantStatus;
  label: string;
}) {
  const meta = STATUS_META[status] ?? STATUS_META.info;
  const Icon = meta.icon;
  return (
    <span
      className={`inline-flex max-w-full items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-semibold ${meta.className}`}
    >
      <Icon className="h-3 w-3 shrink-0" />
      <span className="truncate">{label}</span>
    </span>
  );
}

function RelationshipCard({
  card,
  people,
  onSelectPerson,
}: {
  card: AssistantRelationshipCard;
  people: FamilyPerson[];
  onSelectPerson: (person: FamilyPerson) => void;
}) {
  const meta = RELATIONSHIP_STATUS_META[card.status] ?? RELATIONSHIP_STATUS_META.not_found;
  const Icon = meta.icon;
  const peopleById = new Map(people.map((person) => [person.id, person]));

  return (
    <div className="mt-3 overflow-hidden rounded-xl border border-stone-200 bg-white shadow-2xs">
      <div className="flex flex-wrap items-start justify-between gap-2 border-b border-stone-100 bg-stone-50/70 px-3 py-2.5">
        <div className="min-w-0">
          <p className="text-[9px] font-bold uppercase tracking-[0.14em] text-stone-400">
            Relationship
          </p>
          <p className="mt-0.5 break-words text-sm font-bold text-stone-900">
            {card.directionPair}
          </p>
        </div>
        <span
          className={`inline-flex shrink-0 items-center gap-1 rounded-full border px-2 py-0.5 text-[9px] font-semibold ${meta.className}`}
        >
          <Icon className="h-3 w-3" />
          {card.statusLabel}
        </span>
      </div>

      {card.pathNames.length > 0 && (
        <div className="border-b border-stone-100 px-3 py-2.5">
          <p className="mb-1.5 text-[9px] font-bold uppercase tracking-[0.14em] text-stone-400">
            Connecting path
          </p>
          <div className="flex flex-wrap items-center gap-1">
            {card.pathNames.map((name, index) => {
              const id = card.pathIds[index];
              const person = id ? peopleById.get(id) : undefined;
              return (
                <React.Fragment key={`${name}-${index}`}>
                  <button
                    type="button"
                    disabled={!person}
                    onClick={() => person && onSelectPerson(person)}
                    className="max-w-full break-words rounded-md border border-stone-200 bg-white px-1.5 py-0.5 text-left text-[10px] font-medium text-stone-700 transition-colors hover:border-emerald-600 hover:text-emerald-900 disabled:cursor-default"
                  >
                    {name}
                  </button>
                  {index < card.pathNames.length - 1 && (
                    <ArrowRight className="h-3 w-3 shrink-0 text-stone-300" />
                  )}
                </React.Fragment>
              );
            })}
          </div>
        </div>
      )}

      <div className="grid gap-2 px-3 py-2.5 text-[10px] text-stone-600 sm:grid-cols-2">
        <div>
          <p className="text-[9px] font-bold uppercase tracking-[0.14em] text-stone-400">
            Common ancestor
          </p>
          <p className="mt-0.5 break-words">
            {card.commonAncestorNames.length > 0
              ? card.commonAncestorNames.join(', ')
              : 'None recorded on the connecting path'}
          </p>
        </div>
        <div>
          <p className="text-[9px] font-bold uppercase tracking-[0.14em] text-stone-400">
            Generation distance
          </p>
          <p className="mt-0.5 break-words">{card.generationDistance}</p>
        </div>
      </div>
    </div>
  );
}

function ActionButtons({
  actions,
  onAction,
}: {
  actions: AssistantAction[];
  onAction: (action: AssistantAction) => void;
}) {
  if (actions.length === 0) return null;

  return (
    <div className="mt-2 flex flex-wrap gap-1.5">
      {actions.slice(0, 3).map((action) => {
        const Icon =
          action.type === 'explore_relationship'
            ? Compass
            : action.type === 'open_tree'
              ? TreePine
              : action.type === 'view_person'
                ? User
                : action.type === 'view_memories'
                  ? Sparkles
                  : Info;
        return (
          <button
            key={`${action.type}-${action.personId ?? action.label}`}
            type="button"
            onClick={() => onAction(action)}
            className="inline-flex max-w-full items-center gap-1 rounded-lg border border-emerald-200 bg-emerald-50 px-2 py-1 text-left text-[10px] font-semibold text-emerald-900 transition-colors hover:border-emerald-400 hover:bg-emerald-100"
          >
            <Icon className="h-3 w-3 shrink-0" />
            <span className="truncate">{action.label}</span>
          </button>
        );
      })}
    </div>
  );
}

export const FamilyAssistantModal: React.FC<FamilyAssistantModalProps> = ({
  isOpen,
  onClose,
  people,
  relationships,
  memories,
  events,
  family,
  currentUser,
  onSelectPerson,
  onExploreRelationship,
  onExploreRelationshipPair,
  onJumpToTreeWithHighlight,
  onNavigate,
}) => {
  const records = useMemo<FamilyAssistantRecords>(
    () => ({
      family,
      people,
      relationships,
      memories,
      events,
      viewerName: currentUser?.display_name,
    }),
    [family, people, relationships, memories, events, currentUser?.display_name],
  );

  const initialSuggestions = useMemo(() => {
    try {
      return suggestFamilyQuestions(records);
    } catch {
      return [
        'Find a family relationship.',
        'Summarize the family history.',
        'Who are the oldest recorded members?',
      ];
    }
  }, [records]);

  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [context, setContext] = useState<AssistantConversationContext>({});
  const [inputQuery, setInputQuery] = useState('');
  const [isWorking, setIsWorking] = useState(false);
  const [storageError, setStorageError] = useState('');

  const contextRef = useRef<AssistantConversationContext>({});
  const latestAssistantIdRef = useRef<string | null>(null);
  const conversationTokenRef = useRef(0);
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const messagesViewportRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const initialSuggestionsRef = useRef(initialSuggestions);
  const storageKey = storageKeyFor(family.id, currentUser?.id);

  useEffect(() => {
    initialSuggestionsRef.current = initialSuggestions;
  }, [initialSuggestions]);

  const resetToWelcome = () => {
    const welcome = welcomeMessage(
      family,
      people.length,
      initialSuggestionsRef.current,
    );
    setMessages([welcome]);
    setContext({});
    contextRef.current = {};
    latestAssistantIdRef.current = welcome.id;
    setInputQuery('');
  };

  // Load the family/user-scoped conversation once per family or account.
  useEffect(() => {
    conversationTokenRef.current += 1;
    let loaded: { messages?: ChatMessage[]; context?: AssistantConversationContext } | null =
      null;
    try {
      const raw = sessionStorage.getItem(storageKey);
      if (raw) loaded = JSON.parse(raw);
    } catch {
      loaded = null;
    }

    if (loaded?.messages && Array.isArray(loaded.messages) && loaded.messages.length > 0) {
      const validPersonIds = new Set(people.map((person) => person.id));
      const restored = loaded.messages
        .filter((message) => message && message.sender && typeof message.text === 'string')
        .map((message) => ({
          ...message,
          id: message.id || newId('msg'),
          citedPersonIds: (message.citedPersonIds ?? []).filter((id) =>
            validPersonIds.has(id),
          ),
          aiPending: false,
          actions: message.actions ?? [],
          suggestions: message.suggestions ?? [],
          status: message.status ?? 'info',
          statusLabel: message.statusLabel ?? 'Family records overview',
          createdAt: message.createdAt ?? Date.now(),
        }))
        .slice(-40);
      if (restored.length > 0) {
        setMessages(restored);
        const restoredContext = loaded.context ?? {};
        setContext(restoredContext);
        contextRef.current = restoredContext;
        latestAssistantIdRef.current =
          [...restored].reverse().find((message) => message.sender === 'assistant')?.id ??
          null;
        return;
      }
    }

    resetToWelcome();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [storageKey]);

  // Persist only within this browser session and only for this family/account.
  useEffect(() => {
    if (messages.length === 0) return;
    try {
      sessionStorage.setItem(
        storageKey,
        JSON.stringify({
          messages: messages.slice(-40),
          context,
        }),
      );
      if (storageError) setStorageError('');
    } catch {
      setStorageError('Chat history could not be saved in this browser session.');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [messages, context, storageKey]);

  // Keep the welcome card current when family records finish loading.
  useEffect(() => {
    if (messages.length === 1 && messages[0].id === 'welcome') {
      const welcome = welcomeMessage(
        family,
        people.length,
        initialSuggestionsRef.current,
      );
      setMessages([welcome]);
      latestAssistantIdRef.current = welcome.id;
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialSuggestions, family.name, people.length]);

  useEffect(() => {
    if (!isOpen) return;
    const frame = requestAnimationFrame(() => {
      inputRef.current?.focus();
      messagesEndRef.current?.scrollIntoView({
        behavior: 'auto',
        block: 'end',
      });
    });
    return () => cancelAnimationFrame(frame);
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    const frame = requestAnimationFrame(() => {
      messagesEndRef.current?.scrollIntoView({
        behavior: 'smooth',
        block: 'end',
      });
    });
    return () => cancelAnimationFrame(frame);
  }, [messages, isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose]);

  const scrollToBottom = () => {
    requestAnimationFrame(() => {
      messagesEndRef.current?.scrollIntoView({
        behavior: 'smooth',
        block: 'end',
      });
    });
  };

  const markEnhancementFinished = (messageId: string) => {
    setMessages((previous) =>
      previous.map((message) =>
        message.id === messageId
          ? { ...message, aiPending: false, aiAvailable: false }
          : message,
      ),
    );
  };

  const runQuestion = (
    question: string,
    baseContext: AssistantConversationContext,
    selections: AssistantSelection[],
    visibleUserText?: string,
  ) => {
    const cleanQuestion = question.trim();
    if (!cleanQuestion) return;
    const requestToken = conversationTokenRef.current;

    const userText = (visibleUserText ?? cleanQuestion).trim();
    const userMessage: ChatMessage = {
      id: newId('usr'),
      sender: 'user',
      text: userText,
      status: 'info',
      statusLabel: '',
      citedPersonIds: [],
      actions: [],
      suggestions: [],
      createdAt: Date.now(),
    };

    const assistantId = newId('bot');

    let localAnswer: AssistantAnswer;
    try {
      localAnswer = createLocalHeritageAnswer(
        cleanQuestion,
        records,
        baseContext,
        selections,
      );
    } catch (error) {
      console.error('[Heritage Inquiries] local answer failed', error);
      const errorMessage: ChatMessage = {
        id: assistantId,
        sender: 'assistant',
        text: `I couldn't read the family records for that question. Please try again.\n\nIf the problem continues, reload the page so the latest family data is loaded.`,
        status: 'error',
        statusLabel: 'Unable to answer',
        citedPersonIds: [],
        actions: [],
        suggestions: initialSuggestionsRef.current,
        contextAfter: baseContext,
        contextBefore: baseContext,
        question: cleanQuestion,
        createdAt: Date.now(),
      };
      setMessages((previous) => [...previous, userMessage, errorMessage]);
      latestAssistantIdRef.current = assistantId;
      scrollToBottom();
      return;
    }

    const wantsEnhancement =
      isSupabaseConfigured &&
      (localAnswer.status === 'verified' ||
        localAnswer.status === 'calculated' ||
        localAnswer.status === 'info');

    const assistantMessage = messageFromAnswer(
      localAnswer,
      assistantId,
      cleanQuestion,
      baseContext,
      wantsEnhancement,
    );

    setMessages((previous) => [...previous, userMessage, assistantMessage]);
    latestAssistantIdRef.current = assistantId;
    setContext(localAnswer.context);
    contextRef.current = localAnswer.context;
    scrollToBottom();

    if (!wantsEnhancement) return;

    void enhanceHeritageAnswer(
      cleanQuestion,
      records,
      baseContext,
      selections,
      localAnswer,
    )
      .then((enhanced) => {
        if (conversationTokenRef.current !== requestToken) return;
        if (!enhanced) {
          markEnhancementFinished(assistantId);
          return;
        }
        setMessages((previous) =>
          previous.map((message) =>
            message.id === assistantId
              ? messageFromAnswer(
                  enhanced,
                  assistantId,
                  cleanQuestion,
                  baseContext,
                  false,
                )
              : message,
          ),
        );
        if (latestAssistantIdRef.current === assistantId) {
          setContext(enhanced.context);
          contextRef.current = enhanced.context;
        }
      })
      .catch((error) => {
        if (conversationTokenRef.current !== requestToken) return;
        console.warn('[Heritage Inquiries] enhancement failed', error);
        markEnhancementFinished(assistantId);
      });
  };

  const handleSend = (textToSend?: string) => {
    const question = (textToSend ?? inputQuery).trim();
    if (!question) return;

    const currentContext = contextRef.current;
    const baseContext: AssistantConversationContext = currentContext.pendingQuestion
      ? {
          ...currentContext,
          pendingQuestion: undefined,
          pendingRole: undefined,
          pendingSelections: undefined,
        }
      : currentContext;

    setInputQuery('');
    setIsWorking(true);
    try {
      runQuestion(question, baseContext, []);
    } finally {
      setIsWorking(false);
    }
  };

  const handleOption = (option: AssistantOption, message: ChatMessage) => {
    const base = message.contextAfter ?? contextRef.current;
    const question = base.pendingQuestion ?? message.question ?? option.label;
    runQuestion(question, base, [{ personId: option.personId, role: option.role }], option.label);
  };

  const handleRetry = (message: ChatMessage) => {
    if (!message.question) return;
    runQuestion(
      message.question,
      message.contextBefore ?? {},
      [],
      message.question,
    );
  };

  const handleAction = (action: AssistantAction) => {
    if (action.type === 'view_person' && action.personId) {
      const person = people.find((candidate) => candidate.id === action.personId);
      if (person) {
        onClose();
        onSelectPerson(person);
      }
      return;
    }

    if (action.type === 'explore_relationship' && action.personId) {
      if (action.personBId && onExploreRelationshipPair) {
        onClose();
        onExploreRelationshipPair(action.personId, action.personBId);
        return;
      }
      const person = people.find((candidate) => candidate.id === action.personId);
      if (person) {
        onClose();
        onExploreRelationship(person);
      }
      return;
    }

    if (action.type === 'open_tree') {
      onClose();
      if (onJumpToTreeWithHighlight) {
        const ids = action.personIds?.length
          ? action.personIds
          : action.personId
            ? [action.personId]
            : [];
        if (ids.length > 0) {
          onJumpToTreeWithHighlight(ids);
          return;
        }
      }
      onNavigate('tree');
      return;
    }

    if (action.type === 'view_memories') {
      onClose();
      onNavigate('memories');
      return;
    }

    if (action.type === 'view_events') {
      onClose();
      onNavigate('events');
    }
  };

  const handleNewChat = () => {
    conversationTokenRef.current += 1;
    try {
      sessionStorage.removeItem(storageKey);
    } catch {
      // ignore
    }
    resetToWelcome();
    requestAnimationFrame(() => inputRef.current?.focus());
  };

  if (!isOpen) return null;

  const latestAssistant = [...messages]
    .reverse()
    .find((message) => message.sender === 'assistant');
  const activeSuggestions = (
    latestAssistant?.suggestions?.length
      ? latestAssistant.suggestions
      : initialSuggestions
  ).slice(0, 5);

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center overflow-y-auto bg-stone-900/50 p-0 backdrop-blur-xs sm:items-center sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Tiesora Heritage Inquiries"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div className="flex h-[92dvh] w-full max-w-2xl flex-col overflow-hidden rounded-t-3xl border border-stone-200 bg-white shadow-2xl animate-in fade-in slide-in-from-bottom duration-150 sm:h-[min(88vh,760px)] sm:rounded-3xl sm:zoom-in-95">
        {/* Header */}
        <div className="flex shrink-0 items-center justify-between gap-3 border-b border-stone-200 bg-stone-50/80 px-4 py-3 sm:px-6 sm:py-4">
          <div className="flex min-w-0 items-center gap-2.5">
            <div className="rounded-xl bg-emerald-800 p-2 text-white shadow-xs">
              <Sparkles className="h-4 w-4" />
            </div>
            <div className="min-w-0">
              <h3 className="truncate text-sm font-bold text-stone-900">
                Tiesora Heritage Inquiries
              </h3>
              <p className="truncate text-[11px] text-stone-500">
                Grounded in {people.length} verified family records
              </p>
            </div>
          </div>
          <div className="flex shrink-0 items-center gap-1">
            <button
              type="button"
              onClick={handleNewChat}
              title="Start a new conversation"
              aria-label="Start a new conversation"
              className="rounded-lg p-2 text-stone-400 transition-colors hover:bg-stone-100 hover:text-stone-700"
            >
              <RotateCcw className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close Heritage Inquiries"
              className="rounded-lg p-2 text-stone-400 transition-colors hover:bg-stone-100 hover:text-stone-700"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
        </div>

        {/* Chat messages */}
        <div
          ref={messagesViewportRef}
          className="min-h-0 flex-1 space-y-4 overflow-x-hidden overflow-y-auto px-3 py-4 text-xs sm:px-6"
          aria-live="polite"
        >
          {messages.map((message) => {
            const citedPeople = message.citedPersonIds
              .map((id) => people.find((person) => person.id === id))
              .filter((person): person is FamilyPerson => Boolean(person));

            if (message.sender === 'user') {
              return (
                <div key={message.id} className="flex justify-end">
                  <div className="max-w-[88%] whitespace-pre-wrap break-words rounded-2xl rounded-br-md bg-emerald-800 px-4 py-2.5 text-white shadow-xs">
                    {message.text}
                  </div>
                </div>
              );
            }

            return (
              <div key={message.id} className="flex min-w-0 items-start gap-2.5">
                <div className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-emerald-100 text-emerald-900">
                  <Bot className="h-4 w-4" />
                </div>

                <div className="min-w-0 max-w-[calc(100%-2.4rem)] flex-1 space-y-2 rounded-2xl rounded-tl-md border border-stone-200 bg-stone-50 px-3.5 py-3 text-stone-800 shadow-2xs sm:max-w-[92%] sm:px-4">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <StatusBadge status={message.status} label={message.statusLabel} />
                    {message.aiPending && (
                      <span className="inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-white px-2 py-0.5 text-[10px] font-medium text-emerald-800">
                        <Loader2 className="h-3 w-3 animate-spin" />
                        AI historian reviewing
                      </span>
                    )}
                    {!message.aiPending && message.aiAvailable && (
                      <span className="inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[10px] font-medium text-emerald-800">
                        <Sparkles className="h-3 w-3" />
                        AI-assisted summary
                      </span>
                    )}
                  </div>

                  <MarkdownMessage text={message.text} />

                  {message.relationship && (
                    <RelationshipCard
                      card={message.relationship}
                      people={people}
                      onSelectPerson={(person) => {
                        onClose();
                        onSelectPerson(person);
                      }}
                    />
                  )}

                  {message.options && message.options.length > 0 && (
                    <div className="space-y-1.5 pt-1">
                      <p className="text-[10px] font-semibold uppercase tracking-wide text-stone-400">
                        Select the correct record
                      </p>
                      <div className="flex flex-wrap gap-1.5">
                        {message.options.map((option) => (
                          <button
                            key={`${message.id}-${option.personId}-${option.role}`}
                            type="button"
                            onClick={() => handleOption(option, message)}
                            className="max-w-full whitespace-normal break-words rounded-lg border border-sky-200 bg-sky-50 px-2.5 py-1.5 text-left text-[10px] font-medium text-sky-900 transition-colors hover:border-sky-400 hover:bg-sky-100"
                          >
                            {option.label}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}

                  {citedPeople.length > 0 && (
                    <div className="border-t border-stone-200/80 pt-2">
                      <p className="mb-1.5 text-[10px] font-semibold text-stone-400">
                        Referenced family members
                      </p>
                      <div className="flex flex-wrap gap-1.5">
                        {citedPeople.map((person) => (
                          <button
                            key={`${message.id}-${person.id}`}
                            type="button"
                            onClick={() => {
                              onClose();
                              onSelectPerson(person);
                            }}
                            className="inline-flex max-w-full items-center gap-1 rounded-md border border-stone-200 bg-white px-1.5 py-0.5 text-left text-[10px] font-medium text-stone-700 transition-colors hover:border-emerald-700 hover:text-emerald-900"
                          >
                            <User className="h-3 w-3 shrink-0 text-stone-400" />
                            <span className="break-words">
                              {person.display_name}
                            </span>
                            <span className="shrink-0 text-[9px] text-stone-400">
                              Gen {person.generation_level}
                            </span>
                          </button>
                        ))}
                      </div>
                    </div>
                  )}

                  <ActionButtons actions={message.actions} onAction={handleAction} />

                  {message.status === 'error' && message.question && (
                    <button
                      type="button"
                      onClick={() => handleRetry(message)}
                      className="inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-white px-2 py-1 text-[10px] font-semibold text-rose-800 transition-colors hover:border-rose-400"
                    >
                      <RefreshCw className="h-3 w-3" />
                      Try again
                    </button>
                  )}
                </div>
              </div>
            );
          })}
          <div ref={messagesEndRef} />
        </div>

        {/* Suggestions — wrapping, never horizontal scroll */}
        {activeSuggestions.length > 0 && (
          <div className="shrink-0 border-t border-stone-100 bg-stone-50/60 px-3 py-2 sm:px-6">
            <div className="mb-1.5 flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wide text-stone-400">
              <Compass className="h-3 w-3" />
              Try asking
            </div>
            <div className="flex max-h-24 flex-wrap gap-1.5 overflow-y-auto">
              {activeSuggestions.map((suggestion) => (
                <button
                  key={suggestion}
                  type="button"
                  onClick={() => handleSend(suggestion)}
                  className="max-w-full whitespace-normal break-words rounded-lg border border-stone-200 bg-white px-2.5 py-1.5 text-left text-[10px] font-medium text-stone-700 transition-colors hover:border-emerald-600 hover:bg-emerald-50 hover:text-emerald-900"
                >
                  {suggestion}
                </button>
              ))}
            </div>
          </div>
        )}

        {storageError && (
          <p className="shrink-0 border-t border-amber-100 bg-amber-50 px-4 py-1.5 text-[10px] text-amber-800">
            {storageError}
          </p>
        )}

        {/* Input */}
        <form
          onSubmit={(event) => {
            event.preventDefault();
            handleSend();
          }}
          className="shrink-0 border-t border-stone-200 bg-white p-3 sm:p-4"
          aria-busy={isWorking}
        >
          <div className="flex items-center gap-2">
            <label htmlFor="heritage-inquiry-input" className="sr-only">
              Ask Heritage Inquiries
            </label>
            <input
              id="heritage-inquiry-input"
              ref={inputRef}
              type="text"
              inputMode="text"
              autoComplete="off"
              placeholder="Ask about a person, relationship, generation, or memory..."
              value={inputQuery}
              onChange={(event) => setInputQuery(event.target.value)}
              className="min-w-0 flex-1 rounded-xl border border-stone-300 px-3.5 py-2.5 text-xs outline-none transition-colors placeholder:text-stone-400 focus:border-emerald-700 focus:ring-2 focus:ring-emerald-100"
            />
            <button
              type="submit"
              disabled={!inputQuery.trim() || isWorking}
              aria-label="Send question"
              className="shrink-0 rounded-xl bg-emerald-800 p-2.5 text-white shadow-xs transition-colors hover:bg-emerald-900 disabled:cursor-not-allowed disabled:opacity-40"
            >
              {isWorking ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Send className="h-4 w-4" />
              )}
            </button>
          </div>
          <p className="mt-1.5 hidden text-[10px] text-stone-400 sm:block">
            Answers use only this family's recorded data. Missing records are
            reported as missing, never guessed.
          </p>
        </form>
      </div>
    </div>
  );
};
