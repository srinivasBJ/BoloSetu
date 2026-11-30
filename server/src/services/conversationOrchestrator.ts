import { normalizeLanguageCode } from '../../../shared/languages.js';
import type {
  AgentIntent,
  OrchestrationRequest,
  OrchestrationResult,
} from '../../../shared/types.js';
import {
  CivicComplaintAgent,
  classifyComplaintCategory,
} from '../agents/civicComplaintAgent.js';
import type { ServerConfig } from '../config.js';
import { SarvamChatProvider } from '../providers/sarvamChatProvider.js';
import { TranslationService } from './translationService.js';

export interface ConversationOrchestratorDeps {
  config: ServerConfig;
  translationService?: TranslationService;
  civicAgent?: CivicComplaintAgent;
  chatProvider?: SarvamChatProvider;
}

const CIVIC_INTENT_KEYWORDS =
  /\b(water|pipe|leak|leakage|streetlight|street light|lamp|pothole|road|garbage|trash|waste|drain|drainage|sewer|gutter|complaint|status|ticket|ward|municipal|corporation)\b|(నీటి|నీరు|పైపు|లీక్|దీపం|గుంత|చెత్త|కాలువ|ఫిర్యాదు|पानी|पाइप|लीक|बत्ती|गड्ढा|कचरा|नाली|शिकायत|પાણી|પાઇપ|લીક|લાઇટ|ખાડો|કચરો|ગટર|ફરિયાદ)/i;

/**
 * Central Voice ConversationOrchestrator routing utterances cleanly between:
 *  A) Human-to-Human Multilingual Interpreter (default)
 *  B) Civic Help Capability (complaint drafting, slot extraction, local status check)
 * Optionally leverages `sarvam-105b-conversations` tool calling when enabled & configured.
 */
export class ConversationOrchestrator {
  private readonly translationService: TranslationService;
  private readonly civicAgent: CivicComplaintAgent;
  private readonly chatProvider: SarvamChatProvider;
  private readonly config: ServerConfig;

  constructor(deps: ConversationOrchestratorDeps) {
    this.config = deps.config;
    this.translationService = deps.translationService ?? new TranslationService(deps.config);
    this.civicAgent = deps.civicAgent ?? new CivicComplaintAgent();
    this.chatProvider =
      deps.chatProvider ??
      new SarvamChatProvider({
        apiKey: deps.config.sarvamApiKey,
        model: deps.config.sarvamChatModel,
      });
  }

  private deterministicNeedsCivicHelp(text: string): {
    isCivic: boolean;
    intent: AgentIntent;
  } {
    const clean = text.trim();
    if (!clean) return { isCivic: false, intent: 'create_complaint' };
    const category = classifyComplaintCategory(clean);
    const detectedIntent = this.civicAgent.detectIntent(clean);
    const hasCivicKeyword = CIVIC_INTENT_KEYWORDS.test(clean);
    if (
      detectedIntent === 'check_complaint_status' ||
      detectedIntent === 'list_complaints' ||
      category !== 'other' ||
      hasCivicKeyword
    ) {
      return { isCivic: true, intent: detectedIntent };
    }
    return { isCivic: false, intent: detectedIntent };
  }

