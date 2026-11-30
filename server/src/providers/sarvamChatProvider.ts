import type { SarvamChatBackendStatus } from '../../../shared/types.js';

export interface SarvamChatOptions {
  apiKey: string | null;
  model?: 'sarvam-105b-conversations' | 'sarvam-105b';
  fetchFn?: typeof fetch;
  endpoint?: string;
}

export interface SarvamChatToolCall {
  id: string;
  name: string;
  arguments: Record<string, unknown>;
}

export interface SarvamChatResult {
  success: boolean;
  model: string;
  content: string;
  toolCalls: SarvamChatToolCall[];
  error?: string;
}

const DEFAULT_SARVAM_CHAT_ENDPOINT = 'https://api.sarvam.ai/v1/chat/completions';

const ORCHESTRATOR_TOOLS = [
  {
    type: 'function',
    function: {
      name: 'route_civic_help',
      description:
        'Route a speaker utterance to Civic Help when the speaker reports a municipal/civic issue (water leak, streetlight, pothole, garbage, drainage) or checks complaint status.',
      parameters: {
        type: 'object',
        properties: {
          intent: {
            type: 'string',
            enum: ['create_complaint', 'check_complaint_status', 'list_complaints'],
          },
          reply: {
            type: 'string',
            description: 'Concise helpful reply in simple English to be translated for the resident.',
          },
        },
        required: ['intent', 'reply'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'keep_interpreter_turn',
      description:
        'Keep normal human-to-human multilingual dialogue in the direct interpreter pipeline without triggering Civic Help.',
      parameters: {
        type: 'object',
        properties: {},
      },
    },
  },
];

/**
 * Optional Sarvam-105B Conversations provider using POST https://api.sarvam.ai/v1/chat/completions.
 * Supports documented OpenAI-compatible function/tool calling for conversational routing.
 */
export class SarvamChatProvider {
  readonly id = 'sarvam_chat' as const;
  private readonly apiKey: string | null;
  private readonly model: 'sarvam-105b-conversations' | 'sarvam-105b';
  private readonly fetchFn: typeof fetch;
  private readonly endpoint: string;

  constructor(options: SarvamChatOptions) {
    this.apiKey = options.apiKey;
    this.model = options.model ?? 'sarvam-105b-conversations';
    this.fetchFn = options.fetchFn ?? fetch;
    this.endpoint = options.endpoint ?? DEFAULT_SARVAM_CHAT_ENDPOINT;
  }

  getStatus(): SarvamChatBackendStatus {
    return {
      id: 'sarvam_chat',
      name: 'Sarvam-105B Conversations (Orchestrator)',
      configured: Boolean(this.apiKey),
      availableOffline: false,
      model: this.model,
      detail: this.apiKey
        ? `Configured on backend (${this.model}). Powers optional voice-agent intent routing and Civic Help tool calls.`
        : `Not configured (SARVAM_API_KEY is unset). Using deterministic local routing for Interpreter and Civic Help.`,
    };
  }

  async classifyAndRespond(input: {
    utterance: string;
    sourceLanguage: string;
    targetLanguage: string;
    timeoutMs?: number;
  }): Promise<SarvamChatResult> {
    if (!this.apiKey) {
      return {
        success: false,
        model: this.model,
        content: '',
        toolCalls: [],
        error: 'SARVAM_API_KEY is not configured for Sarvam-105B Conversations.',
      };
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), input.timeoutMs ?? 12000);

    try {
      const response = await this.fetchFn(this.endpoint, {
        method: 'POST',
        headers: {
          'api-subscription-key': this.apiKey,
          'content-type': 'application/json',
        },
        body: JSON.stringify({
          model: this.model,
          temperature: 0.2,
          max_tokens: 250,
          tools: ORCHESTRATOR_TOOLS,
          tool_choice: 'auto',
          messages: [
            {
              role: 'system',
              content:
                'You are BoloSetu ConversationOrchestrator. Decide if an utterance is normal human-to-human dialogue (call keep_interpreter_turn) or an explicit civic complaint / complaint status check requiring Civic Help (call route_civic_help). Do not force casual human dialogue into civic complaints. For route_civic_help, write the "reply" argument in concise plain English stating a local simulated draft was saved on the device (never claim a government ticket was actually submitted or that officials will inspect it).',
            },
            {
              role: 'user',
              content: `Speaker language: ${input.sourceLanguage}, Receiver language: ${input.targetLanguage}. Utterance: "${input.utterance}"`,
            },
          ],
        }),
        signal: controller.signal,
      });

      const body = (await response.json().catch(() => ({}))) as {
        choices?: Array<{
          message?: {
            content?: string | null;
            tool_calls?: Array<{
              id?: string;
              function?: { name?: string; arguments?: string };
            }>;
          };
        }>;
        error?: { message?: string } | string;
        message?: string;
      };

      if (!response.ok) {
        const msg =
          typeof body.error === 'string'
            ? body.error
            : body.error?.message ?? body.message ?? `HTTP ${response.status}`;
        return {
          success: false,
          model: this.model,
          content: '',
          toolCalls: [],
          error: `Sarvam-105B error: ${msg}`,
        };
      }

      const msg = body.choices?.[0]?.message;
      const rawToolCalls = msg?.tool_calls ?? [];
      const toolCalls: SarvamChatToolCall[] = rawToolCalls.map((tc, idx) => {
        let parsedArgs: Record<string, unknown> = {};
        if (tc.function?.arguments) {
          try {
            parsedArgs = JSON.parse(tc.function.arguments) as Record<string, unknown>;
          } catch {
            parsedArgs = {};
          }
        }
        return {
          id: tc.id ?? `tc-${idx}`,
          name: tc.function?.name ?? '',
          arguments: parsedArgs,
        };
      });

      return {
        success: true,
        model: this.model,
        content: (msg?.content ?? '').trim(),
        toolCalls,
      };
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Network error';
      return {
        success: false,
        model: this.model,
        content: '',
        toolCalls: [],
        error: `Sarvam-105B connection error: ${msg}`,
      };
    } finally {
      clearTimeout(timer);
    }
  }
}
