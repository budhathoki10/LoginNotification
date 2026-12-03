export type Severity = "info" | "warning" | "error" | "critical";
export interface EventData {
  signup: { username?: string; totalUsers?: number };
  login: { username?: string };
  logout: { username?: string };
  accountDeleted: { username?: string; totalUsers?: number };
  payment: { username?: string; amount: number; currency: string };
  subscription: {
    username?: string;
    plan: string;
    amount: number;
    currency: string;
    interval: string;
  };
  paymentFailed: { username?: string; reason: string };
  subscriptionCancelled: { username?: string; plan: string };
  error: { message: string; severity?: Severity; source?: string };
  deployment: {
    version: string;
    environment: string;
    status: "success" | "failed";
  };
  feedback: { username?: string; message: string; rating?: number };
  milestone: { title: string; value?: number };
  custom: { title: string; emoji?: string; fields?: Record<string, unknown> };
}
export type EventType = keyof EventData;
export interface NotificationEvent {
  id: string;
  type: string;
  project: string;
  data: Record<string, unknown>;
  timestamp: string;
  environment?: string;
  severity: Severity;
}
export interface Message {
  title: string;
  fields: Record<string, unknown>;
  description?: string;
  severity?: Severity;
}
export interface SafeError {
  code: string;
  message: string;
}
export interface ProviderResult {
  provider: string;
  success: boolean;
  attempts: number;
  error?: SafeError;
}
export interface DeliveryResult {
  eventId: string;
  status: "delivered" | "partial" | "failed" | "skipped";
  results: ProviderResult[];
  error?: SafeError;
}
export interface DeliveryOptions {
  providers?: string[];
  deduplicationKey?: string;
  cooldownMs?: number;
  signal?: AbortSignal;
}
export interface Provider {
  name: string;
  minIntervalMs?: number;
  send(
    message: Message,
    context: { signal: AbortSignal; event: NotificationEvent },
  ): Promise<void>;
}
export interface RetryPolicy {
  maxAttempts?: number;
  baseDelayMs?: number;
  maxDelayMs?: number;
}
export interface RateLimitPolicy {
  minIntervalMs?: number;
}
export interface QueueConfiguration {
  concurrency?: number;
  capacity?: number;
}
export interface Diagnostic {
  code: string;
  eventId?: string;
  provider?: string;
  attempt?: number;
}
export interface NotifierConfig {
  project: string;
  environment?: string;
  anonymous?: boolean;
  providers: {
    telegram?: { botToken: string; chatId: string | number };
    discord?: {
      webhookUrl: string;
      username?: string;
      mode?: "embed" | "text";
    };
    custom?: Provider[];
  };
  getTotalUsers?: () => Promise<number>;
  strict?: boolean;
  timeoutMs?: number;
  deadlineMs?: number;
  retry?: RetryPolicy;
  queue?: QueueConfiguration;
  rateLimit?: RateLimitPolicy;
  deduplication?: { ttlMs?: number; capacity?: number };
  events?: Partial<Record<EventType | string, boolean>>;
  filters?: {
    severities?: Severity[];
    environments?: string[];
    predicate?: (event: NotificationEvent) => boolean;
  };
  formatting?: {
    showTimestamp?: boolean;
    showEnvironment?: boolean;
    showEmojis?: boolean;
    timezone?: string;
  };
  templates?: Partial<
    Record<EventType | string, (event: NotificationEvent) => Message>
  >;
  redactionKeys?: string[];
  sanitise?: (data: Record<string, unknown>) => Record<string, unknown>;
  logging?: {
    level: "warn" | "info" | "debug";
    logger: {
      warn: (diagnostic: Diagnostic) => void;
      info?: (diagnostic: Diagnostic) => void;
    };
  };
  onSuccess?: (result: DeliveryResult) => void;
  onError?: (diagnostic: Diagnostic) => void;
  onRetry?: (diagnostic: Diagnostic) => void;
  onRateLimit?: (diagnostic: Diagnostic) => void;
  onDropped?: (diagnostic: Diagnostic) => void;
}
export type Methods<R> = {
  [K in EventType]: (data: EventData[K], options?: DeliveryOptions) => R;
};
export type Notifier = Methods<Promise<DeliveryResult>> & {
  track: (
    type: string,
    data: Record<string, unknown>,
    options?: DeliveryOptions,
  ) => Promise<DeliveryResult>;
  test: () => Promise<DeliveryResult>;
  background: Methods<void> & {
    track: (
      type: string,
      data: Record<string, unknown>,
      options?: DeliveryOptions,
    ) => void;
  };
  flush: () => Promise<void>;
  close: () => Promise<void>;
};