  async orchestrate(req: OrchestrationRequest): Promise<OrchestrationResult> {
    const trimmed = req.text.trim();
    const srcNorm =
      req.sourceLanguage === 'auto' ? 'auto' : normalizeLanguageCode(req.sourceLanguage);
    const tgtNorm = normalizeLanguageCode(req.targetLanguage);
    const mode = req.mode ?? 'auto';

    // Always translate for interpreter visibility (unless source and target are explicitly identical in civic_help mode)
    const shouldTranslatePair =
      srcNorm === 'auto' || srcNorm !== tgtNorm;

    const translation = shouldTranslatePair
      ? await this.translationService.translate({
          text: trimmed,
          sourceLanguage: srcNorm,
          targetLanguage: tgtNorm,
          allowCloud: req.allowCloudTranslation === true,
        })
      : {
          originalText: trimmed,
          translatedText: trimmed,
          sourceLanguage: srcNorm,
          targetLanguage: tgtNorm,
          detectedLanguage: srcNorm,
          provider: 'local_demo' as const,
          translated: false,
          preservedEntities: [],
          missingEntities: [],
          requiresConfirmation: true,
          error: 'Source and target languages are identical.',
        };

    // Strict Interpreter mode never triggers Civic Help
    if (mode === 'interpreter') {
      return {
        capability: 'interpreter',
        reasoningProvider: 'deterministic_router',
        intent: 'human_interpretation',
        translation,
        simulated: false,
      };
    }

    let routeToCivic = mode === 'civic_help';
    let reasoningProvider: OrchestrationResult['reasoningProvider'] = 'deterministic_router';
    let llmIntent: AgentIntent = this.civicAgent.detectIntent(trimmed);
    let llmReplyEnglish = '';

    if (mode === 'auto') {
      if (this.config.sarvamApiKey && req.allowCloudReasoning === true) {
        const chatRes = await this.chatProvider.classifyAndRespond({
          utterance: trimmed,
          sourceLanguage: translation.detectedLanguage || srcNorm,
          targetLanguage: tgtNorm,
        });
        if (chatRes.success && chatRes.toolCalls.length > 0) {
          reasoningProvider = 'sarvam-105b-conversations';
          const civicCall = chatRes.toolCalls.find((tc) => tc.name === 'route_civic_help');
          if (civicCall) {
            routeToCivic = true;
            const argIntent = civicCall.arguments.intent;
            if (
              argIntent === 'create_complaint' ||
              argIntent === 'check_complaint_status' ||
              argIntent === 'list_complaints'
            ) {
              llmIntent = argIntent;
            }
            if (typeof civicCall.arguments.reply === 'string') {
              llmReplyEnglish = civicCall.arguments.reply.trim();
            }
          } else {
            routeToCivic = false;
          }
        }
      }

      if (reasoningProvider === 'deterministic_router') {
        const det = this.deterministicNeedsCivicHelp(trimmed);
        routeToCivic = det.isCivic;
        llmIntent = det.intent;
      }
    }

    if (!routeToCivic) {
      return {
        capability: 'interpreter',
        reasoningProvider,
        intent: 'human_interpretation',
        translation,
        simulated: false,
      };
    }

    // Execute Civic Help Capability
    const englishTranslation =
      srcNorm === 'en'
        ? trimmed
        : tgtNorm === 'en' && translation.translated
          ? translation.translatedText
          : (
              await this.translationService.translate({
                text: trimmed,
                sourceLanguage:
                  translation.detectedLanguage && translation.detectedLanguage !== 'unknown'
                    ? translation.detectedLanguage
                    : srcNorm,
                targetLanguage: 'en',
                allowCloud: req.allowCloudTranslation === true,
              })
            ).translatedText;

    const civicAnalysis = await this.civicAgent.analyzeComplaint({
      transcript: trimmed,
      language:
        translation.detectedLanguage && translation.detectedLanguage !== 'unknown'
          ? translation.detectedLanguage
          : srcNorm,
      translatedDescription: englishTranslation !== trimmed ? englishTranslation : undefined,
    });

    const localCount = Array.isArray(req.localComplaints) ? req.localComplaints.length : 0;
    const latestLocal = localCount > 0 ? req.localComplaints![0] : undefined;

    if (!llmReplyEnglish) {
      if (llmIntent === 'check_complaint_status' || llmIntent === 'list_complaints') {
        llmReplyEnglish =
          localCount > 0 && latestLocal
            ? `Found ${localCount} locally saved complaint(s). Latest: ${latestLocal.complaint_id} (${latestLocal.category.replace(/_/g, ' ')}, status: ${latestLocal.status}). Simulated record only.`
            : 'No saved local complaint drafts found on this device. Describe your civic issue to create a local draft.';
      } else {
        const cat = civicAnalysis.complaint.category.replace(/_/g, ' ');
        const missing =
          civicAnalysis.follow_up_questions.length > 0
            ? ` ${civicAnalysis.follow_up_questions[0]}`
            : ' Ready for review and local save.';
        llmReplyEnglish = `Civic Help prepared a ${cat} draft (${civicAnalysis.complaint.complaint_id}).${missing}`;
      }
    }

    // Translate assistant response back into speaker's language cleanly
    const replyLang =
      translation.detectedLanguage && translation.detectedLanguage !== 'unknown'
        ? normalizeLanguageCode(translation.detectedLanguage)
        : srcNorm === 'auto'
          ? 'en'
          : srcNorm;

    let assistantReplyTranslated = llmReplyEnglish;
    if (replyLang !== 'en') {
      const replyTr = await this.translationService.translate({
        text: llmReplyEnglish,
        sourceLanguage: 'en',
        targetLanguage: replyLang,
        allowCloud: req.allowCloudTranslation === true,
      });
      if (replyTr.translated) {
        assistantReplyTranslated = replyTr.translatedText;
      }
    }

    return {
      capability: 'civic_help',
      reasoningProvider,
      intent: llmIntent,
      translation,
      civicAnalysis,
      assistantReplyOriginal: llmReplyEnglish,
      assistantReplyTranslated,
      assistantTargetLanguage: replyLang,
      simulated: true,
      notice:
        'Civic Help draft/status generated locally (simulated prototype; not sent to a government office).',
    };
  }
}
