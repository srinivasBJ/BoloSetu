import { getLanguageConfig, normalizeLanguageCode } from '../../../shared/languages.js';
import type { BatchSttJobState, SpeechBatchResult } from '../../../shared/types.js';

const DEFAULT_SARVAM_BATCH_BASE = 'https://api.sarvam.ai/speech-to-text/job/v1';

export interface SarvamBatchSpeechOptions {
  apiKey: string | null;
  model?: 'saaras:v4' | 'saaras:v3';
  fetchFn?: typeof fetch;
  endpointBase?: string;
}

interface BatchInitResponse {
  job_id?: string;
  job_state?: BatchSttJobState;
  storage_container_type?: string;
  error?: { message?: string } | string;
  message?: string;
  detail?: string;
}

interface BatchUploadUrlsResponse {
  job_id?: string;
  storage_container_type?: string;
  upload_urls?: Record<string, { file_url?: string }>;
  error?: { message?: string } | string;
  message?: string;
}

interface BatchStatusResponse {
  job_id?: string;
  job_state?: BatchSttJobState;
  error_message?: string;
  storage_container_type?: string;
  job_details?: Array<{
    state?: string;
    error_message?: string;
    outputs?: Array<{ file_name?: string; file_id?: string }>;
  }>;
  error?: { message?: string } | string;
  message?: string;
}

interface BatchDownloadUrlsResponse {
  download_urls?: Record<string, { file_url?: string }>;
  error?: { message?: string } | string;
  message?: string;
}

interface BatchTranscriptFileJson {
  transcript?: string;
  language_code?: string;
  language_probability?: number;
  diarized_transcript?: {
    entries?: Array<{ transcript?: string }>;
  };
}

interface CachedBatchMeta {
  jobId: string;
  createdAt: number;
  mode: 'transcribe' | 'codemix';
  languageCode: string;
}

/**
 * Sarvam AI Batch Speech-to-Text Client (`/speech-to-text/job/v1`).
 * Supports audio longer than 30s (up to 2 hours per file) using documented
 * initiate -> upload-files -> presigned PUT (AWS S3 or Azure BlockBlob) -> start -> status -> download-files flow.
 */
export class SarvamBatchSpeechProvider {
  readonly id = 'sarvam_saaras_batch' as const;
  private readonly apiKey: string | null;
  private readonly model: 'saaras:v4' | 'saaras:v3';
  private readonly fetchFn: typeof fetch;
  private readonly endpointBase: string;
  private readonly requestDedup = new Map<string, CachedBatchMeta>();
  private readonly jobMeta = new Map<string, { mode: 'transcribe' | 'codemix'; languageCode: string }>();

  constructor(options: SarvamBatchSpeechOptions) {
    this.apiKey = options.apiKey;
    this.model = options.model ?? 'saaras:v4';
    this.fetchFn = options.fetchFn ?? fetch;
    this.endpointBase = (options.endpointBase ?? DEFAULT_SARVAM_BATCH_BASE).replace(/\/$/, '');
  }

  private resolveLanguageCode(code?: string): string {
    if (!code || code === 'auto' || code === 'unknown') return 'unknown';
    return getLanguageConfig(code)?.sarvamCode ?? 'unknown';
  }

  private pickFileExt(mimeType: string): { cleanMime: string; filename: string } {
    const cleanMime = mimeType?.split(';')[0]?.trim() || 'audio/webm';
    if (cleanMime.includes('wav')) return { cleanMime, filename: 'civic-issue.wav' };
    if (cleanMime.includes('ogg')) return { cleanMime, filename: 'civic-issue.ogg' };
    if (cleanMime.includes('mp4') || cleanMime.includes('m4a')) {
      return { cleanMime, filename: 'civic-issue.m4a' };
    }
    if (cleanMime.includes('mpeg') || cleanMime.includes('mp3')) {
      return { cleanMime, filename: 'civic-issue.mp3' };
    }
    return { cleanMime, filename: 'civic-issue.webm' };
  }

  private sanitizeError(err: unknown): string {
    if (err instanceof Error && err.name === 'AbortError') {
      return 'Sarvam Batch upstream request timed out.';
    }
    const raw = err instanceof Error ? err.message : String(err ?? 'Unknown error');
    return this.apiKey ? raw.replaceAll(this.apiKey, '[REDACTED]') : raw;
  }

  private async fetchWithTimeout(
    url: string,
    init: RequestInit,
    timeoutMs: number = 20_000
  ): Promise<Response> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      return await this.fetchFn(url, {
        ...init,
        signal: controller.signal,
      });
    } finally {
      clearTimeout(timer);
    }
  }

  private pruneCache(): void {
    const cutoff = Date.now() - 15 * 60 * 1000;
    for (const [k, meta] of this.requestDedup.entries()) {
      if (meta.createdAt < cutoff || this.requestDedup.size > 500) {
        this.requestDedup.delete(k);
        this.jobMeta.delete(meta.jobId);
      }
    }
    if (this.jobMeta.size > 500) {
      const oldestKey = this.jobMeta.keys().next().value;
      if (oldestKey) this.jobMeta.delete(oldestKey);
    }
  }

  private extractApiMessage(body: Record<string, unknown>, fallbackStatus: number): string {
    if (typeof body.error === 'string') return body.error;
    if (body.error && typeof body.error === 'object' && 'message' in body.error) {
      const m = (body.error as { message?: unknown }).message;
      if (typeof m === 'string' && m.trim()) return m;
    }
    if (typeof body.message === 'string' && body.message.trim()) return body.message;
    if (typeof body.detail === 'string' && body.detail.trim()) return body.detail;
    if (typeof body.error_message === 'string' && body.error_message.trim()) return body.error_message;
    return `HTTP ${fallbackStatus}`;
  }

  async submitBatchJob(input: {
    audioBuffer: Buffer;
    mimeType: string;
    languageCode?: string;
    mode?: 'transcribe' | 'codemix';
    clientRequestId?: string;
    waitMs?: number;
    pollIntervalMs?: number;
  }): Promise<SpeechBatchResult> {
    const mode: 'transcribe' | 'codemix' = input.mode === 'codemix' ? 'codemix' : 'transcribe';
    const sarvamLang = this.resolveLanguageCode(input.languageCode);

    if (!input.audioBuffer || input.audioBuffer.byteLength === 0) {
      return {
        jobId: '',
        jobState: 'Failed',
        model: this.model,
        mode,
        languageCode: sarvamLang,
        transcript: '',
        detectedLanguage: 'unknown',
        errorCode: 'EMPTY_AUDIO',
        error: 'Cannot submit empty 0-byte recording to Sarvam Batch STT.',
        success: false,
      };
    }

    if (!this.apiKey) {
      return {
        jobId: '',
        jobState: 'Failed',
        model: this.model,
        mode,
        languageCode: sarvamLang,
        transcript: '',
        detectedLanguage: 'unknown',
        errorCode: 'API_KEY_MISSING',
        error: 'SARVAM_API_KEY is not configured on backend for Batch Speech-to-Text.',
        success: false,
      };
    }

    this.pruneCache();

    // Idempotent duplicate request protection
    if (input.clientRequestId) {
      const existing = this.requestDedup.get(input.clientRequestId);
      if (existing && Date.now() - existing.createdAt < 15 * 60 * 1000) {
        const statusRes = await this.getJobStatus(existing.jobId);
        return { ...statusRes, deduplicated: true };
      }
    }

    const { cleanMime, filename } = this.pickFileExt(input.mimeType);

    try {
      // 1. Initiate job
      const initRes = await this.fetchWithTimeout(
        this.endpointBase,
        {
          method: 'POST',
          headers: {
            'api-subscription-key': this.apiKey,
            'content-type': 'application/json',
          },
          body: JSON.stringify({
            job_parameters: {
              model: this.model,
              mode,
              language_code: sarvamLang,
              with_diarization: false,
              with_timestamps: false,
            },
          }),
        },
        20_000
      );
      const initBody = (await initRes.json().catch(() => ({}))) as BatchInitResponse;
      if (!initRes.ok || !initBody.job_id) {
        const msg = this.extractApiMessage(initBody as Record<string, unknown>, initRes.status);
        const isAuth = initRes.status === 401 || initRes.status === 403;
        return {
          jobId: '',
          jobState: 'Failed',
          model: this.model,
          mode,
          languageCode: sarvamLang,
          transcript: '',
          detectedLanguage: 'unknown',
          errorCode: isAuth ? 'AUTH_FAILED' : `BATCH_INIT_${initRes.status}`,
          error: isAuth
            ? `Sarvam authentication failed (HTTP ${initRes.status}): verify SARVAM_API_KEY in server .env.`
            : `Failed to initiate Sarvam Batch job: ${msg}`,
          success: false,
        };
      }

      const jobId = initBody.job_id;
      this.jobMeta.set(jobId, { mode, languageCode: sarvamLang });
      if (input.clientRequestId) {
        this.requestDedup.set(input.clientRequestId, {
          jobId,
          createdAt: Date.now(),
          mode,
          languageCode: sarvamLang,
        });
      }

      // 2. Request upload URL
      const uploadMetaRes = await this.fetchWithTimeout(
        `${this.endpointBase}/upload-files`,
        {
          method: 'POST',
          headers: {
            'api-subscription-key': this.apiKey,
            'content-type': 'application/json',
          },
          body: JSON.stringify({ job_id: jobId, files: [filename] }),
        },
        20_000
      );
      const uploadMetaBody = (await uploadMetaRes.json().catch(() => ({}))) as BatchUploadUrlsResponse;
      const uploadUrl = uploadMetaBody.upload_urls?.[filename]?.file_url;
      if (!uploadMetaRes.ok || !uploadUrl) {
        const msg = this.extractApiMessage(
          uploadMetaBody as Record<string, unknown>,
          uploadMetaRes.status
        );
        return {
          jobId,
          jobState: 'Failed',
          model: this.model,
          mode,
          languageCode: sarvamLang,
          transcript: '',
          detectedLanguage: 'unknown',
          errorCode: 'BATCH_UPLOAD_URL_FAILED',
          error: `Sarvam Batch upload URL generation failed: ${msg}`,
          success: false,
        };
      }

      // 3. PUT binary audio payload to AWS S3 or Azure BlockBlob presigned URL
      const containerType = (
        uploadMetaBody.storage_container_type ??
        initBody.storage_container_type ??
        ''
      ).toLowerCase();
      const putHeaders: Record<string, string> = { 'Content-Type': cleanMime };
      if (containerType.includes('azure')) {
        putHeaders['x-ms-blob-type'] = 'BlockBlob';
      }

      const putRes = await this.fetchWithTimeout(
        uploadUrl,
        {
          method: 'PUT',
          headers: putHeaders,
          body: new Uint8Array(input.audioBuffer),
        },
        45_000
      );
      if (!putRes.ok) {
        return {
          jobId,
          jobState: 'Failed',
          model: this.model,
          mode,
          languageCode: sarvamLang,
          transcript: '',
          detectedLanguage: 'unknown',
          errorCode: `BATCH_UPLOAD_PUT_${putRes.status}`,
          error: `Audio upload to batch storage failed (HTTP ${putRes.status}).`,
          success: false,
        };
      }

      // 4. Start processing job
      const startRes = await this.fetchWithTimeout(
        `${this.endpointBase}/${encodeURIComponent(jobId)}/start`,
        {
          method: 'POST',
          headers: {
            'api-subscription-key': this.apiKey,
          },
        },
        20_000
      );
      if (!startRes.ok) {
        const startBody = (await startRes.json().catch(() => ({}))) as Record<string, unknown>;
        return {
          jobId,
          jobState: 'Failed',
          model: this.model,
          mode,
          languageCode: sarvamLang,
          transcript: '',
          detectedLanguage: 'unknown',
          errorCode: `BATCH_START_${startRes.status}`,
          error: `Failed to start Sarvam Batch job: ${this.extractApiMessage(startBody, startRes.status)}`,
          success: false,
        };
      }

      // 5. Optionally wait briefly so shorter 35-60s jobs finish cleanly in initial request
      const waitMs = input.waitMs ?? 8000;
      const pollEvery = input.pollIntervalMs ?? 1200;
      const deadline = Date.now() + Math.max(0, waitMs);

      let latest = await this.getJobStatus(jobId);
      while (
        Date.now() < deadline &&
        latest.success &&
        latest.jobState !== 'Completed' &&
        latest.jobState !== 'Failed'
      ) {
        await new Promise((r) => setTimeout(r, pollEvery));
        latest = await this.getJobStatus(jobId);
      }

      return latest;
    } catch (err) {
      return {
        jobId: '',
        jobState: 'Failed',
        model: this.model,
        mode,
        languageCode: sarvamLang,
        transcript: '',
        detectedLanguage: 'unknown',
        errorCode: 'BATCH_NETWORK_ERROR',
        error: `Sarvam Batch network error: ${this.sanitizeError(err)}`,
        success: false,
      };
    }
  }

  async getJobStatus(jobId: string): Promise<SpeechBatchResult> {
    const meta = this.jobMeta.get(jobId) ?? {
      mode: 'codemix' as const,
      languageCode: 'unknown',
    };

    if (!this.apiKey) {
      return {
        jobId,
        jobState: 'Failed',
        model: this.model,
        mode: meta.mode,
        languageCode: meta.languageCode,
        transcript: '',
        detectedLanguage: 'unknown',
        errorCode: 'API_KEY_MISSING',
        error: 'SARVAM_API_KEY is not configured on backend.',
        success: false,
      };
    }

    if (!jobId.trim()) {
      return {
        jobId: '',
        jobState: 'Failed',
        model: this.model,
        mode: meta.mode,
        languageCode: meta.languageCode,
        transcript: '',
        detectedLanguage: 'unknown',
        errorCode: 'INVALID_JOB_ID',
        error: 'Missing Batch jobId.',
        success: false,
      };
    }

    try {
      const statusRes = await this.fetchWithTimeout(
        `${this.endpointBase}/${encodeURIComponent(jobId)}/status`,
        {
          headers: { 'api-subscription-key': this.apiKey },
        },
        15_000
      );
      const body = (await statusRes.json().catch(() => ({}))) as BatchStatusResponse;

      if (!statusRes.ok) {
        const msg = this.extractApiMessage(body as Record<string, unknown>, statusRes.status);
        return {
          jobId,
          jobState: 'Failed',
          model: this.model,
          mode: meta.mode,
          languageCode: meta.languageCode,
          transcript: '',
          detectedLanguage: 'unknown',
          errorCode: statusRes.status === 401 || statusRes.status === 403 ? 'AUTH_FAILED' : `HTTP_${statusRes.status}`,
          error: `Batch status lookup failed: ${msg}`,
          success: false,
        };
      }

      const jobState: BatchSttJobState = body.job_state ?? 'Pending';
      if (jobState === 'Failed') {
        const detailErr =
          body.job_details?.find((d) => d.error_message)?.error_message ||
          body.error_message ||
          'Sarvam Batch transcription failed.';
        return {
          jobId,
          jobState: 'Failed',
          model: this.model,
          mode: meta.mode,
          languageCode: meta.languageCode,
          transcript: '',
          detectedLanguage: 'unknown',
          errorCode: 'BATCH_JOB_FAILED',
          error: detailErr,
          success: false,
        };
      }

      if (jobState !== 'Completed') {
        return {
          jobId,
          jobState,
          model: this.model,
          mode: meta.mode,
          languageCode: meta.languageCode,
          transcript: '',
          detectedLanguage: 'unknown',
          success: true,
        };
      }

      const outputFiles =
        body.job_details?.flatMap((d) =>
          (d.outputs ?? []).map((o) => o.file_name).filter((n): n is string => Boolean(n))
        ) ?? [];

      if (outputFiles.length === 0) {
        return {
          jobId,
          jobState: 'Failed',
          model: this.model,
          mode: meta.mode,
          languageCode: meta.languageCode,
          transcript: '',
          detectedLanguage: 'unknown',
          errorCode: 'BATCH_NO_OUTPUTS',
          error: 'Sarvam Batch job completed without output files.',
          success: false,
        };
      }

      // Retrieve download URL for primary output JSON
      const dlMetaRes = await this.fetchWithTimeout(
        `${this.endpointBase}/download-files`,
        {
          method: 'POST',
          headers: {
            'api-subscription-key': this.apiKey,
            'content-type': 'application/json',
          },
          body: JSON.stringify({ job_id: jobId, files: outputFiles }),
        },
        15_000
      );
      const dlMetaBody = (await dlMetaRes.json().catch(() => ({}))) as BatchDownloadUrlsResponse;
      const firstFile = outputFiles[0];
      const dlUrl = dlMetaBody.download_urls?.[firstFile]?.file_url;
      if (!dlMetaRes.ok || !dlUrl) {
        const msg = this.extractApiMessage(dlMetaBody as Record<string, unknown>, dlMetaRes.status);
        return {
          jobId,
          jobState: 'Failed',
          model: this.model,
          mode: meta.mode,
          languageCode: meta.languageCode,
          transcript: '',
          detectedLanguage: 'unknown',
          errorCode: 'BATCH_DOWNLOAD_URL_FAILED',
          error: `Batch download link failed: ${msg}`,
          success: false,
        };
      }

      const transcriptRes = await this.fetchWithTimeout(dlUrl, {}, 20_000);
      const transcriptJson = (await transcriptRes.json().catch(() => ({}))) as BatchTranscriptFileJson;

      const rawTranscript =
        (transcriptJson.transcript ?? '').trim() ||
        (transcriptJson.diarized_transcript?.entries
          ?.map((e) => e.transcript?.trim())
          .filter(Boolean)
          .join(' ') ??
          '');

      const detected = transcriptJson.language_code
        ? normalizeLanguageCode(transcriptJson.language_code)
        : meta.languageCode === 'unknown'
          ? 'unknown'
          : normalizeLanguageCode(meta.languageCode);

      if (!rawTranscript) {
        return {
          jobId,
          jobState: 'Completed',
          model: this.model,
          mode: meta.mode,
          languageCode: transcriptJson.language_code ?? meta.languageCode,
          transcript: '',
          detectedLanguage: detected,
          languageProbability: transcriptJson.language_probability,
          errorCode: 'EMPTY_TRANSCRIPT',
          error: 'Batch job completed but no intelligible speech was detected in the recording.',
          success: false,
        };
      }

      return {
        jobId,
        jobState: 'Completed',
        model: this.model,
        mode: meta.mode,
        languageCode: transcriptJson.language_code ?? meta.languageCode,
        transcript: rawTranscript,
        detectedLanguage: detected,
        languageProbability: transcriptJson.language_probability,
        success: true,
      };
    } catch (err) {
      return {
        jobId,
        jobState: 'Failed',
        model: this.model,
        mode: meta.mode,
        languageCode: meta.languageCode,
        transcript: '',
        detectedLanguage: 'unknown',
        errorCode: 'BATCH_POLL_NETWORK_ERROR',
        error: `Batch status poll error: ${this.sanitizeError(err)}`,
        success: false,
      };
    }
  }
}
